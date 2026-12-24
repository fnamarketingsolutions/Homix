import mongoose from "mongoose";

const bookingDisputeSchema = new mongoose.Schema(
  {
    booking: { type: mongoose.Schema.Types.ObjectId, ref: "Booking", required: true, unique: true },
    initiatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    initiatorRole: { type: String, enum: ["customer", "provider"], required: true },
    complaint: { type: String, required: true, trim: true, maxlength: 5000 },
    customerEvidence: { type: [String], default: [] },
    customerResponse: { type: String, trim: true, maxlength: 5000 },
    providerResponse: { type: String, trim: true, maxlength: 5000 },
    providerEvidence: { type: [String], default: [] },
    status: { type: String, enum: ["open", "under_review", "resolved"], default: "open", index: true },
    decision: { type: String, enum: ["uphold_customer", "uphold_provider", "partial_resolution", "no_action"] },
    decisionNote: { type: String, trim: true, maxlength: 5000 },
    adjustmentPence: { type: Number, min: 0, default: 0 },
    decidedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    decidedAt: { type: Date },
  },
  { timestamps: true, versionKey: false },
);

bookingDisputeSchema.index({ status: 1, createdAt: -1 });

export const BookingDispute = mongoose.models.BookingDispute ?? mongoose.model("BookingDispute", bookingDisputeSchema);
