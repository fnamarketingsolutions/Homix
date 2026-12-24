import { PaymentRefund } from "./payment-refund.model.js";
import { PaymentTransaction } from "./payment-transaction.model.js";
import { ProviderPayout } from "../providers/provider-payout.model.js";
import { FinancialLedgerEntry } from "./financial-ledger-entry.model.js";
import { HttpError } from "../utils/http-error.js";
import { getStripeClient } from "./stripe-client.js";

export async function recoverProviderTransfer(refund) {
  if (refund.recoveryStatus === "complete" || refund.recoveryStatus === "not_required") return;
  const payout = await ProviderPayout.findOne({
    booking: refund.booking,
    "transfers.paymentTransaction": refund.paymentTransaction,
  });
  const transfer = payout?.transfers.find(
    (item) => item.paymentTransaction.toString() === refund.paymentTransaction.toString(),
  );
  if (!transfer?.stripeTransferId) {
    await PaymentRefund.updateOne(
      { _id: refund._id, recoveryStatus: "pending" },
      { $set: { recoveryStatus: "not_required" } },
    );
    return;
  }

  const transaction = await PaymentTransaction.findById(refund.paymentTransaction);
  if (!transaction) throw new HttpError(404, "Payment transaction for transfer recovery no longer exists");
  const succeededRefunds = await PaymentRefund.aggregate([
    {
      $match: {
        paymentTransaction: transaction._id,
        status: "succeeded",
      },
    },
    { $group: { _id: null, total: { $sum: "$amountPence" } } },
  ]);
  const totalRefunded = Math.min(transaction.amountPence, succeededRefunds[0]?.total ?? 0);
  const providerShare = transaction.amountPence - transaction.commissionPence;
  const targetReversal = Math.floor((providerShare * totalRefunded) / transaction.amountPence);

  try {
    const stripe = getStripeClient();
    const stripeTransfer = await stripe.transfers.retrieve(transfer.stripeTransferId);
    const amountToReverse = Math.max(0, targetReversal - stripeTransfer.amount_reversed);
    if (amountToReverse === 0) {
      await PaymentRefund.updateOne(
        { _id: refund._id },
        { $set: { recoveryStatus: "complete", recoveryFailure: undefined } },
      );
      return;
    }
    const reversal = await stripe.transfers.createReversal(
      transfer.stripeTransferId,
      {
        amount: amountToReverse,
        metadata: { paymentRefundId: refund._id.toString() },
      },
      { idempotencyKey: `homix-transfer-reversal-${refund._id}` },
    );
    await PaymentRefund.updateOne(
      { _id: refund._id },
      {
        $set: {
          recoveryStatus: "complete",
          stripeTransferReversalId: reversal.id,
          recoveryFailure: undefined,
        },
      },
    );
    await FinancialLedgerEntry.updateOne(
      { entryType: "adjustment", sourceId: reversal.id },
      {
        $setOnInsert: {
          booking: refund.booking,
          paymentTransaction: refund.paymentTransaction,
          provider: transaction.provider,
          entryType: "adjustment",
          amountPence: amountToReverse,
          direction: "credit",
          currency: "GBP",
          sourceId: reversal.id,
          recordedAt: new Date(),
          metadata: { kind: "provider_transfer_reversal", refundId: refund._id.toString() },
        },
      },
      { upsert: true },
    );
  } catch (error) {
    await PaymentRefund.updateOne(
      { _id: refund._id },
      { $set: { recoveryStatus: "failed", recoveryFailure: error.message.slice(0, 500) } },
    );
    console.error(`Provider transfer recovery failed for refund ${refund._id}:`, error);
    throw error;
  }
}
