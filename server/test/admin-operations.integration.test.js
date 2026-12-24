import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import bcrypt from "bcryptjs";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import request from "supertest";
import { createApp } from "../src/app.js";
import { Booking } from "../src/bookings/models/booking.model.js";
import { ProviderAvailability } from "../src/bookings/models/provider-availability.model.js";
import { BookingEstimate } from "../src/bookings/models/booking-estimate.model.js";
import { BookingDispute } from "../src/disputes/booking-dispute.model.js";
import { ContentItem } from "../src/cms/content-item.model.js";
import { AdminAuditLog } from "../src/models/admin-audit-log.model.js";
import { ProviderProfile } from "../src/models/provider-profile.model.js";
import { ServiceCategory } from "../src/catalog/models/service-category.model.js";
import { Service } from "../src/catalog/models/service.model.js";
import { ProviderDocument } from "../src/providers/provider-document.model.js";
import { User } from "../src/models/user.model.js";
import { getAdminAnalytics } from "../src/admin/admin.analytics.js";
import { localDateParts, localDateTimeToInstants } from "../src/bookings/zoned-time.js";

const app = createApp();
let mongo;

async function createUser({ email, role, adminRole }) {
  return User.create({
    email,
    displayName: role === "customer" ? "Case Customer" : `${role} user`,
    passwordHash: await bcrypt.hash("AdminOperations123", 4),
    role,
    ...(adminRole ? { adminRole } : {}),
    status: "active",
    emailVerifiedAt: new Date(),
  });
}

async function login(role, email) {
  const agent = request.agent(app);
  const csrfResponse = await agent.get("/api/v1/auth/csrf");
  assert.equal(csrfResponse.status, 200);
  const response = await agent.post(`/api/v1/auth/${role === "admin" ? "admin/login" : "login"}`)
    .set("x-csrf-token", csrfResponse.body.data.csrfToken)
    .send({ email, password: "AdminOperations123" });
  assert.equal(response.status, 200);
  return { agent, csrf: csrfResponse.body.data.csrfToken };
}

function csrf(builder, token) {
  return builder.set("x-csrf-token", token);
}

before(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  await Promise.all(Object.values(mongoose.models).map((model) => model.init()));
});

beforeEach(async () => {
  await Promise.all(Object.values(mongoose.models).map((model) => model.deleteMany({})));
});

after(async () => {
  await mongoose.disconnect();
  await mongo?.stop();
});

test("CMS drafts stay private, publishing is permissioned, and mutations are audited", async () => {
  const operations = await createUser({ email: "ops@example.test", role: "admin", adminRole: "operations" });
  const support = await createUser({ email: "support@example.test", role: "admin", adminRole: "support" });
  const opsSession = await login("admin", operations.email);
  const supportSession = await login("admin", support.email);

  const forbidden = await csrf(supportSession.agent.post("/api/v1/admin/cms"), supportSession.csrf).send({
    kind: "faq",
    slug: "contact",
    title: "Contact us",
  });
  assert.equal(forbidden.status, 403);

  const draft = await csrf(opsSession.agent.post("/api/v1/admin/cms"), opsSession.csrf).send({
    kind: "faq",
    slug: "contact",
    title: "Contact us",
    body: "Contact our support team.",
    isPublished: false,
  });
  assert.equal(draft.status, 201);
  assert.equal((await request(app).get("/api/v1/content?kind=faq")).body.data.content.length, 0);

  const published = await csrf(opsSession.agent.patch(`/api/v1/admin/cms/${draft.body.data.item._id}`), opsSession.csrf)
    .send({ isPublished: true });
  assert.equal(published.status, 200);
  const publicContent = await request(app).get("/api/v1/content/faq/contact");
  assert.equal(publicContent.status, 200);
  assert.equal(publicContent.body.data.content.body, "Contact our support team.");
  assert.equal(await AdminAuditLog.countDocuments({ action: { $in: ["cms.content_created", "cms.content_updated"] } }), 2);
});

test("support messages are requester-scoped and internal admin notes stay private", async () => {
  await createUser({ email: "support-admin@example.test", role: "admin", adminRole: "support" });
  const customer = await createUser({ email: "support-customer@example.test", role: "customer" });
  const customerSession = await login("customer", customer.email);
  const adminSession = await login("admin", "support-admin@example.test");

  const created = await csrf(customerSession.agent.post("/api/v1/support/tickets"), customerSession.csrf).send({
    subject: "Arrival time question",
    message: "I would like to confirm the expected arrival time.",
  });
  assert.equal(created.status, 201);
  const ticketId = created.body.data.ticket._id;

  const adminUpdate = await csrf(adminSession.agent.patch(`/api/v1/admin/support/tickets/${ticketId}`), adminSession.csrf).send({
    status: "in_progress",
    priority: "high",
    message: "Verify the assigned provider schedule.",
    internal: true,
  });
  assert.equal(adminUpdate.status, 200);

  const requesterView = await customerSession.agent.get(`/api/v1/support/tickets/${ticketId}`);
  assert.equal(requesterView.status, 200);
  assert.ok(requesterView.body.data.ticket.messages.every((message) => !message.internal));
  assert.equal(requesterView.body.data.ticket.messages.length, 1);
  assert.equal((await request(app).get(`/api/v1/support/tickets/${ticketId}`)).status, 401);
});

test("provider disputes accept a customer response and admin decisions are audited", async () => {
  const supportAdmin = await createUser({ email: "dispute-admin@example.test", role: "admin", adminRole: "support" });
  const customer = await createUser({ email: "dispute-customer@example.test", role: "customer" });
  const provider = await createUser({ email: "dispute-provider@example.test", role: "provider" });
  const customerSession = await login("customer", customer.email);
  const providerSession = await login("provider", provider.email);
  const adminSession = await login("admin", supportAdmin.email);
  const bookingId = new mongoose.Types.ObjectId();

  await Booking.create({
    _id: bookingId,
    customer: customer._id,
    provider: provider._id,
    service: new mongoose.Types.ObjectId(),
    category: new mongoose.Types.ObjectId(),
    bookingEstimate: new mongoose.Types.ObjectId(),
    idempotencyKey: "dispute-test-idempotency-key",
    status: "completed",
    paymentStatus: "not_required",
    startAt: new Date(Date.now() - 3_600_000),
    endAt: new Date(Date.now() - 1_800_000),
    durationMinutes: 30,
    bufferMinutes: 0,
    currency: "GBP",
    totalPence: 5000,
    commissionPence: 500,
    providerEarningsPence: 4500,
    cancellationPolicyVersion: 1,
  });

  const opened = await csrf(providerSession.agent.post(`/api/v1/disputes/bookings/${bookingId}`), providerSession.csrf).send({
    complaint: "The customer has disputed the completed work without explaining why.",
    evidence: ["Provider recorded job completion."],
  });
  assert.equal(opened.status, 201);
  assert.equal(opened.body.data.dispute.initiatorRole, "provider");
  assert.equal((await Booking.findById(bookingId)).status, "disputed");

  const response = await csrf(customerSession.agent.post(`/api/v1/disputes/bookings/${bookingId}/response`), customerSession.csrf).send({
    response: "The service did not include the agreed cleaning tasks.",
    evidence: ["The service checklist was not completed."],
  });
  assert.equal(response.status, 200);
  assert.equal(response.body.data.dispute.customerResponse, "The service did not include the agreed cleaning tasks.");

  const decided = await csrf(adminSession.agent.patch(`/api/v1/admin/disputes/${opened.body.data.dispute._id}/decision`), adminSession.csrf).send({
    decision: "partial_resolution",
    note: "Record the parties' evidence for separate finance review.",
    adjustmentPence: 500,
  });
  assert.equal(decided.status, 200);
  assert.equal(decided.body.data.dispute.status, "resolved");
  const audit = await AdminAuditLog.findOne({ action: "dispute.decided" }).lean();
  assert.equal(audit.metadata.financialAction, "requires_separate_finance_processing");
  assert.equal(await BookingDispute.countDocuments({ booking: bookingId }), 1);
});

test("analytics date filters include London calendar days rather than UTC day boundaries", async () => {
  const customer = await createUser({ email: "analytics-customer@example.test", role: "customer" });
  const common = {
    customer: customer._id,
    service: new mongoose.Types.ObjectId(),
    category: new mongoose.Types.ObjectId(),
    bookingEstimate: undefined,
    status: "completed",
    paymentStatus: "not_required",
    startAt: new Date("2025-01-15T12:00:00.000Z"),
    endAt: new Date("2025-01-15T13:00:00.000Z"),
    durationMinutes: 60,
    bufferMinutes: 0,
    currency: "GBP",
    commissionPence: 100,
    providerEarningsPence: 900,
    cancellationPolicyVersion: 1,
  };
  await Promise.all([
    Booking.create({
      ...common,
      bookingEstimate: new mongoose.Types.ObjectId(),
      idempotencyKey: "analytics-in-range",
      totalPence: 1000,
      createdAt: new Date("2025-01-15T23:30:00.000Z"),
    }),
    Booking.create({
      ...common,
      bookingEstimate: new mongoose.Types.ObjectId(),
      idempotencyKey: "analytics-out-of-range",
      totalPence: 5000,
      createdAt: new Date("2025-01-16T00:30:00.000Z"),
    }),
  ]);
  const report = await getAdminAnalytics({ from: "2025-01-15", to: "2025-01-15" });
  assert.equal(report.summary.completedBookings, 1);
  assert.equal(report.summary.grossBookingValuePence, 1000);
});

test("manual booking assignment rejects unverified providers and assigns an eligible provider", async () => {
  const admin = await createUser({ email: "assign-admin@example.test", role: "admin", adminRole: "operations" });
  const customer = await createUser({ email: "assign-customer@example.test", role: "customer" });
  const provider = await createUser({ email: "assign-provider@example.test", role: "provider" });
  const unverifiedProvider = await createUser({ email: "unverified-provider@example.test", role: "provider" });
  const replacementProvider = await createUser({ email: "replacement-provider@example.test", role: "provider" });
  const adminSession = await login("admin", admin.email);
  const day = new Date(Date.now() + 14 * 86_400_000);
  const date = localDateParts(day).date;
  const [startAt] = localDateTimeToInstants(date, "09:00");
  assert.ok(startAt);
  const serviceDay = localDateParts(startAt).dayOfWeek;
  const category = await ServiceCategory.create({ name: "Cleaning", slug: "cleaning" });
  const service = await Service.create({ category: category._id, name: "Regular Cleaning", slug: "regular-cleaning" });
  const estimate = await BookingEstimate.create({
    sourceEstimate: new mongoose.Types.ObjectId(),
    customer: customer._id,
    service: service._id,
    category: category._id,
    serviceName: service.name,
    pricingRuleVersion: 1,
    pricingModel: "fixed",
    answers: {},
    breakdown: { total: 5000 },
    totalPence: 5000,
    durationMinutes: 60,
    postcode: "M1 1AA",
    expiresAt: new Date(Date.now() + 60 * 60_000),
  });
  const eligibleProfile = (userId) => ProviderProfile.create({
      user: userId,
      services: ["Cleaning"],
      servicePostcodes: ["M1"],
      homePostcode: "M1 1AA",
      identityVerificationStatus: "approved",
      rightToWorkStatus: "not_required",
    });
  const identityDocument = (providerId) => ProviderDocument.create({
      provider: providerId,
      kind: "identity",
      reviewStatus: "approved",
      storageKey: `test/private/${providerId}-identity.pdf`,
      originalName: "identity.pdf",
      contentType: "application/pdf",
      size: 100,
    });
  await Promise.all([
    eligibleProfile(provider._id),
    eligibleProfile(replacementProvider._id),
    ProviderAvailability.create({
      provider: provider._id,
      weeklyWindows: [{ dayOfWeek: serviceDay, startTime: "09:00", endTime: "17:00" }],
    }),
    ProviderAvailability.create({
      provider: replacementProvider._id,
      weeklyWindows: [{ dayOfWeek: serviceDay, startTime: "09:00", endTime: "17:00" }],
    }),
    identityDocument(provider._id),
    identityDocument(replacementProvider._id),
  ]);
  const booking = await Booking.create({
    customer: customer._id,
    service: service._id,
    category: category._id,
    bookingEstimate: estimate._id,
    idempotencyKey: "manual-assignment-test",
    status: "confirmed",
    paymentStatus: "not_required",
    startAt,
    endAt: new Date(startAt.getTime() + 60 * 60_000),
    durationMinutes: 60,
    bufferMinutes: 30,
    currency: "GBP",
    totalPence: 5000,
    commissionPence: 500,
    providerEarningsPence: 4500,
    cancellationPolicyVersion: 1,
  });
  const rejected = await csrf(adminSession.agent.post(`/api/v1/admin/bookings/${booking._id}/assign`), adminSession.csrf)
    .send({ providerId: unverifiedProvider._id.toString() });
  assert.equal(rejected.status, 409);
  assert.equal((await Booking.findById(booking._id)).status, "confirmed");
  const assigned = await csrf(adminSession.agent.post(`/api/v1/admin/bookings/${booking._id}/assign`), adminSession.csrf)
    .send({ providerId: provider._id.toString() });
  assert.equal(assigned.status, 200);
  assert.equal(assigned.body.data.booking.provider.toString(), provider._id.toString());
  assert.equal(assigned.body.data.booking.status, "provider_assigned");
  const reassigned = await csrf(adminSession.agent.post(`/api/v1/admin/bookings/${booking._id}/assign`), adminSession.csrf)
    .send({ providerId: replacementProvider._id.toString() });
  assert.equal(reassigned.status, 200);
  assert.equal(reassigned.body.data.booking.provider.toString(), replacementProvider._id.toString());
  assert.equal(await AdminAuditLog.countDocuments({ action: "booking.provider_reassigned" }), 1);
});
