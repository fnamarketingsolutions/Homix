import { useEffect, useState } from "react";
import { apiClient } from "../apiClient.js";

const weekdays = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

function getError(error, fallback) {
  return error.response?.data?.message ?? fallback;
}

function formatBookingTime(value, timezone) {
  return new Intl.DateTimeFormat("en-GB", {
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: timezone,
    timeZoneName: "short",
  }).format(new Date(value));
}

function bookingDateKey(value, timezone = "Europe/London") {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(value));
}

export function ProviderAvailabilityPage() {
  const [windows, setWindows] = useState([]);
  const [dateOverrides, setDateOverrides] = useState([]);
  const [isOnline, setIsOnline] = useState(true);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let active = true;
    apiClient
      .get("/providers/me/availability")
      .then(({ data }) => {
        if (!active) return;
        setWindows(data.data.availability.weeklyWindows);
        setDateOverrides(data.data.availability.dateOverrides ?? []);
        setIsOnline(data.data.availability.isOnline !== false);
      })
      .catch((requestError) => { if (active) setError(getError(requestError, "Could not load availability.")); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  const updateWindow = (index, key, value) => {
    setWindows((current) => current.map((window, itemIndex) => (
      itemIndex === index ? { ...window, [key]: value } : window
    )));
  };

  const addWindow = (dayOfWeek) => {
    setWindows((current) => [...current, { dayOfWeek, startTime: "09:00", endTime: "17:00", breaks: [] }]);
  };

  const addDateOverride = () => {
    setDateOverrides((current) => [...current, { date: "", unavailable: true, windows: [] }]);
  };

  const save = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const { data } = await apiClient.put("/providers/me/availability", {
        isOnline,
        weeklyWindows: windows,
        dateOverrides,
      });
      setWindows(data.data.availability.weeklyWindows);
      setDateOverrides(data.data.availability.dateOverrides);
      setIsOnline(data.data.availability.isOnline);
      setNotice("Your weekly availability has been saved. Times use Europe/London local time.");
    } catch (requestError) {
      setError(getError(requestError, "Could not save availability. Check for overlapping windows."));
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <p className="muted">Loading your availability…</p>;

  return (
    <section className="provider-schedule-page">
      <div className="welcome-row">
        <div><p className="eyebrow">YOUR WORKING HOURS</p><h1>Manage availability</h1><p className="welcome-note">Customers only see times that fit your schedule, service area, and existing bookings.</p></div>
      </div>
      {error && <p className="form-message form-error" role="alert">{error}</p>}
      {notice && <p className="form-message form-success" role="status">{notice}</p>}
      <form className="dashboard-panel provider-availability-form" onSubmit={save}>
        <p className="muted">Set recurring local-time windows. Keep your service postcodes and categories current in your provider profile.</p>
        <label className="provider-online-toggle"><input type="checkbox" checked={isOnline} onChange={(event) => setIsOnline(event.target.checked)} /><span><strong>{isOnline ? "Online for job offers" : "Offline from new job offers"}</strong><small>Going offline does not change any already accepted booking.</small></span></label>
        {weekdays.map((weekday, dayOfWeek) => {
          const dayWindows = windows.map((window, index) => ({ ...window, index })).filter((window) => window.dayOfWeek === dayOfWeek);
          return (
            <section className="provider-day-row" key={weekday}>
              <div className="provider-day-heading"><h2>{weekday}</h2><button className="text-button" type="button" onClick={() => addWindow(dayOfWeek)}>Add hours</button></div>
              {dayWindows.length === 0 && <p className="muted">Unavailable</p>}
              {dayWindows.map((window) => (
                <div className="provider-window-block" key={`${dayOfWeek}-${window.index}`}>
                <div className="provider-window-row">
                  <label className="auth-field"><span>From</span><input type="time" value={window.startTime} onChange={(event) => updateWindow(window.index, "startTime", event.target.value)} required /></label>
                  <label className="auth-field"><span>To</span><input type="time" value={window.endTime} onChange={(event) => updateWindow(window.index, "endTime", event.target.value)} required /></label>
                  <button className="text-button" type="button" onClick={() => updateWindow(window.index, "breaks", window.breaks?.length ? [] : [{ startTime: "12:00", endTime: "13:00" }])}>{window.breaks?.length ? "Remove break" : "Add break"}</button>
                  <button className="text-button danger-text" type="button" onClick={() => setWindows((current) => current.filter((_, index) => index !== window.index))}>Remove</button>
                </div>
                {(window.breaks ?? []).map((breakPeriod, breakIndex) => (
                  <div className="provider-window-row provider-break-row" key={`${window.index}-break-${breakIndex}`}>
                    <span className="muted">Break</span>
                    <label className="auth-field"><span>From</span><input type="time" value={breakPeriod.startTime} onChange={(event) => updateWindow(window.index, "breaks", window.breaks.map((item, index) => index === breakIndex ? { ...item, startTime: event.target.value } : item))} required /></label>
                    <label className="auth-field"><span>To</span><input type="time" value={breakPeriod.endTime} onChange={(event) => updateWindow(window.index, "breaks", window.breaks.map((item, index) => index === breakIndex ? { ...item, endTime: event.target.value } : item))} required /></label>
                  </div>
                ))}
                </div>
              ))}
            </section>
          );
        })}
        <section className="provider-date-overrides">
          <div className="provider-day-heading"><h2>Date-specific availability and holidays</h2><button className="text-button" type="button" onClick={addDateOverride}>Add date</button></div>
          <p className="muted">Overrides replace weekly hours for one calendar date. Choose unavailable to block the full day.</p>
          {dateOverrides.map((override, index) => (
            <div className="provider-override-row" key={`override-${index}`}>
              <label className="auth-field"><span>Date</span><input type="date" value={override.date} onChange={(event) => setDateOverrides((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, date: event.target.value } : item))} required /></label>
              <label className="provider-checkbox"><input type="checkbox" checked={override.unavailable} onChange={(event) => setDateOverrides((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, unavailable: event.target.checked, windows: [] } : item))} /> Holiday / unavailable</label>
              {!override.unavailable && <label className="auth-field"><span>Working hours (optional)</span><span className="provider-date-hours"><input type="time" value={override.windows?.[0]?.startTime ?? ""} onChange={(event) => setDateOverrides((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, windows: [{ startTime: event.target.value, endTime: item.windows?.[0]?.endTime ?? "17:00", breaks: [] }] } : item))} /><input type="time" value={override.windows?.[0]?.endTime ?? ""} onChange={(event) => setDateOverrides((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, windows: [{ startTime: item.windows?.[0]?.startTime ?? "09:00", endTime: event.target.value, breaks: [] }] } : item))} /></span></label>}
              <button className="text-button danger-text" type="button" onClick={() => setDateOverrides((current) => current.filter((_, itemIndex) => itemIndex !== index))}>Remove</button>
            </div>
          ))}
        </section>
        <button className="button button-primary auth-submit" disabled={saving}>{saving ? "Saving…" : "Save availability"}</button>
      </form>
    </section>
  );
}

export function ProviderBookingsPage({ calendar = false }) {
  const [bookings, setBookings] = useState([]);
  const [reasons, setReasons] = useState({});
  const [extensions, setExtensions] = useState({});
  const [disputeForms, setDisputeForms] = useState({});
  const [disputes, setDisputes] = useState({});
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(true);

  const load = () => apiClient.get("/providers/me/bookings", { params: { group: "all", limit: 100 } })
    .then(({ data }) => setBookings(data.data.items))
    .finally(() => setLoading(false));

  useEffect(() => {
    load().catch((requestError) => setError(getError(requestError, "Could not load assigned bookings.")));
  }, []);

  const requestCancellation = async (event, bookingId) => {
    event.preventDefault();
    setError("");
    setNotice("");
    try {
      const { data } = await apiClient.post(`/providers/me/bookings/${bookingId}/cancellation`, {
        reason: reasons[bookingId],
      });
      setNotice(`Cancellation request submitted (${data.data.cancellation.refundEligibility.replaceAll("_", " ")}).`);
      setReasons((current) => ({ ...current, [bookingId]: "" }));
      await load();
    } catch (requestError) {
      setError(getError(requestError, "Could not submit the cancellation request."));
    }
  };

  const updateStatus = async (booking, status) => {
    setError("");
    setNotice("");
    try {
      await apiClient.patch(`/providers/me/bookings/${booking._id}/status`, {
        status,
        ...(status === "awaiting_customer_approval" ? { notes: booking.providerCompletionNotes ?? "" } : {}),
      });
      setNotice(status === "awaiting_customer_approval" ? "Completion sent to the customer for approval." : "Job status updated.");
      await load();
    } catch (requestError) {
      setError(getError(requestError, "Could not update this job."));
    }
  };

  const uploadPhoto = async (event, bookingId, kind) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setError("");
    setNotice("");
    try {
      const body = new FormData();
      body.append("image", file);
      await apiClient.post(`/providers/me/bookings/${bookingId}/photos?kind=${kind}`, body);
      setNotice(`${kind === "before" ? "Before-work" : "After-work"} photo uploaded securely.`);
      await load();
    } catch (requestError) {
      setError(getError(requestError, "Could not upload this work photo."));
    } finally {
      event.target.value = "";
    }
  };

  const openPhotos = async (bookingId, kind) => {
    setError("");
    try {
      const { data } = await apiClient.get(`/providers/me/bookings/${bookingId}/photos/${kind}`);
      for (const url of data.data.urls) window.open(url, "_blank", "noopener,noreferrer");
    } catch (requestError) {
      setError(getError(requestError, "Could not open work photos."));
    }
  };

  const requestExtension = async (event, bookingId) => {
    event.preventDefault();
    setError("");
    setNotice("");
    try {
      const input = extensions[bookingId] ?? {};
      await apiClient.post(`/providers/me/bookings/${bookingId}/extensions`, {
        requestedMinutes: Number(input.requestedMinutes),
        amountPence: Math.round(Number(input.amount) * 100),
        reason: input.reason,
      });
      setNotice("Additional work sent for customer approval. No price change is applied until approval.");
      setExtensions((current) => ({ ...current, [bookingId]: { requestedMinutes: "", amount: "", reason: "" } }));
      await load();
    } catch (requestError) {
      setError(getError(requestError, "Could not request additional work."));
    }
  };

  const toggleDisputeForm = async (bookingId) => {
    setError("");
    try {
      if (!(bookingId in disputes)) {
        const { data } = await apiClient.get(`/disputes/bookings/${bookingId}`);
        setDisputes((current) => ({ ...current, [bookingId]: data.data.dispute }));
      }
      setDisputeForms((current) => ({ ...current, [bookingId]: !current[bookingId] }));
    } catch (requestError) {
      setError(getError(requestError, "Could not load this booking's dispute."));
    }
  };

  const submitDispute = async (event, bookingId) => {
    event.preventDefault();
    const input = disputeForms[bookingId];
    setError("");
    setNotice("");
    try {
      const { data } = await apiClient.post(`/disputes/bookings/${bookingId}`, {
        complaint: input.complaint,
        evidence: (input.evidence ?? "").split("\n").map((item) => item.trim()).filter(Boolean),
      });
      setDisputes((current) => ({ ...current, [bookingId]: data.data.dispute }));
      setDisputeForms((current) => ({ ...current, [bookingId]: false }));
      setNotice("Your dispute has been submitted for review.");
    } catch (requestError) {
      setError(getError(requestError, "Could not submit this dispute."));
    }
  };

  const respondToDispute = async (event, bookingId) => {
    event.preventDefault();
    const input = disputeForms[bookingId] ?? {};
    setError("");
    setNotice("");
    try {
      const { data } = await apiClient.post(`/disputes/bookings/${bookingId}/response`, {
        response: input.response,
        evidence: (input.responseEvidence ?? "").split("\n").map((item) => item.trim()).filter(Boolean),
      });
      setDisputes((current) => ({ ...current, [bookingId]: data.data.dispute }));
      setDisputeForms((current) => ({ ...current, [bookingId]: false }));
      setNotice("Your response has been added to the dispute.");
    } catch (requestError) {
      setError(getError(requestError, "Could not submit your dispute response."));
    }
  };

  const renderBooking = (booking) => {
    const nextStatus = {
      provider_assigned: ["provider_on_the_way", "Mark on the way"],
      provider_on_the_way: ["arrived", "Mark arrived"],
      arrived: ["in_progress", "Start job"],
      in_progress: ["awaiting_customer_approval", "Submit completion"],
    }[booking.status];
    const address = booking.address;
    const navigationAddress = address
      ? `${address.addressLine1}, ${address.town}, ${address.postcode}`
      : "";
    return (
      <article className="dashboard-panel provider-booking-card" key={booking._id}>
        <div className="panel-heading"><div><p className="eyebrow">{booking.service?.name}</p><h2>{formatBookingTime(booking.startAt, booking.timezone)}</h2></div><span className="booking-status">{booking.status.replaceAll("_", " ")}</span></div>
        <p className="muted">{booking.durationMinutes} minutes · {booking.timezone} · {new Intl.NumberFormat("en-GB", { style: "currency", currency: booking.currency }).format(booking.totalPence / 100)}</p>
        {booking.customer && <p className="provider-customer-details">Customer: {booking.customer.displayName}{booking.customer.phone ? ` · ${booking.customer.phone}` : ""}</p>}
        {navigationAddress && <p className="provider-customer-details">{navigationAddress} · <a target="_blank" rel="noreferrer" href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(navigationAddress)}`}>Open navigation</a></p>}
        {nextStatus && <button className="button button-primary provider-job-action" type="button" onClick={() => updateStatus(booking, nextStatus[0])}>{nextStatus[1]}</button>}
        {["provider_assigned", "provider_on_the_way", "arrived", "in_progress", "awaiting_customer_approval"].includes(booking.status) && (
          <div className="provider-photo-actions">
            <label className="button button-secondary">Upload before-work photo<input hidden type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => uploadPhoto(event, booking._id, "before")} /></label>
            <button className="text-button" type="button" onClick={() => openPhotos(booking._id, "before")}>View before-work photos</button>
            {["in_progress", "awaiting_customer_approval"].includes(booking.status) && <>
              <label className="button button-secondary">Upload after-work photo<input hidden type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => uploadPhoto(event, booking._id, "after")} /></label>
              <button className="text-button" type="button" onClick={() => openPhotos(booking._id, "after")}>View after-work photos</button>
            </>}
          </div>
        )}
        {booking.status === "in_progress" && <form className="provider-extension-form" onSubmit={(event) => requestExtension(event, booking._id)}>
          <p className="eyebrow">ADDITIONAL WORK</p><strong>Customer approval is required before extra charges apply.</strong>
          <div className="provider-extension-fields">
            <label className="auth-field"><span>Extra minutes</span><input type="number" min="15" max="720" step="15" required value={extensions[booking._id]?.requestedMinutes ?? ""} onChange={(event) => setExtensions((current) => ({ ...current, [booking._id]: { ...current[booking._id], requestedMinutes: event.target.value } }))} /></label>
            <label className="auth-field"><span>Extra cost (£)</span><input type="number" min="0" step="0.01" required value={extensions[booking._id]?.amount ?? ""} onChange={(event) => setExtensions((current) => ({ ...current, [booking._id]: { ...current[booking._id], amount: event.target.value } }))} /></label>
            <label className="auth-field"><span>Reason</span><input minLength="3" maxLength="1000" required value={extensions[booking._id]?.reason ?? ""} onChange={(event) => setExtensions((current) => ({ ...current, [booking._id]: { ...current[booking._id], reason: event.target.value } }))} /></label>
          </div>
          <button className="button button-secondary" type="submit">Request approval</button>
        </form>}
        {!["cancelled", "expired", "completed", "disputed"].includes(booking.status) && <form className="provider-cancel-form" onSubmit={(event) => requestCancellation(event, booking._id)}><label className="auth-field"><span>Request cancellation</span><input value={reasons[booking._id] ?? ""} minLength="3" maxLength="1000" onChange={(event) => setReasons((current) => ({ ...current, [booking._id]: event.target.value }))} placeholder="Reason for your request" required /></label><button className="button button-secondary" type="submit">Request cancellation</button></form>}
        {!["cancelled", "expired"].includes(booking.status) && <section className="provider-dispute-box">
          <button type="button" className="text-button" onClick={() => void toggleDisputeForm(booking._id)}>Dispute / case status</button>
          {disputes[booking._id] && <article className="customer-message">
            <strong>Case · {disputes[booking._id].status.replaceAll("_", " ")}</strong>
            <p>{disputes[booking._id].complaint}</p>
            {disputes[booking._id].customerResponse && <p>Customer response: {disputes[booking._id].customerResponse}</p>}
            {disputes[booking._id].status === "resolved" && <p>Decision: {disputes[booking._id].decision?.replaceAll("_", " ")}</p>}
          </article>}
          {disputeForms[booking._id] === true && !disputes[booking._id] && <form className="auth-form" onSubmit={(event) => submitDispute(event, booking._id)}>
            <label className="auth-field"><span>What is the dispute about?</span><textarea rows="4" minLength="10" maxLength="5000" required value={disputeForms[booking._id]?.complaint ?? ""} onChange={(event) => setDisputeForms((current) => ({ ...current, [booking._id]: { ...current[booking._id], complaint: event.target.value } }))} /></label>
            <label className="auth-field"><span>Evidence notes (one item per line)</span><textarea rows="3" maxLength="5000" value={disputeForms[booking._id]?.evidence ?? ""} onChange={(event) => setDisputeForms((current) => ({ ...current, [booking._id]: { ...current[booking._id], evidence: event.target.value } }))} /></label>
            <button className="button button-secondary" type="submit">Submit dispute</button>
          </form>}
          {disputeForms[booking._id] === true && disputes[booking._id]?.initiatorRole === "customer" && disputes[booking._id]?.status !== "resolved" && <form className="auth-form" onSubmit={(event) => respondToDispute(event, booking._id)}>
            <label className="auth-field"><span>Your response</span><textarea rows="4" minLength="10" maxLength="5000" required value={disputeForms[booking._id]?.response ?? ""} onChange={(event) => setDisputeForms((current) => ({ ...current, [booking._id]: { ...current[booking._id], response: event.target.value } }))} /></label>
            <label className="auth-field"><span>Evidence notes (one item per line)</span><textarea rows="3" maxLength="5000" value={disputeForms[booking._id]?.responseEvidence ?? ""} onChange={(event) => setDisputeForms((current) => ({ ...current, [booking._id]: { ...current[booking._id], responseEvidence: event.target.value } }))} /></label>
            <button className="button button-secondary" type="submit">Submit response</button>
          </form>}
          {disputeForms[booking._id] === true && disputes[booking._id] && <p className="muted">A dispute is already registered for this booking.</p>}
        </section>}
      </article>
    );
  };

  const visibleBookings = calendar
    ? [...bookings].sort((a, b) => new Date(a.startAt) - new Date(b.startAt))
    : bookings.filter((booking) => booking.status !== "completed");
  const calendarDays = calendar
    ? visibleBookings.reduce((groups, booking) => {
      const key = bookingDateKey(booking.startAt, booking.timezone);
      groups.set(key, [...(groups.get(key) ?? []), booking]);
      return groups;
    }, new Map())
    : null;

  return (
    <section className="provider-schedule-page">
      <div className="welcome-row"><div><p className="eyebrow">{calendar ? "PROVIDER CALENDAR" : "YOUR SCHEDULE"}</p><h1>{calendar ? "Calendar" : "Assigned jobs"}</h1><p className="welcome-note">Customer and address details are only shown for bookings assigned to you.</p></div></div>
      {error && <p className="form-message form-error" role="alert">{error}</p>}
      {notice && <p className="form-message form-success" role="status">{notice}</p>}
      {loading && <p className="muted">Loading bookings…</p>}
      {!loading && visibleBookings.length === 0 && <div className="dashboard-panel empty-state"><h3>No assigned jobs</h3><p>When a booking is accepted and assigned to you, it will appear here.</p></div>}
      <div className="provider-booking-list">
        {calendarDays
          ? [...calendarDays.entries()].map(([date, items]) => <section className="provider-calendar-day" key={date}><h2>{new Intl.DateTimeFormat("en-GB", { dateStyle: "full", timeZone: "Europe/London" }).format(new Date(`${date}T12:00:00Z`))}</h2>{items.map(renderBooking)}</section>)
          : visibleBookings.map(renderBooking)}
      </div>
    </section>
  );
}
