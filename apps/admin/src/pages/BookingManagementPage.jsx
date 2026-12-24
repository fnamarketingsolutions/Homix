import { useEffect, useState } from "react";
import { apiClient } from "../apiClient.js";

const defaultPolicy = {
  slotIntervalMinutes: 30,
  bufferMinutes: 30,
  minimumNoticeHours: 24,
  bookingWindowDays: 90,
  paymentRequirement: "before_confirmation",
  paymentHoldMinutes: 30,
  cancellationRules: {
    customer: { freeCancellationMinutesBeforeStart: null, lateRefundOutcome: "manual_review", lateRefundBps: null },
    provider: { freeCancellationMinutesBeforeStart: null, lateRefundOutcome: "manual_review", lateRefundBps: null },
    admin: { freeCancellationMinutesBeforeStart: null, lateRefundOutcome: "manual_review", lateRefundBps: null },
  },
};

function getError(error, fallback) {
  return error.response?.data?.message ?? fallback;
}

function formatBookingDate(value, timezone) {
  return new Intl.DateTimeFormat("en-GB", {
    weekday: "short",
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: timezone ?? "Europe/London",
    timeZoneName: "short",
  }).format(new Date(value));
}

export default function BookingManagementPage() {
  const [tab, setTab] = useState("bookings");
  const [policy, setPolicy] = useState(defaultPolicy);
  const [bookings, setBookings] = useState([]);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [selectedDetail, setSelectedDetail] = useState(null);
  const [providerId, setProviderId] = useState("");
  const [requests, setRequests] = useState({ cancellations: [], support: [] });
  const [cancelReasons, setCancelReasons] = useState({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = async () => {
    setLoading(true);
    try {
      const [policyResponse, bookingsResponse, requestsResponse] = await Promise.all([
        apiClient.get("/admin/bookings/policy"),
        apiClient.get("/admin/bookings", { params: { ...(search.trim() ? { q: search.trim() } : {}), ...(statusFilter ? { status: statusFilter } : {}) } }),
        apiClient.get("/admin/bookings/requests"),
      ]);
      setPolicy(policyResponse.data.data.policy);
      setBookings(bookingsResponse.data.data.items);
      setRequests(requestsResponse.data.data);
    } catch (requestError) {
      setError(getError(requestError, "Could not load booking operations."));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void load(); }, []);

  const updatePolicy = (key, value) => {
    setPolicy((current) => ({ ...current, [key]: value }));
  };

  const updateCancellationRule = (role, key, value) => {
    setPolicy((current) => ({
      ...current,
      cancellationRules: {
        ...current.cancellationRules,
        [role]: { ...current.cancellationRules[role], [key]: value },
      },
    }));
  };

  const savePolicy = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const payload = {
        slotIntervalMinutes: Number(policy.slotIntervalMinutes),
        bufferMinutes: Number(policy.bufferMinutes),
        minimumNoticeHours: Number(policy.minimumNoticeHours),
        bookingWindowDays: Number(policy.bookingWindowDays),
        paymentRequirement: policy.paymentRequirement,
        paymentHoldMinutes: Number(policy.paymentHoldMinutes),
        cancellationRules: Object.fromEntries(
          Object.entries(policy.cancellationRules).map(([role, rule]) => [
            role,
            {
              ...rule,
              freeCancellationMinutesBeforeStart:
                rule.freeCancellationMinutesBeforeStart === "" || rule.freeCancellationMinutesBeforeStart === null
                  ? null
                  : Number(rule.freeCancellationMinutesBeforeStart),
              lateRefundBps:
                rule.lateRefundBps === "" || rule.lateRefundBps === null
                  ? null
                  : Number(rule.lateRefundBps),
            },
          ]),
        ),
      };
      const { data } = await apiClient.put("/admin/bookings/policy", payload);
      setPolicy(data.data.policy);
      setNotice("Booking and cancellation policy saved. Update legal wording only after appropriate UK consumer-law review.");
    } catch (requestError) {
      setError(getError(requestError, "Could not save booking policy."));
    } finally {
      setSaving(false);
    }
  };

  const reviewRequest = async (requestId, decision) => {
    setError("");
    try {
      await apiClient.patch(`/admin/bookings/requests/${requestId}`, { decision, note: "" });
      setNotice(`Request ${decision}.`);
      await load();
    } catch (requestError) {
      setError(getError(requestError, "Could not review this request."));
    }
  };

  const cancelBooking = async (event, bookingId) => {
    event.preventDefault();
    setError("");
    try {
      await apiClient.post(`/admin/bookings/${bookingId}/cancellation`, {
        reason: cancelReasons[bookingId],
      });
      setNotice("Booking cancelled under the configured admin cancellation policy.");
      setCancelReasons((current) => ({ ...current, [bookingId]: "" }));
      await load();
    } catch (requestError) {
      setError(getError(requestError, "Could not cancel this booking."));
    }
  };

  const openBooking = async (bookingId) => {
    setError("");
    try {
      const { data } = await apiClient.get(`/admin/bookings/${bookingId}`);
      setSelectedDetail(data.data);
      setProviderId("");
    } catch (requestError) {
      setError(getError(requestError, "Could not load booking details."));
    }
  };

  const reassignProvider = async (event) => {
    event.preventDefault();
    if (!selectedDetail || !providerId.trim()) return;
    setError("");
    try {
      await apiClient.post(`/admin/bookings/${selectedDetail.booking._id}/assign`, { providerId: providerId.trim() });
      setNotice("Eligible provider assigned to the booking.");
      await Promise.all([load(), openBooking(selectedDetail.booking._id)]);
    } catch (requestError) {
      setError(getError(requestError, "Could not assign this provider. Check eligibility and availability."));
    }
  };

  if (loading) return <p className="muted">Loading booking operations…</p>;

  return (
    <section className="booking-admin-page">
      <div className="welcome-row"><div><p className="eyebrow">MARKETPLACE OPERATIONS</p><h1>Booking management</h1><p className="welcome-note">Review booking requests and configure scheduling and cancellation policies.</p></div></div>
      {error && <p className="form-message form-error" role="alert">{error}</p>}
      {notice && <p className="form-message form-success" role="status">{notice}</p>}
      <div className="booking-tabs" role="tablist">
        {[["bookings", "Bookings"], ["requests", "Requests & support"], ["policy", "Booking policy"]].map(([value, label]) => <button type="button" className={tab === value ? "active" : ""} onClick={() => setTab(value)} key={value}>{label}</button>)}
      </div>

      {tab === "bookings" && (
        <section className="dashboard-panel admin-booking-list">
          <div className="panel-heading"><div><p className="eyebrow">BOOKINGS</p><h2>{bookings.length} bookings</h2></div><button className="text-button" type="button" onClick={() => void load()}>Refresh</button></div>
          <form className="admin-booking-filters" onSubmit={(event) => { event.preventDefault(); void load(); }}>
            <label className="auth-field"><span>Booking ID</span><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Paste booking ID" /></label>
            <label className="auth-field"><span>Status</span><select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}><option value="">All statuses</option>{["draft", "pending_payment", "confirmed", "searching_provider", "provider_assigned", "provider_on_the_way", "arrived", "in_progress", "awaiting_customer_approval", "completed", "cancelled", "expired", "disputed"].map((status) => <option value={status} key={status}>{status.replaceAll("_", " ")}</option>)}</select></label>
            <button className="button button-primary" type="submit">Search</button>
          </form>
          {bookings.length === 0 && <p className="muted">No bookings yet.</p>}
          {bookings.map((booking) => (
            <article className="admin-booking-row" key={booking._id}>
              <div><strong>{booking.service?.name ?? "Home service"}</strong><p>{booking.customer?.displayName} · {booking.customer?.email}</p><small>{formatBookingDate(booking.startAt, booking.timezone)} · {booking.durationMinutes} minutes</small><button className="text-button" type="button" onClick={() => void openBooking(booking._id)}>View details</button></div>
              <div><span className="booking-status">{booking.status.replaceAll("_", " ")}</span><p>{booking.paymentStatus.replaceAll("_", " ")} · £{(booking.totalPence / 100).toFixed(2)}</p>{booking.provider && <small>Provider: {booking.provider.displayName}</small>}</div>
              {!["cancelled", "expired", "completed", "disputed"].includes(booking.status) && <form className="admin-cancel-form" onSubmit={(event) => cancelBooking(event, booking._id)}><input aria-label="Admin cancellation reason" placeholder="Reason" value={cancelReasons[booking._id] ?? ""} minLength="3" onChange={(event) => setCancelReasons((current) => ({ ...current, [booking._id]: event.target.value }))} required /><button className="button button-secondary">Cancel</button></form>}
            </article>
          ))}
          {selectedDetail && <section className="admin-booking-detail">
            <div className="panel-heading"><div><p className="eyebrow">BOOKING TIMELINE & BREAKDOWN</p><h2>{selectedDetail.booking.service?.name ?? "Booking detail"}</h2></div><button className="text-button" type="button" onClick={() => setSelectedDetail(null)}>Close</button></div>
            <p className="muted">{selectedDetail.booking._id} · {selectedDetail.booking.customer?.displayName} · {selectedDetail.booking.provider?.displayName ?? "Unassigned"} · {selectedDetail.booking.status.replaceAll("_", " ")}</p>
            {selectedDetail.address && <p className="muted">{selectedDetail.address.addressLine1}, {selectedDetail.address.town}, {selectedDetail.address.postcode}</p>}
            <div className="admin-detail-breakdown">
              <strong>Price breakdown</strong>
              {selectedDetail.estimate?.breakdown?.breakdown?.items?.map((item, index) => <div className="breakdown-row" key={`${item.name}-${index}`}><span>{item.name ?? item.type}</span><span>£{(item.amount / 100).toFixed(2)}</span></div>)}
              {selectedDetail.estimate?.breakdown?.fees?.map((item) => <div className="breakdown-row" key={item.name}><span>{item.name}</span><span>£{(item.amount / 100).toFixed(2)}</span></div>)}
              <div className="breakdown-row breakdown-total"><span>Total (GBP)</span><span>£{(selectedDetail.booking.totalPence / 100).toFixed(2)}</span></div>
            </div>
            <ol className="booking-timeline">{selectedDetail.statusHistory?.map((item) => <li key={item._id}><strong>{item.toStatus.replaceAll("_", " ")}</strong><span>{formatBookingDate(item.occurredAt, "Europe/London")}</span>{item.reason && <small>{item.reason}</small>}</li>)}</ol>
            {["confirmed", "searching_provider", "provider_assigned"].includes(selectedDetail.booking.status) && <form className="admin-assign-form" onSubmit={reassignProvider}><label className="auth-field"><span>Manually assign eligible provider by account ID</span><input value={providerId} onChange={(event) => setProviderId(event.target.value)} required /></label><button className="button button-secondary" type="submit">Assign / reassign provider</button><small>Server checks provider verification, service area, qualifications and availability.</small></form>}
          </section>}
        </section>
      )}

      {tab === "requests" && (
        <div className="booking-admin-panels">
          <section className="dashboard-panel">
            <p className="eyebrow">PENDING CUSTOMER / PROVIDER REQUESTS</p><h2>Cancellation and reschedule</h2>
            {requests.cancellations.length === 0 && <p className="muted">No requests awaiting review.</p>}
            {requests.cancellations.map((request) => (
              <article className="admin-booking-row" key={request._id}>
                <div><strong>{request.requestType.replaceAll("_", " ")}</strong><p>{request.requestedBy?.displayName} · {request.requestedByRole}</p><small>{request.reason} · Refund eligibility: {request.refundEligibility.replaceAll("_", " ")}</small></div>
                <div className="admin-request-actions"><button className="button button-primary" type="button" onClick={() => reviewRequest(request._id, "approved")}>Approve</button><button className="button button-secondary" type="button" onClick={() => reviewRequest(request._id, "rejected")}>Reject</button></div>
              </article>
            ))}
          </section>
          <section className="dashboard-panel">
            <p className="eyebrow">CUSTOMER SUPPORT</p><h2>Booking enquiries</h2>
            {requests.support.length === 0 && <p className="muted">No support requests yet.</p>}
            {requests.support.map((item) => <article className="admin-booking-row" key={item._id}><div><strong>{item.subject}</strong><p>{item.customer?.displayName} · {item.customer?.email}</p><small>{item.message}</small></div><span className="booking-status">{item.status.replaceAll("_", " ")}</span></article>)}
          </section>
        </div>
      )}

      {tab === "policy" && (
        <form className="dashboard-panel booking-policy-form" onSubmit={savePolicy}>
          <p className="eyebrow">SCHEDULING</p><h2>Booking rules</h2>
          <p className="muted">Times are always evaluated in Europe/London. Provider windows and real bookings determine which slots customers can select.</p>
          <div className="policy-number-grid">
            {[["slotIntervalMinutes", "Slot interval (minutes)"], ["bufferMinutes", "Provider buffer (minutes)"], ["minimumNoticeHours", "Minimum notice (hours)"], ["bookingWindowDays", "Booking window (days)"], ["paymentHoldMinutes", "Pending-payment hold (minutes)"]].map(([key, label]) => <label className="auth-field" key={key}><span>{label}</span><input type="number" min="0" value={policy[key]} onChange={(event) => updatePolicy(key, event.target.value)} required /></label>)}
          </div>
          <label className="auth-field"><span>Confirmation payment policy</span><select value={policy.paymentRequirement} onChange={(event) => updatePolicy("paymentRequirement", event.target.value)}><option value="before_confirmation">Payment required before confirmation</option><option value="none">No payment required (confirm immediately)</option></select></label>
          <p className="booking-payment-note">No payment gateway is connected in Phase 4. Payment-required bookings remain pending_payment and expire after the configured hold; do not treat them as paid or confirmed.</p>
          <p className="eyebrow policy-section-heading">CANCELLATION & REFUND POLICY</p>
          <p className="muted">These are operator-configured rules, not legal advice or a statement of statutory rights. Have the policy reviewed for UK consumer-law compliance before activation.</p>
          {Object.entries(policy.cancellationRules).map(([role, rule]) => (
            <section className="policy-rule" key={role}>
              <h3>{role[0].toUpperCase() + role.slice(1)} cancellation</h3>
              <div className="policy-number-grid">
                <label className="auth-field"><span>Free cancellation window (minutes; blank = manual review)</span><input type="number" min="0" value={rule.freeCancellationMinutesBeforeStart ?? ""} onChange={(event) => updateCancellationRule(role, "freeCancellationMinutesBeforeStart", event.target.value)} /></label>
                <label className="auth-field"><span>Late cancellation outcome</span><select value={rule.lateRefundOutcome} onChange={(event) => updateCancellationRule(role, "lateRefundOutcome", event.target.value)}><option value="manual_review">Manual review</option><option value="full_refund">Full refund eligibility</option><option value="partial_refund">Partial refund eligibility</option><option value="no_refund">Not eligible under configured policy</option></select></label>
                {rule.lateRefundOutcome === "partial_refund" && <label className="auth-field"><span>Partial refund (basis points)</span><input type="number" min="0" max="10000" value={rule.lateRefundBps ?? ""} onChange={(event) => updateCancellationRule(role, "lateRefundBps", event.target.value)} required /></label>}
              </div>
            </section>
          ))}
          <button className="button button-primary auth-submit" disabled={saving}>{saving ? "Saving…" : "Save policy"}</button>
        </form>
      )}
    </section>
  );
}
