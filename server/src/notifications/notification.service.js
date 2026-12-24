import mongoose from "mongoose";
import { Notification } from "./notification.model.js";
import { NotificationPreference } from "./notification-preference.model.js";
import { queueNotificationDelivery } from "./notification-queue.js";
import { emitToUser } from "../realtime.js";
import { HttpError } from "../utils/http-error.js";

export async function createNotification(input) {
  let notification;
  if (input.dedupeKey) {
    try {
      notification = await Notification.findOneAndUpdate(
        { dedupeKey: input.dedupeKey },
        { $setOnInsert: input },
        { upsert: true, new: true, setDefaultsOnInsert: true },
      );
    } catch (error) {
      if (error?.code !== 11000) throw error;
      notification = await Notification.findOne({ dedupeKey: input.dedupeKey });
      if (!notification) throw error;
    }
  } else {
    notification = await Notification.create(input);
  }
  const preferences = await getNotificationPreferences(input.user);
  if (preferences.realtime) emitToUser(input.user, "notification:new", notification.toObject());
  await queueNotificationDelivery(notification._id);
  return notification;
}

export async function listNotifications(userId) {
  const [items, unreadCount] = await Promise.all([
    Notification.find({ user: userId }).sort({ createdAt: -1 }).limit(50).lean(),
    Notification.countDocuments({ user: userId, readAt: null }),
  ]);
  return { items, unreadCount };
}

export async function markNotificationRead(userId, notificationId) {
  if (!mongoose.isValidObjectId(notificationId)) throw new HttpError(400, "Invalid notification identifier");
  const notification = await Notification.findOneAndUpdate(
    { _id: notificationId, user: userId },
    { $set: { readAt: new Date() } },
    { new: true },
  );
  if (!notification) throw new HttpError(404, "Notification not found");
  return notification;
}

export async function getNotificationPreferences(userId) {
  let preferences;
  try {
    preferences = await NotificationPreference.findOneAndUpdate(
      { user: userId },
      { $setOnInsert: { user: userId } },
      { upsert: true, new: true, setDefaultsOnInsert: true },
    ).lean();
  } catch (error) {
    if (error?.code !== 11000) throw error;
    preferences = await NotificationPreference.findOne({ user: userId }).lean();
    if (!preferences) throw error;
  }
  return { email: preferences.email, sms: preferences.sms, realtime: preferences.realtime };
}

export async function updateNotificationPreferences(userId, updates) {
  const preferences = await NotificationPreference.findOneAndUpdate(
    { user: userId },
    { $set: updates, $setOnInsert: { user: userId } },
    { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true },
  ).lean();
  return { email: preferences.email, sms: preferences.sms, realtime: preferences.realtime };
}
