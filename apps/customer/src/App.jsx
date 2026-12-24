import { useEffect, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { Link, NavLink, Route, Routes, useLocation, useNavigate, useParams } from "react-router-dom";
import { closeMenu, clearAuth, toggleMenu } from "./store.js";
import SectionHeading from "./components/SectionHeading.jsx";
import ProtectedRoute from "./components/ProtectedRoute.jsx";
import { apiClient } from "./apiClient.js";
import { useSession } from "./useSession.js";
import NotificationCenter from "./components/NotificationCenter.jsx";
import {
  CustomerLoginPage,
  CustomerProfilePage,
  CustomerRegisterPage,
  ForgotPasswordPage,
  ResetPasswordPage,
  VerifyEmailPage,
} from "./pages/AuthPages.jsx";
import { CategoryServicesPage, ServiceDetailPage } from "./pages/ServiceCatalogPages.jsx";
import { BookingDetailPage, BookingFlowPage, MyBookingsPage } from "./pages/BookingPages.jsx";
import SupportPage from "./pages/SupportPage.jsx";

const navItems = [
  { to: "/", label: "Explore", end: true },
  { to: "/bookings", label: "My bookings" },
  { to: "/help", label: "Help" },
];

function Placeholder({ title, description }) {
  return (
    <section className="panel placeholder">
      <span className="placeholder-icon">✦</span>
      <p className="eyebrow">CUSTOMER SPACE</p>
      <h1 className="page-title">{title}</h1>
      <p className="muted">{description}</p>
      <Link className="button button-primary mt-6" to="/">Explore services</Link>
    </section>
  );
}

function ExplorePage() {
  const [categories, setCategories] = useState([]);
  const [banners, setBanners] = useState([]);
  const [loadingCategories, setLoadingCategories] = useState(true);
  const [catalogError, setCatalogError] = useState("");

  useEffect(() => {
    let active = true;
    apiClient
      .get("/catalog/categories")
      .then(({ data }) => { if (active) setCategories(data.data.categories); })
      .catch((error) => {
        if (active) setCatalogError(error.response?.data?.message ?? "Could not load service categories.");
      })
      .finally(() => { if (active) setLoadingCategories(false); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    apiClient.get("/content", { params: { kind: "banner" } })
      .then(({ data }) => { if (active) setBanners(data.data.content); })
      .catch((error) => {
        if (active) setCatalogError((current) => current || error.response?.data?.message || "Could not load homepage content.");
      });
    return () => { active = false; };
  }, []);

  return (
    <>
      {banners.map((banner) => {
        let imageUrl = "";
        try {
          const parsed = new URL(banner.metadata?.imageUrl);
          if (["https:", "http:"].includes(parsed.protocol)) imageUrl = parsed.toString();
        } catch { /* Optional banner image. */ }
        return <section className="cms-banner" key={banner._id}>
          <div><p className="eyebrow">HOMIX COMMUNITY</p><h2>{banner.title}</h2><p>{banner.body}</p></div>
          {imageUrl && <img src={imageUrl} alt="" loading="lazy" />}
        </section>;
      })}
      <section className="hero">
        <div className="hero-copy">
          <p className="eyebrow">YOUR HOME, IN GOOD HANDS</p>
          <h1>Home help, <span>made simple.</span></h1>
          <p>Book trusted local professionals for the jobs that make your home feel like home.</p>
          <a className="button button-light" href="#services">Explore services <span aria-hidden="true">→</span></a>
        </div>
        <div className="hero-art" aria-hidden="true">
          <div className="sun-disc" />
          <div className="service-card-float"><span>✦</span><div><strong>Local experts</strong><small>Right around the corner</small></div></div>
          <div className="hero-orbit">⌂</div>
        </div>
        <div className="hero-location"><span>⌖</span> Greater Manchester</div>
      </section>
      <section id="services" className="section">
        <SectionHeading eyebrow="A LITTLE HELP GOES A LONG WAY" title="What can we help with?" action={<span className="catalog-count">Greater Manchester</span>} />
        {catalogError && <p className="form-message form-error" role="alert">{catalogError}</p>}
        {loadingCategories && <p className="muted catalog-loading">Finding local services…</p>}
        {!loadingCategories && categories.length === 0 && !catalogError && <p className="muted catalog-loading">Local services are being prepared. Please check back soon.</p>}
        <div className="service-grid">
          {categories.map((category, index) => (
            <article className="service-tile category-tile" key={category._id}>
              {category.imageUrl ? (
                <img className="category-image" src={category.imageUrl} alt="" loading="lazy" />
              ) : (
                <span className={`service-icon service-icon-${index % 3}`}>{category.slug === "cleaning" ? "✦" : category.slug === "handyman" ? "⌂" : "▦"}</span>
              )}
              <h3>{category.name}</h3>
              <p>{category.description || "Local home professionals, ready to help."}</p>
              <Link to={`/categories/${category.slug}`} aria-label={`Browse ${category.name}`}>Browse {category.serviceCount} services <span aria-hidden="true">↗</span></Link>
            </article>
          ))}
        </div>
      </section>
      <section className="trust-strip">
        <span className="trust-star">✳</span>
        <p><strong>A better way to care for your home.</strong> Thoughtful service from independent local professionals.</p>
      </section>
    </>
  );
}

function PublicContentPage() {
  const { kind, slug } = useParams();
  const [content, setContent] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    if (!kind || !slug) return () => { active = false; };
    apiClient.get(`/content/${encodeURIComponent(kind)}/${encodeURIComponent(slug)}`)
      .then(({ data }) => { if (active) setContent(data.data.content); })
      .catch((requestError) => { if (active) setError(requestError.response?.data?.message ?? "Could not load this page."); });
    return () => { active = false; };
  }, [kind, slug]);
  return <section className="panel cms-public-page">
    {error ? <p className="form-message form-error" role="alert">{error}</p> : content ? <><p className="eyebrow">{content.kind.replaceAll("_", " ")}</p><h1 className="page-title">{content.title}</h1><p className="cms-public-body">{content.body}</p></> : <p className="muted">Loading page…</p>}
  </section>;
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
      navigate("/");
    } catch (error) {
      setLogoutError(error.response?.data?.message ?? "Could not sign out. Please try again.");
    }
  };

  return (
    <div className="app-shell" onClick={() => menuOpen && dispatch(closeMenu())}>
      <header className="site-header">
        <Link className="wordmark" to="/" aria-label="Homix home"><span className="brand-mark">h</span> homix<span className="brand-dot">.</span></Link>
        <button className="menu-toggle" onClick={(event) => { event.stopPropagation(); dispatch(toggleMenu()); }} aria-expanded={menuOpen} aria-label="Toggle navigation">☰</button>
        <nav className={`main-nav ${menuOpen ? "is-open" : ""}`} onClick={(event) => event.stopPropagation()} aria-label="Main navigation">
          {navItems.map((item) => <NavLink key={item.to} to={item.to} end={item.end} onClick={() => dispatch(closeMenu())}>{item.label}</NavLink>)}
          {user?.role === "customer" ? (
            <>
              <NotificationCenter />
              <NavLink to="/profile" onClick={() => dispatch(closeMenu())}>My profile</NavLink>
              <button className="nav-logout" onClick={signOut}>Sign out</button>
            </>
          ) : (
            <>
              <NavLink to="/login" onClick={() => dispatch(closeMenu())}>Sign in</NavLink>
              <Link className="button button-primary header-cta" to="/register">Create account <span aria-hidden="true">→</span></Link>
            </>
          )}
        </nav>
      </header>
      {logoutError && <p className="form-message form-error global-message" role="alert">{logoutError}</p>}
      <main className="main-content">
        <Routes>
          <Route path="/" element={<ExplorePage />} />
          <Route path="/login" element={<CustomerLoginPage />} />
          <Route path="/register" element={<CustomerRegisterPage />} />
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />
          <Route path="/verify-email" element={<VerifyEmailPage />} />
          <Route path="/reset-password" element={<ResetPasswordPage />} />
          <Route path="/profile" element={<ProtectedRoute roles={["customer"]}><CustomerProfilePage /></ProtectedRoute>} />
          <Route path="/categories/:categorySlug" element={<CategoryServicesPage />} />
          <Route path="/services/:serviceSlug" element={<ServiceDetailPage />} />
          <Route path="/bookings" element={<ProtectedRoute roles={["customer"]}><MyBookingsPage /></ProtectedRoute>} />
          <Route path="/bookings/new/:estimateId" element={<ProtectedRoute roles={["customer"]}><BookingFlowPage /></ProtectedRoute>} />
          <Route path="/bookings/:bookingId" element={<ProtectedRoute roles={["customer"]}><BookingDetailPage /></ProtectedRoute>} />
          <Route path="/help" element={<SupportPage />} />
          <Route path="/content/:kind/:slug" element={<PublicContentPage />} />
          <Route path="*" element={<Placeholder title="Page not found" description={`We couldn't find ${location.pathname}.`} />} />
        </Routes>
      </main>
      <footer className="site-footer"><Link className="wordmark" to="/"><span className="brand-mark">h</span> homix<span className="brand-dot">.</span></Link><span>Home, made easier.</span><span>Greater Manchester, UK</span></footer>
    </div>
  );
}

export default App;
