import { useEffect, useRef, useState } from "react";
import { apiClient } from "../apiClient.js";

const apiUrl = import.meta.env.VITE_API_URL || "http://localhost:4000/api/v1";
const realtimeOrigin = new URL(apiUrl).origin;

export default function NotificationCenter() {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [error, setError] = useState("");
  const notificationIds = useRef(new Set());

  useEffect(() => {
    let active = true;
    let socket;
    apiClient.get("/notifications")
      .then(({ data }) => {
        if (!active) return;
        setItems(data.data.items);
        setUnreadCount(data.data.unreadCount);
        notificationIds.current = new Set(data.data.items.map((item) => item._id));
      })
      .catch((requestError) => { if (active) setError(requestError.response?.data?.message ?? "Could not load notifications."); });

    import("socket.io-client")
      .then(({ io }) => {
        if (!active) return;
        socket = io(realtimeOrigin, { withCredentials: true });
        socket.on("notification:new", (notification) => {
          if (!active) return;
          const isNew = !notificationIds.current.has(notification._id);
          notificationIds.current.add(notification._id);
          setItems((current) => [notification, ...current.filter((item) => item._id !== notification._id)].slice(0, 50));
          if (isNew && !notification.readAt) setUnreadCount((current) => current + 1);
        });
      })
      .catch((error) => { if (active) setError(error.message || "Realtime notifications could not connect."); });
    return () => {
      active = false;
      socket?.disconnect();
    };
  }, []);

  const markRead = async (item) => {
    if (item.readAt) return;
    try {
      const { data } = await apiClient.patch(`/notifications/${item._id}/read`);
      setItems((current) => current.map((notification) => notification._id === item._id ? data.data.notification : notification));
      setUnreadCount((current) => Math.max(0, current - 1));
    } catch (requestError) {
      setError(requestError.response?.data?.message ?? "Could not update this notification.");
    }
  };

  return (
    <div className="relative">
      <button className="inline-flex items-center gap-2 rounded-full border border-slate-300 px-3 py-2 text-sm" type="button" aria-expanded={open} aria-label={`Notifications, ${unreadCount} unread`} onClick={() => setOpen((current) => !current)}>
        <span aria-hidden="true">♢</span><span>Notifications</span>
        {unreadCount > 0 && <span className="rounded-full bg-emerald-700 px-2 py-0.5 text-xs text-white">{unreadCount > 99 ? "99+" : unreadCount}</span>}
      </button>
      {open && <section className="notification-panel absolute right-0 top-full z-50 mt-2 w-80 max-w-[90vw] overflow-hidden rounded-xl border border-slate-200 bg-white p-3 text-slate-900 shadow-xl" aria-label="Notifications">
        <div className="mb-2 flex items-center justify-between"><strong>Notifications</strong><button className="text-button" type="button" onClick={() => setOpen(false)}>Close</button></div>
        {error && <p className="form-message form-error" role="alert">{error}</p>}
        <div className="max-h-80 overflow-y-auto">
          {items.length === 0 ? <p className="muted p-3">You’re all caught up.</p> : items.map((item) => <button className={`block w-full border-t border-slate-100 p-3 text-left hover:bg-slate-50 ${item.readAt ? "" : "bg-emerald-50"}`} type="button" key={item._id} onClick={() => void markRead(item)}>
            <strong className="block">{item.title}</strong><span className="block text-sm">{item.message}</span><small className="muted">{new Date(item.createdAt).toLocaleString("en-GB")}</small>
          </button>)}
        </div>
      </section>}
    </div>
  );
}
