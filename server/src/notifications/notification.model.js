import mongoose from "mongoose";

const notificationSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    type: { type: String, required: true, maxlength: 80 },
    title: { type: String, required: true, maxlength: 160 },
    message: { type: String, required: true, maxlength: 1000 },
    resourceType: { type: String, maxlength: 80 },
    resourceId: { type: mongoose.Schema.Types.ObjectId },
    dedupeKey: { type: String, maxlength: 160, select: false },
    readAt: { type: Date },
  },
  { timestamps: true, versionKey: false },
);

notificationSchema.index({ user: 1, readAt: 1, createdAt: -1 });
notificationSchema.index({ dedupeKey: 1 }, { unique: true, sparse: true });

export const Notification =
  mongoose.models.Notification ?? mongoose.model("Notification", notificationSchema);
