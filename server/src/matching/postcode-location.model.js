import mongoose from "mongoose";

const postcodeLocationSchema = new mongoose.Schema(
  {
    postcode: { type: String, required: true, unique: true, uppercase: true },
    latitude: { type: Number },
    longitude: { type: Number },
    status: { type: String, enum: ["ok", "no_result"], required: true },
    expiresAt: { type: Date, required: true },
  },
  { versionKey: false },
);

postcodeLocationSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const PostcodeLocation =
  mongoose.models.PostcodeLocation ??
  mongoose.model("PostcodeLocation", postcodeLocationSchema);
