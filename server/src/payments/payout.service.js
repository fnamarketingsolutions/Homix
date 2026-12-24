import mongoose from "mongoose";
import { config } from "../config/env.js";
import { Booking } from "../bookings/models/booking.model.js";
import { ProviderProfile } from "../models/provider-profile.model.js";
import { ProviderPayout } from "../providers/provider-payout.model.js";
import { PaymentTransaction } from "./payment-transaction.model.js";
import { PaymentRefund } from "./payment-refund.model.js";
import { FinancialLedgerEntry } from "./financial-ledger-entry.model.js";
import { HttpError } from "../utils/http-error.js";
import { getStripeClient } from "./stripe-client.js";
import { schedulePayoutRelease } from "./payout-queue.js";
import { createNotification } from "../notifications/notification.service.js";
import { AdminAuditLog } from "../models/admin-audit-log.model.js";

const hour = 60 * 60 * 1000;

export async function scheduleProviderPayout(booking) {
  const successfulPayment = await PaymentTransaction.exists({
    booking: booking._id,
    status: { $in: ["succeeded", "partially_refunded"] },
  });
  if (!successfulPayment || booking.providerEarningsPence <= 0) return null;

  const availableAt = new Date(
    (booking.completedAt ?? new Date()).getTime() + config.CONNECT_PAYOUT_RELEASE_DELAY_HOURS * hour,
  );
  let payout;
  try {
    payout = await ProviderPayout.create({
      provider: booking.provider,
      booking: booking._id,
      amountPence: booking.providerEarningsPence,
      currency: "GBP",
      status: "pending",
      availableAt,
    });
  } catch (error) {
    if (error?.code !== 11000) throw error;
    payout = await ProviderPayout.findOne({ booking: booking._id });
    if (!payout) throw error;
  }
  const queued = await schedulePayoutRelease(payout);
  if (!queued) {
    console.warn(`Provider payout ${payout._id} remains pending because Redis is not configured`);
  }
  return payout;
}

export async function processProviderPayout(payoutId) {
  const payout = await ProviderPayout.findById(payoutId);
  if (!payout || payout.status !== "pending" || payout.stripePayoutId) return payout;
  if (payout.availableAt && payout.availableAt > new Date()) {
    await schedulePayoutRelease(payout);
    return payout;
  }
  const booking = await Booking.findById(payout.booking);
  if (!booking || booking.status !== "completed" || !["paid", "partially_refunded"].includes(booking.paymentStatus)) {
    payout.status = "cancelled";
    payout.failureCode = "booking_not_payout_eligible";
    await payout.save();
    return payout;
  }
  const profile = await ProviderProfile.findOne({ user: payout.provider })
    .select("+stripeConnectAccountId stripePayoutScheduleManual payoutOnboardingStatus")
    .lean();
  if (!profile?.stripeConnectAccountId || !profile.stripePayoutScheduleManual || profile.payoutOnboardingStatus !== "verified") {
    throw new HttpError(409, "Provider Stripe onboarding is not complete for payouts");
  }
  const stripe = getStripeClient();
  const transactions = await PaymentTransaction.find({
    booking: booking._id,
    status: { $in: ["succeeded", "partially_refunded", "refunded"] },
  });
  if (await PaymentTransaction.exists({ booking: booking._id, status: "disputed" })) {
    throw new Error("Provider transfer is paused while a Stripe dispute is open");
  }
  let totalProviderShare = 0;
  for (const transaction of transactions) {
    const [refunds] = await PaymentRefund.aggregate([
      { $match: { paymentTransaction: transaction._id, status: "succeeded" } },
      { $group: { _id: null, total: { $sum: "$amountPence" } } },
    ]);
    const netPaid = Math.max(0, transaction.amountPence - (refunds?.total ?? 0));
    const providerShare = transaction.amountPence - transaction.commissionPence;
    const transferAmount = transaction.amountPence
      ? Math.floor((providerShare * netPaid) / transaction.amountPence)
      : 0;
    totalProviderShare += transferAmount;
    if (transferAmount < 1) continue;

    let transfer = payout.transfers.find(
      (item) => item.paymentTransaction.toString() === transaction._id.toString(),
    );
    if (transfer?.stripeTransferId) continue;
    if (!transfer) {
      transfer = { paymentTransaction: transaction._id, amountPence: transferAmount };
      payout.transfers.push(transfer);
    } else {
      transfer.amountPence = transferAmount;
    }

    const stripeTransfer = await stripe.transfers.create(
      {
        amount: transferAmount,
        currency: "gbp",
        destination: profile.stripeConnectAccountId,
        source_transaction: transaction.stripeChargeId,
        transfer_group: booking._id.toString(),
        metadata: {
          homixProviderPayoutId: payout._id.toString(),
          homixBookingId: booking._id.toString(),
          homixPaymentTransactionId: transaction._id.toString(),
        },
      },
      { idempotencyKey: `homix-provider-transfer-${payout._id}-${transaction._id}` },
    );
    transfer.stripeTransferId = stripeTransfer.id;
    payout.markModified("transfers");
    await payout.save();
    await FinancialLedgerEntry.updateOne(
      { entryType: "provider_share", sourceId: stripeTransfer.id },
      {
        $setOnInsert: {
          booking: booking._id,
          paymentTransaction: transaction._id,
          provider: payout.provider,
          entryType: "provider_share",
          amountPence: transferAmount,
          direction: "debit",
          currency: "GBP",
          sourceId: stripeTransfer.id,
          recordedAt: new Date(),
          metadata: { kind: "provider_transfer" },
        },
      },
      { upsert: true },
    );
  }
  payout.amountPence = totalProviderShare;
  await payout.save();
  if (totalProviderShare < 1) {
    payout.status = "cancelled";
    payout.failureCode = "no_provider_share_due";
    await payout.save();
    return payout;
  }

  const balance = await stripe.balance.retrieve({}, { stripeAccount: profile.stripeConnectAccountId });
  const availablePence = (balance.available ?? [])
    .filter((item) => item.currency === "gbp")
    .reduce((sum, item) => sum + item.amount, 0);
  if (availablePence < payout.amountPence) {
    throw new Error("Connected account has insufficient available balance for this payout");
  }

  const stripePayout = await stripe.payouts.create(
    {
      amount: payout.amountPence,
      currency: "gbp",
      metadata: {
        homixProviderPayoutId: payout._id.toString(),
        homixBookingId: booking._id.toString(),
      },
    },
    {
      stripeAccount: profile.stripeConnectAccountId,
      idempotencyKey: `homix-provider-payout-${payout._id}-${payout.payoutAttemptCount ?? 0}`,
    },
  );
  const updated = await ProviderPayout.findOneAndUpdate(
    { _id: payout._id, status: { $nin: ["paid", "failed", "cancelled"] } },
    {
      $set: {
        stripePayoutId: stripePayout.id,
        status: stripePayout.status === "in_transit" ? "processing" : "pending",
        externalReference: stripePayout.id,
        failureCode: undefined,
      },
    },
    { new: true },
  );
  return updated ?? ProviderPayout.findById(payout._id);
}

export async function retryProviderPayout(payoutId) {
  const payout = await ProviderPayout.findById(payoutId);
  if (!payout || payout.status !== "pending" || payout.stripePayoutId) return;
  payout.availableAt = new Date(Date.now() + 4 * hour);
  await payout.save();
  const queued = await schedulePayoutRelease(payout);
  if (!queued) console.warn(`Provider payout ${payout._id} remains pending because Redis is not configured`);
}

export async function retryFailedProviderPayout(payoutId, actor, request) {
  if (!mongoose.isValidObjectId(payoutId)) throw new HttpError(400, "Invalid payout identifier");
  if (!config.REDIS_URL) throw new HttpError(503, "Redis is required to safely retry provider payouts");
  const payout = await ProviderPayout.findById(payoutId);
  if (!payout) throw new HttpError(404, "Payout not found");
  if (payout.status !== "failed") throw new HttpError(409, "Only failed payouts can be retried");

  const profile = await ProviderProfile.findOne({ user: payout.provider })
    .select("+stripeConnectAccountId stripePayoutScheduleManual payoutOnboardingStatus")
    .lean();
  if (!profile?.stripeConnectAccountId || !profile.stripePayoutScheduleManual || profile.payoutOnboardingStatus !== "verified") {
    throw new HttpError(409, "Provider Stripe onboarding must be active before retrying this payout");
  }

  const retried = await ProviderPayout.findOneAndUpdate(
    { _id: payout._id, status: "failed" },
    {
      $push: payout.stripePayoutId ? { stripePayoutHistory: payout.stripePayoutId } : {},
      $unset: { stripePayoutId: 1, externalReference: 1, failureCode: 1 },
      $set: { status: "pending", availableAt: new Date() },
      $inc: { payoutAttemptCount: 1 },
    },
    { new: true },
  );
  if (!retried) throw new HttpError(409, "Payout status changed before retry");
  await AdminAuditLog.create({
    actor: actor._id,
    action: "payment.payout_retry_requested",
    metadata: {
      payoutId: retried._id.toString(),
      providerId: retried.provider.toString(),
      amountPence: retried.amountPence,
    },
    ipAddress: request.ip?.slice(0, 64),
    userAgent: request.get("user-agent")?.slice(0, 500),
  });
  try {
    const queued = await schedulePayoutRelease(retried);
    if (!queued) throw new HttpError(503, "Redis is required to safely retry provider payouts");
  } catch (error) {
    const restoreUpdate = {
      $set: {
        status: "failed",
        availableAt: payout.availableAt,
        stripePayoutHistory: payout.stripePayoutHistory,
        payoutAttemptCount: payout.payoutAttemptCount,
        failureCode: payout.failureCode,
      },
      $unset: { externalReference: 1 },
    };
    if (payout.stripePayoutId) restoreUpdate.$set.stripePayoutId = payout.stripePayoutId;
    else restoreUpdate.$unset.stripePayoutId = 1;
    await ProviderPayout.updateOne(
      { _id: retried._id, status: "pending", payoutAttemptCount: retried.payoutAttemptCount },
      restoreUpdate,
    );
    throw error;
  }
  return retried;
}

export async function synchronizeStripePayout(stripePayout, connectedAccountId) {
  const profile = await ProviderProfile.findOne({ stripeConnectAccountId: connectedAccountId })
    .select("user")
    .lean();
  if (!profile) return;
  const payout = await ProviderPayout.findOne({
    provider: profile.user,
    $or: [
      { stripePayoutId: stripePayout.id },
      { _id: stripePayout.metadata?.homixProviderPayoutId },
    ],
  });
  if (!payout) return;
  if (payout.stripePayoutHistory.includes(stripePayout.id)) return;
  if (payout.stripePayoutId && payout.stripePayoutId !== stripePayout.id) return;

  const status = {
    pending: "pending",
    in_transit: "processing",
    paid: "paid",
    failed: "failed",
    canceled: "cancelled",
  }[stripePayout.status];
  if (!status) throw new Error(`Unsupported Stripe payout status: ${stripePayout.status}`);

  const wasPaid = payout.status === "paid";
  if (wasPaid || ["failed", "cancelled"].includes(payout.status)) return;
  payout.status = status;
  payout.stripePayoutId = stripePayout.id;
  payout.externalReference = stripePayout.id;
  payout.failureCode = stripePayout.failure_code ?? undefined;
  payout.paidAt = status === "paid" ? new Date() : undefined;
  await payout.save();
  if (status === "paid") {
    await FinancialLedgerEntry.updateOne(
      { entryType: "payout", sourceId: stripePayout.id },
      {
        $setOnInsert: {
          booking: payout.booking,
          provider: payout.provider,
          entryType: "payout",
          amountPence: payout.amountPence,
          currency: payout.currency,
          sourceId: stripePayout.id,
          recordedAt: new Date(),
          metadata: { status },
        },
      },
      { upsert: true },
    );
  }
  if (status === "failed" && !wasPaid) {
    await createNotification({
      user: payout.provider,
      dedupeKey: `payout-failed-${stripePayout.id}`,
      type: "payout.failed",
      title: "Payout failed",
      message: "Your Stripe payout could not be completed. Review your payout details in Stripe and contact support if needed.",
      resourceType: "booking",
      resourceId: payout.booking,
    });
  }
  if (status === "paid") {
    await createNotification({
      user: payout.provider,
      dedupeKey: `payout-paid-${stripePayout.id}`,
      type: "payout.paid",
      title: "Payout sent",
      message: `Stripe reports a payout of £${(payout.amountPence / 100).toFixed(2)} as paid.`,
      resourceType: "booking",
      resourceId: payout.booking,
    });
  }
}
