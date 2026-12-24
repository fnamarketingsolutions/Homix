import mongoose from "mongoose";

const bookingScheduleSchema = new mongoose.Schema(
  {
    provider: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    booking: { type: mongoose.Schema.Types.ObjectId, ref: "Booking", required: true, index: true },
    bucketStartAt: { type: Date, required: true },
    expiresAt: { type: Date },
  },
  { versionKey: false },
);

bookingScheduleSchema.index({ provider: 1, bucketStartAt: 1 }, { unique: true });
bookingScheduleSchema.index(
  { expiresAt: 1 },
  { expireAfterSeconds: 0, partialFilterExpression: { expiresAt: { $exists: true } } },
);

export const BookingSchedule =
  mongoose.models.BookingSchedule ??
  mongoose.model("BookingSchedule", bookingScheduleSchema);
