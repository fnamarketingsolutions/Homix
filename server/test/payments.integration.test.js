import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import request from "supertest";
import { createApp } from "../src/app.js";
import { Booking } from "../src/bookings/models/booking.model.js";
import { User } from "../src/models/user.model.js";
import { ProviderProfile } from "../src/models/provider-profile.model.js";
import { ProviderPayout } from "../src/providers/provider-payout.model.js";
import { PaymentRefund } from "../src/payments/payment-refund.model.js";
import { PaymentTransaction } from "../src/payments/payment-transaction.model.js";
import { createBookingCheckout, requestBookingRefund } from "../src/payments/payments.service.js";
import { setStripeClientForTests } from "../src/payments/stripe-client.js";
import { synchronizeStripePayout } from "../src/payments/payout.service.js";
import { processStripeWebhookEvent } from "../src/payments/stripe-webhook.service.js";
import { StripeWebhookEvent } from "../src/payments/stripe-webhook-event.model.js";

const app = createApp();
let mongo;
let customer;
let refundCalls;
let checkoutCalls;

before(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  await Promise.all(Object.values(mongoose.models).map((model) => model.init()));
});

beforeEach(async () => {
  await Promise.all(Object.values(mongoose.models).map((model) => model.deleteMany({})));
  customer = await User.create({
    email: "payments-customer@example.test",
    displayName: "Payments Customer",
    passwordHash: "unused-test-hash",
    role: "customer",
    status: "active",
  });
  refundCalls = [];
  checkoutCalls = [];
  setStripeClientForTests({
    checkout: {
      sessions: {
        create: async (params, options) => {
          checkoutCalls.push({ params, options });
          return {
            id: `cs_test_${checkoutCalls.length}`,
            url: `https://checkout.stripe.test/session/${checkoutCalls.length}`,
            expires_at: Math.floor(Date.now() / 1000) + 1800,
            livemode: false,
          };
        },
      },
    },
    refunds: {
      create: async (params, options) => {
        refundCalls.push({ params, options });
        return { id: `re_test_${refundCalls.length}`, status: "pending" };
      },
    },
  });
});

after(async () => {
  await mongoose.disconnect();
  await mongo?.stop();
});

test("checkout charges the stored booking total and reuses an active checkout session", async () => {
  const booking = await Booking.create({
    customer: customer._id,
    provider: new mongoose.Types.ObjectId(),
    service: new mongoose.Types.ObjectId(),
    category: new mongoose.Types.ObjectId(),
    bookingEstimate: new mongoose.Types.ObjectId(),
    idempotencyKey: "checkout-booking",
    status: "pending_payment",
    paymentStatus: "awaiting_payment",
    paymentExpiresAt: new Date(Date.now() + 30 * 60_000),
    startAt: new Date("2026-07-01T10:00:00Z"),
    endAt: new Date("2026-07-01T11:00:00Z"),
    durationMinutes: 60,
    bufferMinutes: 0,
    totalPence: 6500,
    commissionPence: 650,
    providerEarningsPence: 5850,
    cancellationPolicyVersion: 1,
  });

  const first = await createBookingCheckout(customer._id, booking._id.toString(), "checkout-key-1");
  const duplicate = await createBookingCheckout(customer._id, booking._id.toString(), "checkout-key-2");

  assert.equal(checkoutCalls.length, 1);
  assert.equal(checkoutCalls[0].params.line_items[0].price_data.unit_amount, 6500);
  assert.equal(checkoutCalls[0].params.line_items[0].price_data.currency, "gbp");
  assert.equal(checkoutCalls[0].params.payment_intent_data.transfer_group, booking._id.toString());
  assert.equal(checkoutCalls[0].options.idempotencyKey, `homix-checkout-${first.transactionId}`);
  assert.equal(duplicate.url, first.url);
  const transaction = await PaymentTransaction.findOne({ booking: booking._id });
  assert.equal(transaction.amountPence, 6500);
  assert.equal(transaction.status, "requires_payment");
});

test("full refund request allocates across every successful charge idempotently", async () => {
  const booking = await Booking.create({
    customer: customer._id,
    provider: new mongoose.Types.ObjectId(),
    service: new mongoose.Types.ObjectId(),
    category: new mongoose.Types.ObjectId(),
    bookingEstimate: new mongoose.Types.ObjectId(),
    idempotencyKey: "booking-test-key",
    status: "completed",
    paymentStatus: "paid",
    startAt: new Date("2026-07-01T10:00:00Z"),
    endAt: new Date("2026-07-01T11:00:00Z"),
    durationMinutes: 60,
    bufferMinutes: 0,
    totalPence: 8000,
    commissionPence: 800,
    providerEarningsPence: 7200,
    cancellationPolicyVersion: 1,
  });
  const first = await PaymentTransaction.create({
    booking: booking._id,
    customer: customer._id,
    provider: booking.provider,
    idempotencyKey: "payment-first",
    amountPence: 5000,
    commissionPence: 500,
    active: false,
    status: "succeeded",
    stripePaymentIntentId: "pi_test_first",
  });
  const second = await PaymentTransaction.create({
    booking: booking._id,
    customer: customer._id,
    provider: booking.provider,
    idempotencyKey: "payment-second",
    amountPence: 3000,
    commissionPence: 300,
    active: false,
    status: "succeeded",
    stripePaymentIntentId: "pi_test_second",
  });
  const actor = { _id: new mongoose.Types.ObjectId() };
  const requestInfo = { ip: "127.0.0.1", get: () => "payments test" };

  const result = await requestBookingRefund(
    actor,
    booking._id.toString(),
    { reason: "requested_by_customer" },
    "refund-batch-1",
    requestInfo,
  );

  assert.equal(result.refunds.length, 2);
  assert.deepEqual(
    result.refunds.map((refund) => [refund.paymentTransaction.toString(), refund.amountPence]),
    [[first._id.toString(), 5000], [second._id.toString(), 3000]],
  );
  assert.deepEqual(refundCalls.map((call) => call.params.payment_intent), ["pi_test_first", "pi_test_second"]);
  assert.equal((await Booking.findById(booking._id)).refundPendingPence, 8000);

  const retry = await requestBookingRefund(
    actor,
    booking._id.toString(),
    { reason: "requested_by_customer" },
    "refund-batch-1",
    requestInfo,
  );
  assert.equal(retry.refunds.length, 2);
  assert.equal(refundCalls.length, 2);
  assert.equal(await PaymentRefund.countDocuments({ batchIdempotencyKey: "refund-batch-1" }), 2);
});

test("Stripe webhook event IDs are persisted and duplicate deliveries are skipped", async () => {
  const event = {
    id: "evt_idempotency_test",
    type: "unhandled.test_event",
    livemode: false,
    created: Math.floor(Date.now() / 1000),
    data: { object: {} },
  };

  assert.deepEqual(await processStripeWebhookEvent(event), { duplicate: false });
  assert.deepEqual(await processStripeWebhookEvent(event), { duplicate: true });
  const record = await StripeWebhookEvent.findOne({ eventId: event.id });
  assert.equal(record.status, "processed");
  assert.equal(record.attempts, 1);
});

test("stale Stripe payout events cannot overwrite a newer payout attempt", async () => {
  const provider = await User.create({
    email: "payments-provider@example.test",
    displayName: "Payments Provider",
    passwordHash: "unused-test-hash",
    role: "provider",
    status: "active",
  });
  const connectedAccountId = "acct_test_provider";
  await ProviderProfile.create({ user: provider._id, stripeConnectAccountId: connectedAccountId });
  const payout = await ProviderPayout.create({
    provider: provider._id,
    booking: new mongoose.Types.ObjectId(),
    amountPence: 3000,
    status: "pending",
    stripePayoutId: "po_current",
    stripePayoutHistory: ["po_old"],
    payoutAttemptCount: 1,
  });

  await synchronizeStripePayout(
    {
      id: "po_old",
      status: "failed",
      metadata: { homixProviderPayoutId: payout._id.toString() },
    },
    connectedAccountId,
  );

  const unchanged = await ProviderPayout.findById(payout._id);
  assert.equal(unchanged.status, "pending");
  assert.equal(unchanged.stripePayoutId, "po_current");
});

test("Stripe webhook endpoint rejects unsigned payloads", async () => {
  const response = await request(app)
    .post("/api/v1/webhooks/stripe")
    .set("content-type", "application/json")
    .send({ id: "evt_unsigned", type: "unhandled.test_event", data: { object: {} } });

  assert.equal(response.status, 400);
  assert.equal(response.body.success, false);
});
