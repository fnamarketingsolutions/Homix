import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import bcrypt from "bcryptjs";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import request from "supertest";
import { createApp } from "../src/app.js";
import { Booking } from "../src/bookings/models/booking.model.js";
import { ServiceCategory } from "../src/catalog/models/service-category.model.js";
import { Service } from "../src/catalog/models/service.model.js";
import { AdminAuditLog } from "../src/models/admin-audit-log.model.js";
import { CustomerProfile } from "../src/models/customer-profile.model.js";
import { ProviderProfile } from "../src/models/provider-profile.model.js";
import { User } from "../src/models/user.model.js";

const app = createApp();
let mongo;
let customer;
let provider;
let admin;
let service;
let booking;

async function createUser(email, role, adminRole) {
  return User.create({
    email,
    displayName: `${role} user`,
    passwordHash: await bcrypt.hash("ReviewPassword123", 4),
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
  const response = await agent
    .post(`/api/v1/auth/${role === "admin" ? "admin/login" : "login"}`)
    .set("x-csrf-token", csrfResponse.body.data.csrfToken)
    .send({ email, password: "ReviewPassword123" });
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
  customer = await createUser("review-customer@example.test", "customer");
  await CustomerProfile.create({ user: customer._id });
  provider = await createUser("review-provider@example.test", "provider");
  admin = await createUser("review-admin@example.test", "admin", "operations");
  await ProviderProfile.create({ user: provider._id });
  const category = await ServiceCategory.create({ name: "Cleaning", slug: "cleaning-review", isActive: true });
  service = await Service.create({
    category: category._id,
    name: "Regular Cleaning",
    slug: "regular-cleaning-review",
    isActive: true,
  });
  booking = await Booking.create({
    customer: customer._id,
    provider: provider._id,
    service: service._id,
    category: category._id,
    bookingEstimate: new mongoose.Types.ObjectId(),
    idempotencyKey: "review-integration-booking",
    status: "completed",
    paymentStatus: "paid",
    startAt: new Date(Date.now() - 3_600_000),
    endAt: new Date(Date.now() - 1_800_000),
    durationMinutes: 30,
    bufferMinutes: 0,
    completedAt: new Date(),
    totalPence: 5000,
    commissionPence: 500,
    providerEarningsPence: 4500,
    cancellationPolicyVersion: 1,
  });
});

after(async () => {
  await mongoose.disconnect();
  await mongo?.stop();
});

test("only the owner can review a completed booking once, and only published reviews affect ratings", async () => {
  const customerSession = await login("customer", customer.email);
  const otherCustomer = await createUser("other-reviewer@example.test", "customer");
  const otherSession = await login("customer", otherCustomer.email);
  const adminSession = await login("admin", admin.email);
  const reviewBody = { providerRating: 4, serviceRating: 5, feedback: "Arrived on time and did a great job." };

  const wrongOwner = await csrf(
    otherSession.agent.post(`/api/v1/reviews/bookings/${booking._id}`),
    otherSession.csrf,
  ).send(reviewBody);
  assert.equal(wrongOwner.status, 409);

  const created = await csrf(
    customerSession.agent.post(`/api/v1/reviews/bookings/${booking._id}`),
    customerSession.csrf,
  ).send(reviewBody);
  assert.equal(created.status, 201);
  assert.equal(created.body.data.review.verifiedBooking, true);

  const duplicate = await csrf(
    customerSession.agent.post(`/api/v1/reviews/bookings/${booking._id}`),
    customerSession.csrf,
  ).send(reviewBody);
  assert.equal(duplicate.status, 409);
  assert.equal((await request(app).get(`/api/v1/reviews/services/${service._id}`)).body.data.items.length, 0);

  const published = await csrf(
    adminSession.agent.patch(`/api/v1/admin/reviews/${created.body.data.review._id}`),
    adminSession.csrf,
  ).send({ status: "published", note: "Verified completed booking." });
  assert.equal(published.status, 200);
  assert.equal((await request(app).get(`/api/v1/reviews/services/${service._id}`)).body.data.items.length, 1);
  assert.equal((await ProviderProfile.findOne({ user: provider._id })).averageRating, 4);
  const ratedService = await Service.findById(service._id);
  assert.equal(ratedService.averageRating, 5);
  assert.equal(await AdminAuditLog.countDocuments({ action: "review.moderated" }), 1);
});

test("review reports are deduplicated and require a permissioned admin decision", async () => {
  const customerSession = await login("customer", customer.email);
  const adminSession = await login("admin", admin.email);
  const created = await csrf(
    customerSession.agent.post(`/api/v1/reviews/bookings/${booking._id}`),
    customerSession.csrf,
  ).send({ providerRating: 4, serviceRating: 4, feedback: "A review that needs a moderation check." });
  const published = await csrf(
    adminSession.agent.patch(`/api/v1/admin/reviews/${created.body.data.review._id}`),
    adminSession.csrf,
  ).send({ status: "published" });
  assert.equal(published.status, 200);

  const reportingUser = await createUser("review-reporter@example.test", "provider");
  const reporterSession = await login("provider", reportingUser.email);
  const reportPath = `/api/v1/reviews/${created.body.data.review._id}/reports`;
  const report = await csrf(reporterSession.agent.post(reportPath), reporterSession.csrf)
    .send({ reason: "This review appears to contain misleading information." });
  assert.equal(report.status, 201);
  const duplicate = await csrf(reporterSession.agent.post(reportPath), reporterSession.csrf)
    .send({ reason: "This review appears to contain misleading information." });
  assert.equal(duplicate.status, 409);

  const queue = await adminSession.agent.get("/api/v1/admin/reviews/reports");
  assert.equal(queue.status, 200);
  assert.equal(queue.body.data.items.length, 1);
  const resolved = await csrf(
    adminSession.agent.patch(`/api/v1/admin/reviews/reports/${report.body.data.report._id}`),
    adminSession.csrf,
  ).send({ status: "dismissed" });
  assert.equal(resolved.status, 200);
});

test("customers can save active services and only favor providers from completed bookings", async () => {
  const customerSession = await login("customer", customer.email);
  const saved = await csrf(
    customerSession.agent.put(`/api/v1/customers/me/favorites/services/${service._id}`),
    customerSession.csrf,
  );
  assert.equal(saved.status, 200);
  assert.equal(saved.body.data.services.length, 1);
  await csrf(
    customerSession.agent.put(`/api/v1/customers/me/favorites/services/${service._id}`),
    customerSession.csrf,
  );
  const favorites = await customerSession.agent.get("/api/v1/customers/me/favorites");
  assert.equal(favorites.body.data.services.length, 1);

  const notApproved = await csrf(
    customerSession.agent.put(`/api/v1/customers/me/favorites/providers/${provider._id}`),
    customerSession.csrf,
  );
  assert.equal(notApproved.status, 404);
  await ProviderProfile.updateOne({ user: provider._id }, { $set: { identityVerificationStatus: "approved" } });
  const favoriteProvider = await csrf(
    customerSession.agent.put(`/api/v1/customers/me/favorites/providers/${provider._id}`),
    customerSession.csrf,
  );
  assert.equal(favoriteProvider.status, 200);
  assert.equal(favoriteProvider.body.data.providers[0]._id, provider._id.toString());
});
