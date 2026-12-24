import mongoose from "mongoose";
import { StripeWebhookEvent } from "./stripe-webhook-event.model.js";
import { PaymentTransaction } from "./payment-transaction.model.js";
import { PaymentRefund } from "./payment-refund.model.js";
import { Booking } from "../bookings/models/booking.model.js";
import { ProviderProfile } from "../models/provider-profile.model.js";
import { ProviderPayout } from "../providers/provider-payout.model.js";
import { FinancialLedgerEntry } from "./financial-ledger-entry.model.js";
import { createNotification } from "../notifications/notification.service.js";
import { synchronizeStripePayout } from "./payout.service.js";
import {
  applyRefundFailure,
  applyRefundSuccess,
  recordSuccessfulPaymentLedger,
} from "./payments.service.js";
import { confirmBookingPayment } from "../bookings/booking.service.js";
import { getStripeClient } from "./stripe-client.js";
import { scheduleProviderPayout } from "./payout.service.js";

async function findTransaction(paymentIntent) {
  const transactionId = paymentIntent.metadata?.paymentTransactionId;
  if (transactionId && mongoose.isValidObjectId(transactionId)) {
    const transaction = await PaymentTransaction.findOne({
      _id: transactionId,
      booking: paymentIntent.metadata?.bookingId,
    });
    if (transaction) return transaction;
  }
  return PaymentTransaction.findOne({ stripePaymentIntentId: paymentIntent.id });
}

async function recordPaymentFailure(paymentIntent) {
  const transaction = await findTransaction(paymentIntent);
  if (!transaction) return;
  const updated = await PaymentTransaction.findOneAndUpdate(
    {
      _id: transaction._id,
      status: { $in: ["creating", "requires_payment", "processing", "failed"] },
    },
    {
      $set: {
        status: "failed",
        active: false,
        failureCode: paymentIntent.last_payment_error?.code ?? "payment_failed",
      },
    },
    { new: true },
  );
  if (updated) {
    await Booking.updateOne(
      { _id: updated.booking, paymentStatus: "awaiting_payment" },
      { $set: { paymentStatus: "failed" } },
    );
  }
}

async function recordPaymentProcessing(paymentIntent) {
  const transaction = await findTransaction(paymentIntent);
  if (!transaction || ["succeeded", "refunded", "partially_refunded", "disputed"].includes(transaction.status)) return;
  transaction.status = "processing";
  transaction.stripePaymentIntentId = paymentIntent.id;
  transaction.liveMode = Boolean(paymentIntent.livemode);
  await transaction.save();
}

async function refundLatePayment(transaction, paymentIntent) {
  const booking = await Booking.findById(transaction.booking);
  if (!booking) throw new Error("Booking for successful payment no longer exists");
  let refund = await PaymentRefund.findOne({
    paymentTransaction: transaction._id,
    idempotencyKey: `late-payment-${transaction._id}`,
  });
  if (!refund) {
    const reserved = await Booking.findOneAndUpdate(
      {
        _id: booking._id,
        $expr: {
          $lte: [
            { $add: ["$refundPence", { $ifNull: ["$refundPendingPence", 0] }, transaction.amountPence] },
            "$totalPence",
          ],
        },
      },
      { $inc: { refundPendingPence: transaction.amountPence } },
      { new: true },
    );
    if (!reserved) throw new Error("Could not reserve the late payment for automatic refund");
    try {
      refund = await PaymentRefund.create({
        booking: booking._id,
        paymentTransaction: transaction._id,
        idempotencyKey: `late-payment-${transaction._id}`,
        amountPence: transaction.amountPence,
        reason: "cancellation",
        status: "pending",
        recoveryStatus: "pending",
      });
    } catch (error) {
      await Booking.updateOne({ _id: booking._id }, { $inc: { refundPendingPence: -transaction.amountPence } });
      if (error?.code !== 11000) throw error;
      refund = await PaymentRefund.findOne({
        paymentTransaction: transaction._id,
        idempotencyKey: `late-payment-${transaction._id}`,
      });
      if (!refund) throw error;
    }
  }
  const stripe = getStripeClient();
  const stripeRefund = await stripe.refunds.create(
    {
      payment_intent: paymentIntent.id,
      amount: transaction.amountPence,
      reverse_transfer: true,
      refund_application_fee: true,
      reason: "requested_by_customer",
      metadata: { bookingId: booking._id.toString(), paymentRefundId: refund._id.toString() },
    },
    { idempotencyKey: `homix-late-payment-refund-${transaction._id}` },
  );
  refund.stripeRefundId = stripeRefund.id;
  await refund.save();
  if (stripeRefund.status === "succeeded") await applyRefundSuccess(refund, stripeRefund);
  if (stripeRefund.status === "failed") await applyRefundFailure(refund, stripeRefund);
}

async function recordPaymentSuccess(paymentIntent) {
  const transaction = await findTransaction(paymentIntent);
  if (!transaction) return;
  if (
    paymentIntent.amount !== transaction.amountPence ||
    paymentIntent.currency !== "gbp" ||
    !paymentIntent.latest_charge
  ) {
    throw new Error("Stripe payment amount or currency does not match the stored booking snapshot");
  }
  const stripe = getStripeClient();
  const stripeCharge = typeof paymentIntent.latest_charge === "string"
    ? await stripe.charges.retrieve(paymentIntent.latest_charge, {
        expand: ["balance_transaction", "transfer", "application_fee"],
      })
    : paymentIntent.latest_charge;

  if (!["refunded", "partially_refunded", "disputed"].includes(transaction.status)) {
    transaction.status = "succeeded";
  }
  transaction.active = false;
  transaction.stripePaymentIntentId = paymentIntent.id;
  transaction.stripeChargeId = stripeCharge.id;
  transaction.stripeTransferId =
    typeof stripeCharge.transfer === "string" ? stripeCharge.transfer : stripeCharge.transfer?.id;
  transaction.stripeApplicationFeeId =
    typeof stripeCharge.application_fee === "string"
      ? stripeCharge.application_fee
      : stripeCharge.application_fee?.id;
  transaction.liveMode = Boolean(paymentIntent.livemode);
  transaction.succeededAt ??= new Date();
  await transaction.save();
  await recordSuccessfulPaymentLedger(transaction, stripeCharge);

  const booking = await Booking.findById(transaction.booking);
  if (!booking) throw new Error("Booking for successful payment no longer exists");
  if (
    ["cancelled", "expired"].includes(booking.status) ||
    (booking.paymentExpiresAt && booking.paymentExpiresAt <= new Date() && booking.status === "pending_payment")
  ) {
    await refundLatePayment(transaction, paymentIntent);
    return;
  }
  if (booking.status === "disputed") return;
  if (transaction.status === "disputed") return;
  const confirmation = await confirmBookingPayment(booking._id);
  if (confirmation?.late) await refundLatePayment(transaction, paymentIntent);
}

async function reconcileRefund(stripeRefund) {
  const refund = await PaymentRefund.findOne({ stripeRefundId: stripeRefund.id });
  if (!refund) return;
  if (stripeRefund.status === "succeeded") await applyRefundSuccess(refund, stripeRefund);
  else if (stripeRefund.status === "failed" || stripeRefund.status === "canceled") {
    await applyRefundFailure(refund, stripeRefund);
  }
}

async function updateProviderAccount(accountId) {
  if (!accountId) return;
  const profile = await ProviderProfile.findOne({ stripeConnectAccountId: accountId })
    .select("user +stripeConnectAccountId")
    .lean();
  if (!profile) return;
  const stripe = getStripeClient();
  const account = await stripe.v2.core.accounts.retrieve(accountId, {
    include: ["configuration.recipient", "requirements"],
  });
  const active =
    account.configuration?.recipient?.capabilities?.stripe_balance?.stripe_transfers?.status === "active";
  await ProviderProfile.updateOne(
    { user: profile.user },
    { $set: { payoutOnboardingStatus: active ? "verified" : "in_progress" } },
  );
}

async function processEvent(event) {
  const object = event.data?.object;
  switch (event.type) {
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded": {
      const transaction = await PaymentTransaction.findOne({
        _id: object.metadata?.paymentTransactionId,
      });
      if (transaction) {
        transaction.stripeCheckoutSessionId = object.id;
        if (object.payment_intent) transaction.stripePaymentIntentId = object.payment_intent;
        await transaction.save();
      }
      if (object.payment_status === "paid" && object.payment_intent) {
        const stripe = getStripeClient();
        const paymentIntent = await stripe.paymentIntents.retrieve(object.payment_intent, {
          expand: ["latest_charge"],
        });
        await recordPaymentSuccess(paymentIntent);
      }
      return;
    }
    case "checkout.session.async_payment_failed":
    case "payment_intent.payment_failed":
      if (event.type === "payment_intent.payment_failed") await recordPaymentFailure(object);
      else if (mongoose.isValidObjectId(object.metadata?.paymentTransactionId)) {
        const transaction = await PaymentTransaction.findOneAndUpdate(
          {
            _id: object.metadata?.paymentTransactionId,
            status: { $in: ["creating", "requires_payment", "processing", "failed"] },
          },
          {
            $set: {
              status: "failed",
              active: false,
              failureCode: "async_payment_failed",
            },
          },
          { new: true },
        );
        if (transaction) {
          await Booking.updateOne(
            { _id: transaction.booking, paymentStatus: "awaiting_payment" },
            { $set: { paymentStatus: "failed" } },
          );
        }
      }
      return;
    case "checkout.session.expired": {
      await PaymentTransaction.updateOne(
        {
          stripeCheckoutSessionId: object.id,
          status: { $in: ["creating", "requires_payment", "processing", "failed"] },
        },
        { $set: { status: "cancelled", active: false } },
      );
      return;
    }
    case "payment_intent.processing":
      await recordPaymentProcessing(object);
      return;
    case "payment_intent.succeeded":
      await recordPaymentSuccess(object);
      return;
    case "refund.created":
    case "refund.updated":
      await reconcileRefund(object);
      return;
    case "charge.refunded":
      for (const refund of object.refunds?.data ?? []) {
        await reconcileRefund(refund);
      }
      return;
    case "payout.created":
    case "payout.updated":
    case "payout.paid":
    case "payout.failed":
      if (event.account) await synchronizeStripePayout(object, event.account);
      return;
    case "transfer.created": {
      const payout = await ProviderPayout.findById(object.metadata?.homixProviderPayoutId);
      if (!payout) return;
      const transactionId = object.metadata?.homixPaymentTransactionId;
      const transfer = payout.transfers.find(
        (item) => item.paymentTransaction.toString() === transactionId,
      );
      if (!transfer) throw new Error("Stripe transfer does not match a provider payout item");
      transfer.stripeTransferId = object.id;
      payout.markModified("transfers");
      await payout.save();
      await FinancialLedgerEntry.updateOne(
        { entryType: "provider_share", sourceId: object.id },
        {
          $setOnInsert: {
            booking: payout.booking,
            paymentTransaction: transfer.paymentTransaction,
            provider: payout.provider,
            entryType: "provider_share",
            amountPence: object.amount,
            direction: "debit",
            currency: "GBP",
            sourceId: object.id,
            recordedAt: new Date(),
            metadata: { kind: "provider_transfer" },
          },
        },
        { upsert: true },
      );
      return;
    }
    case "account.updated":
      await updateProviderAccount(object.id);
      return;
    case "v2.core.account.updated":
    case "v2.core.account[configuration.recipient].capability_status_updated":
      await updateProviderAccount(object.id ?? event.related_object?.id);
      return;
    case "balance.available": {
      if (!event.account) return;
      const profile = await ProviderProfile.findOne({ stripeConnectAccountId: event.account }).select("user").lean();
      if (!profile) return;
      const pendingPayouts = await ProviderPayout.find({
        provider: profile.user,
        booking: { $exists: true },
        status: "pending",
        stripePayoutId: { $exists: false },
      });
      const { schedulePayoutRelease } = await import("./payout-queue.js");
      for (const payout of pendingPayouts) await schedulePayoutRelease(payout);
      return;
    }
    case "charge.dispute.created": {
      const transaction = await PaymentTransaction.findOne({ stripePaymentIntentId: object.payment_intent });
      if (!transaction) return;
      transaction.status = "disputed";
      await transaction.save();
      const booking = await Booking.findById(transaction.booking);
      if (booking) {
        await createNotification({
          user: booking.customer,
          dedupeKey: `stripe-dispute-${object.id}-customer`,
          type: "payment.dispute_opened",
          title: "Payment dispute opened",
          message: "Your card issuer opened a dispute for this booking. Contact support if you need help.",
          resourceType: "booking",
          resourceId: booking._id,
        });
        if (booking.provider) {
          await createNotification({
            user: booking.provider,
            dedupeKey: `stripe-dispute-${object.id}-provider`,
            type: "payment.dispute_opened",
            title: "Payment dispute opened",
            message: "A payment dispute was opened for this booking. Contact Homix support for next steps.",
            resourceType: "booking",
            resourceId: booking._id,
          });
        }
      }
      return;
    }
    case "charge.dispute.closed": {
      const transaction = await PaymentTransaction.findOne({ stripePaymentIntentId: object.payment_intent });
      if (!transaction) return;
      if (object.status === "won") {
        transaction.status = "succeeded";
        await transaction.save();
        const booking = await Booking.findById(transaction.booking);
        if (booking?.status === "completed") await scheduleProviderPayout(booking);
      } else {
        await FinancialLedgerEntry.updateOne(
          { entryType: "adjustment", sourceId: object.id },
          {
            $setOnInsert: {
              booking: transaction.booking,
              paymentTransaction: transaction._id,
              provider: transaction.provider,
              entryType: "adjustment",
              amountPence: object.amount,
              direction: "debit",
              currency: "GBP",
              sourceId: object.id,
              recordedAt: new Date(),
              metadata: { kind: "stripe_dispute_loss" },
            },
          },
          { upsert: true },
        );
        const payout = await ProviderPayout.findOne({
          booking: transaction.booking,
          "transfers.paymentTransaction": transaction._id,
        });
        const transfer = payout?.transfers.find(
          (item) => item.paymentTransaction.toString() === transaction._id.toString(),
        );
        if (transfer?.stripeTransferId) {
          const providerShare = transaction.amountPence - transaction.commissionPence;
          const amountToReverse = Math.floor(
            (providerShare * Math.min(object.amount, transaction.amountPence)) /
              transaction.amountPence,
          );
          if (amountToReverse > 0) {
            const stripe = getStripeClient();
            const reversal = await stripe.transfers.createReversal(
              transfer.stripeTransferId,
              {
                amount: amountToReverse,
                metadata: { stripeDisputeId: object.id },
              },
              { idempotencyKey: `homix-dispute-reversal-${object.id}` },
            );
            await FinancialLedgerEntry.updateOne(
              { entryType: "adjustment", sourceId: reversal.id },
              {
                $setOnInsert: {
                  booking: transaction.booking,
                  paymentTransaction: transaction._id,
                  provider: transaction.provider,
                  entryType: "adjustment",
                  amountPence: amountToReverse,
                  direction: "credit",
                  currency: "GBP",
                  sourceId: reversal.id,
                  recordedAt: new Date(),
                  metadata: { kind: "stripe_dispute_transfer_recovery", disputeId: object.id },
                },
              },
              { upsert: true },
            );
          }
        }
      }
      return;
    }
    default:
      return;
  }
}

export async function processStripeWebhookEvent(event) {
  let record;
  try {
    record = await StripeWebhookEvent.create({
      eventId: event.id,
      type: event.type,
      account: event.account,
      liveMode: Boolean(event.livemode),
      eventCreatedAt: event.created ? new Date(event.created * 1000) : undefined,
      status: "processing",
      attempts: 1,
    });
  } catch (error) {
    if (error?.code !== 11000) throw error;
    record = await StripeWebhookEvent.findOne({ eventId: event.id });
    if (record?.status === "processed") return { duplicate: true };
    const claimed = await StripeWebhookEvent.findOneAndUpdate(
      {
        eventId: event.id,
        $or: [
          { status: "failed" },
          { status: "processing", updatedAt: { $lt: new Date(Date.now() - 5 * 60 * 1000) } },
        ],
      },
      { $set: { status: "processing", lastError: undefined }, $inc: { attempts: 1 } },
      { new: true },
    );
    if (!claimed) throw new Error("Stripe event is already being processed");
    record = claimed;
  }

  try {
    await processEvent(event);
    await StripeWebhookEvent.updateOne(
      { _id: record._id, status: "processing" },
      { $set: { status: "processed", processedAt: new Date(), lastError: undefined } },
    );
    return { duplicate: false };
  } catch (error) {
    await StripeWebhookEvent.updateOne(
      { _id: record._id },
      { $set: { status: "failed", lastError: error.message.slice(0, 1000) } },
    );
    throw error;
  }
}
