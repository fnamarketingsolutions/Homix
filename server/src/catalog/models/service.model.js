import mongoose from "mongoose";

const serviceSchema = new mongoose.Schema(
  {
    category: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "ServiceCategory",
      required: true,
      index: true,
    },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    slug: { type: String, required: true, lowercase: true, trim: true, maxlength: 140 },
    description: { type: String, trim: true, maxlength: 4000, default: "" },
    imageUrl: { type: String, trim: true, maxlength: 2000, default: "" },
    estimatedDurationMinutes: { type: Number, min: 1, max: 1440, default: 60 },
    requiredQualifications: [{ type: String, trim: true, maxlength: 120 }],
    requiresInsurance: { type: Boolean, default: false },
    isActive: { type: Boolean, default: false },
    publishedAt: { type: Date },
    averageRating: { type: Number, min: 0, max: 5, default: 0 },
    ratingCount: { type: Number, min: 0, default: 0 },
  },
  { timestamps: true, versionKey: false },
);

serviceSchema.index({ category: 1, slug: 1 }, { unique: true });
serviceSchema.index({ isActive: 1, category: 1, name: 1 });

export const Service =
  mongoose.models.Service ?? mongoose.model("Service", serviceSchema);
