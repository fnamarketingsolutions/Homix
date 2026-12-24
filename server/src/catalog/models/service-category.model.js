import mongoose from "mongoose";

const serviceCategorySchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 100 },
    slug: { type: String, required: true, unique: true, lowercase: true, trim: true },
    description: { type: String, trim: true, maxlength: 2000, default: "" },
    imageUrl: { type: String, trim: true, maxlength: 2000, default: "" },
    sortOrder: { type: Number, min: 0, default: 0 },
    isActive: { type: Boolean, default: false },
  },
  { timestamps: true, versionKey: false },
);

serviceCategorySchema.index({ isActive: 1, sortOrder: 1 });

export const ServiceCategory =
  mongoose.models.ServiceCategory ??
  mongoose.model("ServiceCategory", serviceCategorySchema);
