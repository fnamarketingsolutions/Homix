import { useEffect, useState } from "react";
import { useSelector } from "react-redux";
import StatCard from "../components/StatCard.jsx";
import { apiClient } from "../apiClient.js";

function pounds(pence = 0) {
  return new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP" }).format(pence / 100);
}

export default function FinanceOperationsPage() {
  const [report, setReport] = useState(null);
  const [records, setRecords] = useState(null);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [refundInput, setRefundInput] = useState({});
  const [refundingBooking, setRefundingBooking] = useState("");
  const [retryingPayout, setRetryingPayout] = useState("");
  const [loading, setLoading] = useState(true);
  const permissions = useSelector((state) => state.app.user?.permissions ?? []);
  const canManageRefunds = permissions.includes("finance:manage") || permissions.includes("*");

  const load = async (filters = {}) => {
    setError("");
    setLoading(true);
    try {
      const [reportResponse, recordsResponse] = await Promise.all([
        apiClient.get("/admin/finance", { params: filters }),
        apiClient.get("/payments/admin/records"),
      ]);
      setReport(reportResponse.data.data);
      setRecords(recordsResponse.data.data);
    } catch (requestError) {
      setError(requestError.response?.data?.message ?? "Could not load financial records.");
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => { void load(); }, []);
  const summary = report?.summary;
  const refundBookings = [...new Map(
    (records?.transactions ?? [])
      .filter((transaction) => transaction.booking?._id && ["succeeded", "partially_refunded", "refunded"].includes(transaction.status))
      .map((transaction) => [transaction.booking._id, transaction.booking]),
  ).values()];

  const submitRefund = async (event, bookingId) => {
    event.preventDefault();
    setError("");
    setNotice("");
    const form = refundInput[bookingId] ?? { amountPence: "", reason: "requested_by_customer" };
    const body = { reason: form.reason };
    if (form.amountPence !== "") body.amountPence = Number(form.amountPence);
    setRefundingBooking(bookingId);
    try {
      const { data } = await apiClient.post(
        `/payments/admin/bookings/${bookingId}/refunds`,
        body,
        { headers: { "Idempotency-Key": crypto.randomUUID() } },
      );
      const refunds = data.data.refund.refunds ?? [];
      setNotice(`Refund request recorded (${refunds.length} payment item${refunds.length === 1 ? "" : "s"}). Check each Stripe status below.`);
      await load({ ...(from ? { from } : {}), ...(to ? { to } : {}) });
    } catch (requestError) {
      setError(requestError.response?.data?.message ?? "Could not submit the refund request.");
    } finally {
      setRefundingBooking("");
    }
  };

  const retryPayout = async (payoutId) => {
    setError("");
    setNotice("");
    setRetryingPayout(payoutId);
    try {
      await apiClient.post(`/payments/admin/payouts/${payoutId}/retry`);
      setNotice("Payout retry queued. Its status will update from Stripe webhooks.");
      await load({ ...(from ? { from } : {}), ...(to ? { to } : {}) });
    } catch (requestError) {
      setError(requestError.response?.data?.message ?? "Could not queue the payout retry.");
    } finally {
      setRetryingPayout("");
    }
  };

  return (
    <section className="ops-page">
      <div className="welcome-row"><div><p className="eyebrow">FINANCIAL OPERATIONS</p><h1>Finance</h1><p className="welcome-note">Stripe transactions, refunds, ledger entries and provider payout records.</p></div></div>
      <form className="analytics-filter" onSubmit={(event) => { event.preventDefault(); void load({ ...(from ? { from } : {}), ...(to ? { to } : {}) }); }}>
        <label className="auth-field"><span>From</span><input type="date" value={from} onChange={(event) => setFrom(event.target.value)} /></label>
        <label className="auth-field"><span>To</span><input type="date" value={to} onChange={(event) => setTo(event.target.value)} /></label>
        <button className="button button-primary" type="submit">Apply date range</button>
      </form>
      {error && <p className="form-message form-error" role="alert">{error}</p>}
      {notice && <p className="form-message form-success" role="status">{notice}</p>}
      {loading && <p className="muted">Loading financial records…</p>}
      {summary && <>
        <div className="stats-grid analytics-stat-grid">
          <StatCard label="Completed booking value" value={pounds(summary.grossBookingValuePence)} note="Stored job totals, not collected payments" icon="£" />
          <StatCard label="Platform commission" value={pounds(summary.platformCommissionPence)} note="Recorded on completed booking snapshots" icon="↗" />
          <StatCard label="Payouts paid" value={pounds(summary.paidPayoutPence)} note="Only payout records marked paid" icon="✓" />
          <StatCard label="Payout liability estimate" value={pounds(summary.currentProviderPayoutLiabilityPence)} note="Completed earnings less recorded paid entries" icon="⇧" />
        </div>
        <p className="analytics-caveat">{report.reconciliationNote}</p>
        <section className="dashboard-panel ops-table-panel"><p className="eyebrow">PROVIDER PAYOUT RECORDS</p><h2>Latest payout entries</h2>
          <div className="table-scroll"><table className="users-table"><thead><tr><th>Provider</th><th>Amount</th><th>Status</th><th>Created</th><th>Paid at</th><th>Action</th></tr></thead><tbody>
            {report.payouts.length ? report.payouts.map((payout) => <tr key={payout.id}><td>{payout.provider?.displayName ?? payout.provider?.email ?? "Provider"}</td><td>{pounds(payout.amountPence)}</td><td><span className="status-pill">{payout.status}</span></td><td>{new Date(payout.createdAt).toLocaleDateString("en-GB")}</td><td>{payout.paidAt ? new Date(payout.paidAt).toLocaleDateString("en-GB") : "—"}</td><td>{canManageRefunds && payout.status === "failed" ? <button className="text-button" type="button" disabled={retryingPayout === payout.id} onClick={() => void retryPayout(payout.id)}>{retryingPayout === payout.id ? "Queueing…" : "Retry payout"}</button> : "—"}</td></tr>) : <tr><td className="empty-table" colSpan="6">No payout records found.</td></tr>}
          </tbody></table></div>
        </section>
        <section className="dashboard-panel ops-table-panel"><p className="eyebrow">CANCELLATION REFUND REQUESTS</p><h2>Requests requiring review</h2>
          <div className="table-scroll"><table className="users-table"><thead><tr><th>Requester</th><th>Booking</th><th>Refund estimate</th><th>Status</th><th>Requested</th></tr></thead><tbody>
            {report.refundRequests.length ? report.refundRequests.map((item) => <tr key={item._id}><td>{item.requestedBy?.displayName ?? item.requestedBy?.email ?? "Requester"}</td><td>{item.booking?._id ?? "—"}</td><td>{pounds(item.booking?.refundPence)}</td><td><span className="status-pill">{item.status}</span></td><td>{new Date(item.createdAt).toLocaleDateString("en-GB")}</td></tr>) : <tr><td className="empty-table" colSpan="5">No cancellation requests found.</td></tr>}
          </tbody></table></div>
        </section>
        <section className="dashboard-panel ops-table-panel"><p className="eyebrow">PAYMENT EXCEPTIONS</p><h2>Failed payment states</h2>
          <div className="table-scroll"><table className="users-table"><thead><tr><th>Booking</th><th>Booking status</th><th>Amount</th><th>Created</th></tr></thead><tbody>
            {report.failedPaymentBookings.length ? report.failedPaymentBookings.map((item) => <tr key={item._id}><td>{item._id}</td><td>{item.status}</td><td>{pounds(item.totalPence)}</td><td>{new Date(item.createdAt).toLocaleDateString("en-GB")}</td></tr>) : <tr><td className="empty-table" colSpan="4">No failed payment states found.</td></tr>}
          </tbody></table></div>
        </section>
      </>}
      {records && <>
        <section className="dashboard-panel ops-table-panel"><p className="eyebrow">STRIPE PAYMENTS</p><h2>Payment transactions</h2>
          <div className="table-scroll"><table className="users-table"><thead><tr><th>Booking</th><th>Customer</th><th>Provider</th><th>Amount</th><th>Commission</th><th>Status</th><th>Created</th></tr></thead><tbody>
            {records.transactions.length ? records.transactions.map((transaction) => <tr key={transaction._id}><td>{transaction.booking?._id ?? "—"}</td><td>{transaction.customer?.email ?? "—"}</td><td>{transaction.provider?.displayName ?? transaction.provider?.email ?? "—"}</td><td>{pounds(transaction.amountPence)}</td><td>{pounds(transaction.commissionPence)}</td><td><span className="status-pill">{transaction.status}</span></td><td>{new Date(transaction.createdAt).toLocaleDateString("en-GB")}</td></tr>) : <tr><td className="empty-table" colSpan="7">No Stripe payment transactions found.</td></tr>}
          </tbody></table></div>
        </section>
        {canManageRefunds && refundBookings.length > 0 && <section className="dashboard-panel ops-table-panel"><p className="eyebrow">REFUND ACTIONS</p><h2>Issue a refund</h2>
          <p className="muted">Refunds are sent to Stripe and may span multiple payment transactions. Only authorised finance administrators can submit them.</p>
          <div className="booking-action-list">{refundBookings.map((booking) => {
            const form = refundInput[booking._id] ?? { amountPence: "", reason: "requested_by_customer" };
            return <form className="refund-action-form" key={booking._id} onSubmit={(event) => void submitRefund(event, booking._id)}>
              <strong>Booking {booking._id}</strong>
              <label className="auth-field"><span>Amount in pence (blank for remaining refundable balance)</span><input type="number" min="1" step="1" value={form.amountPence} onChange={(event) => setRefundInput((current) => ({ ...current, [booking._id]: { ...form, amountPence: event.target.value } }))} /></label>
              <label className="auth-field"><span>Reason</span><select value={form.reason} onChange={(event) => setRefundInput((current) => ({ ...current, [booking._id]: { ...form, reason: event.target.value } }))}><option value="requested_by_customer">Requested by customer</option><option value="cancellation">Cancellation</option><option value="duplicate">Duplicate</option><option value="fraudulent">Fraudulent</option><option value="dispute">Dispute</option><option value="other">Other</option></select></label>
              <button className="button button-primary" type="submit" disabled={refundingBooking === booking._id}>{refundingBooking === booking._id ? "Submitting…" : "Submit refund"}</button>
            </form>;
          })}</div>
        </section>}
        <section className="dashboard-panel ops-table-panel"><p className="eyebrow">STRIPE REFUNDS</p><h2>Refund status</h2>
          <div className="table-scroll"><table className="users-table"><thead><tr><th>Booking</th><th>Amount</th><th>Reason</th><th>Status</th><th>Transfer recovery</th><th>Requested</th></tr></thead><tbody>
            {records.refunds.length ? records.refunds.map((refund) => <tr key={refund._id}><td>{refund.booking?._id ?? "—"}</td><td>{pounds(refund.amountPence)}</td><td>{refund.reason.replaceAll("_", " ")}</td><td><span className="status-pill">{refund.status}</span></td><td>{refund.recoveryStatus.replaceAll("_", " ")}</td><td>{new Date(refund.createdAt).toLocaleDateString("en-GB")}</td></tr>) : <tr><td className="empty-table" colSpan="6">No Stripe refund records found.</td></tr>}
          </tbody></table></div>
        </section>
        <section className="dashboard-panel ops-table-panel"><p className="eyebrow">IMMUTABLE FINANCIAL LEDGER</p><h2>Latest ledger entries</h2>
          <div className="table-scroll"><table className="users-table"><thead><tr><th>Type</th><th>Direction</th><th>Amount</th><th>Provider</th><th>Source</th><th>Recorded</th></tr></thead><tbody>
            {records.ledgerEntries.length ? records.ledgerEntries.map((entry) => <tr key={entry._id}><td>{entry.entryType.replaceAll("_", " ")}</td><td>{entry.direction}</td><td>{pounds(entry.amountPence)}</td><td>{entry.provider?.displayName ?? entry.provider?.email ?? "—"}</td><td>{entry.sourceId}</td><td>{new Date(entry.recordedAt).toLocaleDateString("en-GB")}</td></tr>) : <tr><td className="empty-table" colSpan="6">No ledger entries found.</td></tr>}
          </tbody></table></div>
        </section>
      </>}
    </section>
  );
}
