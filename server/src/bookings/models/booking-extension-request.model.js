import mongoose from "mongoose";

const bookingExtensionRequestSchema = new mongoose.Schema(
  {
    booking: { type: mongoose.Schema.Types.ObjectId, ref: "Booking", required: true, index: true },
    provider: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    requestedMinutes: { type: Number, required: true, min: 15, max: 720 },
    amountPence: { type: Number, required: true, min: 0 },
    reason: { type: String, required: true, trim: true, maxlength: 1000 },
    status: { type: String, enum: ["requested", "approved", "rejected"], default: "requested" },
    respondedAt: { type: Date },
    priceBeforePence: { type: Number },
    priceAfterPence: { type: Number },
    customerNote: { type: String, trim: true, maxlength: 1000 },
  },
  { timestamps: true, versionKey: false },
);

bookingExtensionRequestSchema.index({ booking: 1, status: 1 });

export const BookingExtensionRequest =
  mongoose.models.BookingExtensionRequest ??
  mongoose.model("BookingExtensionRequest", bookingExtensionRequestSchema);
