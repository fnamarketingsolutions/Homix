import mongoose from "mongoose";

const bookingCancellationSchema = new mongoose.Schema(
  {
    booking: { type: mongoose.Schema.Types.ObjectId, ref: "Booking", required: true, index: true },
    requestType: { type: String, enum: ["cancellation", "reschedule"], required: true },
    requestedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    requestedByRole: { type: String, enum: ["customer", "provider", "admin", "super_admin"], required: true },
    reason: { type: String, trim: true, maxlength: 1000, required: true },
    requestedStartAt: { type: Date },
    status: { type: String, enum: ["requested", "approved", "rejected"], default: "requested" },
    refundEligibility: {
      type: String,
      enum: ["not_applicable", "manual_review", "eligible_full_refund", "eligible_partial_refund", "not_eligible"],
      required: true,
    },
    refundBps: { type: Number, min: 0, max: 10000, default: null },
    policyVersion: { type: Number, required: true },
    reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    reviewedAt: { type: Date },
    reviewNote: { type: String, trim: true, maxlength: 1000, default: "" },
  },
  { timestamps: true, versionKey: false },
);

bookingCancellationSchema.index(
  { booking: 1, requestType: 1 },
  { unique: true, partialFilterExpression: { status: "requested" } },
);

export const BookingCancellation =
  mongoose.models.BookingCancellation ??
  mongoose.model("BookingCancellation", bookingCancellationSchema);
