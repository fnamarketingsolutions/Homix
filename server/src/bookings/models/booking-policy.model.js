import mongoose from "mongoose";

const cancellationRuleSchema = new mongoose.Schema(
  {
    freeCancellationMinutesBeforeStart: { type: Number, min: 0, default: null },
    lateRefundOutcome: {
      type: String,
      enum: ["manual_review", "full_refund", "partial_refund", "no_refund"],
      default: "manual_review",
    },
    lateRefundBps: { type: Number, min: 0, max: 10000, default: null },
  },
  { _id: false },
);

const bookingPolicySchema = new mongoose.Schema(
  {
    _id: { type: String, default: "default" },
    timezone: { type: String, enum: ["Europe/London"], default: "Europe/London" },
    slotIntervalMinutes: { type: Number, min: 15, max: 120, default: 30 },
    bufferMinutes: { type: Number, min: 0, max: 240, default: 30 },
    minimumNoticeHours: { type: Number, min: 0, max: 720, default: 24 },
    bookingWindowDays: { type: Number, min: 1, max: 365, default: 90 },
    paymentRequirement: {
      type: String,
      enum: ["before_confirmation", "none"],
      default: "before_confirmation",
    },
    paymentHoldMinutes: { type: Number, min: 5, max: 120, default: 30 },
    cancellationRules: {
      customer: { type: cancellationRuleSchema, default: () => ({}) },
      provider: { type: cancellationRuleSchema, default: () => ({}) },
      admin: { type: cancellationRuleSchema, default: () => ({}) },
    },
    version: { type: Number, required: true, default: 1 },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true, versionKey: false },
);

export const BookingPolicy =
  mongoose.models.BookingPolicy ??
  mongoose.model("BookingPolicy", bookingPolicySchema);
