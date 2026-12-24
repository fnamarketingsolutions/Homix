import mongoose from "mongoose";

const addressSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    label: { type: String, trim: true, maxlength: 40, default: "Home" },
    addressLine1: { type: String, required: true, trim: true, maxlength: 120 },
    addressLine2: { type: String, trim: true, maxlength: 120 },
    town: { type: String, required: true, trim: true, maxlength: 80 },
    postcode: { type: String, required: true, uppercase: true, trim: true },
    isDefault: { type: Boolean, default: false },
  },
  { timestamps: true, versionKey: false },
);

addressSchema.index(
  { user: 1, isDefault: 1 },
  { unique: true, partialFilterExpression: { isDefault: true } },
);

export const Address =
  mongoose.models.Address ?? mongoose.model("Address", addressSchema);
