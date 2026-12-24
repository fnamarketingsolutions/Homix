import { useEffect, useState } from "react";
import { apiClient } from "../apiClient.js";

function pounds(pence) {
  return new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP" }).format(pence / 100);
}

function formatTime(value) {
  return new Intl.DateTimeFormat("en-GB", {
    weekday: "long",
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/London",
    timeZoneName: "short",
  }).format(new Date(value));
}

export function ProviderJobOffersPage() {
  const [offers, setOffers] = useState([]);
  const [reasons, setReasons] = useState({});
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState("");

  const load = async () => {
    const { data } = await apiClient.get("/providers/me/job-offers");
    setOffers(data.data.offers);
  };

  useEffect(() => {
    let active = true;
    apiClient.get("/providers/me/job-offers")
      .then(({ data }) => { if (active) setOffers(data.data.offers); })
      .catch((requestError) => { if (active) setError(requestError.response?.data?.message ?? "Could not load job requests."); });
    return () => { active = false; };
  }, []);

  const respond = async (offer, decision) => {
    setBusy(offer.id);
    setError("");
    setNotice("");
    try {
      if (decision === "accept") {
        await apiClient.post(`/providers/me/job-offers/${offer.id}/accept`);
        setNotice("Job accepted. It is now in your assigned jobs.");
      } else {
        await apiClient.post(`/providers/me/job-offers/${offer.id}/decline`, {
          reason: reasons[offer.id] ?? "",
        });
        setNotice("Job declined. The next eligible provider will be offered the booking.");
      }
      await load();
    } catch (requestError) {
      setError(requestError.response?.data?.message ?? "Could not respond to this offer.");
    } finally {
      setBusy("");
    }
  };

  return (
    <section className="provider-schedule-page">
      <div className="welcome-row"><div><p className="eyebrow">AVAILABLE WORK</p><h1>New job requests</h1><p className="welcome-note">Each booking is offered to one eligible provider at a time. Offers expire if unanswered.</p></div></div>
      {error && <p className="form-message form-error" role="alert">{error}</p>}
      {notice && <p className="form-message form-success" role="status">{notice}</p>}
      {offers.length === 0 && !error && <div className="dashboard-panel empty-state"><h3>No new requests</h3><p>We’ll show a request here when a matching booking is available.</p></div>}
      <div className="provider-booking-list">
        {offers.map((offer) => (
          <article className="dashboard-panel provider-offer-card" key={offer.id}>
            <div className="panel-heading"><div><p className="eyebrow">JOB REQUEST · MATCH #{offer.rank}</p><h2>{offer.serviceName}</h2></div><strong>{pounds(offer.amountPence)}</strong></div>
            <p>{formatTime(offer.startAt)} · {offer.durationMinutes} minutes</p>
            <p className="muted">Service area: {offer.postcodeArea || "Matched service area"} · Respond by {formatTime(offer.expiresAt)}</p>
            <label className="auth-field"><span>Decline reason (optional)</span><input value={reasons[offer.id] ?? ""} maxLength="1000" onChange={(event) => setReasons((current) => ({ ...current, [offer.id]: event.target.value }))} /></label>
            <div className="provider-offer-actions">
              <button className="button button-primary" type="button" disabled={busy === offer.id} onClick={() => respond(offer, "accept")}>{busy === offer.id ? "Please wait…" : "Accept job"}</button>
              <button className="button button-secondary" type="button" disabled={busy === offer.id} onClick={() => respond(offer, "decline")}>Decline</button>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
