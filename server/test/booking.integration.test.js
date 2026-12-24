import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import bcrypt from "bcryptjs";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import request from "supertest";
import { createApp } from "../src/app.js";
import { PricingEstimate } from "../src/catalog/models/pricing-estimate.model.js";
import { PricingRule } from "../src/catalog/models/pricing-rule.model.js";
import { ServiceArea } from "../src/catalog/models/service-area.model.js";
import { ServiceCategory } from "../src/catalog/models/service-category.model.js";
import { Service } from "../src/catalog/models/service.model.js";
import { Booking } from "../src/bookings/models/booking.model.js";
import { BookingPolicy } from "../src/bookings/models/booking-policy.model.js";
import { BookingSchedule } from "../src/bookings/models/booking-schedule.model.js";
import { BookingStatusHistory } from "../src/bookings/models/booking-status-history.model.js";
import { ProviderAvailability } from "../src/bookings/models/provider-availability.model.js";
import { BookingCancellation } from "../src/bookings/models/booking-cancellation.model.js";
import { BookingSupportRequest } from "../src/bookings/models/booking-support-request.model.js";
import { JobOffer } from "../src/matching/job-offer.model.js";
import { AdminAuditLog } from "../src/models/admin-audit-log.model.js";
import { ProviderProfile } from "../src/models/provider-profile.model.js";
import { ProviderDocument } from "../src/providers/provider-document.model.js";
import { User } from "../src/models/user.model.js";
import { localDateParts, localDateTimeToInstants } from "../src/bookings/zoned-time.js";

const app = createApp();
let mongo;
let customer;
let provider;
let estimate;
let date;
let startAt;

async function login(email, password, admin = false) {
  const agent = request.agent(app);
  const csrf = await agent.get("/api/v1/auth/csrf");
  assert.equal(csrf.status, 200);
  const response = await agent
    .post(`/api/v1/auth/${admin ? "admin/login" : "login"}`)
    .set("x-csrf-token", csrf.body.data.csrfToken)
    .send({ email, password });
  assert.equal(response.status, 200);
  return { agent, csrf: csrf.body.data.csrfToken };
}

function londonDateAfter(days) {
  return localDateParts(new Date(Date.now() + days * 86_400_000), "Europe/London");
}

async function createEstimate(userId, serviceId) {
  return PricingEstimate.create({
    service: serviceId,
    customer: userId,
    pricingRuleVersion: 1,
    currency: "GBP",
    pricingModel: "fixed",
    breakdown: {
      pricingModel: "fixed",
      subtotal: 5000,
      discount: 0,
      fees: [],
      tax: 0,
      total: 5000,
      commission: 500,
      providerPayout: 4500,
      pricingRuleVersion: 1,
      breakdown: {
        items: [{ type: "base", amount: 5000 }],
        fees: [],
        tax: 0,
        total: 5000,
      },
    },
    answers: {},
    postcode: "M1 1AA",
    requiresQuote: false,
    expiresAt: new Date(Date.now() + 30 * 60_000),
  });
}

before(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  await Promise.all(Object.values(mongoose.models).map((model) => model.init()));

  customer = await User.create({
    email: "booking-customer@example.test",
    displayName: "Booking Customer",
    passwordHash: await bcrypt.hash("CustomerPassword123", 4),
    role: "customer",
    status: "active",
    emailVerifiedAt: new Date(),
  });
  provider = await User.create({
    email: "booking-provider@example.test",
    displayName: "Booking Provider",
    passwordHash: await bcrypt.hash("ProviderPassword123", 4),
    role: "provider",
    status: "active",
    emailVerifiedAt: new Date(),
  });

  const category = await ServiceCategory.create({
    name: "Cleaning",
    slug: "cleaning",
    isActive: true,
  });
  const service = await Service.create({
    category: category._id,
    name: "Regular Cleaning",
    slug: "regular-cleaning",
    estimatedDurationMinutes: 60,
    isActive: true,
  });
  await Promise.all([
    PricingRule.create({
      service: service._id,
      version: 1,
      pricingModel: "fixed",
      baseAmount: 5000,
      commissionBps: 1000,
      isActive: true,
    }),
    ServiceArea.create({ service: service._id, postcode: "M1", isActive: true }),
    ProviderProfile.create({
      user: provider._id,
      services: ["Cleaning"],
      servicePostcodes: ["M1"],
      homePostcode: "M1 1AA",
      experienceYears: 4,
      identityVerificationStatus: "approved",
      rightToWorkStatus: "not_required",
    }),
    ProviderDocument.create({
      provider: provider._id,
      kind: "identity",
      reviewStatus: "approved",
      storageKey: "test/private/identity.pdf",
      originalName: "identity.pdf",
      contentType: "application/pdf",
      size: 100,
    }),
    BookingPolicy.create({
      _id: "default",
      minimumNoticeHours: 0,
      bufferMinutes: 30,
      paymentRequirement: "before_confirmation",
      paymentHoldMinutes: 30,
    }),
  ]);
  const nextDay = londonDateAfter(10);
  date = nextDay.date;
  const dayOfWeek = nextDay.dayOfWeek;
  await ProviderAvailability.create({
    provider: provider._id,
    weeklyWindows: [{ dayOfWeek, startTime: "09:00", endTime: "17:00" }],
  });
  [startAt] = localDateTimeToInstants(date, "09:00");
  assert.ok(startAt);
  estimate = await createEstimate(customer._id, service._id);
});

after(async () => {
  await mongoose.disconnect();
  await mongo?.stop();
});

test("customer can book an available provider slot once and cannot view another customer's booking", async () => {
  const { agent, csrf } = await login(customer.email, "CustomerPassword123");
  const { agent: providerAgent, csrf: providerCsrf } = await login(
    provider.email,
    "ProviderPassword123",
  );
  const providerAvailability = await providerAgent.get("/api/v1/providers/me/availability");
  assert.equal(providerAvailability.status, 200);
  assert.equal(providerAvailability.body.data.availability.weeklyWindows.length, 1);
  const validAvailability = await providerAgent
    .put("/api/v1/providers/me/availability")
    .set("x-csrf-token", providerCsrf)
    .send({ weeklyWindows: providerAvailability.body.data.availability.weeklyWindows });
  assert.equal(validAvailability.status, 200);
  const overlappingAvailability = await providerAgent
    .put("/api/v1/providers/me/availability")
    .set("x-csrf-token", providerCsrf)
    .send({
      weeklyWindows: [
        { dayOfWeek: localDateParts(startAt, "Europe/London").dayOfWeek, startTime: "09:00", endTime: "12:00" },
        { dayOfWeek: localDateParts(startAt, "Europe/London").dayOfWeek, startTime: "11:00", endTime: "13:00" },
      ],
    });
  assert.equal(overlappingAvailability.status, 400);
  const availability = await agent.get("/api/v1/bookings/availability").query({
    estimateId: estimate._id.toString(),
    date,
  });
  assert.equal(availability.status, 200);
  assert.ok(availability.body.data.items.some((slot) => slot.startAt === startAt.toISOString()));
  const dateOverrideAvailability = await providerAgent
    .put("/api/v1/providers/me/availability")
    .set("x-csrf-token", providerCsrf)
    .send({
      weeklyWindows: [],
      dateOverrides: [{
        date,
        unavailable: false,
        windows: [{ startTime: "09:00", endTime: "17:00" }],
      }],
    });
  assert.equal(dateOverrideAvailability.status, 200);
  const overrideSlots = await agent.get("/api/v1/bookings/availability").query({
    estimateId: estimate._id.toString(),
    date,
  });
  assert.ok(overrideSlots.body.data.items.some((slot) => slot.startAt === startAt.toISOString()));
  await providerAgent
    .put("/api/v1/providers/me/availability")
    .set("x-csrf-token", providerCsrf)
    .send({
      weeklyWindows: [],
      dateOverrides: [{
        date,
        unavailable: false,
        windows: [{
          startTime: "09:00",
          endTime: "17:00",
          breaks: [{ startTime: "09:00", endTime: "10:00" }],
        }],
      }],
    });
  const breakSlots = await agent.get("/api/v1/bookings/availability").query({
    estimateId: estimate._id.toString(),
    date,
  });
  assert.ok(!breakSlots.body.data.items.some((slot) => slot.startAt === startAt.toISOString()));
  await providerAgent
    .put("/api/v1/providers/me/availability")
    .set("x-csrf-token", providerCsrf)
    .send({
      weeklyWindows: [],
      dateOverrides: [{
        date,
        unavailable: false,
        windows: [{ startTime: "09:00", endTime: "17:00" }],
      }],
    });

  const bookingPayload = {
    estimateId: estimate._id.toString(),
    startAt: startAt.toISOString(),
    address: {
      label: "Home",
      addressLine1: "1 Market Street",
      town: "Manchester",
      postcode: "M1 1AA",
    },
  };
  const create = () => agent
    .post("/api/v1/bookings")
    .set("x-csrf-token", csrf)
    .set("Idempotency-Key", "booking-flow-request-001")
    .send(bookingPayload);
  const first = await create();
  assert.equal(first.status, 201);
  assert.equal(first.body.data.booking.status, "pending_payment");
  assert.equal(first.body.data.booking.paymentStatus, "awaiting_payment");
  assert.equal(first.body.data.booking.totalPence, 5000);
  assert.equal(first.body.data.estimate.pricingRuleVersion, 1);
  const duplicate = await create();
  assert.equal(duplicate.status, 201);
  assert.equal(duplicate.body.data.booking._id, first.body.data.booking._id);
  assert.equal(await Booking.countDocuments({ customer: customer._id }), 1);
  assert.ok(await BookingSchedule.countDocuments({ booking: first.body.data.booking._id }));
  assert.equal(
    await BookingStatusHistory.countDocuments({ booking: first.body.data.booking._id }),
    2,
  );

  const secondEstimate = await createEstimate(customer._id, estimate.service);
  const conflict = await agent
    .post("/api/v1/bookings")
    .set("x-csrf-token", csrf)
    .set("Idempotency-Key", "booking-flow-request-002")
    .send({ ...bookingPayload, estimateId: secondEstimate._id.toString() });
  assert.equal(conflict.status, 409);

  const otherCustomer = await User.create({
    email: "different-customer@example.test",
    displayName: "Different Customer",
    passwordHash: await bcrypt.hash("OtherPassword123", 4),
    role: "customer",
    status: "active",
    emailVerifiedAt: new Date(),
  });
  const otherAgent = await login(otherCustomer.email, "OtherPassword123");
  const privateBooking = await otherAgent.agent.get(
    `/api/v1/bookings/${first.body.data.booking._id}`,
  );
  assert.equal(privateBooking.status, 404);

  const support = await agent
    .post(`/api/v1/bookings/${first.body.data.booking._id}/support`)
    .set("x-csrf-token", csrf)
    .send({ subject: "Arrival details", message: "Please confirm the service arrival instructions." });
  assert.equal(support.status, 201);
  assert.equal(await BookingSupportRequest.countDocuments({ booking: first.body.data.booking._id }), 1);

  const missingRescheduleDate = await agent.get(
    `/api/v1/bookings/${first.body.data.booking._id}/availability`,
  );
  assert.equal(missingRescheduleDate.status, 400);
  const rescheduleSlots = await agent
    .get(`/api/v1/bookings/${first.body.data.booking._id}/availability`)
    .query({ date });
  assert.equal(rescheduleSlots.status, 200);
  const newTime = rescheduleSlots.body.data.items.find((slot) => slot.startAt !== startAt.toISOString());
  assert.ok(newTime);
  const reschedule = await agent
    .post(`/api/v1/bookings/${first.body.data.booking._id}/reschedule`)
    .set("x-csrf-token", csrf)
    .send({ reason: "I need a later appointment time.", startAt: newTime.startAt });
  assert.equal(reschedule.status, 201);
  assert.equal(reschedule.body.data.reschedule.refundEligibility, "not_applicable");

  const adminUser = await User.create({
    email: "booking-admin@example.test",
    displayName: "Booking Admin",
    passwordHash: await bcrypt.hash("AdminPassword123", 4),
    role: "super_admin",
    status: "active",
    emailVerifiedAt: new Date(),
  });
  const { agent: adminAgent, csrf: adminCsrf } = await login(adminUser.email, "AdminPassword123", true);
  const pendingRequests = await adminAgent.get("/api/v1/admin/bookings/requests");
  assert.equal(pendingRequests.status, 200);
  const rescheduleRequest = pendingRequests.body.data.cancellations.find(
    (item) => item._id === reschedule.body.data.reschedule._id,
  );
  assert.ok(rescheduleRequest);
  const approveReschedule = await adminAgent
    .patch(`/api/v1/admin/bookings/requests/${rescheduleRequest._id}`)
    .set("x-csrf-token", adminCsrf)
    .send({ decision: "approved", note: "Approved." });
  assert.equal(approveReschedule.status, 200, JSON.stringify(approveReschedule.body));
  const movedBooking = await Booking.findById(first.body.data.booking._id);
  assert.equal(movedBooking.startAt.toISOString(), newTime.startAt);

  const cancellation = await agent
    .post(`/api/v1/bookings/${movedBooking._id}/cancellation`)
    .set("x-csrf-token", csrf)
    .send({ reason: "I can no longer attend this appointment." });
  assert.equal(cancellation.status, 201);
  assert.equal(cancellation.body.data.cancellation.refundEligibility, "manual_review");
  const approveCancellation = await adminAgent
    .patch(`/api/v1/admin/bookings/requests/${cancellation.body.data.cancellation._id}`)
    .set("x-csrf-token", adminCsrf)
    .send({ decision: "approved", note: "Reviewed." });
  assert.equal(approveCancellation.status, 200);
  assert.equal((await Booking.findById(movedBooking._id)).status, "cancelled");
  assert.equal(await BookingCancellation.countDocuments({ booking: movedBooking._id, status: "approved" }), 2);

  const currentPolicy = await BookingPolicy.findById("default").lean();
  const updatePolicy = await adminAgent
    .put("/api/v1/admin/bookings/policy")
    .set("x-csrf-token", adminCsrf)
    .send({
      slotIntervalMinutes: currentPolicy.slotIntervalMinutes,
      bufferMinutes: currentPolicy.bufferMinutes,
      minimumNoticeHours: currentPolicy.minimumNoticeHours,
      bookingWindowDays: currentPolicy.bookingWindowDays,
      paymentRequirement: "none",
      paymentHoldMinutes: currentPolicy.paymentHoldMinutes,
      cancellationRules: currentPolicy.cancellationRules,
    });
  assert.equal(updatePolicy.status, 200);
  assert.equal(await AdminAuditLog.countDocuments({ action: "booking.policy_updated" }), 1);

  const noPaymentEstimate = await createEstimate(customer._id, estimate.service);
  const noPaymentBooking = await agent
    .post("/api/v1/bookings")
    .set("x-csrf-token", csrf)
    .set("Idempotency-Key", "booking-flow-no-payment")
    .send({
      ...bookingPayload,
      estimateId: noPaymentEstimate._id.toString(),
      startAt: startAt.toISOString(),
    });
  assert.equal(noPaymentBooking.status, 201);
  assert.equal(noPaymentBooking.body.data.booking.status, "searching_provider");
  assert.equal(noPaymentBooking.body.data.booking.paymentStatus, "not_required");
  assert.equal(await JobOffer.countDocuments({ booking: noPaymentBooking.body.data.booking._id, status: "pending" }), 1);
  const offers = await providerAgent.get("/api/v1/providers/me/job-offers");
  assert.equal(offers.status, 200);
  const offerId = offers.body.data.offers[0].id;
  const accepted = await providerAgent
    .post(`/api/v1/providers/me/job-offers/${offerId}/accept`)
    .set("x-csrf-token", providerCsrf);
  assert.equal(accepted.status, 200);
  assert.equal(accepted.body.data.booking.status, "provider_assigned");
  const duplicateAccept = await providerAgent
    .post(`/api/v1/providers/me/job-offers/${offerId}/accept`)
    .set("x-csrf-token", providerCsrf);
  assert.equal(duplicateAccept.status, 409);

  const matchedBookingId = noPaymentBooking.body.data.booking._id;
  for (const status of ["provider_on_the_way", "arrived", "in_progress"]) {
    const updateStatus = await providerAgent
      .patch(`/api/v1/providers/me/bookings/${matchedBookingId}/status`)
      .set("x-csrf-token", providerCsrf)
      .send({ status });
    assert.equal(updateStatus.status, 200);
  }
  const extension = await providerAgent
    .post(`/api/v1/providers/me/bookings/${matchedBookingId}/extensions`)
    .set("x-csrf-token", providerCsrf)
    .send({ requestedMinutes: 30, amountPence: 1250, reason: "Additional approved cleaning work." });
  assert.equal(extension.status, 201);
  assert.equal((await Booking.findById(matchedBookingId)).totalPence, 5000);
  const extensionDecision = await agent
    .patch(`/api/v1/bookings/${matchedBookingId}/extensions/${extension.body.data.extension._id}`)
    .set("x-csrf-token", csrf)
    .send({ decision: "approved" });
  assert.equal(extensionDecision.status, 200);
  const extendedBooking = await Booking.findById(matchedBookingId);
  assert.equal(extendedBooking.totalPence, 6250);
  assert.equal(extendedBooking.durationMinutes, 90);

  const completionSubmission = await providerAgent
    .patch(`/api/v1/providers/me/bookings/${matchedBookingId}/status`)
    .set("x-csrf-token", providerCsrf)
    .send({ status: "awaiting_customer_approval", notes: "Work complete." });
  assert.equal(completionSubmission.status, 200);
  const completionApproval = await agent
    .post(`/api/v1/bookings/${matchedBookingId}/completion`)
    .set("x-csrf-token", csrf)
    .send({ decision: "approve" });
  assert.equal(completionApproval.status, 200);
  assert.equal(completionApproval.body.data.booking.status, "completed");
  const earnings = await providerAgent.get("/api/v1/providers/me/earnings");
  assert.equal(earnings.status, 200);
  assert.equal(earnings.body.data.grossPence, 6250);
  assert.equal(earnings.body.data.estimatedEarningsPence, 5625);
  assert.equal(earnings.body.data.paidPence, 0);
});
