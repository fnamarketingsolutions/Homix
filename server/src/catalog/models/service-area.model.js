import mongoose from "mongoose";

const serviceAreaSchema = new mongoose.Schema(
  {
    service: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Service",
      required: true,
      index: true,
    },
    postcode: { type: String, required: true, uppercase: true, trim: true, maxlength: 10 },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true, versionKey: false },
);

serviceAreaSchema.index({ service: 1, postcode: 1 }, { unique: true });
serviceAreaSchema.index({ postcode: 1, isActive: 1 });

export const ServiceArea =
  mongoose.models.ServiceArea ??
  mongoose.model("ServiceArea", serviceAreaSchema);
