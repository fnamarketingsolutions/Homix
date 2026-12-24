import { Booking } from "../bookings/models/booking.model.js";
import { BookingEstimate } from "../bookings/models/booking-estimate.model.js";
import { JobOffer } from "./job-offer.model.js";
import { ProviderProfile } from "../models/provider-profile.model.js";
import { User } from "../models/user.model.js";
import { createNotification } from "../notifications/notification.service.js";
import { HttpError } from "../utils/http-error.js";
import { config } from "../config/env.js";
import { scheduleJobOfferExpiry } from "./job-offer-queue.js";

function safeOffer(offer) {
  return {
    id: offer._id.toString(),
    bookingId: offer.booking._id.toString(),
    serviceName: offer.booking.service?.name ?? offer.booking.estimate?.serviceName,
    startAt: offer.booking.startAt,
    durationMinutes: offer.booking.durationMinutes,
    postcodeArea: offer.booking.estimate?.postcode?.split(" ")[0] ?? null,
    amountPence: offer.booking.totalPence,
    currency: offer.booking.currency,
    status: offer.status,
    expiresAt: offer.expiresAt,
    rank: offer.rank,
  };
}

async function notifyProvider(providerId, offer) {
  await createNotification({
    user: providerId,
    type: "job.offer",
    title: "New job request",
    message: `${offer.booking.service?.name ?? "A service"} is available at ${offer.booking.startAt.toISOString()}. Respond before the offer expires.`,
    resourceType: "job_offer",
    resourceId: offer._id,
  });
}

async function issueNextOffer(bookingId) {
  const { getBookingMatchingCandidates, claimProviderForOffer } = await import(
    "../bookings/booking.service.js"
  );
  const booking = await Booking.findById(bookingId);
  if (!booking || booking.status !== "searching_provider") return null;
  const priorOffers = await JobOffer.find({ booking: booking._id }).select("provider").lean();
  const excluded = priorOffers.map((offer) => offer.provider);
  const candidates = await getBookingMatchingCandidates(booking._id, excluded);

  for (const candidate of candidates) {
    if (!(await claimProviderForOffer(booking._id, candidate.providerId, candidate.score))) continue;
    const expiresAt = new Date(Date.now() + config.MATCHING_OFFER_TTL_SECONDS * 1000);
    let offer;
    try {
      offer = await JobOffer.create({
        booking: booking._id,
        provider: candidate.providerId,
        rank: priorOffers.length + 1,
        score: candidate.score,
        expiresAt,
      });
      await notifyProvider(candidate.providerId, {
        ...offer.toObject(),
        booking: { startAt: booking.startAt, service: { name: candidate.serviceName } },
      });
      await scheduleJobOfferExpiry(offer);
      return offer;
    } catch (error) {
      await Booking.updateOne(
        { _id: booking._id, provider: candidate.providerId, status: "searching_provider" },
        { $unset: { provider: "" } },
      );
      if (error?.code === 11000) continue;
      throw error;
    }
  }
  await createNotification({
    user: booking.customer,
    type: "booking.matching_unavailable",
    title: "We're finding a provider",
    message: "No eligible provider is available yet. We'll continue matching this booking.",
    resourceType: "booking",
    resourceId: booking._id,
  });
  return null;
}

export async function createInitialJobOffer(bookingId, providerId, score = 0) {
  const booking = await Booking.findById(bookingId);
  if (!booking || booking.status !== "searching_provider" || !booking.provider?.equals(providerId)) {
    throw new HttpError(409, "Booking is not ready for provider matching");
  }
  const expiresAt = new Date(Date.now() + config.MATCHING_OFFER_TTL_SECONDS * 1000);
  const offer = await JobOffer.create({
    booking: booking._id,
    provider: providerId,
    rank: 1,
    score,
    expiresAt,
  });
  await notifyProvider(providerId, {
    ...offer.toObject(),
    booking: { startAt: booking.startAt, service: { name: (await BookingEstimate.findById(booking.bookingEstimate).lean())?.serviceName } },
  });
  await scheduleJobOfferExpiry(offer);
  return offer;
}

export async function matchNextJobOffer(bookingId) {
  return issueNextOffer(bookingId);
}

export async function listProviderJobOffers(providerId) {
  await expireProviderOffers(providerId);
  const offers = await JobOffer.find({
    provider: providerId,
    status: "pending",
    expiresAt: { $gt: new Date() },
  })
    .populate({ path: "booking", populate: [{ path: "service", select: "name" }, { path: "customer", select: "displayName" }] })
    .sort({ offeredAt: 1 })
    .lean();
  const estimates = await BookingEstimate.find({
    _id: { $in: offers.map((offer) => offer.booking?.bookingEstimate).filter(Boolean) },
  }).select("serviceName postcode").lean();
  const estimateByBooking = new Map(estimates.map((estimate) => [estimate._id.toString(), estimate]));
  return offers.map((offer) => safeOffer({
    ...offer,
    booking: {
      ...offer.booking,
      estimate: estimateByBooking.get(offer.booking.bookingEstimate?.toString()),
    },
  }));
}

export async function listOffersForCustomer(customerId, bookingId) {
  const booking = await Booking.findOne({ _id: bookingId, customer: customerId });
  if (!booking) throw new HttpError(404, "Booking not found");
  return JobOffer.find({ booking: booking._id })
    .select("rank status offeredAt expiresAt respondedAt")
    .sort({ rank: 1 })
    .lean();
}

export async function acceptJobOffer(providerId, offerId) {
  const offer = await JobOffer.findOneAndUpdate(
    { _id: offerId, provider: providerId, status: "pending", expiresAt: { $gt: new Date() } },
    { $set: { status: "accepted", respondedAt: new Date() } },
    { new: true },
  );
  if (!offer) throw new HttpError(409, "This job offer has expired or is no longer available");
  const { transitionMatchedBooking } = await import("../bookings/booking.service.js");
  let booking;
  try {
    booking = await transitionMatchedBooking(
      offer.booking,
      providerId,
      "provider_assigned",
      "Provider accepted the job offer",
    );
  } catch (error) {
    await JobOffer.updateOne(
      { _id: offer._id, status: "accepted" },
      { $set: { status: "cancelled" } },
    );
    throw error;
  }
  await ProviderProfile.updateOne({ user: providerId }, { $inc: { acceptedOffers: 1 } });
  await JobOffer.updateMany(
    { booking: offer.booking, status: "pending" },
    { $set: { status: "cancelled", respondedAt: new Date() } },
  );
  await createNotification({
    user: booking.customer,
    type: "booking.provider_assigned",
    title: "Your provider is confirmed",
    message: "Your Homix provider accepted the booking and will be in touch if needed.",
    resourceType: "booking",
    resourceId: booking._id,
  });
  return booking;
}

export async function declineJobOffer(providerId, offerId, reason = "") {
  const offer = await JobOffer.findOneAndUpdate(
    { _id: offerId, provider: providerId, status: "pending", expiresAt: { $gt: new Date() } },
    { $set: { status: "declined", respondedAt: new Date(), declineReason: reason } },
    { new: true },
  );
  if (!offer) throw new HttpError(409, "This job offer has expired or is no longer available");
  await ProviderProfile.updateOne({ user: providerId }, { $inc: { declinedOffers: 1 } });
  await Booking.updateOne(
    { _id: offer.booking, status: "searching_provider", provider: providerId },
    { $unset: { provider: "" } },
  );
  const { releaseBookingProviderSlot } = await import("../bookings/booking.service.js");
  await releaseBookingProviderSlot(offer.booking, providerId);
  const nextOffer = await issueNextOffer(offer.booking);
  return { offer, nextOffer };
}

export async function expireJobOffer(offerId) {
  const offer = await JobOffer.findOneAndUpdate(
    { _id: offerId, status: "pending", expiresAt: { $lte: new Date() } },
    { $set: { status: "expired", respondedAt: new Date() } },
    { new: true },
  );
  if (!offer) return false;
  await ProviderProfile.updateOne({ user: offer.provider }, { $inc: { declinedOffers: 1 } });
  await Booking.updateOne(
    { _id: offer.booking, status: "searching_provider", provider: offer.provider },
    { $unset: { provider: "" } },
  );
  const { releaseBookingProviderSlot } = await import("../bookings/booking.service.js");
  await releaseBookingProviderSlot(offer.booking, offer.provider);
  await issueNextOffer(offer.booking);
  return true;
}

async function expireProviderOffers(providerId) {
  const expired = await JobOffer.find({
    provider: providerId,
    status: "pending",
    expiresAt: { $lte: new Date() },
  }).select("_id").lean();
  for (const offer of expired) await expireJobOffer(offer._id);
}
