import mongoose from "mongoose";

const bookingSchema = new mongoose.Schema(
  {
    customer: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    provider: { type: mongoose.Schema.Types.ObjectId, ref: "User", index: true },
    service: { type: mongoose.Schema.Types.ObjectId, ref: "Service", required: true, index: true },
    category: { type: mongoose.Schema.Types.ObjectId, ref: "ServiceCategory", required: true },
    bookingEstimate: { type: mongoose.Schema.Types.ObjectId, ref: "BookingEstimate", required: true, unique: true },
    idempotencyKey: { type: String, required: true, maxlength: 100 },
    status: {
      type: String,
      required: true,
      enum: [
        "draft",
        "pending_payment",
        "confirmed",
        "searching_provider",
        "provider_assigned",
        "provider_on_the_way",
        "arrived",
        "in_progress",
        "awaiting_customer_approval",
        "completed",
        "cancelled",
        "expired",
        "disputed",
      ],
      default: "draft",
      index: true,
    },
    paymentStatus: {
      type: String,
      enum: ["not_required", "awaiting_payment", "paid", "failed", "partially_refunded", "refunded"],
      required: true,
    },
    timezone: { type: String, required: true, default: "Europe/London" },
    startAt: { type: Date, required: true, index: true },
    endAt: { type: Date, required: true },
    durationMinutes: { type: Number, required: true, min: 1 },
    bufferMinutes: { type: Number, required: true, min: 0 },
    paymentExpiresAt: { type: Date },
    onTheWayAt: { type: Date },
    arrivedAt: { type: Date },
    startedAt: { type: Date },
    completedAt: { type: Date },
    completionSubmittedAt: { type: Date },
    providerCompletionNotes: { type: String, trim: true, maxlength: 1000, default: "" },
    beforeWorkPhotos: { type: [String], default: [] },
    afterWorkPhotos: { type: [String], default: [] },
    matchingAttempt: { type: Number, min: 0, default: 0 },
    matchingScore: { type: Number, min: 0, default: 0 },
    currency: { type: String, required: true, default: "GBP" },
    totalPence: { type: Number, required: true, min: 0 },
    commissionPence: { type: Number, required: true, min: 0, default: 0 },
    providerEarningsPence: { type: Number, required: true, min: 0, default: 0 },
    adjustmentPence: { type: Number, min: 0, default: 0 },
    refundPence: { type: Number, min: 0, default: 0 },
    refundPendingPence: { type: Number, min: 0, default: 0 },
    cancellationPolicyVersion: { type: Number, required: true },
  },
  { timestamps: true, versionKey: false },
);

bookingSchema.index({ customer: 1, idempotencyKey: 1 }, { unique: true });
bookingSchema.index({ customer: 1, startAt: -1 });
bookingSchema.index({ status: 1, startAt: 1 });
bookingSchema.index({ provider: 1, startAt: 1 });

export const Booking = mongoose.models.Booking ?? mongoose.model("Booking", bookingSchema);
