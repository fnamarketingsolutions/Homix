import mongoose from "mongoose";

const stripeWebhookEventSchema = new mongoose.Schema(
  {
    eventId: { type: String, required: true, unique: true },
    type: { type: String, required: true, index: true },
    account: { type: String },
    liveMode: { type: Boolean, required: true },
    eventCreatedAt: { type: Date },
    status: { type: String, enum: ["processing", "processed", "failed"], default: "processing", index: true },
    attempts: { type: Number, min: 1, default: 1 },
    lastError: { type: String, maxlength: 1000 },
    processedAt: { type: Date },
  },
  { timestamps: true, versionKey: false },
);

export const StripeWebhookEvent =
  mongoose.models.StripeWebhookEvent ??
  mongoose.model("StripeWebhookEvent", stripeWebhookEventSchema);
