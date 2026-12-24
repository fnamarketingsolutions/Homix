import mongoose from "mongoose";

const paymentTransactionSchema = new mongoose.Schema(
  {
    booking: { type: mongoose.Schema.Types.ObjectId, ref: "Booking", required: true, index: true },
    customer: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    provider: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    idempotencyKey: { type: String, required: true, maxlength: 100 },
    active: { type: Boolean, default: true },
    amountPence: { type: Number, required: true, min: 1 },
    commissionPence: { type: Number, required: true, min: 0 },
    currency: { type: String, enum: ["GBP"], default: "GBP" },
    status: {
      type: String,
      enum: ["creating", "requires_payment", "processing", "succeeded", "failed", "cancelled", "refunded", "partially_refunded", "disputed"],
      required: true,
      default: "creating",
      index: true,
    },
    stripeCheckoutSessionId: { type: String, select: false, sparse: true, unique: true },
    stripeCheckoutUrl: { type: String, select: false },
    stripeCheckoutSessionExpiresAt: { type: Date },
    stripePaymentIntentId: { type: String, sparse: true, unique: true },
    stripeChargeId: { type: String, sparse: true, unique: true },
    stripeTransferId: { type: String },
    stripeApplicationFeeId: { type: String },
    liveMode: { type: Boolean },
    succeededAt: { type: Date },
    failureCode: { type: String, maxlength: 120 },
  },
  { timestamps: true, versionKey: false },
);

paymentTransactionSchema.index({ customer: 1, idempotencyKey: 1 }, { unique: true });
paymentTransactionSchema.index({ booking: 1, active: 1 }, { unique: true, partialFilterExpression: { active: true } });
paymentTransactionSchema.index({ status: 1, createdAt: -1 });

export const PaymentTransaction =
  mongoose.models.PaymentTransaction ??
  mongoose.model("PaymentTransaction", paymentTransactionSchema);
