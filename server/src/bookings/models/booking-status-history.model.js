import mongoose from "mongoose";

const bookingStatusHistorySchema = new mongoose.Schema(
  {
    booking: { type: mongoose.Schema.Types.ObjectId, ref: "Booking", required: true, index: true },
    fromStatus: { type: String, default: null },
    toStatus: { type: String, required: true },
    actor: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    actorRole: { type: String, required: true },
    reason: { type: String, trim: true, maxlength: 1000, default: "" },
    occurredAt: { type: Date, required: true, default: Date.now },
  },
  { versionKey: false },
);

bookingStatusHistorySchema.index({ booking: 1, occurredAt: 1 });

export const BookingStatusHistory =
  mongoose.models.BookingStatusHistory ??
  mongoose.model("BookingStatusHistory", bookingStatusHistorySchema);
