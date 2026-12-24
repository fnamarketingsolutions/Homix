import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import bcrypt from "bcryptjs";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import request from "supertest";
import { createApp } from "../src/app.js";
import { AdminAuditLog } from "../src/models/admin-audit-log.model.js";
import { Session } from "../src/models/session.model.js";
import { User } from "../src/models/user.model.js";
import { ProviderDocument } from "../src/providers/provider-document.model.js";
import { clearTestDeliveries, getTestDeliveries } from "../src/services/messaging.js";
import { createCsrfToken } from "../src/middleware/csrf.js";

const app = createApp();
let mongo;

function urlToken(text) {
  const link = text.match(/https?:\/\/\S+/)?.[0];
  assert.ok(link, "expected a verification/reset link in the test delivery");
  return new URL(link).searchParams.get("token");
}

async function getCsrf(agent) {
  const response = await agent.get("/api/v1/auth/csrf");
  assert.equal(response.status, 200);
  return response.body.data.csrfToken;
}

function withCsrf(requestBuilder, csrf) {
  return requestBuilder.set("x-csrf-token", csrf);
}

async function registerAndVerifyCustomer(agent, csrf, email = "customer@example.test") {
  const registration = await withCsrf(
    agent.post("/api/v1/auth/register/customer"),
    csrf,
  )
    .send({
      fullName: "Jamie Taylor",
      email,
      password: "AsecurePass123",
    });
  assert.equal(registration.status, 201);

  const delivery = getTestDeliveries().find(
    (item) => item.channel === "email" && item.to === email,
  );
  assert.ok(delivery, "customer registration should deliver a verification email");
  const verification = await withCsrf(
    agent.post("/api/v1/auth/verify-email"),
    csrf,
  ).send({ token: urlToken(delivery.text) });
  assert.equal(verification.status, 200);
  return verification.body.data.user;
}

async function loginCustomer(agent, csrf, email = "customer@example.test", password = "AsecurePass123") {
  return withCsrf(agent.post("/api/v1/auth/login"), csrf).send({ email, password });
}

before(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  await Promise.all(Object.values(mongoose.models).map((model) => model.init()));
});

beforeEach(async () => {
  await Promise.all(Object.values(mongoose.models).map((model) => model.deleteMany({})));
  clearTestDeliveries();
});

after(async () => {
  await mongoose.disconnect();
  await mongo?.stop();
});

test("login accepts a signed CSRF header without a browser CSRF cookie", async () => {
  const passwordHash = await bcrypt.hash("AsecurePass123", 4);
  await User.create({
    email: "no-csrf-cookie@example.test",
    displayName: "No Cookie Customer",
    passwordHash,
    role: "customer",
    status: "active",
    emailVerifiedAt: new Date(),
  });

  const response = await request(app)
    .post("/api/v1/auth/login")
    .set("x-csrf-token", createCsrfToken())
    .send({ email: "no-csrf-cookie@example.test", password: "AsecurePass123" });

  assert.equal(response.status, 200);
});

test("customer verification, saved addresses, role guards and refresh rotation work", async () => {
  const customer = request.agent(app);
  const csrf = await getCsrf(customer);

  const missingCsrf = await customer.post("/api/v1/auth/register/customer").send({
    fullName: "Jamie Taylor",
    email: "customer@example.test",
    password: "AsecurePass123",
  });
  assert.equal(missingCsrf.status, 403);

  const verifiedUser = await registerAndVerifyCustomer(customer, csrf);
  assert.equal(verifiedUser.status, "active");
  assert.equal(verifiedUser.role, "customer");

  const login = await loginCustomer(customer, csrf);
  assert.equal(login.status, 200);
  assert.equal(login.body.data.user.email, "customer@example.test");
  const loginCookies = login.headers["set-cookie"];
  assert.ok(loginCookies.some((cookie) => cookie.startsWith("homix_customer_access=") && /httponly/i.test(cookie) && /samesite=lax/i.test(cookie)));
  const oldRefreshCookie = loginCookies.find((cookie) => cookie.startsWith("homix_customer_refresh="));
  assert.ok(oldRefreshCookie);
  const oldRefreshToken = oldRefreshCookie
    .split(";")[0]
    .slice("homix_customer_refresh=".length);

  const profile = await customer.get("/api/v1/customers/me");
  assert.equal(profile.status, 200);
  assert.equal(profile.body.data.profile.firstName, "Jamie");

  const updatedProfile = await withCsrf(
    customer.patch("/api/v1/customers/me"),
    csrf,
  ).send({ firstName: "Jamie-Lee" });
  assert.equal(updatedProfile.status, 200);
  assert.equal(updatedProfile.body.data.profile.firstName, "Jamie-Lee");

  const firstAddress = await withCsrf(
    customer.post("/api/v1/customers/me/addresses"),
    csrf,
  ).send({
    addressLine1: "10 Market Street",
    town: "Manchester",
    postcode: "M1 1AA",
  });
  assert.equal(firstAddress.status, 201);
  assert.equal(firstAddress.body.data.address.isDefault, true);

  const secondAddress = await withCsrf(
    customer.post("/api/v1/customers/me/addresses"),
    csrf,
  ).send({
    label: "Work",
    addressLine1: "5 King Street",
    town: "Manchester",
    postcode: "M2 6AW",
  });
  assert.equal(secondAddress.status, 201);
  assert.equal(secondAddress.body.data.address.isDefault, false);

  const makeDefault = await withCsrf(
    customer.patch(
      `/api/v1/customers/me/addresses/${secondAddress.body.data.address._id}/default`,
    ),
    csrf,
  );
  assert.equal(makeDefault.status, 200);
  const addresses = await customer.get("/api/v1/customers/me");
  assert.equal(addresses.body.data.addresses.filter((address) => address.isDefault).length, 1);
  assert.equal(addresses.body.data.addresses.find((address) => address.isDefault).label, "Work");

  assert.equal((await customer.get("/api/v1/providers/me")).status, 403);
  assert.equal((await customer.get("/api/v1/admin/users")).status, 403);

  const rotated = await withCsrf(customer.post("/api/v1/auth/refresh"), csrf);
  assert.equal(rotated.status, 200);
  const rotatedCookie = rotated.headers["set-cookie"].find((cookie) => cookie.startsWith("homix_customer_refresh="));
  assert.ok(rotatedCookie);
  const replay = await withCsrf(
    request(app)
      .post("/api/v1/auth/refresh")
      .set("Cookie", `homix_customer_refresh=${oldRefreshToken}; homix_customer_csrf=${csrf}`),
    csrf,
  );
  assert.equal(replay.status, 401);
  assert.equal((await customer.get("/api/v1/auth/me")).status, 401);
  assert.equal(await Session.countDocuments({ revokedAt: { $ne: null } }), 1);
});

test("password reset is single-use, rotates the password and revokes sessions", async () => {
  const customer = request.agent(app);
  const csrf = await getCsrf(customer);
  await registerAndVerifyCustomer(customer, csrf);
  assert.equal((await loginCustomer(customer, csrf)).status, 200);

  const forgot = await withCsrf(
    customer.post("/api/v1/auth/forgot-password"),
    csrf,
  ).send({ email: "customer@example.test" });
  assert.equal(forgot.status, 200);
  const resetDelivery = getTestDeliveries().find((item) => item.subject === "Reset your Homix password");
  assert.ok(resetDelivery);
  const token = urlToken(resetDelivery.text);

  const reset = await withCsrf(
    customer.post("/api/v1/auth/reset-password"),
    csrf,
  ).send({ token, password: "AnotherSecure456" });
  assert.equal(reset.status, 200);
  assert.equal((await customer.get("/api/v1/auth/me")).status, 401);
  assert.equal((await withCsrf(customer.post("/api/v1/auth/reset-password"), csrf).send({ token, password: "ThirdSecure789" })).status, 400);
  assert.equal((await loginCustomer(customer, csrf, "customer@example.test", "AsecurePass123")).status, 401);
  assert.equal((await loginCustomer(customer, csrf, "customer@example.test", "AnotherSecure456")).status, 200);
});

test("provider verification and onboarding never auto-approve the provider", async () => {
  const provider = request.agent(app);
  const csrf = await getCsrf(provider);
  const registration = await withCsrf(
    provider.post("/api/v1/auth/register/provider"),
    csrf,
  ).send({
    fullName: "Morgan Provider",
    email: "provider@example.test",
    phone: "+447700900123",
    password: "ProviderPass123",
  });
  assert.equal(registration.status, 201);
  const deliveries = getTestDeliveries();
  const verificationEmail = deliveries.find((item) => item.channel === "email");
  const phoneCode = deliveries.find((item) => item.channel === "sms")?.text.match(/\b\d{6}\b/)?.[0];
  assert.ok(verificationEmail);
  assert.ok(phoneCode);

  const verifyEmail = await withCsrf(
    provider.post("/api/v1/auth/verify-email"),
    csrf,
  ).send({ token: urlToken(verificationEmail.text) });
  assert.equal(verifyEmail.body.data.user.status, "pending");
  const login = await withCsrf(
    provider.post("/api/v1/auth/login"),
    csrf,
  ).send({ email: "provider@example.test", password: "ProviderPass123" });
  assert.equal(login.status, 200);

  const phoneVerification = await withCsrf(
    provider.post("/api/v1/auth/verify-phone"),
    csrf,
  ).send({ code: phoneCode });
  assert.equal(phoneVerification.status, 200);
  assert.equal(phoneVerification.body.data.user.phoneVerified, true);

  const profile = await withCsrf(
    provider.patch("/api/v1/providers/me"),
    csrf,
  ).send({
    businessName: "Morgan Home Services",
    homePostcode: "M1 1AA",
    services: ["Cleaning", "Handyman"],
    servicePostcodes: ["M1 1AA", "M2 6AW"],
    experienceYears: 6,
    skills: ["Deep cleaning", "Flat-pack assembly"],
    qualifications: [{ name: "Health and safety", issuer: "Local provider" }],
    insurance: { provider: "Example Mutual", policyNumber: "POL-123" },
  });
  assert.equal(profile.status, 200);
  assert.equal(profile.body.data.profile.profileCompletion, 100);
  assert.equal((await provider.get("/api/v1/customers/me")).status, 403);
  assert.equal((await provider.get("/api/v1/admin/users")).status, 403);

  const submission = await withCsrf(
    provider.post("/api/v1/providers/me/onboarding/submit"),
    csrf,
  );
  assert.equal(submission.status, 200);
  assert.equal(submission.body.data.reviewStatus, "pending");
  const persistedUser = await User.findOne({ email: "provider@example.test" });
  assert.equal(persistedUser.status, "pending");

  const adminUser = await User.create({
    email: "provider-review-admin@example.test",
    displayName: "Provider Reviewer",
    passwordHash: await bcrypt.hash("ReviewerPassword123", 4),
    role: "super_admin",
    status: "active",
    emailVerifiedAt: new Date(),
  });
  const admin = request.agent(app);
  const adminCsrf = await getCsrf(admin);
  const adminLogin = await withCsrf(admin.post("/api/v1/auth/admin/login"), adminCsrf)
    .send({ email: adminUser.email, password: "ReviewerPassword123" });
  assert.equal(adminLogin.status, 200);
  const bypassApproval = await withCsrf(
    admin.patch(`/api/v1/admin/users/${persistedUser._id}/status`),
    adminCsrf,
  ).send({ status: "active" });
  assert.equal(bypassApproval.status, 409);

  const identityDocument = await ProviderDocument.create({
    provider: persistedUser._id,
    kind: "identity",
    storageKey: "test/private/provider-identity.pdf",
    originalName: "identity.pdf",
    contentType: "application/pdf",
    size: 100,
  });
  const documentReview = await withCsrf(
    admin.patch(`/api/v1/admin/providers/${persistedUser._id}/documents/${identityDocument._id}/review`),
    adminCsrf,
  ).send({ decision: "approved" });
  assert.equal(documentReview.status, 200);
  const applicationReview = await withCsrf(
    admin.patch(`/api/v1/admin/providers/${persistedUser._id}/review`),
    adminCsrf,
  ).send({
    decision: "approve",
    identityVerificationStatus: "approved",
    rightToWorkStatus: "not_required",
  });
  assert.equal(applicationReview.status, 200, JSON.stringify(applicationReview.body));
  assert.equal((await User.findById(persistedUser._id)).status, "active");
});

test("admin login, invitations, user management and audit logging are protected", async () => {
  const superAdmin = await User.create({
    email: "root@example.test",
    displayName: "Platform Owner",
    passwordHash: await bcrypt.hash("RootPassword123", 4),
    role: "super_admin",
    status: "active",
    emailVerifiedAt: new Date(),
  });
  const admin = request.agent(app);
  const adminCsrf = await getCsrf(admin);

  const publicAdminRegister = await withCsrf(
    admin.post("/api/v1/auth/register/customer"),
    adminCsrf,
  ).send({
    fullName: "Bad Actor",
    email: "public-admin@example.test",
    password: "AnotherSecure456",
    role: "admin",
  });
  assert.equal(publicAdminRegister.status, 400);
  assert.equal(await User.exists({ email: "public-admin@example.test" }), null);

  assert.equal((await admin.get("/api/v1/admin/users")).status, 401);
  const login = await withCsrf(
    admin.post("/api/v1/auth/admin/login"),
    adminCsrf,
  ).send({ email: superAdmin.email, password: "RootPassword123" });
  assert.equal(login.status, 200);

  const invite = await withCsrf(
    admin.post("/api/v1/admin/users/admins"),
    adminCsrf,
  ).send({ email: "new-admin@example.test", fullName: "New Administrator" });
  assert.equal(invite.status, 201);
  const inviteEmail = getTestDeliveries().find((item) => item.to === "new-admin@example.test");
  const setupToken = urlToken(inviteEmail.text);

  const invitedAdmin = request.agent(app);
  const invitedCsrf = await getCsrf(invitedAdmin);
  const setup = await withCsrf(
    invitedAdmin.post("/api/v1/auth/reset-password"),
    invitedCsrf,
  ).send({ token: setupToken, password: "AdminSetup1234" });
  assert.equal(setup.status, 200);
  const invitedLogin = await withCsrf(
    invitedAdmin.post("/api/v1/auth/admin/login"),
    invitedCsrf,
  ).send({ email: "new-admin@example.test", password: "AdminSetup1234" });
  assert.equal(invitedLogin.status, 200);
  assert.equal((await withCsrf(
    invitedAdmin.post("/api/v1/auth/login"),
    invitedCsrf,
  ).send({ email: "new-admin@example.test", password: "AdminSetup1234" })).status, 401);

  const target = await User.create({
    email: "managed@example.test",
    displayName: "Managed Customer",
    passwordHash: await bcrypt.hash("CustomerPassword123", 4),
    role: "customer",
    status: "active",
    emailVerifiedAt: new Date(),
  });
  const customer = request.agent(app);
  const customerCsrf = await getCsrf(customer);
  assert.equal((await loginCustomer(customer, customerCsrf, target.email, "CustomerPassword123")).status, 200);

  const users = await invitedAdmin.get("/api/v1/admin/users?role=customer&status=active&page=1&limit=5");
  assert.equal(users.status, 200);
  assert.ok(users.body.data.users.some((user) => user._id === target._id.toString()));

  const suspended = await withCsrf(
    invitedAdmin.patch(`/api/v1/admin/users/${target._id}/status`),
    invitedCsrf,
  ).send({ status: "suspended" });
  assert.equal(suspended.status, 200);
  assert.equal((await customer.get("/api/v1/auth/me")).status, 401);
  assert.ok(await AdminAuditLog.exists({ actor: invitedLogin.body.data.user.id, targetUser: target._id, action: "user.status.changed" }));
  assert.equal(await User.countDocuments({ role: "super_admin" }), 1);
});

test("repeated bad passwords temporarily lock a customer account", async () => {
  const registration = request.agent(app);
  const csrf = await getCsrf(registration);
  await registerAndVerifyCustomer(registration, csrf);

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const failed = await loginCustomer(registration, csrf, "customer@example.test", "WrongPassword123");
    assert.equal(failed.status, 401);
  }
  const locked = await loginCustomer(registration, csrf);
  assert.equal(locked.status, 429);
});
