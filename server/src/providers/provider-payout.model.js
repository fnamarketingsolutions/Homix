import mongoose from "mongoose";

const providerTransferSchema = new mongoose.Schema(
  {
    paymentTransaction: { type: mongoose.Schema.Types.ObjectId, ref: "PaymentTransaction", required: true },
    amountPence: { type: Number, required: true, min: 0 },
    stripeTransferId: { type: String },
  },
  { _id: false },
);

const providerPayoutSchema = new mongoose.Schema(
  {
    provider: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    booking: { type: mongoose.Schema.Types.ObjectId, ref: "Booking" },
    amountPence: { type: Number, required: true, min: 0 },
    currency: { type: String, enum: ["GBP"], default: "GBP" },
    status: { type: String, enum: ["pending", "processing", "paid", "failed", "cancelled"], required: true },
    externalReference: { type: String, select: false },
    stripePayoutId: { type: String, sparse: true, unique: true },
    stripePayoutHistory: { type: [String], default: [] },
    payoutAttemptCount: { type: Number, min: 0, default: 0 },
    transfers: { type: [providerTransferSchema], default: [] },
    availableAt: { type: Date },
    failureCode: { type: String, maxlength: 120 },
    paidAt: { type: Date },
  },
  { timestamps: true, versionKey: false },
);

providerPayoutSchema.index({ provider: 1, createdAt: -1 });
providerPayoutSchema.index({ booking: 1 }, { unique: true, partialFilterExpression: { booking: { $exists: true } } });

export const ProviderPayout =
  mongoose.models.ProviderPayout ?? mongoose.model("ProviderPayout", providerPayoutSchema);
