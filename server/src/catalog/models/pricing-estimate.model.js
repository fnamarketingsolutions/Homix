import mongoose from "mongoose";

const pricingEstimateSchema = new mongoose.Schema(
  {
    service: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Service",
      required: true,
      index: true,
    },
    customer: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    pricingRuleVersion: { type: Number, required: true },
    currency: { type: String, required: true, default: "GBP" },
    pricingModel: { type: String, enum: ["fixed", "hourly", "quote"], required: true },
    breakdown: { type: mongoose.Schema.Types.Mixed, required: true },
    answers: { type: mongoose.Schema.Types.Mixed, required: true },
    postcode: { type: String, required: true, uppercase: true },
    requiresQuote: { type: Boolean, default: false },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true, versionKey: false },
);

pricingEstimateSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
pricingEstimateSchema.index({ customer: 1, createdAt: -1 });

export const PricingEstimate =
  mongoose.models.PricingEstimate ??
  mongoose.model("PricingEstimate", pricingEstimateSchema);
