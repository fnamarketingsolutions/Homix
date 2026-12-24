import mongoose from "mongoose";

const bookingSupportRequestSchema = new mongoose.Schema(
  {
    booking: { type: mongoose.Schema.Types.ObjectId, ref: "Booking", required: true, index: true },
    customer: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    subject: { type: String, trim: true, minLength: 3, maxLength: 120, required: true },
    message: { type: String, trim: true, minLength: 10, maxLength: 3000, required: true },
    status: { type: String, enum: ["open", "in_progress", "resolved"], default: "open" },
  },
  { timestamps: true, versionKey: false },
);

bookingSupportRequestSchema.index({ status: 1, createdAt: 1 });

export const BookingSupportRequest =
  mongoose.models.BookingSupportRequest ??
  mongoose.model("BookingSupportRequest", bookingSupportRequestSchema);
