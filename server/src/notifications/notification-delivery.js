import { Notification } from "./notification.model.js";
import { NotificationPreference } from "./notification-preference.model.js";
import { User } from "../models/user.model.js";
import { sendEmail, sendSms } from "../services/messaging.js";

export async function deliverNotification(notificationId) {
  const notification = await Notification.findById(notificationId).lean();
  if (!notification) return;
  const [user, preferences] = await Promise.all([
    User.findById(notification.user).select("email phone").lean(),
    NotificationPreference.findOne({ user: notification.user }).lean(),
  ]);
  if (!user) throw new Error(`Notification recipient ${notification.user} no longer exists`);
  const settings = { email: true, sms: false, ...(preferences ?? {}) };
  const deliveries = [];
  if (settings.email && user.email) {
    deliveries.push(sendEmail({
      to: user.email,
      subject: notification.title,
      text: notification.message,
    }));
  }
  if (settings.sms && user.phone) {
    deliveries.push(sendSms({ to: user.phone, text: notification.message }));
  }
  await Promise.all(deliveries);
}
