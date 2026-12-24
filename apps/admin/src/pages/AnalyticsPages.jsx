import { useEffect, useState } from "react";
import { apiClient } from "../apiClient.js";
import StatCard from "../components/StatCard.jsx";

const initialReport = { summary: null, trends: { daily: [], weekly: [], monthly: [] }, categoryPerformance: [], providerPerformance: [], financeDataNote: "" };

function pounds(pence = 0) {
  return new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP" }).format(pence / 100);
}

function dateLabel(value) {
  return new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: "Europe/London" }).format(new Date(value));
}

export default function AnalyticsPages({ dashboard = false }) {
  const [report, setReport] = useState(initialReport);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [period, setPeriod] = useState("daily");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const load = async (filters = {}) => {
    setLoading(true);
    setError("");
    try {
      const { data } = await apiClient.get("/admin/analytics", { params: filters });
      setReport(data.data);
    } catch (requestError) {
      setError(requestError.response?.data?.message ?? "Could not load marketplace analytics.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void load(); }, []);

  const summary = report.summary;
  const trends = report.trends[period] ?? [];
  const maxGross = Math.max(...trends.map((item) => item.grossPence ?? 0), 1);
  const cards = summary ? [
    ["Total customers", summary.totalCustomers, "Registered customer accounts", "◎"],
    ["Total providers", summary.totalProviders, `${summary.approvedProviders} approved · ${summary.pendingProviderApplications} pending`, "✓"],
    ["Active bookings", summary.activeBookings, "Across current booking states", "▣"],
    ["Completed bookings", summary.completedBookings, `${summary.cancelledBookings} cancelled`, "◷"],
    ["Gross booking value", pounds(summary.grossBookingValuePence), "Completed-job values; not collected payments", "£"],
    ["Platform commission", pounds(summary.platformCommissionPence), "Stored commission on completed bookings", "↗"],
    ["Refund total", pounds(summary.refundPence), "Recorded booking refund amounts", "↩"],
    ["Provider payout liability", pounds(summary.currentProviderPayoutLiabilityPence), "Completed earnings less recorded paid payouts", "⇧"],
  ] : [];

  return (
    <section className="admin-analytics-page">
      <div className="welcome-row">
        <div><p className="eyebrow">{dashboard ? "PLATFORM OPERATIONS" : "MARKETPLACE PERFORMANCE"}</p><h1>{dashboard ? "Marketplace overview" : "Analytics and reports"}</h1><p className="welcome-note">Database-backed operational totals and date-filtered performance.</p></div>
      </div>
      {!dashboard && <form className="analytics-filter" onSubmit={(event) => { event.preventDefault(); void load({ ...(from ? { from } : {}), ...(to ? { to } : {}) }); }}>
        <label className="auth-field"><span>From</span><input type="date" value={from} onChange={(event) => setFrom(event.target.value)} /></label>
        <label className="auth-field"><span>To</span><input type="date" value={to} onChange={(event) => setTo(event.target.value)} /></label>
        <button className="button button-primary" type="submit">Apply date range</button>
      </form>}
      {error && <p className="form-message form-error" role="alert">{error}</p>}
      {loading && <p className="muted">Loading current marketplace totals…</p>}
      {!loading && summary && <>
        <div className="stats-grid analytics-stat-grid">
          {cards.map(([label, value, note, icon]) => <StatCard key={label} label={label} value={value} note={note} icon={icon} />)}
        </div>
        <p className="analytics-caveat">{report.financeDataNote}</p>
        <section className="dashboard-panel analytics-trends">
          <div className="panel-heading"><div><p className="eyebrow">BOOKING TRENDS</p><h2>Bookings by {{ daily: "day", weekly: "week", monthly: "month" }[period]}</h2></div>
            <label className="auth-field"><span>Interval</span><select value={period} onChange={(event) => setPeriod(event.target.value)}><option value="daily">Daily</option><option value="weekly">Weekly</option><option value="monthly">Monthly</option></select></label>
          </div>
          {!trends.length && <p className="muted">No bookings in this reporting period.</p>}
          {trends.map((item) => <div className="analytics-trend-row" key={`${period}-${item._id}`}>
            <span>{dateLabel(item._id)}</span><div className="analytics-bar-track"><i style={{ width: `${Math.max(3, (item.grossPence / maxGross) * 100)}%` }} /></div>
            <strong>{item.bookings} bookings</strong><small>{pounds(item.grossPence)} completed value</small>
          </div>)}
        </section>
        {!dashboard && <div className="analytics-breakdown-grid">
          <section className="dashboard-panel"><p className="eyebrow">CATEGORY PERFORMANCE</p><h2>Completed services</h2>
            {report.categoryPerformance.length === 0 ? <p className="muted">No completed bookings in this period.</p> : report.categoryPerformance.map((item) => <div className="analytics-data-row" key={item.categoryId}><strong>{item.categoryName}</strong><span>{item.completedBookings} jobs · {pounds(item.grossPence)} · {pounds(item.commissionPence)} commission</span></div>)}
          </section>
          <section className="dashboard-panel"><p className="eyebrow">PROVIDER PERFORMANCE</p><h2>Completed work</h2>
            {report.providerPerformance.length === 0 ? <p className="muted">No completed provider jobs in this period.</p> : report.providerPerformance.map((item) => <div className="analytics-data-row" key={item.providerId}><strong>{item.displayName}</strong><span>{item.email} · {item.completedBookings} jobs · {pounds(item.earningsPence)} estimated · ★ {item.averageRating}</span></div>)}
          </section>
          <section className="dashboard-panel"><p className="eyebrow">CUSTOMER RETENTION</p><h2>Repeat customers</h2>
            <div className="analytics-data-row"><strong>{summary.customersWithBookings} customers</strong><span>with bookings · {summary.returningCustomers} with more than one booking</span></div>
            <div className="analytics-data-row"><strong>{summary.averageCompletedBookingValuePence ? pounds(summary.averageCompletedBookingValuePence) : "—"}</strong><span>average completed booking value</span></div>
            <div className="analytics-data-row"><strong>{(summary.cancellationRateBps / 100).toFixed(2)}%</strong><span>cancellations in this period</span></div>
          </section>
        </div>}
      </>}
    </section>
  );
}
