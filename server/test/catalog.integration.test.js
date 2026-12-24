import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import bcrypt from "bcryptjs";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import request from "supertest";
import { createApp } from "../src/app.js";
import { PricingEstimate } from "../src/catalog/models/pricing-estimate.model.js";
import { Service } from "../src/catalog/models/service.model.js";
import { ServiceCategory } from "../src/catalog/models/service-category.model.js";
import { ServiceQuestion } from "../src/catalog/models/service-question.model.js";
import { AdminAuditLog } from "../src/models/admin-audit-log.model.js";
import { User } from "../src/models/user.model.js";

const app = createApp();
let mongo;

async function getCsrf(agent) {
  const response = await agent.get("/api/v1/auth/csrf");
  assert.equal(response.status, 200);
  return response.body.data.csrfToken;
}

function withCsrf(requestBuilder, token) {
  return requestBuilder.set("x-csrf-token", token);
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

test("admin publishes a service and customer receives a server-authoritative estimate", async () => {
  const superAdminUser = await User.create({
    email: "catalog-owner@example.test",
    displayName: "Catalog Owner",
    passwordHash: await bcrypt.hash("AdminPassword123", 4),
    role: "super_admin",
    status: "active",
    emailVerifiedAt: new Date(),
  });
  const admin = request.agent(app);
  const adminCsrf = await getCsrf(admin);
  const adminLogin = await withCsrf(
    admin.post("/api/v1/auth/admin/login"),
    adminCsrf,
  ).send({ email: superAdminUser.email, password: "AdminPassword123" });
  assert.equal(adminLogin.status, 200);

  const publicRegistration = await withCsrf(
    admin.post("/api/v1/auth/register/customer"),
    adminCsrf,
  ).send({
    fullName: "Catalog Admin",
    email: "not-an-admin@example.test",
    password: "AnotherPassword123",
    role: "admin",
  });
  assert.equal(publicRegistration.status, 400);

  const categoryResponse = await withCsrf(
    admin.post("/api/v1/admin/catalog/categories"),
    adminCsrf,
  ).send({
    name: "Cleaning",
    slug: "cleaning",
    isActive: true,
    sortOrder: 1,
  });
  assert.equal(categoryResponse.status, 201);
  const categoryId = categoryResponse.body.data.category._id;

  const serviceResponse = await withCsrf(
    admin.post("/api/v1/admin/catalog/services"),
    adminCsrf,
  ).send({
    category: categoryId,
    name: "Regular Cleaning",
    slug: "regular-cleaning",
    isActive: false,
  });
  assert.equal(serviceResponse.status, 201);
  const serviceId = serviceResponse.body.data.service._id;

  const invalidPublish = await withCsrf(
    admin.patch(`/api/v1/admin/catalog/services/${serviceId}`),
    adminCsrf,
  ).send({ isActive: true });
  assert.equal(invalidPublish.status, 409);

  const questionResponse = await withCsrf(
    admin.post(`/api/v1/admin/catalog/services/${serviceId}/questions`),
    adminCsrf,
  ).send({
    key: "hours",
    label: "How many hours?",
    type: "number",
    required: true,
    min: 1,
    max: 20,
  });
  assert.equal(questionResponse.status, 201);

  const invalidPricing = await withCsrf(
    admin.put(`/api/v1/admin/catalog/services/${serviceId}/pricing`),
    adminCsrf,
  ).send({
    pricingModel: "hourly",
    hourlyRate: 3000,
    quantityQuestionKey: "missing",
  });
  assert.equal(invalidPricing.status, 400);

  const pricingResponse = await withCsrf(
    admin.put(`/api/v1/admin/catalog/services/${serviceId}/pricing`),
    adminCsrf,
  ).send({
    pricingModel: "hourly",
    baseAmount: 500,
    hourlyRate: 2500,
    quantityQuestionKey: "hours",
    minimumCharge: 3000,
    commissionBps: 1500,
  });
  assert.equal(pricingResponse.status, 201);
  assert.equal(pricingResponse.body.data.rule.version, 1);

  const addonResponse = await withCsrf(
    admin.post(`/api/v1/admin/catalog/services/${serviceId}/addons`),
    adminCsrf,
  ).send({
    name: "Inside oven",
    pricingType: "fixed",
    unitAmount: 1200,
    maxQuantity: 1,
    isActive: true,
  });
  assert.equal(addonResponse.status, 201);
  const addonId = addonResponse.body.data.addon._id;

  const areaResponse = await withCsrf(
    admin.put(`/api/v1/admin/catalog/services/${serviceId}/areas`),
    adminCsrf,
  ).send({ areas: [{ postcode: "M1", isActive: true }] });
  assert.equal(areaResponse.status, 200);

  const publishResponse = await withCsrf(
    admin.patch(`/api/v1/admin/catalog/services/${serviceId}`),
    adminCsrf,
  ).send({ isActive: true });
  assert.equal(publishResponse.status, 200);

  const categories = await request(app).get("/api/v1/catalog/categories");
  assert.equal(categories.status, 200);
  assert.ok(categories.body.data.categories.some((category) => category.slug === "cleaning"));
  const services = await request(app).get("/api/v1/catalog/categories/cleaning/services");
  assert.equal(services.status, 200);
  assert.equal(services.body.data.items[0].slug, "regular-cleaning");
  assert.equal(services.body.data.items[0].pricing.fromAmount, 3000);
  assert.equal((await request(app).get("/api/v1/catalog/services/regular-cleaning")).status, 200);
  assert.equal(
    (await request(app).get("/api/v1/catalog/services/regular-cleaning/availability?postcode=M1%201AA")).body.data.available,
    true,
  );
  assert.equal((await request(app).get("/api/v1/admin/catalog/services")).status, 401);

  const customerUser = await User.create({
    email: "catalog-customer@example.test",
    displayName: "Catalog Customer",
    passwordHash: await bcrypt.hash("CustomerPassword123", 4),
    role: "customer",
    status: "active",
    emailVerifiedAt: new Date(),
  });
  const customer = request.agent(app);
  const customerCsrf = await getCsrf(customer);
  const customerLogin = await withCsrf(
    customer.post("/api/v1/auth/login"),
    customerCsrf,
  ).send({ email: customerUser.email, password: "CustomerPassword123" });
  assert.equal(customerLogin.status, 200);

  const forgedPrice = await withCsrf(
    customer.post(`/api/v1/catalog/services/regular-cleaning/estimate`),
    customerCsrf,
  ).send({
    answers: { hours: 2 },
    addons: { [addonId]: 1 },
    postcode: "M1 1AA",
    total: 1,
  });
  assert.equal(forgedPrice.status, 400);

  const estimateResponse = await withCsrf(
    customer.post("/api/v1/catalog/services/regular-cleaning/estimate"),
    customerCsrf,
  ).send({
    answers: { hours: 2 },
    addons: { [addonId]: 1 },
    postcode: "M1 1AA",
  });
  assert.equal(estimateResponse.status, 201);
  assert.equal(estimateResponse.body.data.estimate.total, 6700);
  assert.equal(estimateResponse.body.data.estimate.pricingRuleVersion, 1);
  const persistedEstimate = await PricingEstimate.findById(
    estimateResponse.body.data.estimate.estimateId,
  );
  assert.equal(persistedEstimate.breakdown.total, 6700);
  assert.equal(persistedEstimate.pricingRuleVersion, 1);

  const unavailable = await withCsrf(
    customer.post("/api/v1/catalog/services/regular-cleaning/estimate"),
    customerCsrf,
  ).send({ answers: { hours: 1 }, addons: {}, postcode: "SW1A 1AA" });
  assert.equal(unavailable.status, 409);

  assert.equal(await Service.countDocuments({ isActive: true }), 1);
  assert.equal(await ServiceCategory.countDocuments({ isActive: true }), 1);
  assert.equal(await ServiceQuestion.countDocuments({ service: serviceId, isActive: true }), 1);
  assert.equal(await AdminAuditLog.countDocuments({ action: /^catalog\./ }), 7);
  const publishAudit = await AdminAuditLog.findOne({
    action: "catalog.service_updated",
    "metadata.resourceId": serviceId,
  }).lean();
  assert.equal(publishAudit.actor.toString(), superAdminUser._id.toString());
  assert.equal(publishAudit.metadata.before.isActive, false);
  assert.equal(publishAudit.metadata.after.isActive, true);
});
