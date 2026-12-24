import mongoose from "mongoose";

const serviceAddonSchema = new mongoose.Schema(
  {
    service: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Service",
      required: true,
      index: true,
    },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    description: { type: String, trim: true, maxlength: 500, default: "" },
    pricingType: { type: String, enum: ["fixed", "quantity"], default: "fixed" },
    unitAmount: { type: Number, required: true, min: 0, max: 100000000 },
    maxQuantity: { type: Number, min: 1, max: 100, default: 1 },
    isActive: { type: Boolean, default: true },
    sortOrder: { type: Number, min: 0, default: 0 },
  },
  { timestamps: true, versionKey: false },
);

serviceAddonSchema.index({ service: 1, isActive: 1, sortOrder: 1 });

export const ServiceAddon =
  mongoose.models.ServiceAddon ??
  mongoose.model("ServiceAddon", serviceAddonSchema);
