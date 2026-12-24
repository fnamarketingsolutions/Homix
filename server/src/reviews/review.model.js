import mongoose from "mongoose";

const reviewSchema = new mongoose.Schema(
  {
    booking: { type: mongoose.Schema.Types.ObjectId, ref: "Booking", required: true },
    customer: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    provider: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    service: { type: mongoose.Schema.Types.ObjectId, ref: "Service", required: true, index: true },
    providerRating: { type: Number, required: true, min: 1, max: 5 },
    serviceRating: { type: Number, required: true, min: 1, max: 5 },
    feedback: { type: String, trim: true, maxlength: 3000, default: "" },
    status: {
      type: String,
      enum: ["pending", "published", "rejected", "hidden"],
      default: "pending",
      index: true,
    },
    verifiedBooking: { type: Boolean, required: true, default: true, immutable: true },
    moderatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    moderatedAt: { type: Date },
    moderationNote: { type: String, trim: true, maxlength: 1000, default: "" },
  },
  { timestamps: true, versionKey: false },
);

reviewSchema.index({ booking: 1 }, { unique: true });
reviewSchema.index({ service: 1, status: 1, createdAt: -1 });
reviewSchema.index({ provider: 1, status: 1 });

export const Review = mongoose.models.Review ?? mongoose.model("Review", reviewSchema);
