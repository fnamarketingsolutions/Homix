import { useCallback, useEffect, useState } from "react";
import { apiClient } from "../apiClient.js";

const reviewStatuses = ["pending", "published", "rejected", "hidden"];

function messageFrom(error) {
  return error.response?.data?.message ?? "The review operation could not be completed.";
}

export default function ReviewManagementPage() {
  const [tab, setTab] = useState("reviews");
  const [status, setStatus] = useState("pending");
  const [reviews, setReviews] = useState([]);
  const [reports, setReports] = useState([]);
  const [moderationNotes, setModerationNotes] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      if (tab === "reports") {
        const { data } = await apiClient.get("/admin/reviews/reports");
        setReports(data.data.items);
      } else {
        const { data } = await apiClient.get("/admin/reviews", { params: { status } });
        setReviews(data.data.items);
      }
    } catch (requestError) {
      setError(messageFrom(requestError));
    } finally {
      setLoading(false);
    }
  }, [status, tab]);

  useEffect(() => { void load(); }, [load]);

  const moderate = async (reviewId, nextStatus) => {
    setError("");
    setNotice("");
    try {
      await apiClient.patch(`/admin/reviews/${reviewId}`, {
        status: nextStatus,
        note: moderationNotes[reviewId] ?? "",
      });
      setNotice(`Review ${nextStatus}.`);
      await load();
    } catch (requestError) {
      setError(messageFrom(requestError));
    }
  };

  const resolveReport = async (reportId, nextStatus) => {
    setError("");
    setNotice("");
    try {
      await apiClient.patch(`/admin/reviews/reports/${reportId}`, { status: nextStatus });
      setNotice(`Report ${nextStatus}.`);
      await load();
    } catch (requestError) {
      setError(messageFrom(requestError));
    }
  };

  return (
    <section className="ops-page">
      <div className="welcome-row">
        <div><p className="eyebrow">CUSTOMER TRUST</p><h1>Review moderation</h1><p className="welcome-note">Only completed-booking reviews are eligible for publication.</p></div>
      </div>
      {error && <p className="form-message form-error" role="alert">{error}</p>}
      {notice && <p className="form-message form-success" role="status">{notice}</p>}
      <div className="booking-tabs" role="tablist" aria-label="Review moderation">
        <button type="button" className={tab === "reviews" ? "active" : ""} onClick={() => setTab("reviews")}>Reviews</button>
        <button type="button" className={tab === "reports" ? "active" : ""} onClick={() => setTab("reports")}>Reports</button>
      </div>
      {tab === "reviews" && <label className="auth-field"><span>Filter status</span><select value={status} onChange={(event) => setStatus(event.target.value)}>{reviewStatuses.map((item) => <option key={item} value={item}>{item}</option>)}</select></label>}
      {loading && <p className="muted">Loading moderation queue…</p>}
      {!loading && tab === "reviews" && reviews.length === 0 && <p className="muted">No reviews in this queue.</p>}
      {!loading && tab === "reviews" && reviews.map((review) => (
        <article className="dashboard-panel ops-message" key={review._id}>
          <div className="panel-heading">
            <div><p className="eyebrow">{review.service?.name} · Verified booking</p><h2>{review.customer?.displayName ?? review.customer?.email}</h2></div>
            <span className="status-pill">{review.status}</span>
          </div>
          <p>Provider: {review.provider?.displayName ?? review.provider?.email} · Provider rating {review.providerRating}/5 · Service rating {review.serviceRating}/5</p>
          <p>{review.feedback || "No written feedback."}</p>
          <p className="muted">{review.openReportCount} open report(s) · {new Date(review.createdAt).toLocaleString("en-GB")}</p>
          <label className="auth-field"><span>Moderation note</span><input maxLength="1000" value={moderationNotes[review._id] ?? ""} onChange={(event) => setModerationNotes((current) => ({ ...current, [review._id]: event.target.value }))} /></label>
          <div className="booking-action-buttons">
            {review.status !== "published" && <button className="button button-primary" type="button" onClick={() => void moderate(review._id, "published")}>Publish</button>}
            {review.status !== "rejected" && <button className="button button-secondary" type="button" onClick={() => void moderate(review._id, "rejected")}>Reject</button>}
            {review.status !== "hidden" && review.status !== "pending" && <button className="button button-secondary" type="button" onClick={() => void moderate(review._id, "hidden")}>Hide</button>}
          </div>
        </article>
      ))}
      {!loading && tab === "reports" && reports.length === 0 && <p className="muted">No open review reports.</p>}
      {!loading && tab === "reports" && reports.map((report) => (
        <article className="dashboard-panel ops-message" key={report._id}>
          <p className="eyebrow">REPORTED REVIEW · {report.review?.service?.name}</p>
          <h2>{report.review?.customer?.displayName ?? "Customer"} · {report.review?.serviceRating}/5</h2>
          <p><strong>Report reason:</strong> {report.reason}</p>
          <p><strong>Review:</strong> {report.review?.feedback || "No written feedback."}</p>
          <p className="muted">Reported by {report.reporter?.displayName ?? report.reporter?.email}</p>
          <div className="booking-action-buttons">
            <button className="button button-primary" type="button" onClick={() => void resolveReport(report._id, "resolved")}>Resolve report</button>
            <button className="button button-secondary" type="button" onClick={() => void resolveReport(report._id, "dismissed")}>Dismiss report</button>
          </div>
        </article>
      ))}
    </section>
  );
}
