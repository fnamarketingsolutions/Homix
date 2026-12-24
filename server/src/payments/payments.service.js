import mongoose from "mongoose";
import { config } from "../config/env.js";
import { User } from "../models/user.model.js";
import { ProviderProfile } from "../models/provider-profile.model.js";
import { Booking } from "../bookings/models/booking.model.js";
import { PaymentTransaction } from "./payment-transaction.model.js";
import { PaymentRefund } from "./payment-refund.model.js";
import { FinancialLedgerEntry } from "./financial-ledger-entry.model.js";
import { ProviderPayout } from "../providers/provider-payout.model.js";
import { AdminAuditLog } from "../models/admin-audit-log.model.js";
import { HttpError } from "../utils/http-error.js";
import { getStripeClient } from "./stripe-client.js";
import { createNotification } from "../notifications/notification.service.js";
import { recoverProviderTransfer } from "./transfer-recovery.js";

function assertObjectId(value, label) {
  if (!mongoose.isValidObjectId(value)) throw new HttpError(400, `Invalid ${label} identifier`);
}

function bookingReturnUrl(bookingId, status) {
  return new URL(`/bookings/${bookingId}?payment=${status}`, config.CLIENT_URL).toString();
}

function stripeUserError(error) {
  if (error?.type?.startsWith("Stripe")) {
    console.error("Stripe request failed:", {
      type: error.type,
      code: error.code,
      requestId: error.requestId,
    });
    throw new HttpError(502, "Stripe could not complete this request. Please try again or contact support.");
  }
  throw error;
}

export async function createProviderOnboardingLink(providerId) {
  const [user, profile] = await Promise.all([
    User.findOne({ _id: providerId, role: "provider" }).select("email displayName"),
    ProviderProfile.findOne({ user: providerId }).select("+stripeConnectAccountId"),
  ]);
  if (!user || !profile) throw new HttpError(404, "Provider profile not found");
  if (!user.email) throw new HttpError(409, "Add an email address before starting payout onboarding");

  const stripe = getStripeClient();
  let accountId = profile.stripeConnectAccountId;
  try {
    if (!accountId) {
      const account = await stripe.v2.core.accounts.create(
        {
          contact_email: user.email,
          display_name: profile.businessName || user.displayName,
          identity: { country: "gb" },
          dashboard: "express",
          defaults: {
            currency: "gbp",
            responsibilities: {
              fees_collector: "application",
              losses_collector: "application",
            },
          },
          configuration: {
            recipient: {
              capabilities: {
                stripe_balance: {
                  stripe_transfers: { requested: true },
                },
              },
            },
          },
          include: ["configuration.recipient", "identity", "requirements"],
        },
        { idempotencyKey: `homix-connect-provider-${providerId}` },
      );
      accountId = account.id;
      profile.stripeConnectAccountId = accountId;
      profile.payoutOnboardingStatus = "in_progress";
      await profile.save();
    }

    await stripe.balanceSettings.update(
      { payments: { payouts: { schedule: { interval: "manual" } } } },
      { stripeAccount: accountId },
    );
    profile.stripePayoutScheduleManual = true;
    await profile.save();

    const providerUrl = new URL("/earnings?stripe=refresh", config.PROVIDER_URL).toString();
    const accountLink = await stripe.v2.core.accountLinks.create({
      account: accountId,
      use_case: {
        type: "account_onboarding",
        account_onboarding: {
          refresh_url: providerUrl,
          return_url: new URL("/earnings?stripe=return", config.PROVIDER_URL).toString(),
          collection_options: { fields: "eventually_due" },
        },
      },
    });
    return { url: accountLink.url, expiresAt: accountLink.expires_at };
  } catch (error) {
    stripeUserError(error);
  }
}

export async function getProviderPaymentStatus(providerId) {
  const profile = await ProviderProfile.findOne({ user: providerId })
    .select("+stripeConnectAccountId")
    .lean();
  if (!profile) throw new HttpError(404, "Provider profile not found");
  if (!profile.stripeConnectAccountId) {
    return {
      onboardingStatus: "not_started",
      payoutsEnabled: false,
      manualPayoutsConfigured: false,
      requirements: [],
    };
  }

  const stripe = getStripeClient();
  try {
    const account = await stripe.v2.core.accounts.retrieve(profile.stripeConnectAccountId, {
      include: ["configuration.recipient", "requirements"],
    });
    const transferStatus =
      account.configuration?.recipient?.capabilities?.stripe_balance?.stripe_transfers?.status;
    const payoutsEnabled = transferStatus === "active";
    await ProviderProfile.updateOne(
      { user: providerId },
      { $set: { payoutOnboardingStatus: payoutsEnabled ? "verified" : "in_progress" } },
    );
    return {
      onboardingStatus: payoutsEnabled ? "verified" : "in_progress",
      payoutsEnabled,
      manualPayoutsConfigured: Boolean(profile.stripePayoutScheduleManual),
      requirements: account.requirements?.entries?.map((entry) => ({
        requirement: entry.requirement,
        status: entry.status,
        description: entry.description,
      })) ?? [],
    };
  } catch (error) {
    stripeUserError(error);
  }
}

async function getDueAmount(booking) {
  const transactions = await PaymentTransaction.find({
    booking: booking._id,
    status: { $in: ["succeeded", "partially_refunded", "refunded"] },
  }).lean();
  const refunds = transactions.length
    ? await PaymentRefund.aggregate([
        {
          $match: {
            paymentTransaction: { $in: transactions.map((item) => item._id) },
            status: "succeeded",
          },
        },
        { $group: { _id: "$paymentTransaction", total: { $sum: "$amountPence" } } },
      ])
    : [];
  const refundedByTransaction = new Map(refunds.map((item) => [item._id.toString(), item.total]));
  const netPaid = transactions.reduce(
    (sum, transaction) => sum + transaction.amountPence - (refundedByTransaction.get(transaction._id.toString()) ?? 0),
    0,
  );
  const commissionPaid = transactions.reduce((sum, transaction) => {
    const refunded = refundedByTransaction.get(transaction._id.toString()) ?? 0;
    const netAmount = transaction.amountPence - refunded;
    const netCommission = transaction.amountPence
      ? Math.floor((transaction.commissionPence * netAmount) / transaction.amountPence)
      : 0;
    return sum + netCommission;
  }, 0);
  return {
    amountPence: Math.max(0, booking.totalPence - netPaid),
    commissionPence: Math.max(0, booking.commissionPence - commissionPaid),
  };
}

export async function createBookingCheckout(customerId, bookingId, idempotencyKey) {
  assertObjectId(bookingId, "booking");
  if (!idempotencyKey || idempotencyKey.length > 100) {
    throw new HttpError(400, "A valid Idempotency-Key header is required");
  }
  const booking = await Booking.findOne({ _id: bookingId, customer: customerId })
    .populate("service", "name");
  if (!booking) throw new HttpError(404, "Booking not found");
  const isInitialPayment = booking.status === "pending_payment";
  const isExtensionPayment = booking.status === "in_progress" && booking.paymentStatus === "awaiting_payment";
  if (!isInitialPayment && !isExtensionPayment) {
    throw new HttpError(409, "This booking is not awaiting payment");
  }
  if (booking.paymentExpiresAt && booking.paymentExpiresAt <= new Date()) {
    throw new HttpError(409, "The booking payment hold has expired");
  }
  getStripeClient();

  const existingByKey = await PaymentTransaction.findOne({
    customer: customerId,
    idempotencyKey,
  }).select("+stripeCheckoutSessionId +stripeCheckoutUrl");
  if (existingByKey) {
    if (existingByKey.stripeCheckoutUrl) {
      return {
        transactionId: existingByKey._id,
        url: existingByKey.stripeCheckoutUrl,
        expiresAt: existingByKey.stripeCheckoutSessionExpiresAt,
      };
    }
    if (["creating", "failed"].includes(existingByKey.status) && !existingByKey.stripeCheckoutSessionId) {
      existingByKey.status = "creating";
      existingByKey.active = true;
      existingByKey.failureCode = undefined;
      await existingByKey.save();
      return createStripeCheckout(existingByKey, booking, customerId);
    }
    throw new HttpError(409, "This payment request has already been processed");
  }

  const activeTransaction = await PaymentTransaction.findOne({ booking: booking._id, active: true })
    .select("+stripeCheckoutSessionId +stripeCheckoutUrl");
  if (activeTransaction?.stripeCheckoutUrl) {
    if (!activeTransaction.stripeCheckoutSessionExpiresAt || activeTransaction.stripeCheckoutSessionExpiresAt > new Date()) {
      return {
        transactionId: activeTransaction._id,
        url: activeTransaction.stripeCheckoutUrl,
        expiresAt: activeTransaction.stripeCheckoutSessionExpiresAt,
      };
    }
    activeTransaction.status = "cancelled";
    activeTransaction.active = false;
    await activeTransaction.save();
  }
  if (activeTransaction) throw new HttpError(409, "A payment request is already being created");

  const due = await getDueAmount(booking);
  if (due.amountPence < 1 || due.amountPence <= due.commissionPence) {
    throw new HttpError(409, "The outstanding booking amount cannot be charged");
  }
  let transaction;
  try {
    transaction = await PaymentTransaction.create({
      booking: booking._id,
      customer: customerId,
      provider: booking.provider,
      idempotencyKey,
      amountPence: due.amountPence,
      commissionPence: due.commissionPence,
      currency: "GBP",
      status: "creating",
      active: true,
    });
  } catch (error) {
    if (error?.code !== 11000) throw error;
    const existing = await PaymentTransaction.findOne({
      $or: [{ customer: customerId, idempotencyKey }, { booking: booking._id, active: true }],
    }).select("+stripeCheckoutSessionId +stripeCheckoutUrl");
    if (existing?.stripeCheckoutUrl) {
      return { transactionId: existing._id, url: existing.stripeCheckoutUrl };
    }
    throw new HttpError(409, "A payment request is already being created");
  }
  return createStripeCheckout(transaction, booking, customerId);
}

async function createStripeCheckout(transaction, booking, customerId) {
  const stripe = getStripeClient();
  const customer = await User.findById(customerId).select("email");
  if (!customer) {
    throw new HttpError(409, "Payment details are unavailable for this booking");
  }
  const metadata = {
    bookingId: booking._id.toString(),
    paymentTransactionId: transaction._id.toString(),
  };
  const paymentIntentData = {
    transfer_group: booking._id.toString(),
    metadata,
  };
  try {
    const session = await stripe.checkout.sessions.create(
      {
        mode: "payment",
        customer_email: customer.email,
        line_items: [{
          quantity: 1,
          price_data: {
            currency: "gbp",
            unit_amount: transaction.amountPence,
            product_data: { name: booking.service?.name ?? "Homix home service" },
          },
        }],
        payment_intent_data: paymentIntentData,
        metadata,
        success_url: bookingReturnUrl(booking._id, "success"),
        cancel_url: bookingReturnUrl(booking._id, "cancelled"),
      },
      { idempotencyKey: `homix-checkout-${transaction._id}` },
    );
    if (!session.url) {
      transaction.status = "failed";
      transaction.active = false;
      transaction.failureCode = "checkout_url_missing";
      await transaction.save();
      throw new HttpError(502, "Stripe did not return a checkout URL");
    }
    transaction.stripeCheckoutSessionId = session.id;
    transaction.stripeCheckoutUrl = session.url;
    transaction.stripeCheckoutSessionExpiresAt = session.expires_at
      ? new Date(session.expires_at * 1000)
      : undefined;
    transaction.status = "requires_payment";
    transaction.liveMode = Boolean(session.livemode);
    await transaction.save();
    return {
      transactionId: transaction._id,
      url: session.url,
      expiresAt: session.expires_at ? new Date(session.expires_at * 1000) : undefined,
    };
  } catch (error) {
    if (!error?.type?.startsWith("Stripe")) throw error;
    transaction.status = "failed";
    transaction.active = false;
    transaction.failureCode = error.code ?? "stripe_request_failed";
    await transaction.save();
    stripeUserError(error);
  }
}

export async function getBookingPaymentStatus(customerId, bookingId) {
  assertObjectId(bookingId, "booking");
  const booking = await Booking.findOne({ _id: bookingId, customer: customerId })
    .select("status paymentStatus totalPence refundPence currency");
  if (!booking) throw new HttpError(404, "Booking not found");
  const transactions = await PaymentTransaction.find({ booking: bookingId })
    .select("-stripeCheckoutUrl")
    .sort({ createdAt: -1 })
    .lean();
  return { booking, transactions };
}

export async function adminListPaymentRecords() {
  const [transactions, refunds, payouts, ledgerEntries] = await Promise.all([
    PaymentTransaction.find().sort({ createdAt: -1 }).limit(200)
      .populate("booking", "status totalPence currency")
      .populate("customer", "displayName email")
      .populate("provider", "displayName email")
      .lean(),
    PaymentRefund.find().sort({ createdAt: -1 }).limit(200)
      .populate("booking", "status totalPence currency")
      .populate("requestedBy", "displayName email")
      .lean(),
    ProviderPayout.find().sort({ createdAt: -1 }).limit(200)
      .populate("provider", "displayName email")
      .populate("booking", "status totalPence")
      .lean(),
    FinancialLedgerEntry.find().sort({ recordedAt: -1 }).limit(400)
      .populate("provider", "displayName email")
      .lean(),
  ]);
  return {
    transactions: transactions.map(({ stripeCheckoutUrl, ...transaction }) => transaction),
    refunds,
    payouts: payouts.map(({ externalReference, ...payout }) => payout),
    ledgerEntries,
  };
}

export async function requestBookingRefund(actor, bookingId, input, idempotencyKey, request) {
  assertObjectId(bookingId, "booking");
  if (!idempotencyKey || idempotencyKey.length > 100) {
    throw new HttpError(400, "A valid Idempotency-Key header is required");
  }
  const booking = await Booking.findById(bookingId);
  if (!booking) throw new HttpError(404, "Booking not found");
  const previous = await PaymentRefund.find({
    requestedBy: actor._id,
    batchIdempotencyKey: idempotencyKey,
  }).sort({ createdAt: 1 });
  if (previous.length) {
    const pending = previous.filter((refund) => refund.status === "pending" && !refund.stripeRefundId);
    for (const refund of pending) {
      const transaction = await PaymentTransaction.findById(refund.paymentTransaction);
      if (!transaction?.stripePaymentIntentId) throw new HttpError(409, "The payment intent is unavailable for refund");
      await submitStripeRefund(refund, transaction, booking);
    }
    const refreshed = await PaymentRefund.find({ _id: { $in: previous.map((refund) => refund._id) } }).sort({ createdAt: 1 });
    return { refunds: refreshed, amountPence: refreshed.reduce((sum, refund) => sum + refund.amountPence, 0) };
  }

  const transactions = await PaymentTransaction.find({
    booking: booking._id,
    status: { $in: ["succeeded", "partially_refunded", "refunded"] },
  }).sort({ createdAt: 1 });
  if (!transactions.length) throw new HttpError(409, "There is no successful payment to refund");
  const priorRefunds = await PaymentRefund.aggregate([
    {
      $match: {
        paymentTransaction: { $in: transactions.map((item) => item._id) },
        status: { $in: ["pending", "succeeded"] },
      },
    },
    { $group: { _id: "$paymentTransaction", total: { $sum: "$amountPence" } } },
  ]);
  const reservedByTransaction = new Map(priorRefunds.map((item) => [item._id.toString(), item.total]));
  const refundableTransactions = transactions.map((transaction) => ({
    transaction,
    remaining: transaction.amountPence - (reservedByTransaction.get(transaction._id.toString()) ?? 0),
  })).filter((item) => item.remaining > 0);
  const totalRefundable = refundableTransactions.reduce((sum, item) => sum + item.remaining, 0);
  const amountPence = input.amountPence ?? totalRefundable;
  if (amountPence < 1 || amountPence > totalRefundable) {
    throw new HttpError(400, "Refund amount exceeds the refundable balance for this booking");
  }
  const reserved = await Booking.findOneAndUpdate(
    {
      _id: booking._id,
      $expr: {
        $lte: [
          { $add: ["$refundPence", { $ifNull: ["$refundPendingPence", 0] }, amountPence] },
          "$totalPence",
        ],
      },
    },
    { $inc: { refundPendingPence: amountPence } },
    { new: true },
  );
  if (!reserved) throw new HttpError(409, "The booking's refundable balance has changed");

  let amountLeft = amountPence;
  const allocations = [];
  for (const item of refundableTransactions) {
    if (amountLeft < 1) break;
    const amount = Math.min(amountLeft, item.remaining);
    if (!item.transaction.stripePaymentIntentId) {
      await Booking.updateOne({ _id: booking._id }, { $inc: { refundPendingPence: -amountPence } });
      throw new HttpError(409, "A payment intent is unavailable for refund");
    }
    allocations.push({ transaction: item.transaction, amountPence: amount });
    amountLeft -= amount;
  }

  const refundRecords = allocations.map(({ transaction, amountPence: amount }, index) => ({
    booking: booking._id,
    paymentTransaction: transaction._id,
    requestedBy: actor._id,
    batchIdempotencyKey: idempotencyKey,
    idempotencyKey: `${idempotencyKey}-${index}`,
    amountPence: amount,
    reason: input.reason,
    status: "pending",
    recoveryStatus: "pending",
  }));
  let refunds;
  try {
    refunds = await PaymentRefund.insertMany(refundRecords);
  } catch (error) {
    await Booking.updateOne({ _id: booking._id }, { $inc: { refundPendingPence: -amountPence } });
    if (error?.code === 11000) {
      const duplicate = await PaymentRefund.find({ requestedBy: actor._id, batchIdempotencyKey: idempotencyKey });
      if (duplicate.length) return { refunds: duplicate, amountPence: duplicate.reduce((sum, item) => sum + item.amountPence, 0) };
    }
    throw error;
  }

  await AdminAuditLog.create({
    actor: actor._id,
    action: "payment.refund_requested",
    metadata: {
      bookingId: booking._id.toString(),
      paymentRefundIds: refunds.map((refund) => refund._id.toString()),
      amountPence,
      reason: input.reason,
    },
    ipAddress: request.ip?.slice(0, 64),
    userAgent: request.get("user-agent")?.slice(0, 500),
  });
  for (let index = 0; index < refunds.length; index += 1) {
    await submitStripeRefund(refunds[index], allocations[index].transaction, booking);
  }
  const updatedRefunds = await PaymentRefund.find({ _id: { $in: refunds.map((refund) => refund._id) } }).sort({ createdAt: 1 });
  return { refunds: updatedRefunds, amountPence };
}

async function submitStripeRefund(refund, transaction, booking) {
  try {
    const stripe = getStripeClient();
    const stripeRefund = await stripe.refunds.create(
      {
        payment_intent: transaction.stripePaymentIntentId,
        amount: refund.amountPence,
        reason: refund.reason === "other" || refund.reason === "cancellation" || refund.reason === "dispute"
          ? "requested_by_customer"
          : refund.reason,
        metadata: { bookingId: booking._id.toString(), paymentRefundId: refund._id.toString() },
      },
      { idempotencyKey: `homix-refund-${refund._id}` },
    );
    refund.stripeRefundId = stripeRefund.id;
    if (stripeRefund.status === "succeeded") {
      await applyRefundSuccess(refund, stripeRefund);
    } else if (stripeRefund.status === "failed" || stripeRefund.status === "canceled") {
      await applyRefundFailure(refund, stripeRefund);
    } else {
      await refund.save();
    }
  } catch (error) {
    if (!error?.type?.startsWith("Stripe")) throw error;
    const failed = await PaymentRefund.findOneAndUpdate(
      { _id: refund._id, status: "pending" },
      { $set: { status: "failed", failureReason: error.code ?? error.message } },
      { new: true },
    );
    if (failed) {
      await Booking.updateOne(
        { _id: booking._id },
        { $inc: { refundPendingPence: -failed.amountPence } },
      );
    }
    console.error(`Stripe refund failed for payment refund ${refund._id}:`, error);
  }
}

export async function applyRefundSuccess(refundRecord, stripeRefund) {
  const refund = await PaymentRefund.findOneAndUpdate(
    { _id: refundRecord._id, status: { $in: ["pending", "failed"] } },
    {
      $set: {
        status: "succeeded",
        stripeRefundId: stripeRefund.id,
        completedAt: new Date(),
        failureReason: undefined,
      },
    },
    { new: true },
  );
  let booking;
  if (refund) {
    booking = await Booking.findByIdAndUpdate(
      refund.booking,
      {
        $inc: { refundPence: refund.amountPence, refundPendingPence: -refund.amountPence },
      },
      { new: true },
    );
    if (!booking) throw new HttpError(404, "Booking for refund no longer exists");
    const paymentStatus = booking.refundPence >= booking.totalPence ? "refunded" : "partially_refunded";
    await Booking.updateOne({ _id: booking._id }, { $set: { paymentStatus } });
    const [paymentRefundTotals] = await PaymentRefund.aggregate([
      {
        $match: {
          paymentTransaction: refund.paymentTransaction,
          status: "succeeded",
        },
      },
      { $group: { _id: null, total: { $sum: "$amountPence" } } },
    ]);
    const transaction = await PaymentTransaction.findById(refund.paymentTransaction);
    if (transaction) {
      transaction.status = (paymentRefundTotals?.total ?? 0) >= transaction.amountPence
        ? "refunded"
        : "partially_refunded";
      await transaction.save();
    }
  } else {
    booking = await Booking.findById(refundRecord.booking);
    if (!booking) throw new HttpError(404, "Booking for refund no longer exists");
  }
  await recoverProviderTransfer(refund ?? refundRecord);
  await FinancialLedgerEntry.updateOne(
    { entryType: "refund", sourceId: stripeRefund.id },
    {
      $setOnInsert: {
        booking: refundRecord.booking,
        paymentTransaction: refundRecord.paymentTransaction,
        entryType: "refund",
        amountPence: refundRecord.amountPence,
        direction: "debit",
        currency: "GBP",
        sourceId: stripeRefund.id,
        recordedAt: new Date(),
        metadata: { status: stripeRefund.status },
      },
    },
    { upsert: true },
  );
  await createNotification({
    user: booking.customer,
    dedupeKey: `refund-succeeded-${refundRecord._id}`,
    type: "payment.refund_succeeded",
    title: "Refund processed",
    message: `A refund of £${(refundRecord.amountPence / 100).toFixed(2)} has been processed.`,
    resourceType: "booking",
    resourceId: booking._id,
  });
}

export async function applyRefundFailure(refundRecord, stripeRefund) {
  const refund = await PaymentRefund.findOneAndUpdate(
    { _id: refundRecord._id, status: "pending" },
    {
      $set: {
        status: "failed",
        stripeRefundId: stripeRefund.id,
        failureReason: stripeRefund.failure_reason ?? "Stripe refund failed",
      },
    },
    { new: true },
  );
  if (!refund) return;
  await Booking.updateOne(
    { _id: refund.booking },
    { $inc: { refundPendingPence: -refund.amountPence } },
  );
}

export async function recordSuccessfulPaymentLedger(transaction, stripeCharge) {
  const entries = [
    { entryType: "customer_charge", amountPence: transaction.amountPence, direction: "credit" },
    { entryType: "platform_fee", amountPence: transaction.commissionPence, direction: "credit" },
    { entryType: "provider_share", amountPence: transaction.amountPence - transaction.commissionPence, direction: "credit" },
  ];
  for (const entry of entries) {
    await FinancialLedgerEntry.updateOne(
      { entryType: entry.entryType, sourceId: transaction.stripePaymentIntentId },
      {
        $setOnInsert: {
          booking: transaction.booking,
          paymentTransaction: transaction._id,
          provider: transaction.provider,
          ...entry,
          currency: "GBP",
          sourceId: transaction.stripePaymentIntentId,
          recordedAt: new Date(),
          metadata: { chargeId: stripeCharge?.id },
        },
      },
      { upsert: true },
    );
  }
  const fee = stripeCharge?.balance_transaction?.fee;
  if (Number.isSafeInteger(fee) && fee >= 0) {
    await FinancialLedgerEntry.updateOne(
      { entryType: "stripe_fee", sourceId: stripeCharge.balance_transaction.id },
      {
        $setOnInsert: {
          booking: transaction.booking,
          paymentTransaction: transaction._id,
          provider: transaction.provider,
          entryType: "stripe_fee",
          amountPence: fee,
          direction: "debit",
          currency: "GBP",
          sourceId: stripeCharge.balance_transaction.id,
          recordedAt: new Date(),
          metadata: { chargeId: stripeCharge.id },
        },
      },
      { upsert: true },
    );
  }

}

export async function recordPayoutLedger(payout) {
  await FinancialLedgerEntry.updateOne(
    { entryType: "payout", sourceId: payout.stripePayoutId },
    {
      $setOnInsert: {
        booking: payout.booking,
        provider: payout.provider,
        entryType: "payout",
        amountPence: payout.amountPence,
        direction: "debit",
        currency: payout.currency,
        sourceId: payout.stripePayoutId,
        recordedAt: new Date(),
        metadata: { status: payout.status },
      },
    },
    { upsert: true },
  );
}
