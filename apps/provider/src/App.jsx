import { useState } from "react";
import { Link, NavLink, Route, Routes, useLocation } from "react-router-dom";
import { useDispatch, useSelector } from "react-redux";
import { useNavigate } from "react-router-dom";
import { closeMenu, clearAuth, toggleMenu } from "./store.js";
import StatCard from "./components/StatCard.jsx";
import ProtectedRoute from "./components/ProtectedRoute.jsx";
import { apiClient } from "./apiClient.js";
import { useSession } from "./useSession.js";
import NotificationCenter from "./components/NotificationCenter.jsx";
import {
  ProviderForgotPasswordPage,
  ProviderLoginPage,
  ProviderOnboardingPage,
  ProviderRegisterPage,
  ProviderResetPasswordPage,
  ProviderVerifyEmailPage,
} from "./pages/ProviderAuthPages.jsx";
import { ProviderAvailabilityPage, ProviderBookingsPage } from "./pages/ProviderSchedulePages.jsx";
import { ProviderDashboardPage, ProviderEarningsPage } from "./pages/ProviderDashboardPages.jsx";
import { ProviderJobOffersPage } from "./pages/ProviderJobOffersPage.jsx";
import { ProviderSupportPage } from "./pages/ProviderSupportPage.jsx";

const links = [
  { to: "/", label: "Overview", end: true, icon: "⌂" },
  { to: "/jobs", label: "My jobs", icon: "▣" },
  { to: "/requests", label: "New requests", icon: "↗" },
  { to: "/calendar", label: "Calendar", icon: "▦" },
  { to: "/availability", label: "Availability", icon: "◷" },
  { to: "/earnings", label: "Earnings", icon: "£" },
  { to: "/profile", label: "My profile", icon: "◎" },
  { to: "/support", label: "Support", icon: "✉" },
];

function PagePlaceholder({ title, description }) {
  return <section className="dashboard-panel placeholder"><span className="empty-icon">✦</span><p className="eyebrow">PROVIDER WORKSPACE</p><h1>{title}</h1><p>{description}</p><Link className="button button-primary" to="/">Back to overview</Link></section>;
}

function ProviderApprovalNotice({ status }) {
  const message = status === "suspended"
    ? "Your provider access is suspended. Contact Homix support for help."
    : status === "rejected"
      ? "Your application was not approved. Review your profile or contact Homix support."
      : "Your provider application is being reviewed. Job requests and earnings unlock after approval.";
  return <section className="dashboard-panel placeholder"><p className="eyebrow">PROVIDER APPLICATION</p><h1>Account {status?.replaceAll("_", " ") ?? "pending"}</h1><p>{message}</p><Link className="button button-primary" to="/profile">Review your profile</Link></section>;
}

function Overview() {
  return (
    <>
      <div className="welcome-row flex items-center justify-between"><div><p className="eyebrow">YOUR HOMIX WORKSPACE</p><h1>Welcome to your workspace <span>✦</span></h1><p className="welcome-note">A clear view of your independent service business.</p></div><Link className="button button-primary" to="/availability">Manage availability <span aria-hidden="true">→</span></Link></div>
      <div className="stats-grid">
        <StatCard label="New requests" value="—" note="Your next opportunity" icon="↗" />
        <StatCard label="Upcoming jobs" value="—" note="On your calendar" icon="◷" />
        <StatCard label="This month's earnings" value="—" note="Your earnings summary" icon="£" />
      </div>
      <section className="dashboard-panel jobs-panel">
        <div className="panel-heading"><div><p className="eyebrow">YOUR SCHEDULE</p><h2>Upcoming jobs</h2></div><Link className="text-link" to="/jobs">View all <span aria-hidden="true">→</span></Link></div>
        <div className="empty-state"><span className="empty-icon">◷</span><h3>Your schedule starts here</h3><p>When you accept a booking, your upcoming jobs will appear here.</p><Link to="/availability">Set your availability <span aria-hidden="true">→</span></Link></div>
      </section>
      <aside className="tip-card"><span>✳</span><div><strong>A great profile helps customers find you.</strong><p>Add your services and work area to get ready for your first request.</p></div><Link to="/profile" aria-label="Complete your profile">→</Link></aside>
    </>
  );
}

function App() {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const { menuOpen, user } = useSelector((state) => state.app);
  const location = useLocation();
  const [logoutError, setLogoutError] = useState("");
  useSession();

  const signOut = async () => {
    setLogoutError("");
    try {
      await apiClient.post("/auth/logout");
      dispatch(clearAuth());
      navigate("/login");
    } catch (error) {
      setLogoutError(error.response?.data?.message ?? "Could not sign out. Please try again.");
    }
  };

  const protectedPage = (page) => (
    <ProtectedRoute roles={["provider"]}>{page}</ProtectedRoute>
  );
  const approvedPage = (page) => protectedPage(
    user?.status === "active" ? page : <ProviderApprovalNotice status={user?.status} />,
  );

  return (
    <div className="dashboard-shell">
      <header className="topbar">
        <Link className="wordmark" to="/"><span className="brand-mark">h</span> homix<span className="brand-dot">.</span><span className="pro-label">PRO</span></Link>
        <div className="topbar-right">
          {user?.role === "provider" ? (
            <>
              <span className="account-status">Account: {user.status}</span>
              <NotificationCenter />
              <button className="avatar" aria-label="Profile">{user.displayName?.[0]?.toUpperCase() ?? "P"}</button>
              <button className="signout-button" onClick={signOut}>Sign out</button>
              <button className="menu-toggle" onClick={() => dispatch(toggleMenu())} aria-expanded={menuOpen} aria-label="Toggle navigation">☰</button>
            </>
          ) : (
            <div className="public-auth-links"><Link to="/login">Provider sign in</Link><Link className="button button-primary" to="/register">Apply to join</Link></div>
          )}
        </div>
      </header>
      {logoutError && <p className="form-message form-error global-message" role="alert">{logoutError}</p>}
      <Routes>
        <Route path="/login" element={<ProviderLoginPage />} />
        <Route path="/register" element={<ProviderRegisterPage />} />
        <Route path="/forgot-password" element={<ProviderForgotPasswordPage />} />
        <Route path="/reset-password" element={<ProviderResetPasswordPage />} />
        <Route path="/verify-email" element={<ProviderVerifyEmailPage />} />
        <Route path="*" element={(
          <div className="dashboard-layout">
            {user?.role === "provider" && <aside className={`sidebar ${menuOpen ? "is-open" : ""}`}>
              <div className="profile-summary"><div className="profile-avatar">{user.displayName?.[0]?.toUpperCase() ?? "P"}</div><div><strong>{user.displayName ?? "Provider"}</strong><small>Independent provider</small></div></div>
              <p className="nav-caption">WORKSPACE</p>
              <nav aria-label="Provider navigation">
                {links.map((link) => <NavLink key={link.to} to={link.to} end={link.end} onClick={() => dispatch(closeMenu())}><span className="nav-icon">{link.icon}</span>{link.label}</NavLink>)}
              </nav>
              <div className="sidebar-bottom"><span className="help-mark">?</span><div><strong>Need a hand?</strong><small>Visit provider support</small></div></div>
            </aside>}
            <main className={`dashboard-main ${user?.role !== "provider" ? "public-dashboard-main" : ""}`}>
              <Routes>
                <Route path="/" element={approvedPage(<ProviderDashboardPage />)} />
                <Route path="/jobs" element={approvedPage(<ProviderBookingsPage />)} />
                <Route path="/requests" element={approvedPage(<ProviderJobOffersPage />)} />
                <Route path="/calendar" element={approvedPage(<ProviderBookingsPage calendar />)} />
                <Route path="/availability" element={protectedPage(<ProviderAvailabilityPage />)} />
                <Route path="/earnings" element={protectedPage(<ProviderEarningsPage />)} />
                <Route path="/profile" element={protectedPage(<ProviderOnboardingPage />)} />
                <Route path="/support" element={protectedPage(<ProviderSupportPage />)} />
                <Route path="*" element={<PagePlaceholder title="Page not found" description={`We couldn't find ${location.pathname}.`} />} />
              </Routes>
              <footer className="dashboard-footer">Homix Provider <span>Independent professionals, doing great work.</span></footer>
            </main>
          </div>
        )} />
      </Routes>
    </div>
  );
}

export default App;
