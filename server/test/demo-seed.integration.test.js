import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import bcrypt from "bcryptjs";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import request from "supertest";
import { createApp } from "../src/app.js";
import { Booking } from "../src/bookings/models/booking.model.js";
import { BookingEstimate } from "../src/bookings/models/booking-estimate.model.js";
import { BookingSchedule } from "../src/bookings/models/booking-schedule.model.js";
import { ProviderAvailability } from "../src/bookings/models/provider-availability.model.js";
import { ServiceAddon } from "../src/catalog/models/service-addon.model.js";
import { ServiceArea } from "../src/catalog/models/service-area.model.js";
import { PricingRule } from "../src/catalog/models/pricing-rule.model.js";
import { Service } from "../src/catalog/models/service.model.js";
import { ServiceCategory } from "../src/catalog/models/service-category.model.js";
import { ServiceQuestion } from "../src/catalog/models/service-question.model.js";
import { PricingEstimate } from "../src/catalog/models/pricing-estimate.model.js";
import { ContentItem } from "../src/cms/content-item.model.js";
import { BookingDispute } from "../src/disputes/booking-dispute.model.js";
import { FinancialLedgerEntry } from "../src/payments/financial-ledger-entry.model.js";
import { PaymentTransaction } from "../src/payments/payment-transaction.model.js";
import { ProviderProfile } from "../src/models/provider-profile.model.js";
import { ProviderDocument } from "../src/providers/provider-document.model.js";
import { User } from "../src/models/user.model.js";
import { Review } from "../src/reviews/review.model.js";
import { SupportTicket } from "../src/support/support-ticket.model.js";
import { seedDemoData } from "../src/scripts/demo-seed-data.js";

let mongo;
const app = createApp();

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

test("full local demo seed is complete, payment-free, and idempotent", async () => {
  const password = "LocalDemoPassword2026";
  const firstRun = await seedDemoData({ password });

  assert.equal(firstRun.categories, 3);
  assert.equal(firstRun.services, 15);
  assert.equal(firstRun.demoUsers, 5);
  assert.equal(firstRun.bookings, 3);
  assert.equal(firstRun.financialRecords, 0);
  assert.equal(await Service.countDocuments({ isActive: true }), 15);
  assert.equal(await PricingRule.countDocuments({ isActive: true }), 15);
  assert.equal(await ServiceArea.countDocuments({ isActive: true }), 135);
  assert.equal(await ProviderAvailability.countDocuments({}), 3);
  assert.equal(await ProviderDocument.countDocuments({ kind: "identity", reviewStatus: "approved" }), 3);
  assert.equal(await BookingEstimate.countDocuments({}), 3);
  assert.equal(await PricingEstimate.countDocuments({}), 3);
  assert.equal(await Review.countDocuments({ status: "published" }), 1);
  assert.equal(await BookingDispute.countDocuments({ status: "under_review" }), 1);
  assert.equal(await SupportTicket.countDocuments({}), 2);
  assert.equal(await ContentItem.countDocuments({}), 12);
  assert.ok(await ServiceQuestion.countDocuments({ isActive: true }) >= 75);
  assert.ok(await ServiceAddon.countDocuments({ isActive: true }) >= 20);
  assert.ok(await BookingSchedule.countDocuments({}) > 0);

  const customer = await User.findOne({ email: "demo.customer@homix.test" }).select("+passwordHash");
  assert.equal(await bcrypt.compare(password, customer.passwordHash), true);
  assert.equal(customer.status, "active");
  const bookingEstimate = await BookingEstimate.findOne();
  assert.ok(Array.isArray(bookingEstimate.breakdown.breakdown.items));
  assert.ok(Array.isArray(bookingEstimate.breakdown.fees));
  assert.equal(await Booking.countDocuments({ paymentStatus: "not_required" }), 3);
  assert.equal(await PaymentTransaction.countDocuments({}), 0);
  assert.equal(await FinancialLedgerEntry.countDocuments({}), 0);

  const agent = request.agent(app);
  const csrf = await agent.get("/api/v1/auth/csrf");
  const login = await agent
    .post("/api/v1/auth/login")
    .set("x-csrf-token", csrf.body.data.csrfToken)
    .send({ email: customer.email, password });
  assert.equal(login.status, 200);
  const upcoming = await Booking.findOne({ customer: customer._id, status: "provider_assigned" });
  const detail = await agent.get(`/api/v1/bookings/${upcoming._id}`);
  assert.equal(detail.status, 200);
  assert.ok(Array.isArray(detail.body.data.estimate.breakdown.breakdown.items));
  assert.ok(Array.isArray(detail.body.data.estimate.breakdown.fees));

  await User.create({
    email: "keep-existing@homix.test",
    displayName: "Existing local record",
    passwordHash: await bcrypt.hash(password, 4),
    role: "customer",
    status: "active",
  });
  const secondRun = await seedDemoData({ password });

  assert.deepEqual(secondRun, firstRun);
  assert.equal(await Service.countDocuments({}), 15);
  assert.equal(await Booking.countDocuments({}), 3);
  assert.equal(await ContentItem.countDocuments({}), 12);
  assert.ok(await User.exists({ email: "keep-existing@homix.test" }));
  assert.ok(await ProviderProfile.exists({ businessName: "North Star Cleaning Demo" }));
});
