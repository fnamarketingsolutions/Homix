import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import StatCard from "../components/StatCard.jsx";
import NotificationPreferences from "../components/NotificationPreferences.jsx";
import { apiClient } from "../apiClient.js";

function pounds(pence = 0) {
  return new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP" }).format(pence / 100);
}

export function ProviderDashboardPage() {
  const [summary, setSummary] = useState({ offers: 0, upcoming: 0, active: 0, earnings: null });
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    Promise.all([
      apiClient.get("/providers/me/job-offers"),
      apiClient.get("/providers/me/bookings", { params: { group: "all", limit: 100 } }),
      apiClient.get("/providers/me/earnings"),
    ])
      .then(([offers, bookings, earnings]) => {
        if (!active) return;
        const jobs = bookings.data.data.items;
        setSummary({
          offers: offers.data.data.offers.length,
          upcoming: jobs.filter((job) => new Date(job.startAt) >= new Date() && job.status !== "completed").length,
          active: jobs.filter((job) => ["provider_on_the_way", "arrived", "in_progress", "awaiting_customer_approval"].includes(job.status)).length,
          earnings: earnings.data.data,
        });
      })
      .catch((requestError) => {
        if (active) setError(requestError.response?.data?.message ?? "Could not load your dashboard.");
      });
    return () => { active = false; };
  }, []);

  return (
    <>
      <div className="welcome-row"><div><p className="eyebrow">YOUR HOMIX WORKSPACE</p><h1>Welcome to your workspace <span>✦</span></h1><p className="welcome-note">Your independent service business at a glance.</p></div><Link className="button button-primary" to="/availability">Manage availability <span aria-hidden="true">→</span></Link></div>
      {error && <p className="form-message form-error" role="alert">{error}</p>}
      <div className="stats-grid">
        <StatCard label="New job requests" value={summary.offers} note="Offers awaiting your response" icon="↗" />
        <StatCard label="Upcoming jobs" value={summary.upcoming} note={`${summary.active} active now`} icon="◷" />
        <StatCard label="Estimated earnings" value={summary.earnings ? pounds(summary.earnings.estimatedEarningsPence) : "—"} note="Completed work; not marked paid" icon="£" />
      </div>
      <section className="dashboard-panel jobs-panel">
        <div className="panel-heading"><div><p className="eyebrow">YOUR NEXT STEP</p><h2>Keep your profile ready</h2></div><Link className="text-link" to="/profile">Profile settings <span aria-hidden="true">→</span></Link></div>
        <p className="muted">Check your verification status, document expiry dates, service area and weekly availability before accepting jobs.</p>
        <div className="dashboard-shortcuts"><Link to="/requests">Review job requests</Link><Link to="/calendar">Open calendar</Link><Link to="/earnings">View earnings and payouts</Link></div>
      </section>
    </>
  );
}

export function ProviderEarningsPage() {
  const [earnings, setEarnings] = useState(null);
  const [connectStatus, setConnectStatus] = useState(null);
  const [error, setError] = useState("");
  const [connectError, setConnectError] = useState("");
  const [startingOnboarding, setStartingOnboarding] = useState(false);
  useEffect(() => {
    let active = true;
    Promise.all([
      apiClient.get("/providers/me/earnings"),
      apiClient.get("/payments/provider/connect/status"),
    ])
      .then(([earningsResponse, statusResponse]) => {
        if (!active) return;
        setEarnings(earningsResponse.data.data);
        setConnectStatus(statusResponse.data.data.status);
      })
      .catch(async (requestError) => {
        if (!active) return;
        if (requestError.config?.url?.includes("/connect/status")) {
          setConnectError(requestError.response?.data?.message ?? "Could not load Stripe onboarding status.");
          try {
            const { data } = await apiClient.get("/providers/me/earnings");
            if (active) setEarnings(data.data);
          } catch (earningsError) {
            if (active) setError(earningsError.response?.data?.message ?? "Could not load earnings.");
          }
        } else {
          setError(requestError.response?.data?.message ?? "Could not load earnings.");
        }
      });
    return () => { active = false; };
  }, []);
  const startOnboarding = async () => {
    setStartingOnboarding(true);
    setConnectError("");
    try {
      const { data } = await apiClient.post("/payments/provider/connect/onboarding-link");
      window.location.assign(data.data.url);
    } catch (requestError) {
      setConnectError(requestError.response?.data?.message ?? "Could not start Stripe onboarding.");
      setStartingOnboarding(false);
    }
  };
  const money = (value) => pounds(value ?? 0);
  return (
    <section className="provider-schedule-page">
      <div className="welcome-row"><div><p className="eyebrow">PROVIDER FINANCES</p><h1>Earnings and payouts</h1><p className="welcome-note">Completed-job earnings are estimates until a payout is recorded.</p></div></div>
      {error && <p className="form-message form-error" role="alert">{error}</p>}
      {connectError && <p className="form-message form-error" role="alert">{connectError}</p>}
      {!earnings && !error && <p className="muted">Loading earnings…</p>}
      {earnings && <>
        <section className="dashboard-panel">
          <div className="panel-heading"><div><p className="eyebrow">STRIPE CONNECT</p><h2>Set up provider payouts</h2></div></div>
          <p className="muted">
            {connectStatus?.payoutsEnabled
              ? "Stripe has verified your account for transfers."
              : `Onboarding status: ${connectStatus?.onboardingStatus?.replaceAll("_", " ") ?? "unavailable"}. Stripe collects and verifies your payout details.`}
          </p>
          {!connectStatus?.payoutsEnabled && <button className="button button-primary" type="button" onClick={startOnboarding} disabled={startingOnboarding}>
            {startingOnboarding ? "Opening Stripe…" : connectStatus?.onboardingStatus === "not_started" ? "Set up Stripe payouts" : "Continue Stripe onboarding"}
          </button>}
          {connectStatus?.requirements?.length > 0 && <p className="muted">Stripe may request additional verification information in its secure onboarding flow.</p>}
        </section>
        <div className="stats-grid earnings-grid">
          <StatCard label="Gross completed job value" value={money(earnings.grossPence)} note={`${earnings.completedJobs} completed jobs`} icon="£" />
          <StatCard label="Platform commission" value={money(earnings.commissionPence)} note="Based on stored booking pricing" icon="↘" />
          <StatCard label="Estimated provider earnings" value={money(earnings.estimatedEarningsPence)} note="Not a payment or payout confirmation" icon="✓" />
          <StatCard label="Payouts recorded as paid" value={money(earnings.paidPence)} note={`Stripe Connect: ${earnings.payoutOnboardingStatus.replaceAll("_", " ")}`} icon="⇧" />
          <StatCard label="Adjustments" value={money(earnings.adjustmentPence)} note="Approved work adjustments" icon="±" />
          <StatCard label="Refunds" value={money(earnings.refundPence)} note="Recorded adjustments only" icon="↩" />
        </div>
        <section className="dashboard-panel">
          <div className="panel-heading"><div><p className="eyebrow">PAYOUT HISTORY</p><h2>Recorded payouts</h2></div></div>
          {earnings.payouts.length === 0 ? <p className="muted">No payout records yet. Eligible payouts are requested through Stripe after completed jobs and the configured release delay.</p> : (
            <div className="provider-payout-list">
              {earnings.payouts.map((payout) => <div key={payout.id}><strong>{money(payout.amountPence)}</strong><span>{payout.status}</span><small>{new Date(payout.createdAt).toLocaleDateString("en-GB")}</small></div>)}
            </div>
          )}
        </section>
        <NotificationPreferences />
      </>}
    </section>
  );
}
