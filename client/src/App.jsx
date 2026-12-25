import { useEffect, useState } from "react";
import {
  Link,
  NavLink,
  Navigate,
  Outlet,
  Route,
  Routes,
} from "react-router-dom";
import { getAiStatus } from "./api/aiApi.js";
import { fetchCurrentUser } from "./api/authApi.js";
import {
  clearStoredToken,
  getStoredToken,
  setStoredToken,
  setUnauthorizedHandler,
} from "./api/httpClient.js";
import AiMetricsPage from "./pages/AiMetricsPage.jsx";
import AuthPage from "./pages/AuthPage.jsx";
import BugCreatePage from "./pages/BugCreatePage.jsx";
import BugDetailsPage from "./pages/BugDetailsPage.jsx";
import BugListPage from "./pages/BugListPage.jsx";

function formatHeaderProvider(aiStatus) {
  if (!aiStatus) return null;
  const provider = aiStatus.activeProvider || aiStatus.provider || "heuristic-fallback";
  if (provider === "heuristic-fallback") return "AI: Fallback";
  const model = aiStatus.models?.fast || aiStatus.model;
  return model ? `AI: ${provider} (${model})` : `AI: ${provider}`;
}

function ProtectedLayout({ user, aiStatus, onLogout }) {
  const providerLabel = formatHeaderProvider(aiStatus);
  const activeProvider = aiStatus?.activeProvider || aiStatus?.provider;
  const isFallback = activeProvider === "heuristic-fallback" || Boolean(aiStatus?.fallbackMode);

  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="app-header-inner">
          <Link to="/bugs" className="app-brand">
            <span className="brand-mark" aria-hidden="true">R</span>
            <span>ReproFirst</span>
          </Link>

          <nav className="app-nav" aria-label="Primary">
            <NavLink to="/bugs" end className={({ isActive }) => (isActive ? "nav-link nav-link--active" : "nav-link")}>
              Bugs
            </NavLink>
            <NavLink to="/bugs/new" className={({ isActive }) => (isActive ? "nav-link nav-link--active" : "nav-link")}>
              Report bug
            </NavLink>
            {user.role === "developer" && (
              <NavLink to="/ai-metrics" className={({ isActive }) => (isActive ? "nav-link nav-link--active" : "nav-link")}>
                AI Metrics
              </NavLink>
            )}
          </nav>

          <div className="app-header-right">
            {providerLabel && (
              <span
                className={`header-ai-pill ${isFallback ? "header-ai-pill--fallback" : "header-ai-pill--live"}`}
                title="Active AI provider status"
              >
                <span className="status-dot" aria-hidden="true" />
                {providerLabel}
              </span>
            )}
            <div className="user-chip">
              <span className="user-email">{user.email}</span>
              <span className={`role-badge role-badge--${user.role || "reporter"}`}>
                {user.role || "reporter"}
              </span>
            </div>
            <button onClick={onLogout} type="button" className="btn btn-secondary btn-sm">
              Log out
            </button>
          </div>
        </div>
      </header>
      <main className="app-main">
        <Outlet />
      </main>
    </div>
  );
}

function NotFoundPage() {
  return (
    <section className="bug-page empty-state-card">
      <p className="eyebrow">404</p>
      <h1>Page not found</h1>
      <p className="muted-text">The page you are looking for does not exist or has moved.</p>
      <Link className="btn btn-primary" to="/bugs">
        View bugs
      </Link>
    </section>
  );
}

export default function App() {
  const [user, setUser] = useState(null);
  const [sessionChecked, setSessionChecked] = useState(false);
  const [aiStatus, setAiStatus] = useState(null);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      clearStoredToken();
      setUser(null);
    });
    return () => setUnauthorizedHandler(null);
  }, []);

  useEffect(() => {
    const token = getStoredToken();
    if (!token) {
      setSessionChecked(true);
      return;
    }

    fetchCurrentUser(token)
      .then((currentUser) => setUser(currentUser))
      .catch(() => {
        clearStoredToken();
        setUser(null);
      })
      .finally(() => setSessionChecked(true));
  }, []);

  useEffect(() => {
    if (!user) {
      setAiStatus(null);
      return undefined;
    }
    let active = true;
    getAiStatus()
      .then((status) => {
        if (active) setAiStatus(status);
      })
      .catch(() => {
        // Non-fatal: header simply omits the provider pill.
      });
    return () => {
      active = false;
    };
  }, [user]);

  function handleAuthSuccess(authenticatedUser, token) {
    if (token) setStoredToken(token);
    setUser(authenticatedUser);
  }

  function logOut() {
    clearStoredToken();
    setUser(null);
  }

  if (!sessionChecked) {
    return (
      <div className="session-loading">
        <div className="spinner" aria-hidden="true" />
        <p>Checking your session…</p>
      </div>
    );
  }

  return (
    <Routes>
      <Route
        path="/login"
        element={
          user ? (
            <Navigate to="/bugs" replace />
          ) : (
            <AuthPage mode="login" onAuthSuccess={handleAuthSuccess} />
          )
        }
      />
      <Route
        path="/register"
        element={
          user ? (
            <Navigate to="/bugs" replace />
          ) : (
            <AuthPage mode="register" onAuthSuccess={handleAuthSuccess} />
          )
        }
      />
      <Route
        element={
          user ? (
            <ProtectedLayout user={user} aiStatus={aiStatus} onLogout={logOut} />
          ) : (
            <Navigate to="/login" replace />
          )
        }
      >
        <Route path="/" element={<Navigate to="/bugs" replace />} />
        <Route path="/bugs" element={<BugListPage user={user} />} />
        <Route path="/bugs/new" element={<BugCreatePage user={user} aiStatus={aiStatus} />} />
        <Route path="/bugs/:bugId" element={<BugDetailsPage user={user} aiStatus={aiStatus} />} />
        <Route
          path="/ai-metrics"
          element={
            user?.role === "developer" ? (
              <AiMetricsPage />
            ) : (
              <Navigate to="/bugs" replace />
            )
          }
        />
      </Route>
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}
