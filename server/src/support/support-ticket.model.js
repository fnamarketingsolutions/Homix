import mongoose from "mongoose";

const ticketMessageSchema = new mongoose.Schema(
  {
    author: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    authorRole: { type: String, enum: ["customer", "provider", "admin", "super_admin"], required: true },
    body: { type: String, required: true, trim: true, maxlength: 5000 },
    internal: { type: Boolean, default: false },
  },
  { timestamps: true },
);

const supportTicketSchema = new mongoose.Schema(
  {
    requester: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    requesterRole: { type: String, enum: ["customer", "provider"], required: true },
    booking: { type: mongoose.Schema.Types.ObjectId, ref: "Booking", index: true },
    subject: { type: String, required: true, trim: true, maxlength: 160 },
    priority: { type: String, enum: ["low", "normal", "high", "urgent"], default: "normal", index: true },
    status: {
      type: String,
      enum: ["open", "in_progress", "waiting_on_customer", "waiting_on_provider", "resolved", "closed"],
      default: "open",
      index: true,
    },
    assignee: { type: mongoose.Schema.Types.ObjectId, ref: "User", index: true },
    messages: { type: [ticketMessageSchema], default: [] },
  },
  { timestamps: true, versionKey: false },
);

supportTicketSchema.index({ status: 1, priority: 1, updatedAt: -1 });

export const SupportTicket = mongoose.models.SupportTicket ?? mongoose.model("SupportTicket", supportTicketSchema);
