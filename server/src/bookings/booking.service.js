import mongoose from "mongoose";
import { randomUUID } from "node:crypto";
import { Address } from "../models/address.model.js";
import { AdminAuditLog } from "../models/admin-audit-log.model.js";
import { User } from "../models/user.model.js";
import { PricingEstimate } from "../catalog/models/pricing-estimate.model.js";
import { PricingRule } from "../catalog/models/pricing-rule.model.js";
import { Service } from "../catalog/models/service.model.js";
import { ProviderProfile } from "../models/provider-profile.model.js";
import { ProviderDocument } from "../providers/provider-document.model.js";
import { HttpError } from "../utils/http-error.js";
import { Booking } from "./models/booking.model.js";
import { BookingAddress } from "./models/booking-address.model.js";
import { BookingCancellation } from "./models/booking-cancellation.model.js";
import { BookingEstimate } from "./models/booking-estimate.model.js";
import { BookingPolicy } from "./models/booking-policy.model.js";
import { BookingSchedule } from "./models/booking-schedule.model.js";
import { BookingStatusHistory } from "./models/booking-status-history.model.js";
import { BookingSupportRequest } from "./models/booking-support-request.model.js";
import { ProviderAvailability } from "./models/provider-availability.model.js";
import { formatZonedDateTime, localDateParts, localDateTimeToInstants } from "./zoned-time.js";
import { rankProviders } from "../matching/matching.engine.js";
import { postcodeDistanceMiles } from "../matching/location.service.js";
import { JobOffer } from "../matching/job-offer.model.js";
import { BookingExtensionRequest } from "./models/booking-extension-request.model.js";
import { Review } from "../reviews/review.model.js";
import { createNotification } from "../notifications/notification.service.js";
import {
  createProviderWorkPhotoDownloadUrl,
  uploadProviderWorkPhoto,
} from "../providers/provider-document-upload.js";

const timezone = "Europe/London";
const lockIntervalMs = 15 * 60 * 1000;
const allowedTransitions = {
  draft: ["pending_payment", "confirmed", "cancelled", "expired"],
  pending_payment: ["confirmed", "cancelled", "expired"],
  confirmed: ["searching_provider", "provider_assigned", "cancelled", "disputed"],
  searching_provider: ["provider_assigned", "cancelled", "disputed"],
  provider_assigned: ["provider_on_the_way", "cancelled", "disputed"],
  provider_on_the_way: ["arrived", "cancelled", "disputed"],
  arrived: ["in_progress", "cancelled", "disputed"],
  in_progress: ["awaiting_customer_approval", "disputed"],
  awaiting_customer_approval: ["completed", "disputed"],
  completed: ["disputed"],
  cancelled: [],
  expired: [],
  disputed: [],
};
const terminalStatuses = new Set(["cancelled", "expired", "completed", "disputed"]);

function assertObjectId(id, label) {
  if (!mongoose.isValidObjectId(id)) throw new HttpError(400, `Invalid ${label} identifier`);
}

function normalizePostcode(value) {
  return value.toUpperCase().replace(/\s+/g, " ").trim();
}

function outwardCode(postcode) {
  return normalizePostcode(postcode).split(" ")[0];
}

function dayParts(date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new HttpError(400, "Choose a valid booking date");
  const parsed = new Date(`${date}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) {
    throw new HttpError(400, "Choose a valid booking date");
  }
  return { dayOfWeek: parsed.getUTCDay(), calendarDate: parsed };
}

async function getPolicy() {
  const existing = await BookingPolicy.findById("default");
  if (existing) return existing;
  try {
    return await BookingPolicy.create({ _id: "default" });
  } catch (error) {
    if (error?.code !== 11000) throw error;
    return BookingPolicy.findById("default").orFail();
  }
}

async function findPricedEstimate(customerId, estimateId) {
  assertObjectId(estimateId, "estimate");
  const estimate = await PricingEstimate.findOne({
    _id: estimateId,
    customer: customerId,
    expiresAt: { $gt: new Date() },
  }).lean();
  if (!estimate) throw new HttpError(404, "Estimate not found or expired");
  const totalPence = estimate.breakdown?.total;
  if (estimate.requiresQuote || !Number.isSafeInteger(totalPence) || totalPence < 0) {
    throw new HttpError(409, "A provider quote is required before this service can be booked");
  }
  const service = await Service.findById(estimate.service).populate("category", "name slug isActive");
  if (!service?.isActive || !service.category?.isActive) {
    throw new HttpError(409, "This service is no longer available for booking");
  }
  const pricingRule = await PricingRule.findOne({
    service: service._id,
    version: estimate.pricingRuleVersion,
  }).lean();
  if (!pricingRule) throw new HttpError(409, "The estimate pricing version is no longer available");
  const durationMinutes =
    pricingRule.pricingModel === "hourly" && pricingRule.quantityQuestionKey
      ? estimate.answers[pricingRule.quantityQuestionKey] * 60
      : service.estimatedDurationMinutes;
  if (!Number.isInteger(durationMinutes) || durationMinutes < 1 || durationMinutes > 720) {
    throw new HttpError(409, "This service duration cannot be scheduled online");
  }
  return { estimate, service, pricingRule, durationMinutes, totalPence };
}

async function eligibleProviders(service, postcode, dayOfWeek, date) {
  const codes = [...new Set([normalizePostcode(postcode), outwardCode(postcode)])];
  const profiles = await ProviderProfile.find({
    services: service.category.name,
    servicePostcodes: { $in: codes },
    identityVerificationStatus: "approved",
    rightToWorkStatus: { $in: ["approved", "not_required"] },
  })
    .select("user qualifications insurance homePostcode travelRadiusMiles experienceYears availabilityPreferences averageRating completedJobs acceptedOffers declinedOffers")
    .lean();
  if (!profiles.length) return [];

  const users = await User.find({
    _id: { $in: profiles.map((profile) => profile.user) },
    role: "provider",
    status: "active",
  })
    .select("_id")
    .lean();
  if (!users.length) return [];

  const availability = await ProviderAvailability.find({
    provider: { $in: users.map((user) => user._id) },
    isOnline: { $ne: false },
    $or: [{ "weeklyWindows.dayOfWeek": dayOfWeek }, { "dateOverrides.date": date }],
  }).lean();
  const providerIds = users.map((user) => user._id);
  const documents = await ProviderDocument.find({
    provider: { $in: providerIds },
    kind: { $in: ["identity", "right_to_work", "qualification"] },
    reviewStatus: "approved",
    $or: [{ expiresAt: { $exists: false } }, { expiresAt: { $gt: new Date() } }],
  }).select("provider kind qualificationName").lean();
  const documentsByProvider = new Map();
  for (const document of documents) {
    const key = document.provider.toString();
    documentsByProvider.set(key, [...(documentsByProvider.get(key) ?? []), document]);
  }
  const userIds = new Set(users.map((user) => user._id.toString()));
  const profileById = new Map(profiles.map((profile) => [profile.user.toString(), profile]));
  const validProfiles = profiles.filter((profile) => {
    const validDocuments = documentsByProvider.get(profile.user.toString()) ?? [];
    if (!validDocuments.some((document) => document.kind === "identity")) return false;
    if (
      profile.rightToWorkStatus === "approved" &&
      !validDocuments.some((document) => document.kind === "right_to_work")
    ) return false;
    if (service.requiresInsurance && (
      profile.insurance?.verificationStatus !== "approved" ||
      (profile.insurance.expiresAt && profile.insurance.expiresAt <= new Date())
    )) return false;
    const qualifications = new Set(
      profile.qualifications
        .filter((item) =>
          item.verificationStatus === "approved" &&
          (!item.expiresAt || item.expiresAt > new Date()),
        )
        .map((item) => item.name),
    );
    const approvedQualificationDocuments = new Set(
      validDocuments
        .filter((document) => document.kind === "qualification")
        .map((document) => document.qualificationName),
    );
    return (service.requiredQualifications ?? []).every(
      (name) => qualifications.has(name) && approvedQualificationDocuments.has(name),
    );
  });
  const validProfileIds = new Set(validProfiles.map((profile) => profile.user.toString()));
  return availability
    .filter((record) => userIds.has(record.provider.toString()) && validProfileIds.has(record.provider.toString()))
    .map((record) => {
      const override = record.dateOverrides.find((item) => item.date === date);
      return {
        providerId: record.provider,
        profile: profileById.get(record.provider.toString()),
        windows: override
          ? (override.unavailable ? [] : override.windows)
          : record.weeklyWindows.filter((window) => window.dayOfWeek === dayOfWeek),
      };
    })
    .filter((provider) => provider.windows.length > 0);
}

function minuteOfDay(date, timeZone) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const value = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return Number(value.hour) * 60 + Number(value.minute);
}

function bucketDates(startAt, endAt) {
  const first = Math.floor(startAt.getTime() / lockIntervalMs) * lockIntervalMs;
  const buckets = [];
  for (let timestamp = first; timestamp < endAt.getTime(); timestamp += lockIntervalMs) {
    buckets.push(new Date(timestamp));
  }
  return buckets;
}

function activeLockFilter() {
  return {
    $or: [{ expiresAt: { $exists: false } }, { expiresAt: { $gt: new Date() } }],
  };
}

function isTransactionsUnsupported(error) {
  return (
    error?.code === 20 ||
    (error?.codeName === "IllegalOperation" &&
      /transaction numbers are only allowed|does not support transactions/i.test(error.message))
  );
}

async function withOptionalTransaction(operation) {
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      result = await operation(session);
    });
    return result;
  } catch (error) {
    if (!isTransactionsUnsupported(error)) throw error;
    return operation(null);
  } finally {
    await session.endSession();
  }
}

function slotFitsWindow(startAt, endAt, bufferMinutes, date, windows) {
  if (localDateParts(startAt, timezone).date !== date) return false;
  if (localDateParts(new Date(endAt.getTime() + bufferMinutes * 60_000), timezone).date !== date) {
    return false;
  }
  const startMinute = minuteOfDay(startAt, timezone);
  const endMinute = minuteOfDay(new Date(endAt.getTime() + bufferMinutes * 60_000), timezone);
  return windows.some((window) => {
    const from = Number(window.startTime.slice(0, 2)) * 60 + Number(window.startTime.slice(3));
    const to = Number(window.endTime.slice(0, 2)) * 60 + Number(window.endTime.slice(3));
    if (startMinute < from || endMinute > to) return false;
    return !(window.breaks ?? []).some((breakPeriod) => {
      const breakStart = Number(breakPeriod.startTime.slice(0, 2)) * 60 + Number(breakPeriod.startTime.slice(3));
      const breakEnd = Number(breakPeriod.endTime.slice(0, 2)) * 60 + Number(breakPeriod.endTime.slice(3));
      return startMinute < breakEnd && endMinute > breakStart;
    });
  });
}

async function availableProvidersAt(providers, startAt, durationMinutes, policy, date) {
  const endAt = new Date(startAt.getTime() + durationMinutes * 60_000);
  const buckets = bucketDates(
    startAt,
    new Date(endAt.getTime() + policy.bufferMinutes * 60_000),
  );
  const locks = await BookingSchedule.find({
    provider: { $in: providers.map((provider) => provider.providerId) },
    bucketStartAt: { $in: buckets },
    ...activeLockFilter(),
  })
    .select("provider bucketStartAt")
    .lean();
  const locked = new Set(
    locks.map((lock) => `${lock.provider.toString()}:${lock.bucketStartAt.getTime()}`),
  );
  return providers.filter(
    (provider) =>
      slotFitsWindow(startAt, endAt, policy.bufferMinutes, date, provider.windows) &&
      buckets.every(
        (bucket) => !locked.has(`${provider.providerId.toString()}:${bucket.getTime()}`),
      ),
  );
}

function validateBookingDate(date, policy) {
  const { dayOfWeek, calendarDate } = dayParts(date);
  const today = localDateParts(new Date(), timezone).date;
  const todayDate = new Date(`${today}T00:00:00.000Z`);
  const selectedOffset = Math.round((calendarDate - todayDate) / 86_400_000);
  if (selectedOffset < 0 || selectedOffset > policy.bookingWindowDays) {
    throw new HttpError(400, `Choose a date within the next ${policy.bookingWindowDays} days`);
  }
  return dayOfWeek;
}

function minimumStartAt(policy) {
  return new Date(Date.now() + policy.minimumNoticeHours * 60 * 60 * 1000);
}

async function rankBookingProviders(providers, postcode, startAt) {
  const withDistances = await Promise.all(
    providers.map(async (candidate) => {
      const basePostcode = candidate.profile.homePostcode;
      const distanceMiles = basePostcode
        ? await postcodeDistanceMiles(basePostcode, postcode)
        : null;
      if (distanceMiles !== null && distanceMiles > candidate.profile.travelRadiusMiles) return null;
      return { ...candidate, distanceMiles };
    }),
  );
  return rankProviders(withDistances.filter(Boolean), startAt, timezone);
}

async function getSlotsForSchedule({
  service,
  postcode,
  durationMinutes,
  date,
  policy,
  excludeBookingId,
}) {
  const dayOfWeek = validateBookingDate(date, policy);
  const providers = await eligibleProviders(service, postcode, dayOfWeek, date);
  if (!providers.length) {
    return { date, timezone, durationMinutes, items: [] };
  }

  const [midnight] = localDateTimeToInstants(date, "00:00", timezone);
  const nextDate = new Date(new Date(`${date}T00:00:00.000Z`).getTime() + 86_400_000);
  const nextDateString = nextDate.toISOString().slice(0, 10);
  const [nextMidnight] = localDateTimeToInstants(nextDateString, "00:00", timezone);
  const rangeStart = midnight ?? new Date(`${date}T00:00:00.000Z`);
  const rangeEnd = nextMidnight ?? new Date(rangeStart.getTime() + 26 * 60 * 60 * 1000);
  const lockFilter = {
    provider: { $in: providers.map((provider) => provider.providerId) },
    bucketStartAt: { $gte: rangeStart, $lt: rangeEnd },
    ...activeLockFilter(),
  };
  if (excludeBookingId) lockFilter.booking = { $ne: excludeBookingId };
  const locks = await BookingSchedule.find(lockFilter)
    .select("provider bucketStartAt")
    .lean();
  const locked = new Set(
    locks.map((lock) => `${lock.provider.toString()}:${lock.bucketStartAt.getTime()}`),
  );
  const minimum = minimumStartAt(policy);
  const slots = new Map();
  for (const provider of providers) {
    for (const window of provider.windows) {
      const startMinute = Number(window.startTime.slice(0, 2)) * 60 + Number(window.startTime.slice(3));
      const endMinute = Number(window.endTime.slice(0, 2)) * 60 + Number(window.endTime.slice(3));
      for (
        let minute = startMinute;
        minute + durationMinutes + policy.bufferMinutes <= endMinute;
        minute += policy.slotIntervalMinutes
      ) {
        const time = `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
        for (const startAt of localDateTimeToInstants(date, time, timezone)) {
          if (startAt < minimum) continue;
          const endAt = new Date(startAt.getTime() + durationMinutes * 60_000);
          if (!slotFitsWindow(startAt, endAt, policy.bufferMinutes, date, provider.windows)) continue;
          const buckets = bucketDates(
            startAt,
            new Date(endAt.getTime() + policy.bufferMinutes * 60_000),
          );
          if (buckets.some((bucket) => locked.has(`${provider.providerId}:${bucket.getTime()}`))) continue;
          slots.set(startAt.toISOString(), startAt);
        }
      }
    }
  }
  const items = [...slots.values()]
    .sort((left, right) => left - right)
    .map((startAt) => ({ startAt: startAt.toISOString(), label: formatZonedDateTime(startAt, timezone) }));
  return { date, timezone, durationMinutes, items };
}

async function getSlotsForEstimate(customerId, estimateId, date) {
  const policy = await getPolicy();
  const { estimate, service, durationMinutes } = await findPricedEstimate(customerId, estimateId);
  return getSlotsForSchedule({
    service,
    postcode: estimate.postcode,
    durationMinutes,
    date,
    policy,
  });
}

export async function getBookingAvailability(customerId, estimateId, date) {
  const slots = await getSlotsForEstimate(customerId, estimateId, date);
  return slots;
}

export async function getBookingRescheduleAvailability(customerId, bookingId, date) {
  const booking = await customerOwnedBooking(customerId, bookingId);
  if (terminalStatuses.has(booking.status) || booking.status === "draft") {
    throw new HttpError(409, "This booking cannot be rescheduled");
  }
  const estimate = await BookingEstimate.findById(booking.bookingEstimate).lean();
  const service = await Service.findById(booking.service).populate("category", "name slug isActive");
  const policy = await getPolicy();
  return getSlotsForSchedule({
    service,
    postcode: estimate.postcode,
    durationMinutes: booking.durationMinutes,
    date,
    policy,
    excludeBookingId: booking._id,
  });
}

export async function getBookingEstimate(customerId, estimateId) {
  const { estimate, service, durationMinutes, totalPence } = await findPricedEstimate(customerId, estimateId);
  return {
    estimateId: estimate._id.toString(),
    service: { id: service._id.toString(), name: service.name, slug: service.slug },
    pricingRuleVersion: estimate.pricingRuleVersion,
    breakdown: estimate.breakdown,
    totalPence,
    currency: estimate.currency,
    durationMinutes,
    postcode: normalizePostcode(estimate.postcode),
    expiresAt: estimate.expiresAt,
  };
}

async function saveAddress(booking, customerId, input, estimatePostcode, session) {
  const postcode = normalizePostcode(input.postcode);
  if (postcode !== normalizePostcode(estimatePostcode)) {
    throw new HttpError(409, "The address postcode differs from the estimate. Update the service estimate first.");
  }
  let savedAddressId;
  if (input.savedAddressId) {
    assertObjectId(input.savedAddressId, "address");
    let savedQuery = Address.findOne({ _id: input.savedAddressId, user: customerId });
    if (session) savedQuery = savedQuery.session(session);
    const saved = await savedQuery.lean();
    if (!saved) throw new HttpError(404, "Saved address not found");
    if (normalizePostcode(saved.postcode) !== postcode) {
      throw new HttpError(409, "Saved address postcode differs from the estimate");
    }
    savedAddressId = saved._id;
  }
  const data = {
    booking: booking._id,
    savedAddress: savedAddressId,
    label: input.label,
    addressLine1: input.addressLine1,
    addressLine2: input.addressLine2 ?? "",
    town: input.town,
    postcode,
  };
  if (session) {
    const [saved] = await BookingAddress.create([data], { session });
    return saved;
  }
  return BookingAddress.create(data);
}

async function createBookingRecords({
  bookingId,
  bookingEstimateId,
  estimate,
  service,
  customerId,
  idempotencyKey,
  durationMinutes,
  totalPence,
  policy,
  paymentExpiresAt,
  input,
}) {
  const records = await withOptionalTransaction(async (session) => {
    const options = session ? { session } : {};
    const [bookingEstimate] = await BookingEstimate.create(
      [
        {
          _id: bookingEstimateId,
          sourceEstimate: estimate._id,
          customer: customerId,
          service: service._id,
          category: service.category._id,
          serviceName: service.name,
          pricingRuleVersion: estimate.pricingRuleVersion,
          pricingModel: estimate.pricingModel,
          answers: estimate.answers ?? {},
          breakdown: estimate.breakdown,
          currency: estimate.currency,
          totalPence,
          durationMinutes,
          postcode: normalizePostcode(estimate.postcode),
          expiresAt: estimate.expiresAt,
        },
      ],
      options,
    );
    const [booking] = await Booking.create(
      [
        {
          _id: bookingId,
          customer: customerId,
          service: service._id,
          category: service.category._id,
          bookingEstimate: bookingEstimate._id,
          idempotencyKey,
          status: "draft",
          paymentStatus: paymentExpiresAt ? "awaiting_payment" : "not_required",
          timezone,
          startAt: new Date(input.startAt),
          endAt: new Date(new Date(input.startAt).getTime() + durationMinutes * 60_000),
          durationMinutes,
          bufferMinutes: policy.bufferMinutes,
          paymentExpiresAt,
          commissionPence: estimate.breakdown.commission ?? 0,
          providerEarningsPence: estimate.breakdown.providerPayout ?? totalPence,
          currency: estimate.currency,
          totalPence,
          cancellationPolicyVersion: policy.version,
        },
      ],
      options,
    );
    await saveAddress(booking, customerId, input.address, estimate.postcode, session);
    await BookingStatusHistory.create(
      [
        {
          booking: booking._id,
          fromStatus: null,
          toStatus: "draft",
          actor: customerId,
          actorRole: "customer",
          reason: "Booking request created",
        },
      ],
      options,
    );
    return { booking, bookingEstimate };
  });
  records.booking.$session(null);
  records.bookingEstimate.$session(null);
  return records;
}

async function acquireSlot(providerId, bookingId, startAt, endAt, expiresAt) {
  const inserted = [];
  for (const bucketStartAt of bucketDates(startAt, endAt)) {
    try {
      const lock = await BookingSchedule.create({
        provider: providerId,
        booking: bookingId,
        bucketStartAt,
        ...(expiresAt ? { expiresAt } : {}),
      });
      inserted.push(lock._id);
    } catch (error) {
      await BookingSchedule.deleteMany({ _id: { $in: inserted } });
      if (error?.code === 11000) return false;
      throw error;
    }
  }
  return true;
}

async function releaseBookingLocks(bookingId, session = null) {
  await BookingSchedule.deleteMany({ booking: bookingId }, session ? { session } : {});
}

function canTransition(from, to) {
  return allowedTransitions[from]?.includes(to) ?? false;
}

async function transitionBooking(booking, toStatus, actor, reason = "", update = {}, transactionSession = null) {
  if (!canTransition(booking.status, toStatus)) {
    throw new HttpError(409, `Booking cannot transition from ${booking.status} to ${toStatus}`);
  }
  const fromStatus = booking.status;
  const updateInSession = async (session) => {
    const options = { new: true, runValidators: true, ...(session ? { session } : {}) };
    const changed = await Booking.findOneAndUpdate(
      { _id: booking._id, status: fromStatus },
      { $set: { status: toStatus, ...update } },
      options,
    );
    if (!changed) throw new HttpError(409, "Booking changed while this action was being processed");
    const history = {
      booking: booking._id,
      fromStatus,
      toStatus,
      actor: actor._id,
      actorRole: actor.role,
      reason,
    };
    if (session) await BookingStatusHistory.create([history], { session });
    else await BookingStatusHistory.create(history);
    if (actor.role === "admin" || actor.role === "super_admin") {
      const audit = {
        actor: actor._id,
        action: "booking.status_changed",
        metadata: { bookingId: booking._id.toString(), fromStatus, toStatus, reason },
      };
      if (session) await AdminAuditLog.create([audit], { session });
      else await AdminAuditLog.create(audit);
    }
    return changed;
  };
  const updated = transactionSession
    ? await updateInSession(transactionSession)
    : await withOptionalTransaction(updateInSession);
  if (terminalStatuses.has(toStatus)) await releaseBookingLocks(booking._id, transactionSession);
  if (terminalStatuses.has(toStatus)) {
    await JobOffer.updateMany(
      { booking: booking._id, status: "pending" },
      { $set: { status: "cancelled", respondedAt: new Date() } },
      transactionSession ? { session: transactionSession } : {},
    );
  }
  if (toStatus === "confirmed") {
    await BookingSchedule.updateMany(
      { booking: booking._id },
      { $unset: { expiresAt: "" } },
      transactionSession ? { session: transactionSession } : {},
    );
  }
  return updated;
}

async function expirePaymentHolds(customerId) {
  const expired = await Booking.find({
    customer: customerId,
    status: "pending_payment",
    paymentExpiresAt: { $lte: new Date() },
  });
  for (const booking of expired) {
    try {
      await transitionBooking(
        booking,
        "expired",
        { _id: customerId, role: "system" },
        "Payment hold expired",
      );
    } catch (error) {
      if (error.status !== 409) throw error;
    }
  }
}

export async function createBooking(customerId, input, idempotencyKey) {
  if (!idempotencyKey || idempotencyKey.length > 100) {
    throw new HttpError(400, "A valid Idempotency-Key header is required");
  }
  const existing = await Booking.findOne({ customer: customerId, idempotencyKey });
  if (existing) {
    if (existing.status === "draft") throw new HttpError(409, "This booking request is already being processed");
    return getCustomerBooking(customerId, existing._id);
  }

  const { estimate, service, durationMinutes, totalPence } = await findPricedEstimate(customerId, input.estimateId);
  const previouslyUsedEstimate = await BookingEstimate.exists({
    sourceEstimate: estimate._id,
    customer: customerId,
  });
  if (previouslyUsedEstimate) {
    throw new HttpError(409, "This estimate has already been used for a booking");
  }
  const policy = await getPolicy();
  const date = localDateParts(new Date(input.startAt), timezone).date;
  validateBookingDate(date, policy);
  if (new Date(input.startAt) < minimumStartAt(policy)) {
    throw new HttpError(409, "The selected time no longer meets the minimum booking notice");
  }
  const slots = await getSlotsForEstimate(customerId, input.estimateId, date);
  if (!slots.items.some((slot) => slot.startAt === new Date(input.startAt).toISOString())) {
    throw new HttpError(409, "The selected time is no longer available");
  }

  const paymentExpiresAt =
    policy.paymentRequirement === "before_confirmation"
      ? new Date(Date.now() + policy.paymentHoldMinutes * 60_000)
      : undefined;
  const bookingId = new mongoose.Types.ObjectId();
  const bookingEstimateId = new mongoose.Types.ObjectId();
  let booking;
  try {
    ({ booking } = await createBookingRecords({
      bookingId,
      bookingEstimateId,
      estimate,
      service,
      customerId,
      idempotencyKey,
      durationMinutes,
      totalPence,
      policy,
      paymentExpiresAt,
      input,
    }));
  } catch (error) {
    await Promise.all([
      Booking.deleteOne({ _id: bookingId }),
      BookingEstimate.deleteOne({ _id: bookingEstimateId }),
      BookingAddress.deleteOne({ booking: bookingId }),
      BookingStatusHistory.deleteMany({ booking: bookingId }),
    ]);
    if (error?.code === 11000) {
      const duplicate = await Booking.findOne({ customer: customerId, idempotencyKey });
      if (duplicate && duplicate.status !== "draft") return getCustomerBooking(customerId, duplicate._id);
      throw new HttpError(409, "This booking request is already being processed");
    }
    throw error;
  }

  try {
    const dayOfWeek = localDateParts(booking.startAt, timezone).dayOfWeek;
    const providers = await eligibleProviders(service, estimate.postcode, dayOfWeek, date);
    const available = await availableProvidersAt(
      providers,
      booking.startAt,
      durationMinutes,
      policy,
      date,
    );
    const ranked = await rankBookingProviders(available, estimate.postcode, booking.startAt);
    let assignedProvider;
    let assignedScore = 0;
    for (const provider of ranked) {
      if (
        await acquireSlot(
          provider.providerId,
          booking._id,
          booking.startAt,
          new Date(booking.endAt.getTime() + policy.bufferMinutes * 60_000),
          paymentExpiresAt,
        )
      ) {
        assignedProvider = provider.providerId;
        assignedScore = provider.score;
        break;
      }
    }
    if (!assignedProvider) throw new HttpError(409, "The selected time was just booked. Choose another time.");
    booking.provider = assignedProvider;
    booking.matchingScore = assignedScore;
    await booking.save();
    booking = await transitionBooking(
      booking,
      paymentExpiresAt ? "pending_payment" : "confirmed",
      { _id: customerId, role: "customer" },
      paymentExpiresAt
        ? "Awaiting customer payment via Stripe"
        : "Booking confirmed under the configured no-payment policy",
    );
    if (!paymentExpiresAt) {
      booking = await startJobMatching(booking._id, { _id: customerId, role: "customer" });
    }
    return getCustomerBooking(customerId, booking._id);
  } catch (error) {
    await Promise.all([
      releaseBookingLocks(booking._id),
      BookingAddress.deleteOne({ booking: booking._id }),
      BookingStatusHistory.deleteMany({ booking: booking._id }),
      Booking.deleteOne({ _id: booking._id }),
      BookingEstimate.deleteOne({ _id: bookingEstimateId }),
    ]);
    throw error;
  }
}

function bookingSummary(booking) {
  const summary = {
    ...booking.toObject(),
    total: booking.totalPence / 100,
  };
  if (!["provider_assigned", "provider_on_the_way", "arrived", "in_progress", "awaiting_customer_approval", "completed"].includes(booking.status)) {
    delete summary.provider;
  }
  return summary;
}

export async function getCustomerBooking(customerId, bookingId) {
  await expirePaymentHolds(customerId);
  assertObjectId(bookingId, "booking");
  const booking = await Booking.findOne({ _id: bookingId, customer: customerId })
    .populate("service", "name slug imageUrl")
    .populate("provider", "displayName");
  if (!booking) throw new HttpError(404, "Booking not found");
  const [address, estimate, statusHistory, cancellationRequests, review] = await Promise.all([
    BookingAddress.findOne({ booking: booking._id }).lean(),
    BookingEstimate.findById(booking.bookingEstimate).lean(),
    BookingStatusHistory.find({ booking: booking._id }).sort({ occurredAt: 1 }).lean(),
    BookingCancellation.find({ booking: booking._id }).sort({ createdAt: -1 }).lean(),
    Review.findOne({ booking: booking._id }).lean(),
  ]);
  const extensionRequests = await BookingExtensionRequest.find({ booking: booking._id })
    .sort({ createdAt: -1 })
    .lean();
  return {
    booking: bookingSummary(booking),
    address,
    estimate,
    statusHistory,
    cancellationRequests,
    extensionRequests,
    review,
  };
}

export async function listCustomerBookings(customerId, query) {
  await expirePaymentHolds(customerId);
  const filter = { customer: customerId };
  if (query.group === "upcoming") {
    filter.startAt = { $gte: new Date() };
    filter.status = { $nin: [...terminalStatuses, "draft"] };
  } else if (query.group === "past") {
    filter.$or = [
      { startAt: { $lt: new Date() } },
      { status: { $in: [...terminalStatuses] } },
    ];
  }
  if (query.status) filter.status = query.status;
  const skip = (query.page - 1) * query.limit;
  const [items, total] = await Promise.all([
    Booking.find(filter)
      .populate("service", "name slug imageUrl")
      .sort({ startAt: query.group === "past" ? -1 : 1 })
      .skip(skip)
      .limit(query.limit)
      .lean(),
    Booking.countDocuments(filter),
  ]);
  return {
    items: items.map((booking) => ({ ...booking, total: booking.totalPence / 100 })),
    pagination: { page: query.page, limit: query.limit, total, pages: Math.ceil(total / query.limit) },
  };
}

async function getCancellationCalculation(policy, role, startAt) {
  const rule = policy.cancellationRules[role] ?? policy.cancellationRules.admin;
  if (rule.freeCancellationMinutesBeforeStart === null) {
    return { refundEligibility: "manual_review", refundBps: null };
  }
  const minutesUntilStart = (startAt.getTime() - Date.now()) / 60_000;
  if (minutesUntilStart >= rule.freeCancellationMinutesBeforeStart) {
    return { refundEligibility: "eligible_full_refund", refundBps: 10000 };
  }
  if (rule.lateRefundOutcome === "full_refund") {
    return { refundEligibility: "eligible_full_refund", refundBps: 10000 };
  }
  if (rule.lateRefundOutcome === "partial_refund") {
    return { refundEligibility: "eligible_partial_refund", refundBps: rule.lateRefundBps };
  }
  if (rule.lateRefundOutcome === "no_refund") {
    return { refundEligibility: "not_eligible", refundBps: 0 };
  }
  return { refundEligibility: "manual_review", refundBps: null };
}

async function customerOwnedBooking(customerId, bookingId) {
  await expirePaymentHolds(customerId);
  assertObjectId(bookingId, "booking");
  const booking = await Booking.findOne({ _id: bookingId, customer: customerId });
  if (!booking) throw new HttpError(404, "Booking not found");
  return booking;
}

export async function requestBookingCancellation(customerId, bookingId, reason, role = "customer") {
  assertObjectId(bookingId, "booking");
  const booking =
    role === "customer"
      ? await customerOwnedBooking(customerId, bookingId)
      : await Booking.findOne({ _id: bookingId, provider: customerId });
  if (!booking) throw new HttpError(404, "Booking not found");
  if (terminalStatuses.has(booking.status) || booking.status === "draft") {
    throw new HttpError(409, "This booking cannot be cancelled");
  }
  const pendingRequest = await BookingCancellation.exists({
    booking: booking._id,
    requestType: "cancellation",
    status: "requested",
  });
  if (pendingRequest) throw new HttpError(409, "A cancellation request is already pending");
  const policy = await getPolicy();
  const calculation = await getCancellationCalculation(policy, role, booking.startAt);
  try {
    return await BookingCancellation.create({
      booking: booking._id,
      requestType: "cancellation",
      requestedBy: customerId,
      requestedByRole: role,
      reason,
      ...calculation,
      policyVersion: policy.version,
    });
  } catch (error) {
    if (error?.code === 11000) throw new HttpError(409, "A cancellation request is already pending");
    throw error;
  }
}

export async function requestBookingReschedule(customerId, bookingId, reason, startAt) {
  const booking = await customerOwnedBooking(customerId, bookingId);
  if (terminalStatuses.has(booking.status) || booking.status === "draft") {
    throw new HttpError(409, "This booking cannot be rescheduled");
  }
  if (booking.status === "pending_payment" && booking.paymentExpiresAt <= new Date()) {
    throw new HttpError(409, "The booking payment hold has expired");
  }
  const pendingRequest = await BookingCancellation.exists({
    booking: booking._id,
    requestType: "reschedule",
    status: "requested",
  });
  if (pendingRequest) throw new HttpError(409, "A reschedule request is already pending");
  const proposed = new Date(startAt);
  if (proposed <= new Date()) throw new HttpError(400, "Choose a future booking time");
  const estimate = await BookingEstimate.findById(booking.bookingEstimate).lean();
  const service = await Service.findById(booking.service).populate("category", "name slug isActive");
  const policy = await getPolicy();
  const slots = await getSlotsForSchedule({
    service,
    postcode: estimate.postcode,
    durationMinutes: booking.durationMinutes,
    date: localDateParts(proposed, timezone).date,
    policy,
    excludeBookingId: booking._id,
  });
  if (!slots.items.some((slot) => slot.startAt === proposed.toISOString())) {
    throw new HttpError(409, "The requested new time is unavailable");
  }
  try {
    return await BookingCancellation.create({
      booking: booking._id,
      requestType: "reschedule",
      requestedBy: customerId,
      requestedByRole: "customer",
      reason,
      requestedStartAt: proposed,
      refundEligibility: "not_applicable",
      policyVersion: policy.version,
    });
  } catch (error) {
    if (error?.code === 11000) throw new HttpError(409, "A reschedule request is already pending");
    throw error;
  }
}

export async function reviewBookingRequest(actor, requestId, decision, note = "") {
  assertObjectId(requestId, "booking request");
  const request = await BookingCancellation.findOne({ _id: requestId, status: "requested" });
  if (!request) throw new HttpError(404, "Pending booking request not found");
  const booking = await Booking.findById(request.booking);
  if (!booking) throw new HttpError(404, "Booking not found");

  if (decision === "approved" && request.requestType === "cancellation") {
    await transitionBooking(booking, "cancelled", actor, request.reason);
  } else if (decision === "approved" && request.requestType === "reschedule") {
    const estimate = await BookingEstimate.findById(booking.bookingEstimate).lean();
    const date = localDateParts(request.requestedStartAt, timezone).date;
    const policy = await getPolicy();
    const dayOfWeek = localDateParts(request.requestedStartAt, timezone).dayOfWeek;
    const service = await Service.findById(booking.service).populate("category", "name slug");
    const bookingDate = localDateParts(booking.startAt, timezone).date;
    const providers = await eligibleProviders(service, estimate.postcode, dayOfWeek, bookingDate);
    const previousLocks = await BookingSchedule.find({ booking: booking._id }).select("provider bucketStartAt").lean();
    const previousLockKeys = new Set(
      previousLocks.map((lock) => `${lock.provider.toString()}:${lock.bucketStartAt.getTime()}`),
    );
    const rescheduleCandidates = providers.filter((provider) =>
      slotFitsWindow(
        request.requestedStartAt,
        new Date(request.requestedStartAt.getTime() + booking.durationMinutes * 60_000),
        policy.bufferMinutes,
        date,
        provider.windows,
      ),
    );
    let assignedProvider;
    for (const provider of rescheduleCandidates) {
      const buckets = bucketDates(
        request.requestedStartAt,
        new Date(
          request.requestedStartAt.getTime() +
            (booking.durationMinutes + policy.bufferMinutes) * 60_000,
        ),
      );
      const conflicts = await BookingSchedule.find({
        provider: provider.providerId,
        bucketStartAt: { $in: buckets },
        booking: { $ne: booking._id },
        ...activeLockFilter(),
      }).select("_id").lean();
      if (conflicts.length) continue;

      const newBuckets = buckets.filter(
        (bucket) => !previousLockKeys.has(`${provider.providerId}:${bucket.getTime()}`),
      );
      const inserted = [];
      try {
        for (const bucketStartAt of newBuckets) {
          const lock = await BookingSchedule.create({
            provider: provider.providerId,
            booking: booking._id,
            bucketStartAt,
            ...(booking.paymentExpiresAt ? { expiresAt: booking.paymentExpiresAt } : {}),
          });
          inserted.push(lock._id);
        }
        assignedProvider = provider.providerId;
        break;
      } catch (error) {
        await BookingSchedule.deleteMany({ _id: { $in: inserted } });
        if (error?.code !== 11000) throw error;
      }
    }
    if (!assignedProvider) throw new HttpError(409, "The requested time is no longer available");
    const previousStart = booking.startAt;
    await BookingSchedule.deleteMany({
      booking: booking._id,
      $or: [
        { provider: { $ne: assignedProvider } },
        { bucketStartAt: { $nin: bucketDates(
          request.requestedStartAt,
          new Date(request.requestedStartAt.getTime() + (booking.durationMinutes + policy.bufferMinutes) * 60_000),
        ) } },
      ],
    });
    booking.provider = assignedProvider;
    booking.startAt = request.requestedStartAt;
    booking.endAt = new Date(request.requestedStartAt.getTime() + booking.durationMinutes * 60_000);
    await booking.save();
    await BookingStatusHistory.create({
      booking: booking._id,
      fromStatus: booking.status,
      toStatus: booking.status,
      actor: actor._id,
      actorRole: actor.role,
      reason: `Rescheduled from ${previousStart.toISOString()}`,
    });
  }

  request.status = decision;
  request.reviewedBy = actor._id;
  request.reviewedAt = new Date();
  request.reviewNote = note;
  await request.save();
  return request;
}

export async function adminCancelBooking(actor, bookingId, reason) {
  assertObjectId(bookingId, "booking");
  const booking = await Booking.findById(bookingId);
  if (!booking) throw new HttpError(404, "Booking not found");
  const policy = await getPolicy();
  const calculation = await getCancellationCalculation(policy, "admin", booking.startAt);
  const updatedBooking = await transitionBooking(booking, "cancelled", actor, reason);
  return BookingCancellation.create({
    booking: updatedBooking._id,
    requestType: "cancellation",
    requestedBy: actor._id,
    requestedByRole: actor.role,
    reason,
    ...calculation,
    policyVersion: policy.version,
    status: "approved",
    reviewedBy: actor._id,
    reviewedAt: new Date(),
  });
}

export async function transitionAdminBooking(actor, bookingId, status, reason = "") {
  assertObjectId(bookingId, "booking");
  const booking = await Booking.findById(bookingId);
  if (!booking) throw new HttpError(404, "Booking not found");
  if (status === "confirmed" && booking.paymentStatus === "awaiting_payment") {
    throw new HttpError(409, "A booking cannot be confirmed before payment succeeds");
  }
  const updated = await transitionBooking(booking, status, actor, reason);
  if (status === "confirmed" || status === "searching_provider") {
    return startJobMatching(updated._id, actor);
  }
  return updated;
}

export async function listAdminBookings(query) {
  const filter = {};
  if (query.status) filter.status = query.status;
  if (query.q) filter._id = new mongoose.Types.ObjectId(query.q);
  const skip = (query.page - 1) * query.limit;
  const [items, total] = await Promise.all([
    Booking.find(filter)
      .populate("customer", "displayName email")
      .populate("provider", "displayName email")
      .populate("service", "name slug")
      .sort({ startAt: -1 })
      .skip(skip)
      .limit(query.limit)
      .lean(),
    Booking.countDocuments(filter),
  ]);
  return {
    items: items.map((booking) => ({ ...booking, total: booking.totalPence / 100 })),
    pagination: { page: query.page, limit: query.limit, total, pages: Math.ceil(total / query.limit) },
  };
}

export async function getAdminBookingDetail(bookingId) {
  assertObjectId(bookingId, "booking");
  const booking = await Booking.findById(bookingId)
    .populate("customer", "displayName email phone")
    .populate("provider", "displayName email phone")
    .populate("service", "name slug")
    .lean();
  if (!booking) throw new HttpError(404, "Booking not found");
  const [address, estimate, statusHistory, cancellationRequests, extensionRequests] = await Promise.all([
    BookingAddress.findOne({ booking: booking._id }).lean(),
    BookingEstimate.findById(booking.bookingEstimate).lean(),
    BookingStatusHistory.find({ booking: booking._id }).populate("actor", "displayName role").sort({ occurredAt: 1 }).lean(),
    BookingCancellation.find({ booking: booking._id }).sort({ createdAt: -1 }).lean(),
    BookingExtensionRequest.find({ booking: booking._id }).sort({ createdAt: -1 }).lean(),
  ]);
  return { booking, address, estimate, statusHistory, cancellationRequests, extensionRequests };
}

export async function listAdminBookingRequests() {
  return BookingCancellation.find({ status: "requested" })
    .populate("booking", "status startAt endAt totalPence")
    .populate("requestedBy", "displayName email role")
    .sort({ createdAt: 1 })
    .lean();
}

export async function createBookingSupportRequest(customerId, bookingId, input) {
  const booking = await customerOwnedBooking(customerId, bookingId);
  return BookingSupportRequest.create({
    booking: booking._id,
    customer: customerId,
    subject: input.subject,
    message: input.message,
  });
}

export async function listAdminSupportRequests() {
  return BookingSupportRequest.find()
    .populate("booking", "status startAt")
    .populate("customer", "displayName email")
    .sort({ createdAt: -1 })
    .limit(100)
    .lean();
}

export async function listProviderBookings(providerId, query) {
  const providerVisibleStatuses = [
    "provider_assigned",
    "provider_on_the_way",
    "arrived",
    "in_progress",
    "awaiting_customer_approval",
    "completed",
  ];
  const filter = { provider: providerId, status: { $in: providerVisibleStatuses } };
  if (query.group === "upcoming") filter.startAt = { $gte: new Date() };
  else if (query.group === "past") filter.startAt = { $lt: new Date() };
  if (query.status) {
    if (!providerVisibleStatuses.includes(query.status)) {
      return { items: [], pagination: { page: query.page ?? 1, limit: query.limit ?? 25, total: 0, pages: 0 } };
    }
    filter.status = query.status;
  }
  const skip = ((query.page ?? 1) - 1) * (query.limit ?? 25);
  const limit = query.limit ?? 25;
  const [items, total] = await Promise.all([
    Booking.find(filter)
      .populate("service", "name slug")
      .populate("customer", "displayName phone")
      .sort({ startAt: query.group === "past" ? -1 : 1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    Booking.countDocuments(filter),
  ]);
  const addresses = await BookingAddress.find({ booking: { $in: items.map((item) => item._id) } }).lean();
  const addressByBooking = new Map(addresses.map((address) => [address.booking.toString(), address]));
  return {
    items: items.map((booking) => ({
      ...booking,
      total: booking.totalPence / 100,
      address: addressByBooking.get(booking._id.toString()) ?? null,
    })),
    pagination: { page: query.page ?? 1, limit, total, pages: Math.ceil(total / limit) },
  };
}

export async function updateProviderJobStatus(providerId, bookingId, status, notes = "") {
  assertObjectId(bookingId, "booking");
  const booking = await Booking.findOne({ _id: bookingId, provider: providerId });
  if (!booking) throw new HttpError(404, "Assigned booking not found");
  const provider = await User.findOne({ _id: providerId, role: "provider", status: "active" });
  if (!provider) throw new HttpError(403, "Provider is not approved to perform jobs");
  const timestamps = {
    provider_on_the_way: { onTheWayAt: new Date() },
    arrived: { arrivedAt: new Date() },
    in_progress: { startedAt: new Date() },
    awaiting_customer_approval: { completionSubmittedAt: new Date() },
  };
  return transitionBooking(
    booking,
    status,
    provider,
    status === "awaiting_customer_approval" ? "Provider submitted job completion" : "",
    {
      ...(timestamps[status] ?? {}),
      ...(status === "awaiting_customer_approval" ? { providerCompletionNotes: notes } : {}),
    },
  );
}

export async function recordProviderWorkPhoto(providerId, bookingId, kind, file) {
  assertObjectId(bookingId, "booking");
  const booking = await Booking.findOne({ _id: bookingId, provider: providerId });
  if (!booking) throw new HttpError(404, "Assigned booking not found");
  const allowedStatuses = kind === "before"
    ? ["provider_assigned", "provider_on_the_way", "arrived", "in_progress"]
    : ["in_progress", "awaiting_customer_approval"];
  if (!allowedStatuses.includes(booking.status)) {
    throw new HttpError(409, `Cannot upload ${kind}-work photos in the current job status`);
  }
  const key = await uploadProviderWorkPhoto(file, providerId.toString(), booking._id.toString());
  const field = kind === "before" ? "beforeWorkPhotos" : "afterWorkPhotos";
  await Booking.updateOne(
    { _id: booking._id, provider: providerId },
    { $addToSet: { [field]: key } },
  );
  return { key, kind };
}

export async function getProviderWorkPhotoUrls(bookingId, providerId, kind, customerId) {
  assertObjectId(bookingId, "booking");
  if (!["before", "after"].includes(kind)) throw new HttpError(400, "Invalid work-photo type");
  const ownerFilter = customerId ? { customer: customerId } : { provider: providerId };
  const booking = await Booking.findOne({ _id: bookingId, ...ownerFilter }).lean();
  if (!booking) throw new HttpError(404, "Booking not found");
  if (!customerId && booking.provider?.toString() !== providerId.toString()) {
    throw new HttpError(404, "Booking not found");
  }
  const keys = kind === "before" ? booking.beforeWorkPhotos : booking.afterWorkPhotos;
  const urls = await Promise.all(keys.map((key) => createProviderWorkPhotoDownloadUrl(key)));
  return urls;
}

export async function requestBookingExtension(providerId, bookingId, input) {
  const booking = await Booking.findOne({
    _id: bookingId,
    provider: providerId,
    status: "in_progress",
  });
  if (!booking) throw new HttpError(404, "Active assigned job not found");
  if (await BookingExtensionRequest.exists({ booking: booking._id, status: "requested" })) {
    throw new HttpError(409, "An extension request is already awaiting customer approval");
  }
  const extension = await BookingExtensionRequest.create({
    booking: booking._id,
    provider: providerId,
    ...input,
  });
  await createNotification({
    user: booking.customer,
    dedupeKey: `booking-extension-requested-${extension._id}`,
    type: "booking.extension_requested",
    title: "Additional work approval needed",
    message: "Your provider requested additional time or cost. Review it before any price changes are applied.",
    resourceType: "booking",
    resourceId: booking._id,
  });
  return extension;
}

export async function respondToBookingExtension(customerId, bookingId, extensionId, decision, note = "") {
  assertObjectId(bookingId, "booking");
  assertObjectId(extensionId, "extension request");
  const booking = await customerOwnedBooking(customerId, bookingId);
  if (booking.status !== "in_progress") {
    throw new HttpError(409, "Additional work can only be approved while the job is in progress");
  }
  const extension = await BookingExtensionRequest.findOne({
    _id: extensionId,
    booking: booking._id,
    status: "requested",
  });
  if (!extension) throw new HttpError(404, "Pending extension request not found");
  if (decision === "rejected") {
    extension.status = "rejected";
    extension.respondedAt = new Date();
    extension.customerNote = note;
    await extension.save();
    await createNotification({
      user: extension.provider,
      dedupeKey: `booking-extension-rejected-${extension._id}`,
      type: "booking.extension_rejected",
      title: "Additional work request declined",
      message: "The customer declined the proposed additional work. Continue only with the original agreed scope.",
      resourceType: "booking",
      resourceId: booking._id,
    });
    return extension;
  }

  const estimate = await BookingEstimate.findById(booking.bookingEstimate).lean();
  const pricingRule = await PricingRule.findOne({
    service: booking.service,
    version: estimate.pricingRuleVersion,
  }).lean();
  if (!pricingRule) throw new HttpError(409, "The booking pricing configuration is unavailable");
  const policy = await getPolicy();
  const newEndAt = new Date(booking.endAt.getTime() + extension.requestedMinutes * 60_000);
  const proposedBuckets = bucketDates(
    booking.endAt,
    new Date(newEndAt.getTime() + policy.bufferMinutes * 60_000),
  );
  const existingLocks = await BookingSchedule.find({
    booking: booking._id,
    bucketStartAt: { $in: proposedBuckets },
  }).select("bucketStartAt").lean();
  const existingBuckets = new Set(existingLocks.map((lock) => lock.bucketStartAt.getTime()));
  const newBuckets = proposedBuckets.filter((bucket) => !existingBuckets.has(bucket.getTime()));
  const bookingDate = localDateParts(booking.startAt, timezone).date;
  const dayOfWeek = localDateParts(booking.startAt, timezone).dayOfWeek;
  const availability = await ProviderAvailability.findOne({
    provider: booking.provider,
    isOnline: { $ne: false },
  }).lean();
  const override = availability?.dateOverrides.find((item) => item.date === bookingDate);
  const providerWindows = override
    ? (override.unavailable ? [] : override.windows)
    : availability?.weeklyWindows.filter((window) => window.dayOfWeek === dayOfWeek) ?? [];
  if (!slotFitsWindow(booking.startAt, newEndAt, policy.bufferMinutes, bookingDate, providerWindows)) {
    throw new HttpError(409, "The extension exceeds the provider's available working window");
  }
  const newTotal = booking.totalPence + extension.amountPence;
  const commissionIncrement = Math.floor((extension.amountPence * pricingRule.commissionBps) / 10000);
  const newCommission = booking.commissionPence + commissionIncrement;
  const newProviderEarnings = booking.providerEarningsPence + extension.amountPence - commissionIncrement;
  const nestedBreakdown = {
    ...(estimate.breakdown.breakdown ?? {}),
    items: [
      ...(estimate.breakdown.breakdown?.items ?? []),
      { type: "approved_additional_work", amount: extension.amountPence, minutes: extension.requestedMinutes },
    ],
    total: newTotal,
  };
  const breakdown = {
    ...estimate.breakdown,
    total: newTotal,
    commission: newCommission,
    providerPayout: newProviderEarnings,
    breakdown: nestedBreakdown,
  };
  const newLocks = [];
  try {
    await withOptionalTransaction(async (session) => {
      for (const bucketStartAt of newBuckets) {
        const [lock] = await BookingSchedule.create(
          [{
            provider: booking.provider,
            booking: booking._id,
            bucketStartAt,
          }],
          session ? { session } : undefined,
        );
        newLocks.push(lock._id);
      }
      const request = await BookingExtensionRequest.findOneAndUpdate(
        { _id: extension._id, status: "requested" },
        {
          $set: {
            status: "approved",
            respondedAt: new Date(),
            customerNote: note,
            priceBeforePence: booking.totalPence,
            priceAfterPence: newTotal,
          },
        },
        { new: true, ...(session ? { session } : {}) },
      );
      if (!request) throw new HttpError(409, "Extension request was already reviewed");
      const changed = await Booking.findOneAndUpdate(
        { _id: booking._id, status: "in_progress", totalPence: booking.totalPence },
        {
          $set: {
            totalPence: newTotal,
            commissionPence: newCommission,
            providerEarningsPence: newProviderEarnings,
            endAt: newEndAt,
            durationMinutes: booking.durationMinutes + extension.requestedMinutes,
            adjustmentPence: booking.adjustmentPence + extension.amountPence,
            ...(booking.paymentStatus === "paid" ? { paymentStatus: "awaiting_payment" } : {}),
          },
        },
        { new: true, ...(session ? { session } : {}) },
      );
      if (!changed) throw new HttpError(409, "Booking changed while the extension was being approved");
      await BookingEstimate.updateOne(
        { _id: booking.bookingEstimate },
        { $set: { totalPence: newTotal, breakdown } },
        session ? { session } : undefined,
      );
      const history = {
        booking: booking._id,
        fromStatus: "in_progress",
        toStatus: "in_progress",
        actor: customerId,
        actorRole: "customer",
        reason: `Approved additional work: ${extension.amountPence} pence for ${extension.requestedMinutes} minutes`,
      };
      if (session) await BookingStatusHistory.create([history], { session });
      else await BookingStatusHistory.create(history);
    });
  } catch (error) {
    if (newLocks.length) await BookingSchedule.deleteMany({ _id: { $in: newLocks } });
    if (error?.code === 11000) throw new HttpError(409, "The extension conflicts with another booking");
    throw error;
  }
  await createNotification({
    user: extension.provider,
    dedupeKey: `booking-extension-approved-${extension._id}`,
    type: "booking.extension_approved",
    title: "Additional work approved",
    message: "The customer approved the additional work. The booking estimate has been updated.",
    resourceType: "booking",
    resourceId: booking._id,
  });
  return BookingExtensionRequest.findById(extension._id).lean();
}

export async function approveBookingCompletion(customerId, bookingId, decision, note = "") {
  const booking = await customerOwnedBooking(customerId, bookingId);
  if (booking.status !== "awaiting_customer_approval") {
    throw new HttpError(409, "This job is not awaiting completion approval");
  }
  const customer = await User.findById(customerId);
  if (decision === "dispute") {
    return transitionBooking(booking, "disputed", customer, note || "Customer disputed job completion");
  }
  const completed = await transitionBooking(
    booking,
    "completed",
    customer,
    note || "Customer approved job completion",
    { completedAt: new Date() },
  );
  await ProviderProfile.updateOne({ user: booking.provider }, { $inc: { completedJobs: 1 } });
  try {
    const { scheduleProviderPayout } = await import("../payments/payout.service.js");
    await scheduleProviderPayout(completed);
  } catch (error) {
    console.error(`Could not schedule provider payout for booking ${booking._id}:`, error);
  }
  await createNotification({
    user: booking.provider,
    dedupeKey: `booking-completed-${booking._id}`,
    type: "booking.completed",
    title: "Job completed",
    message: "The customer approved completion. Earnings are estimated and are not a payout confirmation.",
    resourceType: "booking",
    resourceId: booking._id,
  });
  return completed;
}

export async function confirmBookingPayment(bookingId) {
  assertObjectId(bookingId, "booking");
  const booking = await Booking.findById(bookingId);
  if (!booking) throw new HttpError(404, "Booking not found");
  if (["cancelled", "expired", "disputed"].includes(booking.status)) return { late: true };

  if (booking.status === "pending_payment") {
    if (booking.paymentExpiresAt && booking.paymentExpiresAt <= new Date()) return { late: true };
    const confirmed = await transitionBooking(
      booking,
      "confirmed",
      { _id: booking.customer, role: "system" },
      "Stripe payment confirmed",
      { paymentStatus: "paid", paymentExpiresAt: null },
    );
    return startJobMatching(confirmed._id, { _id: booking.customer, role: "system" });
  }

  if (booking.status === "in_progress" && booking.paymentStatus === "awaiting_payment") {
    const { PaymentTransaction } = await import("../payments/payment-transaction.model.js");
    const [paid = { total: 0 }] = await PaymentTransaction.aggregate([
      {
        $match: {
          booking: booking._id,
          status: { $in: ["succeeded", "partially_refunded", "refunded"] },
        },
      },
      { $group: { _id: null, total: { $sum: "$amountPence" } } },
    ]);
    if (paid.total < booking.totalPence) return { pending: true };
    const updated = await Booking.findOneAndUpdate(
      { _id: booking._id, status: "in_progress", paymentStatus: "awaiting_payment" },
      { $set: { paymentStatus: "paid" } },
      { new: true },
    );
    return updated ?? Booking.findById(booking._id);
  }

  if (["confirmed", "searching_provider", "provider_assigned"].includes(booking.status) && booking.paymentStatus === "paid") {
    return startJobMatching(booking._id, { _id: booking.customer, role: "system" });
  }
  return { late: false, ignored: true };
}

export async function markBookingDisputed(bookingId, actor, reason, transactionSession = null) {
  assertObjectId(bookingId, "booking");
  const bookingQuery = Booking.findById(bookingId);
  const booking = await (transactionSession ? bookingQuery.session(transactionSession) : bookingQuery);
  if (!booking) throw new HttpError(404, "Booking not found");
  if (booking.status === "disputed") return booking;
  if (!canTransition(booking.status, "disputed")) {
    throw new HttpError(409, `Booking in ${booking.status} status cannot be disputed`);
  }
  return transitionBooking(booking, "disputed", actor, reason, {}, transactionSession);
}

export async function getBookingPolicy() {
  return getPolicy();
}

export async function updateBookingPolicy(actor, input) {
  return withOptionalTransaction(async (session) => {
    const current = await BookingPolicy.findByIdAndUpdate(
      "default",
      {
        $set: { ...input, updatedBy: actor._id },
        $inc: { version: 1 },
        $setOnInsert: { _id: "default" },
      },
      { new: true, upsert: true, runValidators: true, ...(session ? { session } : {}) },
    );
    const audit = {
      actor: actor._id,
      action: "booking.policy_updated",
      metadata: {
        policyVersion: current.version,
        paymentRequirement: current.paymentRequirement,
        bookingWindowDays: current.bookingWindowDays,
        cancellationRules: current.cancellationRules,
      },
    };
    if (session) await AdminAuditLog.create([audit], { session });
    else await AdminAuditLog.create(audit);
    return current;
  });
}

export async function assignBookingProvider(actor, bookingId, providerId) {
  assertObjectId(bookingId, "booking");
  assertObjectId(providerId, "provider");
  const booking = await Booking.findById(bookingId);
  if (!booking) throw new HttpError(404, "Booking not found");
  const provider = await User.findOne({ _id: providerId, role: "provider", status: "active" });
  if (!provider) throw new HttpError(404, "Active provider not found");
  const isReassignment = booking.status === "provider_assigned";
  if (isReassignment && !booking.provider) {
    throw new HttpError(409, "Assigned booking is missing its current provider");
  }
  if (!isReassignment && !canTransition(booking.status, "provider_assigned")) {
    throw new HttpError(409, `Booking cannot transition from ${booking.status} to provider_assigned`);
  }
  if (booking.provider?.toString() === providerId.toString()) {
    throw new HttpError(409, "This provider is already assigned to the booking");
  }
  const estimate = await BookingEstimate.findById(booking.bookingEstimate).lean();
  const service = await Service.findById(booking.service).populate("category", "name slug");
  const policy = await getPolicy();
  const dayOfWeek = localDateParts(booking.startAt, timezone).dayOfWeek;
  const bookingDate = localDateParts(booking.startAt, timezone).date;
  const [eligibleProvider] = (await eligibleProviders(service, estimate.postcode, dayOfWeek, bookingDate))
    .filter((candidate) => candidate.providerId.toString() === providerId.toString());
  if (!eligibleProvider) throw new HttpError(409, "Provider is not eligible for this booking");
  if (
    !slotFitsWindow(
      booking.startAt,
      booking.endAt,
      policy.bufferMinutes,
      bookingDate,
      eligibleProvider.windows,
    )
  ) {
    throw new HttpError(409, "Provider is not available for this booking time");
  }
  if (
    !(await acquireSlot(
      providerId,
      booking._id,
      booking.startAt,
      new Date(booking.endAt.getTime() + policy.bufferMinutes * 60_000),
      booking.paymentExpiresAt,
    ))
  ) {
    throw new HttpError(409, "Provider has a scheduling conflict");
  }
  const previousProvider = booking.provider;
  try {
    let assigned;
    if (isReassignment) {
      assigned = await withOptionalTransaction(async (session) => {
        const updated = await Booking.findOneAndUpdate(
          { _id: booking._id, status: "provider_assigned", provider: previousProvider },
          { $set: { provider: providerId } },
          { new: true, runValidators: true, ...(session ? { session } : {}) },
        );
        if (!updated) throw new HttpError(409, "Booking assignment changed while this action was being processed");
        const audit = {
          actor: actor._id,
          action: "booking.provider_reassigned",
          metadata: {
            bookingId: booking._id.toString(),
            previousProviderId: previousProvider.toString(),
            providerId: providerId.toString(),
          },
        };
        if (session) await AdminAuditLog.create([audit], { session });
        else await AdminAuditLog.create(audit);
        return updated;
      });
    } else {
      assigned = await transitionBooking(
        booking,
        "provider_assigned",
        actor,
        "Provider assigned",
        { provider: providerId },
      );
    }
    if (previousProvider) {
      await BookingSchedule.deleteMany({ booking: booking._id, provider: previousProvider });
    }
    return assigned;
  } catch (error) {
    await BookingSchedule.deleteOne({ booking: booking._id, provider: providerId });
    throw error;
  }
}

export async function getProviderAvailability(providerId) {
  return (
    (await ProviderAvailability.findOne({ provider: providerId }).lean()) ?? {
      provider: providerId,
      timezone,
      isOnline: true,
      weeklyWindows: [],
      dateOverrides: [],
    }
  );
}

export async function updateProviderAvailability(providerId, input) {
  return ProviderAvailability.findOneAndUpdate(
    { provider: providerId },
    {
      $set: {
        timezone,
        weeklyWindows: input.weeklyWindows,
        dateOverrides: input.dateOverrides ?? [],
        ...(input.isOnline === undefined ? {} : { isOnline: input.isOnline }),
      },
    },
    { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true },
  );
}

export async function getBookingMatchingCandidates(bookingId, excludedProviderIds = []) {
  assertObjectId(bookingId, "booking");
  const booking = await Booking.findById(bookingId);
  if (!booking || booking.status !== "searching_provider") return [];
  const estimate = await BookingEstimate.findById(booking.bookingEstimate).lean();
  const service = await Service.findById(booking.service).populate("category", "name slug");
  const date = localDateParts(booking.startAt, timezone).date;
  const dayOfWeek = localDateParts(booking.startAt, timezone).dayOfWeek;
  const policy = await getPolicy();
  const excluded = new Set(excludedProviderIds.map((id) => id.toString()));
  const providers = (await eligibleProviders(service, estimate.postcode, dayOfWeek, date))
    .filter((provider) => !excluded.has(provider.providerId.toString()));
  const available = await availableProvidersAt(
    providers,
    booking.startAt,
    booking.durationMinutes,
    policy,
    date,
  );
  const ranked = await rankBookingProviders(available, estimate.postcode, booking.startAt);
  return ranked.map((provider) => ({
    providerId: provider.providerId,
    profile: provider.profile,
    score: provider.score,
    serviceName: service.name,
    distanceMiles: provider.distanceMiles,
  }));
}

export async function claimProviderForOffer(bookingId, providerId, score = 0) {
  assertObjectId(bookingId, "booking");
  assertObjectId(providerId, "provider");
  const booking = await Booking.findOneAndUpdate(
    { _id: bookingId, status: "searching_provider", provider: null },
    { $set: { provider: providerId, matchingScore: score }, $inc: { matchingAttempt: 1 } },
    { new: true },
  );
  if (!booking) return false;
  const policy = await getPolicy();
  const acquired = await acquireSlot(
    providerId,
    booking._id,
    booking.startAt,
    new Date(booking.endAt.getTime() + policy.bufferMinutes * 60_000),
    booking.paymentExpiresAt,
  );
  if (!acquired) {
    await Booking.updateOne(
      { _id: booking._id, provider: providerId, status: "searching_provider" },
      { $unset: { provider: "" } },
    );
  }
  return acquired;
}

export async function releaseBookingProviderSlot(bookingId, providerId) {
  await BookingSchedule.deleteMany({ booking: bookingId, provider: providerId });
}

export async function transitionMatchedBooking(bookingId, providerId, status, reason) {
  const booking = await Booking.findOne({ _id: bookingId, provider: providerId });
  if (!booking || booking.status !== "searching_provider") {
    throw new HttpError(409, "This job offer is no longer available");
  }
  const provider = await User.findOne({ _id: providerId, role: "provider", status: "active" });
  if (!provider) throw new HttpError(403, "Provider is not approved to accept jobs");
  return transitionBooking(booking, status, provider, reason);
}

export async function startJobMatching(bookingId, actor) {
  let booking = await Booking.findById(bookingId);
  if (!booking) throw new HttpError(404, "Booking not found");
  if (booking.status === "confirmed") {
    booking = await transitionBooking(booking, "searching_provider", actor, "Job matching started");
  }
  if (booking.status !== "searching_provider") return booking;
  if (await JobOffer.exists({ booking: booking._id, status: "pending" })) return booking;
  if (booking.provider) {
    await releaseBookingProviderSlot(booking._id, booking.provider);
    await Booking.updateOne(
      { _id: booking._id, status: "searching_provider", provider: booking.provider },
      { $unset: { provider: "" } },
    );
  }
  const { matchNextJobOffer } = await import("../matching/matching.service.js");
  await matchNextJobOffer(booking._id);
  return Booking.findById(booking._id);
}

export function newIdempotencyKey() {
  return randomUUID();
}

export function isAllowedBookingTransition(fromStatus, toStatus) {
  return canTransition(fromStatus, toStatus);
}

export function getBookingStateMachine() {
  return structuredClone(allowedTransitions);
}
