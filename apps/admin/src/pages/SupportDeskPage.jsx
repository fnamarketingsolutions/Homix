import { useCallback, useEffect, useState } from "react";
import { useSelector } from "react-redux";
import { apiClient } from "../apiClient.js";

const statuses = ["open", "in_progress", "waiting_on_customer", "waiting_on_provider", "resolved", "closed"];
const priorities = ["low", "normal", "high", "urgent"];

function messageFrom(error) {
  return error.response?.data?.message ?? "The support request could not be completed.";
}

export default function SupportDeskPage() {
  const permissions = useSelector((state) => state.app.user?.permissions ?? []);
  const canManage = permissions.includes("support:manage") || permissions.includes("*");
  const [tickets, setTickets] = useState([]);
  const [selected, setSelected] = useState(null);
  const [statusFilter, setStatusFilter] = useState("");
  const [assigneeId, setAssigneeId] = useState("");
  const [reply, setReply] = useState("");
  const [internal, setInternal] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(true);

  const loadTickets = useCallback(async () => {
    setError("");
    try {
      const { data } = await apiClient.get("/admin/support/tickets", {
        params: statusFilter ? { status: statusFilter } : {},
      });
      setTickets(data.data.tickets);
    } catch (requestError) {
      setError(messageFrom(requestError));
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  const openTicket = async (id) => {
    setError("");
    try {
      const { data } = await apiClient.get(`/admin/support/tickets/${id}`);
      setSelected(data.data.ticket);
      setAssigneeId(data.data.ticket.assignee?._id ?? "");
      setInternal(false);
      setReply("");
    } catch (requestError) {
      setError(messageFrom(requestError));
    }
  };

  useEffect(() => { void loadTickets(); }, [loadTickets]);

  const updateTicket = async (event) => {
    event.preventDefault();
    if (!selected || !canManage) return;
    setError("");
    setNotice("");
    const body = {
      status: event.currentTarget.status.value,
      priority: event.currentTarget.priority.value,
      assigneeId: assigneeId || null,
      ...(reply.trim() ? { message: reply.trim(), internal } : {}),
      internal,
    };
    try {
      await apiClient.patch(`/admin/support/tickets/${selected._id}`, body);
      setNotice("Ticket updated.");
      setReply("");
      await Promise.all([loadTickets(), openTicket(selected._id)]);
    } catch (requestError) {
      setError(messageFrom(requestError));
    }
  };

  return (
    <section className="ops-page">
      <div className="welcome-row">
        <div><p className="eyebrow">CUSTOMER & PROVIDER CARE</p><h1>Support desk</h1><p className="welcome-note">Review requests, assign an administrator and keep internal notes private.</p></div>
        <label className="auth-field"><span>Filter status</span><select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}><option value="">All statuses</option>{statuses.map((status) => <option key={status} value={status}>{status.replaceAll("_", " ")}</option>)}</select></label>
      </div>
      {error && <p className="form-message form-error" role="alert">{error}</p>}
      {notice && <p className="form-message form-success" role="status">{notice}</p>}
      <div className="ops-grid">
        <section className="dashboard-panel ops-list">
          <div className="panel-heading"><div><p className="eyebrow">INBOX</p><h2>{tickets.length} tickets</h2></div></div>
          {loading && <p className="muted">Loading tickets…</p>}
          {!loading && tickets.length === 0 && <p className="muted">No support tickets found.</p>}
          {tickets.map((ticket) => <button className={`ops-list-row ${selected?._id === ticket._id ? "is-selected" : ""}`} key={ticket._id} onClick={() => void openTicket(ticket._id)}>
            <span><strong>{ticket.subject}</strong><small>{ticket.requester?.displayName ?? "Requester"} · {ticket.requesterRole}</small></span>
            <span className="status-pill">{ticket.priority} · {ticket.status.replaceAll("_", " ")}</span>
          </button>)}
        </section>
        <section className="dashboard-panel ops-detail">
          {!selected ? <div className="empty-state"><span className="empty-icon">✉</span><h3>Select a ticket</h3><p>Ticket conversation and assignment controls appear here.</p></div> : <>
            <p className="eyebrow">TICKET DETAIL</p><h2>{selected.subject}</h2>
            <p className="muted">{selected.requester?.displayName} · {selected.requester?.email} · {selected.booking ? `Booking ${selected.booking._id}` : "No booking linked"}</p>
            <div className="ops-messages">{selected.messages?.map((message, index) => <article className={`ops-message ${message.internal ? "is-internal" : ""}`} key={`${message._id ?? index}`}>
              <div><strong>{message.author?.displayName ?? message.authorRole}</strong><small>{message.internal ? "Internal note" : message.authorRole} · {new Date(message.createdAt).toLocaleString("en-GB")}</small></div>
              <p>{message.body}</p>
            </article>)}</div>
            <form className="ops-form" onSubmit={updateTicket}>
              <div className="form-row">
                <label className="auth-field"><span>Status</span><select name="status" defaultValue={selected.status} disabled={!canManage}>{statuses.map((status) => <option key={status} value={status}>{status.replaceAll("_", " ")}</option>)}</select></label>
                <label className="auth-field"><span>Priority</span><select name="priority" defaultValue={selected.priority} disabled={!canManage}>{priorities.map((priority) => <option key={priority}>{priority}</option>)}</select></label>
              </div>
              <label className="auth-field"><span>Assignee administrator ID</span><input value={assigneeId} onChange={(event) => setAssigneeId(event.target.value)} placeholder="Leave blank to unassign" disabled={!canManage} /></label>
              <label className="auth-field"><span>{internal ? "Internal note" : "Reply to requester"}</span><textarea rows="4" value={reply} onChange={(event) => setReply(event.target.value)} disabled={!canManage} /></label>
              <label className="ops-checkbox"><input type="checkbox" checked={internal} onChange={(event) => setInternal(event.target.checked)} disabled={!canManage} /> Keep this message internal</label>
              {canManage && <button className="button button-primary" type="submit">Save ticket update</button>}
              {!canManage && <p className="muted">Your role can view but not change tickets.</p>}
            </form>
          </>}
        </section>
      </div>
    </section>
  );
}
