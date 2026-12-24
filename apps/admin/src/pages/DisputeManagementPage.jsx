import { useEffect, useState } from "react";
import { useSelector } from "react-redux";
import { apiClient } from "../apiClient.js";

const outcomes = ["uphold_customer", "uphold_provider", "partial_resolution", "no_action"];
const outcomeLabels = { uphold_customer: "Uphold customer", uphold_provider: "Uphold provider", partial_resolution: "Partial resolution", no_action: "No action" };

function pounds(pence = 0) {
  return new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP" }).format(pence / 100);
}

export default function DisputeManagementPage() {
  const permissions = useSelector((state) => state.app.user?.permissions ?? []);
  const canDecide = permissions.includes("disputes:manage") || permissions.includes("*");
  const [disputes, setDisputes] = useState([]);
  const [selected, setSelected] = useState(null);
  const [decision, setDecision] = useState(outcomes[0]);
  const [note, setNote] = useState("");
  const [adjustment, setAdjustment] = useState("0");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setError("");
    try {
      const { data } = await apiClient.get("/admin/disputes");
      setDisputes(data.data.disputes);
    } catch (requestError) {
      setError(requestError.response?.data?.message ?? "Could not load disputes.");
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => { void load(); }, []);

  const decide = async (event) => {
    event.preventDefault();
    if (!selected || !canDecide) return;
    setError("");
    setNotice("");
    try {
      const { data } = await apiClient.patch(`/admin/disputes/${selected._id}/decision`, {
        decision,
        note,
        adjustmentPence: Math.round(Number(adjustment || 0) * 100),
      });
      setSelected(data.data.dispute);
      setNotice(Number(adjustment) > 0
        ? "Decision recorded. The adjustment is only logged and requires separate finance processing."
        : "Decision recorded.");
      setNote("");
      await load();
    } catch (requestError) {
      setError(requestError.response?.data?.message ?? "Could not record this decision.");
    }
  };

  return (
    <section className="ops-page">
      <div className="welcome-row"><div><p className="eyebrow">BOOKING RESOLUTION</p><h1>Dispute review</h1><p className="welcome-note">Review both parties’ statements and record a reasoned outcome.</p></div></div>
      {error && <p className="form-message form-error" role="alert">{error}</p>}
      {notice && <p className="form-message form-success" role="status">{notice}</p>}
      <div className="ops-grid">
        <section className="dashboard-panel ops-list">
          <div className="panel-heading"><div><p className="eyebrow">CASE QUEUE</p><h2>{disputes.filter((item) => item.status !== "resolved").length} open</h2></div></div>
          {loading && <p className="muted">Loading disputes…</p>}
          {!loading && disputes.length === 0 && <p className="muted">No disputes found.</p>}
          {disputes.map((item) => <button className={`ops-list-row ${selected?._id === item._id ? "is-selected" : ""}`} key={item._id} onClick={() => setSelected(item)}>
            <span><strong>{item.booking?.service?.name ?? `Booking ${String(item.booking?._id ?? item.booking).slice(-8)}`}</strong><small>{item.initiatorRole} · {item.status.replaceAll("_", " ")} · {new Date(item.createdAt).toLocaleDateString("en-GB")}</small></span>
            <span className="status-pill">{item.booking?.status ?? "booking"}</span>
          </button>)}
        </section>
        <section className="dashboard-panel ops-detail">
          {!selected ? <div className="empty-state"><span className="empty-icon">⚑</span><h3>Select a case</h3><p>Dispute evidence and decision controls appear here.</p></div> : <>
            <p className="eyebrow">CASE {String(selected._id).slice(-8)}</p><h2>{selected.booking?.service?.name ?? "Booking dispute"}</h2>
            <p className="muted">Booking {selected.booking?._id} · {selected.booking?.status} · {selected.booking?.startAt ? new Date(selected.booking.startAt).toLocaleString("en-GB") : "Schedule unavailable"}</p>
            <p className="muted">Customer: {selected.booking?.customer?.displayName ?? "Unavailable"} · Provider: {selected.booking?.provider?.displayName ?? "Unassigned"} · Total: {pounds(selected.booking?.totalPence)}</p>
            <article className="ops-message"><strong>Complaint · {selected.initiatorRole}</strong><p>{selected.complaint}</p></article>
            <article className="ops-message"><strong>Customer response</strong><p>{selected.customerResponse || "No response submitted."}</p></article>
            <article className="ops-message"><strong>Provider response</strong><p>{selected.providerResponse || "No response submitted."}</p></article>
            <div className="ops-evidence"><strong>Customer evidence</strong>{selected.customerEvidence?.length ? selected.customerEvidence.map((item, index) => <p key={index}>{item}</p>) : <p>No evidence supplied.</p>}</div>
            <div className="ops-evidence"><strong>Provider evidence</strong>{selected.providerEvidence?.length ? selected.providerEvidence.map((item, index) => <p key={index}>{item}</p>) : <p>No evidence supplied.</p>}</div>
            {selected.status === "resolved" ? <div className="form-message form-success"><strong>{outcomeLabels[selected.decision] ?? selected.decision}</strong><p>{selected.decisionNote}</p><small>Recorded adjustment: {pounds(selected.adjustmentPence)} (not a payment or refund)</small></div> : canDecide ? <form className="ops-form" onSubmit={decide}>
              <h3>Record decision</h3>
              <label className="auth-field"><span>Outcome</span><select value={decision} onChange={(event) => setDecision(event.target.value)}>{outcomes.map((item) => <option value={item} key={item}>{outcomeLabels[item]}</option>)}</select></label>
              <label className="auth-field"><span>Decision notes</span><textarea rows="4" required minLength="3" value={note} onChange={(event) => setNote(event.target.value)} /></label>
              <label className="auth-field"><span>Adjustment to log (GBP; no transfer is initiated)</span><input type="number" min="0" step="0.01" value={adjustment} onChange={(event) => setAdjustment(event.target.value)} /></label>
              <button className="button button-primary" type="submit">Record case decision</button>
            </form> : <p className="muted">Your role can view but not decide this case.</p>}
          </>}
        </section>
      </div>
    </section>
  );
}
