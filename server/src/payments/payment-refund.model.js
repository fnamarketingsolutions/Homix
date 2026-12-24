import mongoose from "mongoose";

const paymentRefundSchema = new mongoose.Schema(
  {
    booking: { type: mongoose.Schema.Types.ObjectId, ref: "Booking", required: true, index: true },
    paymentTransaction: { type: mongoose.Schema.Types.ObjectId, ref: "PaymentTransaction", required: true, index: true },
    requestedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    batchIdempotencyKey: { type: String, maxlength: 100 },
    idempotencyKey: { type: String, required: true, maxlength: 120 },
    amountPence: { type: Number, required: true, min: 1 },
    currency: { type: String, enum: ["GBP"], default: "GBP" },
    reason: {
      type: String,
      enum: ["duplicate", "fraudulent", "requested_by_customer", "cancellation", "dispute", "other"],
      required: true,
    },
    status: { type: String, enum: ["pending", "succeeded", "failed", "cancelled"], default: "pending", index: true },
    recoveryStatus: { type: String, enum: ["pending", "complete", "not_required", "failed"], default: "pending" },
    stripeRefundId: { type: String, sparse: true, unique: true },
    stripeTransferReversalId: { type: String },
    recoveryFailure: { type: String, maxlength: 500 },
    failureReason: { type: String, maxlength: 500 },
    completedAt: { type: Date },
  },
  { timestamps: true, versionKey: false },
);

paymentRefundSchema.index({ requestedBy: 1, idempotencyKey: 1 }, { unique: true, sparse: true });
paymentRefundSchema.index({ requestedBy: 1, batchIdempotencyKey: 1 });

export const PaymentRefund =
  mongoose.models.PaymentRefund ??
  mongoose.model("PaymentRefund", paymentRefundSchema);
