import mongoose from "mongoose";

const financialLedgerEntrySchema = new mongoose.Schema(
  {
    booking: { type: mongoose.Schema.Types.ObjectId, ref: "Booking", required: true, index: true },
    paymentTransaction: { type: mongoose.Schema.Types.ObjectId, ref: "PaymentTransaction", index: true },
    provider: { type: mongoose.Schema.Types.ObjectId, ref: "User", index: true },
    entryType: {
      type: String,
      enum: ["customer_charge", "platform_fee", "provider_share", "stripe_fee", "refund", "payout", "adjustment"],
      required: true,
      index: true,
    },
    amountPence: { type: Number, required: true, min: 0 },
    direction: { type: String, enum: ["credit", "debit"], required: true, default: "credit" },
    currency: { type: String, enum: ["GBP"], default: "GBP" },
    sourceId: { type: String, required: true, maxlength: 120 },
    recordedAt: { type: Date, required: true, default: Date.now },
    metadata: { type: mongoose.Schema.Types.Mixed, default: () => ({}) },
  },
  { timestamps: true, versionKey: false },
);

financialLedgerEntrySchema.index({ entryType: 1, sourceId: 1 }, { unique: true });
financialLedgerEntrySchema.index({ provider: 1, recordedAt: -1 });

export const FinancialLedgerEntry =
  mongoose.models.FinancialLedgerEntry ??
  mongoose.model("FinancialLedgerEntry", financialLedgerEntrySchema);
