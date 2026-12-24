import mongoose from "mongoose";

const bookingEstimateSchema = new mongoose.Schema(
  {
    sourceEstimate: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "PricingEstimate",
      required: true,
      unique: true,
    },
    customer: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    service: { type: mongoose.Schema.Types.ObjectId, ref: "Service", required: true },
    category: { type: mongoose.Schema.Types.ObjectId, ref: "ServiceCategory", required: true },
    serviceName: { type: String, required: true },
    pricingRuleVersion: { type: Number, required: true },
    pricingModel: { type: String, enum: ["fixed", "hourly", "quote"], required: true },
    answers: { type: mongoose.Schema.Types.Mixed, required: true, default: () => ({}) },
    breakdown: { type: mongoose.Schema.Types.Mixed, required: true },
    currency: { type: String, required: true, default: "GBP" },
    totalPence: { type: Number, required: true, min: 0 },
    durationMinutes: { type: Number, required: true, min: 1 },
    postcode: { type: String, required: true, uppercase: true },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true, versionKey: false, minimize: false },
);

bookingEstimateSchema.index({ customer: 1, createdAt: -1 });

export const BookingEstimate =
  mongoose.models.BookingEstimate ??
  mongoose.model("BookingEstimate", bookingEstimateSchema);
