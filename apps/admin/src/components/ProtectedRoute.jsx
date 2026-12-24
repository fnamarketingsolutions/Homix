import { Navigate, useLocation } from "react-router-dom";
import { useSelector } from "react-redux";

export default function ProtectedRoute({ roles, children }) {
  const { user, authReady, authError } = useSelector((state) => state.app);
  const location = useLocation();

  if (!authReady) return <div className="auth-loading">Checking your session…</div>;
  if (authError) {
    return <div className="auth-loading" role="alert">{authError}</div>;
  }
  if (!user) {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }
  if (!roles.includes(user.role)) return <Navigate to="/login" replace />;
  return children;
}
