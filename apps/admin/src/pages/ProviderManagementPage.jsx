import { useCallback, useEffect, useState } from "react";
import { apiClient } from "../apiClient.js";

function messageFrom(error, fallback) {
  return error.response?.data?.message ?? fallback;
}

function formatDate(value) {
  return value ? new Date(value).toLocaleDateString("en-GB") : "No expiry date";
}

export default function ProviderManagementPage() {
  const [applications, setApplications] = useState([]);
  const [status, setStatus] = useState("pending");
  const [rightToWork, setRightToWork] = useState({});
  const [notes, setNotes] = useState({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [selectedOverview, setSelectedOverview] = useState(null);

  const load = useCallback(async () => {
    setError("");
    try {
      const { data } = await apiClient.get("/admin/providers", { params: { status, page: 1, limit: 50 } });
      setApplications(data.data.items);
    } catch (requestError) {
      setError(messageFrom(requestError, "Could not load provider applications."));
    } finally {
      setLoading(false);
    }
  }, [status]);

  useEffect(() => { void load(); }, [load]);

  const reviewDocument = async (providerId, documentId, decision) => {
    setBusy(documentId);
    setError("");
    setMessage("");
    try {
      const { data } = await apiClient.patch(
        `/admin/providers/${providerId}/documents/${documentId}/review`,
        { decision, note: notes[documentId] ?? "" },
      );
      setMessage(data.message);
      await load();
    } catch (requestError) {
      setError(messageFrom(requestError, "Could not review this document."));
    } finally {
      setBusy("");
    }
  };

  const openDocument = async (providerId, documentId) => {
    setError("");
    try {
      const { data } = await apiClient.get(
        `/admin/providers/${providerId}/documents/${documentId}/download`,
      );
      window.open(data.data.url, "_blank", "noopener,noreferrer");
    } catch (requestError) {
      setError(messageFrom(requestError, "Could not open this document."));
    }
  };

  const reviewApplication = async (providerId, decision) => {
    setBusy(providerId);
    setError("");
    setMessage("");
    try {
      const { data } = await apiClient.patch(`/admin/providers/${providerId}/review`, {
        decision,
        rightToWorkStatus: rightToWork[providerId] ?? "pending",
        note: notes[providerId] ?? "",
      });
      setMessage(data.message);
      await load();
    } catch (requestError) {
      setError(messageFrom(requestError, "Could not review this provider application."));
    } finally {
      setBusy("");
    }
  };

  const loadOverview = async (providerId) => {
    setError("");
    try {
      const { data } = await apiClient.get(`/admin/providers/${providerId}/overview`);
      setSelectedOverview(data.data);
    } catch (requestError) {
      setError(messageFrom(requestError, "Could not load provider history."));
    }
  };

  return (
    <section className="provider-review-page">
      <div className="profile-heading">
        <p className="eyebrow">PROVIDER VERIFICATION</p>
        <h1 className="section-title">Provider applications</h1>
        <p className="muted">Review identity and supporting documents before activating provider access.</p>
      </div>
      {error && <p className="form-message form-error" role="alert">{error}</p>}
      {message && <p className="form-message form-success" role="status">{message}</p>}
      <label className="auth-field provider-filter">
        <span>Account status</span>
        <select value={status} onChange={(event) => setStatus(event.target.value)}>
          <option value="pending">Pending</option>
          <option value="active">Active</option>
          <option value="suspended">Suspended</option>
          <option value="rejected">Rejected</option>
        </select>
      </label>
      {loading && <p className="muted">Loading applications…</p>}
      {!loading && applications.length === 0 && <div className="dashboard-panel empty-state"><h3>No applications</h3><p>There are no providers with this account status.</p></div>}
      <div className="provider-review-list">
        {applications.map((application) => (
          <article className="dashboard-panel provider-review-card" key={application._id}>
            <div className="panel-heading">
              <div><p className="eyebrow">{application.profile?.businessName || "Provider application"}</p><h2>{application.displayName}</h2></div>
              <span className={`status-pill status-${application.status}`}>{application.status}</span>
            </div>
            <p className="muted">{application.email} · {application.phone || "No phone"} · Email {application.emailVerifiedAt ? "verified" : "unverified"} · Phone {application.phoneVerifiedAt ? "verified" : "unverified"}</p>
            <button className="text-button" type="button" onClick={() => void loadOverview(application._id)}>View job and payout history</button>
            <div className="provider-review-facts">
              <span>Profile: {application.profile?.profileCompletion ?? 0}%</span>
              <span>Identity: {application.profile?.identityVerificationStatus ?? "pending"}</span>
              <span>Right to work: {application.profile?.rightToWorkStatus ?? "pending"}</span>
              <span>Services: {application.profile?.services?.join(", ") || "Not selected"}</span>
              <span>Coverage: {application.profile?.servicePostcodes?.join(", ") || "Not selected"}</span>
              <span>Travel radius: {application.profile?.travelRadiusMiles ?? 10} miles</span>
            </div>
            <h3>Documents</h3>
            {application.documents?.length ? (
              <div className="provider-document-list">
                {application.documents.map((document) => (
                  <div className="provider-document-row" key={document._id}>
                    <div><strong>{document.kind.replaceAll("_", " ")}</strong><span>{document.qualificationName || document.originalName}</span><small>{document.reviewStatus} · Expires {formatDate(document.expiresAt)}</small></div>
                    <div className="provider-document-actions">
                      <button className="text-button" type="button" onClick={() => openDocument(application._id, document._id)}>View</button>
                      {document.reviewStatus === "pending" && <>
                        <button className="text-button" type="button" disabled={busy === document._id} onClick={() => reviewDocument(application._id, document._id, "approved")}>Approve</button>
                        <button className="text-button danger-text" type="button" disabled={busy === document._id} onClick={() => reviewDocument(application._id, document._id, "rejected")}>Reject</button>
                      </>}
                    </div>
                  </div>
                ))}
              </div>
            ) : <p className="muted">No supporting documents uploaded.</p>}
            {application.status === "pending" && (
              <div className="provider-review-actions">
                <label className="auth-field"><span>Right-to-work review</span><select value={rightToWork[application._id] ?? application.profile?.rightToWorkStatus ?? "pending"} onChange={(event) => setRightToWork((current) => ({ ...current, [application._id]: event.target.value }))}><option value="pending">Pending review</option><option value="approved">Approved (document required)</option><option value="not_required">Not applicable</option><option value="rejected">Rejected</option></select></label>
                <label className="auth-field"><span>Review note</span><input value={notes[application._id] ?? ""} onChange={(event) => setNotes((current) => ({ ...current, [application._id]: event.target.value }))} maxLength="1000" /></label>
                <button className="button button-primary" type="button" disabled={busy === application._id} onClick={() => reviewApplication(application._id, "approve")}>Approve provider</button>
                <button className="button button-secondary" type="button" disabled={busy === application._id} onClick={() => reviewApplication(application._id, "request_changes")}>Request changes</button>
                <button className="text-button danger-text" type="button" disabled={busy === application._id} onClick={() => reviewApplication(application._id, "reject")}>Reject application</button>
              </div>
            )}
          </article>
        ))}
      </div>
      {selectedOverview && <section className="dashboard-panel provider-overview-panel">
        <div className="panel-heading"><div><p className="eyebrow">PROVIDER OPERATIONS</p><h2>{selectedOverview.user.displayName} · job and payout history</h2></div><button className="text-button" type="button" onClick={() => setSelectedOverview(null)}>Close</button></div>
        <p className="muted">{selectedOverview.user.email} · {selectedOverview.profile?.businessName ?? "Independent provider"} · {selectedOverview.profile?.averageRating ?? 0} average rating</p>
        <h3>Recent jobs</h3>
        {selectedOverview.bookings.map((booking) => <div className="account-booking-row" key={booking._id}><span>{booking.service?.name ?? "Home service"} · {booking.status.replaceAll("_", " ")}</span><span>{new Date(booking.startAt).toLocaleDateString("en-GB")} · £{(booking.totalPence / 100).toFixed(2)}</span></div>)}
        {selectedOverview.bookings.length === 0 && <p className="muted">No jobs recorded.</p>}
        <h3>Payout records</h3>
        {selectedOverview.payouts.map((payout) => <div className="account-booking-row" key={payout._id}><span>{payout.status}</span><span>£{(payout.amountPence / 100).toFixed(2)} · {new Date(payout.createdAt).toLocaleDateString("en-GB")}</span></div>)}
        {selectedOverview.payouts.length === 0 && <p className="muted">No payout records. Provider earnings are not marked as paid without a paid payout record.</p>}
      </section>}
    </section>
  );
}
