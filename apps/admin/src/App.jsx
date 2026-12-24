import { lazy, Suspense, useState } from "react";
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
  AdminForgotPasswordPage,
  AdminLoginPage,
  AdminResetPasswordPage,
} from "./pages/AdminAuthPages.jsx";

const UserManagementPage = lazy(() => import("./pages/UserManagementPage.jsx"));
const AuditLogPage = lazy(() => import("./pages/AuditLogPage.jsx"));
const CatalogManagementPage = lazy(() => import("./pages/CatalogManagementPage.jsx"));
const BookingManagementPage = lazy(() => import("./pages/BookingManagementPage.jsx"));
const ProviderManagementPage = lazy(() => import("./pages/ProviderManagementPage.jsx"));
const AnalyticsPages = lazy(() => import("./pages/AnalyticsPages.jsx"));
const FinanceOperationsPage = lazy(() => import("./pages/FinanceOperationsPage.jsx"));
const SupportDeskPage = lazy(() => import("./pages/SupportDeskPage.jsx"));
const DisputeManagementPage = lazy(() => import("./pages/DisputeManagementPage.jsx"));
const CmsManagementPage = lazy(() => import("./pages/CmsManagementPage.jsx"));
const ReviewManagementPage = lazy(() => import("./pages/ReviewManagementPage.jsx"));

const links = [
  { to: "/", label: "Overview", end: true, icon: "⌂", permission: "dashboard:read" },
  { to: "/users", label: "User management", icon: "◎", permission: "users:read" },
  { to: "/providers", label: "Provider review", icon: "✓", permission: "providers:read" },
  { to: "/catalog", label: "Service catalog", icon: "✦", permission: "catalog:manage" },
  { to: "/audit", label: "Audit log", icon: "▤", permission: "audit:read" },
  { to: "/bookings", label: "Bookings", icon: "▣", permission: "bookings:read" },
  { to: "/finance", label: "Finance", icon: "£", permission: "finance:read" },
  { to: "/support", label: "Support", icon: "✉", permission: "support:read" },
  { to: "/disputes", label: "Disputes", icon: "⚑", permission: "disputes:read" },
  { to: "/reviews", label: "Reviews", icon: "★", permission: "reviews:read" },
  { to: "/cms", label: "CMS", icon: "▤", permission: "cms:manage" },
  { to: "/reports", label: "Analytics", icon: "▥", permission: "analytics:read" },
];

function PagePlaceholder({ title, description }) {
  return <section className="dashboard-panel placeholder"><span className="empty-icon">✦</span><p className="eyebrow">ADMINISTRATION</p><h1>{title}</h1><p>{description}</p><Link className="button button-primary" to="/">Back to overview</Link></section>;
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
    <ProtectedRoute roles={["admin", "super_admin"]}>{page}</ProtectedRoute>
  );
  const hasPermission = (permission) => user?.role === "super_admin" || user?.permissions?.includes(permission);
  const authorizedPage = (permission, page) => protectedPage(
    hasPermission(permission) ? page : <PagePlaceholder title="Access restricted" description="Your administrator role does not have permission to access this module." />,
  );

  return (
    <div className="dashboard-shell">
      <header className="topbar">
        <Link className="wordmark" to="/"><span className="brand-mark">h</span> homix<span className="brand-dot">.</span><span className="admin-label">ADMIN</span></Link>
        <div className="topbar-right">
          {user && ["admin", "super_admin"].includes(user.role) ? (
            <>
              <span className="secure-badge"><i /> {user.role.replace("_", " ")}</span>
              <NotificationCenter />
              <button className="avatar" aria-label="Administrator profile">{user.displayName?.[0]?.toUpperCase() ?? "A"}</button>
              <button className="signout-button" onClick={signOut}>Sign out</button>
              <button className="menu-toggle" onClick={() => dispatch(toggleMenu())} aria-expanded={menuOpen} aria-label="Toggle navigation">☰</button>
            </>
          ) : <Link className="button button-primary" to="/login">Admin sign in</Link>}
        </div>
      </header>
      {logoutError && <p className="form-message form-error global-message" role="alert">{logoutError}</p>}
      <Suspense fallback={<main className="dashboard-main"><p role="status">Loading page...</p></main>}>
      <Routes>
        <Route path="/login" element={<AdminLoginPage />} />
        <Route path="/forgot-password" element={<AdminForgotPasswordPage />} />
        <Route path="/reset-password" element={<AdminResetPasswordPage />} />
        <Route path="*" element={(
          <div className="dashboard-layout">
            {user && ["admin", "super_admin"].includes(user.role) && <aside className={`sidebar ${menuOpen ? "is-open" : ""}`}>
              <div className="profile-summary"><div className="profile-avatar">{user.displayName?.[0]?.toUpperCase() ?? "A"}</div><div><strong>{user.displayName ?? "Administrator"}</strong><small>{user.role.replace("_", " ")}</small></div></div>
              <p className="nav-caption">MANAGEMENT</p>
              <nav aria-label="Admin navigation">
                {links.filter((link) => hasPermission(link.permission)).map((link) => <NavLink key={link.to} to={link.to} end={link.end} onClick={() => dispatch(closeMenu())}><span className="nav-icon">{link.icon}</span>{link.label}</NavLink>)}
              </nav>
              <div className="sidebar-bottom"><span className="help-mark">?</span><div><strong>Admin support</strong><small>Help with your workspace</small></div></div>
            </aside>}
            <main className={`dashboard-main ${!user ? "public-dashboard-main" : ""}`}>
              <Routes>
                <Route path="/" element={authorizedPage("dashboard:read", <AnalyticsPages dashboard />)} />
                <Route path="/users" element={authorizedPage("users:read", <UserManagementPage />)} />
                <Route path="/catalog" element={authorizedPage("catalog:manage", <CatalogManagementPage />)} />
                <Route path="/audit" element={authorizedPage("audit:read", <AuditLogPage />)} />
                <Route path="/providers" element={authorizedPage("providers:read", <ProviderManagementPage />)} />
                <Route path="/bookings" element={authorizedPage("bookings:read", <BookingManagementPage />)} />
                <Route path="/finance" element={authorizedPage("finance:read", <FinanceOperationsPage />)} />
                <Route path="/support" element={authorizedPage("support:read", <SupportDeskPage />)} />
                <Route path="/disputes" element={authorizedPage("disputes:read", <DisputeManagementPage />)} />
                <Route path="/reviews" element={authorizedPage("reviews:read", <ReviewManagementPage />)} />
                <Route path="/cms" element={authorizedPage("cms:manage", <CmsManagementPage />)} />
                <Route path="/reports" element={authorizedPage("analytics:read", <AnalyticsPages />)} />
                <Route path="*" element={<PagePlaceholder title="Page not found" description={`We couldn't find ${location.pathname}.`} />} />
              </Routes>
              <footer className="dashboard-footer">Homix Admin <span>Greater Manchester marketplace operations</span></footer>
            </main>
          </div>
        )} />
      </Routes>
      </Suspense>
    </div>
  );
}

export default App;
