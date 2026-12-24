import mongoose from "mongoose";

const jobOfferSchema = new mongoose.Schema(
  {
    booking: { type: mongoose.Schema.Types.ObjectId, ref: "Booking", required: true, index: true },
    provider: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    rank: { type: Number, required: true, min: 1 },
    score: { type: Number, required: true },
    status: {
      type: String,
      enum: ["pending", "accepted", "declined", "expired", "cancelled"],
      required: true,
      default: "pending",
    },
    offeredAt: { type: Date, required: true, default: Date.now },
    expiresAt: { type: Date, required: true },
    respondedAt: { type: Date },
    declineReason: { type: String, trim: true, maxlength: 1000 },
  },
  { timestamps: true, versionKey: false },
);

jobOfferSchema.index({ booking: 1, provider: 1 }, { unique: true });
jobOfferSchema.index(
  { booking: 1, status: 1 },
  { unique: true, partialFilterExpression: { status: "pending" } },
);
jobOfferSchema.index({ provider: 1, status: 1, expiresAt: 1 });

export const JobOffer = mongoose.models.JobOffer ?? mongoose.model("JobOffer", jobOfferSchema);
