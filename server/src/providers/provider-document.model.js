import mongoose from "mongoose";

const providerDocumentSchema = new mongoose.Schema(
  {
    provider: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    kind: {
      type: String,
      enum: ["identity", "right_to_work", "insurance", "qualification", "other"],
      required: true,
    },
    qualificationName: { type: String, trim: true, maxlength: 120 },
    storageKey: { type: String, required: true, select: false },
    originalName: { type: String, required: true, maxlength: 180 },
    contentType: { type: String, required: true, maxlength: 100 },
    size: { type: Number, required: true, min: 1 },
    expiresAt: { type: Date },
    reviewStatus: { type: String, enum: ["pending", "approved", "rejected"], default: "pending" },
    reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    reviewedAt: { type: Date },
    reviewNote: { type: String, trim: true, maxlength: 1000, default: "" },
  },
  { timestamps: true, versionKey: false },
);

providerDocumentSchema.index({ provider: 1, kind: 1, expiresAt: 1 });

export const ProviderDocument =
  mongoose.models.ProviderDocument ??
  mongoose.model("ProviderDocument", providerDocumentSchema);
