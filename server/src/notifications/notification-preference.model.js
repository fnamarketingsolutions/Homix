import mongoose from "mongoose";

const notificationPreferenceSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, unique: true },
    email: { type: Boolean, default: true },
    sms: { type: Boolean, default: false },
    realtime: { type: Boolean, default: true },
  },
  { timestamps: true, versionKey: false },
);

export const NotificationPreference =
  mongoose.models.NotificationPreference ??
  mongoose.model("NotificationPreference", notificationPreferenceSchema);
