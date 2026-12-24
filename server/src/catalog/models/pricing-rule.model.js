import mongoose from "mongoose";

const sizeBandSchema = new mongoose.Schema(
  {
    max: { type: Number, min: 0 },
    amount: { type: Number, required: true, min: 0, max: 100000000 },
    label: { type: String, trim: true, maxlength: 80 },
  },
  { _id: false },
);

const quantityDiscountSchema = new mongoose.Schema(
  {
    minQuantity: { type: Number, required: true, min: 1, max: 1000 },
    discountBps: { type: Number, required: true, min: 0, max: 10000 },
  },
  { _id: false },
);

const feeRuleSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    type: { type: String, enum: ["fixed", "percentage"], required: true },
    amount: { type: Number, required: true, min: 0, max: 100000000 },
    taxable: { type: Boolean, default: false },
  },
  { _id: false },
);

const pricingRuleSchema = new mongoose.Schema(
  {
    service: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Service",
      required: true,
      index: true,
    },
    version: { type: Number, required: true, min: 1 },
    pricingModel: { type: String, enum: ["fixed", "hourly", "quote"], required: true },
    baseAmount: { type: Number, min: 0, max: 100000000, default: 0 },
    hourlyRate: { type: Number, min: 0, max: 100000000 },
    quantityQuestionKey: { type: String, trim: true, lowercase: true, maxlength: 80 },
    unitAmount: { type: Number, min: 0, max: 100000000 },
    propertySizeQuestionKey: { type: String, trim: true, lowercase: true, maxlength: 80 },
    sizeBands: { type: [sizeBandSchema], default: [] },
    minimumCharge: { type: Number, min: 0, max: 100000000, default: 0 },
    quantityDiscounts: { type: [quantityDiscountSchema], default: [] },
    commissionBps: { type: Number, required: true, min: 0, max: 10000, default: 0 },
    taxBps: { type: Number, min: 0, max: 10000, default: 0 },
    fees: { type: [feeRuleSchema], default: [] },
    isActive: { type: Boolean, default: true },
    effectiveFrom: { type: Date, default: Date.now },
  },
  { timestamps: true, versionKey: false },
);

pricingRuleSchema.index({ service: 1, version: 1 }, { unique: true });
pricingRuleSchema.index({ service: 1, isActive: 1, effectiveFrom: -1 });

export const PricingRule =
  mongoose.models.PricingRule ??
  mongoose.model("PricingRule", pricingRuleSchema);
