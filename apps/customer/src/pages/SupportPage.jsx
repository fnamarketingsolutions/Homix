import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useSelector } from "react-redux";
import { apiClient } from "../apiClient.js";

export default function SupportPage() {
  const user = useSelector((state) => state.app.user);
  const [tickets, setTickets] = useState([]);
  const [selected, setSelected] = useState(null);
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [reply, setReply] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    if (!user) { setLoading(false); return; }
    setError("");
    try {
      const { data } = await apiClient.get("/support/tickets");
      setTickets(data.data.tickets);
    } catch (requestError) {
      setError(requestError.response?.data?.message ?? "Could not load your support requests.");
    } finally {
      setLoading(false);
    }
  }, [user]);
  useEffect(() => { void load(); }, [load]);

  const createTicket = async (event) => {
    event.preventDefault();
    setError("");
    setNotice("");
    try {
      await apiClient.post("/support/tickets", { subject, message, priority: "normal" });
      setSubject("");
      setMessage("");
      setNotice("Your support request has been sent.");
      await load();
    } catch (requestError) {
      setError(requestError.response?.data?.message ?? "Could not send your support request.");
    }
  };
  const openTicket = async (id) => {
    setError("");
    try {
      const { data } = await apiClient.get(`/support/tickets/${id}`);
      setSelected(data.data.ticket);
    } catch (requestError) {
      setError(requestError.response?.data?.message ?? "Could not open this support request.");
    }
  };
  const sendReply = async (event) => {
    event.preventDefault();
    if (!selected) return;
    setError("");
    try {
      const { data } = await apiClient.post(`/support/tickets/${selected._id}/messages`, { message: reply });
      setSelected(data.data.ticket);
      setReply("");
      setNotice("Your reply has been sent.");
      await load();
    } catch (requestError) {
      setError(requestError.response?.data?.message ?? "Could not send your reply.");
    }
  };

  if (!user) return <section className="panel placeholder"><span className="placeholder-icon">✉</span><p className="eyebrow">CUSTOMER SUPPORT</p><h1 className="page-title">How can we help?</h1><p className="muted">Sign in to create a support request and follow its progress.</p><Link className="button button-primary mt-6" to="/login">Sign in</Link></section>;

  return (
    <section className="customer-support-page">
      <div className="page-heading"><p className="eyebrow">CUSTOMER CARE</p><h1 className="page-title">Support</h1><p className="muted">Send our team a message and keep the conversation together.</p></div>
      {error && <p className="form-message form-error" role="alert">{error}</p>}
      {notice && <p className="form-message form-success" role="status">{notice}</p>}
      <div className="customer-support-grid">
        <section className="panel">
          <h2>Your requests</h2>
          {loading && <p className="muted">Loading requests…</p>}
          {!loading && tickets.length === 0 && <p className="muted">You have not contacted support yet.</p>}
          {tickets.map((ticket) => <button className={`customer-ticket-row ${selected?._id === ticket._id ? "is-selected" : ""}`} key={ticket._id} onClick={() => void openTicket(ticket._id)}>
            <strong>{ticket.subject}</strong><small>{ticket.status.replaceAll("_", " ")} · {ticket.priority}</small>
          </button>)}
          {selected && <div className="customer-conversation">
            <h3>{selected.subject}</h3>
            {selected.messages?.map((item, index) => <article className="customer-message" key={item._id ?? index}><strong>{item.authorRole === "customer" ? "You" : "Homix support"}</strong><p>{item.body}</p></article>)}
            {!["resolved", "closed"].includes(selected.status) && <form className="auth-form" onSubmit={sendReply}><label className="auth-field"><span>Reply</span><textarea rows="3" required minLength="1" value={reply} onChange={(event) => setReply(event.target.value)} /></label><button className="button button-primary" type="submit">Send reply</button></form>}
          </div>}
        </section>
        <form className="panel auth-form" onSubmit={createTicket}>
          <h2>Contact support</h2><p className="muted">Describe what you need help with. Please do not include payment-card details.</p>
          <label className="auth-field"><span>Subject</span><input required minLength="3" maxLength="160" value={subject} onChange={(event) => setSubject(event.target.value)} /></label>
          <label className="auth-field"><span>Message</span><textarea rows="7" required minLength="10" maxLength="5000" value={message} onChange={(event) => setMessage(event.target.value)} /></label>
          <button className="button button-primary" type="submit">Send support request</button>
        </form>
      </div>
    </section>
  );
}
