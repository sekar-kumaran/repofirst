import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { submitAuthForm } from "../api/authApi.js";
import { setStoredToken } from "../api/httpClient.js";

export default function AuthPage({ mode, onAuthSuccess }) {
  const isRegister = mode === "register";
  const navigate = useNavigate();
  const [values, setValues] = useState({ email: "", password: "" });
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  function updateField(event) {
    const { name, value } = event.target;
    setValues((current) => ({ ...current, [name]: value }));
    setErrors((current) => ({ ...current, [name]: "" }));
    setFormError("");
  }

  async function handleSubmit(event) {
    event.preventDefault();
    const nextErrors = {};
    const email = values.email.trim();
    if (!email) nextErrors.email = "Email is required.";
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      nextErrors.email = "Enter a valid email address.";
    }
    if (!values.password) nextErrors.password = "Password is required.";
    else if (isRegister && values.password.length < 8) {
      nextErrors.password = "Use at least 8 characters.";
    } else if (new TextEncoder().encode(values.password).length > 72) {
      nextErrors.password = "Password must be no more than 72 UTF-8 bytes.";
    }

    setErrors(nextErrors);
    setFormError("");
    if (Object.keys(nextErrors).length) return;

    setSubmitting(true);
    try {
      const result = await submitAuthForm(isRegister ? "register" : "login", {
        email,
        password: values.password,
      });
      setStoredToken(result.token);
      if (onAuthSuccess) {
        onAuthSuccess(result.user, result.token);
      }
      navigate("/bugs", { replace: true });
    } catch (error) {
      setErrors(error.fields || {});
      setFormError(error.message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="auth-page">
      <section className="auth-card" aria-labelledby="auth-title">
        <div className="auth-brand-row">
          <span className="brand-mark" aria-hidden="true">R</span>
          <Link className="brand-link" to="/login">
            ReproFirst
          </Link>
        </div>
        <h1 id="auth-title">
          {isRegister ? "Create your account" : "Welcome back"}
        </h1>
        <p className="auth-subtitle">
          {isRegister
            ? "Sign up to report bugs and run deterministic Playwright reproductions."
            : "Log in to manage bug reports, automated runs, and AI triage."}
        </p>

        <form onSubmit={handleSubmit} noValidate>
          <div className="form-field">
            <label htmlFor="email">Email</label>
            <input
              autoComplete="email"
              id="email"
              name="email"
              placeholder="you@company.com"
              onChange={updateField}
              type="email"
              value={values.email}
              aria-invalid={Boolean(errors.email)}
              aria-describedby={errors.email ? "email-error" : undefined}
            />
            {errors.email && (
              <span className="field-error" id="email-error" role="alert">
                {errors.email}
              </span>
            )}
          </div>

          <div className="form-field">
            <label htmlFor="password">Password</label>
            <input
              autoComplete={isRegister ? "new-password" : "current-password"}
              id="password"
              name="password"
              placeholder={isRegister ? "At least 8 characters" : "Enter your password"}
              onChange={updateField}
              type="password"
              value={values.password}
              aria-invalid={Boolean(errors.password)}
              aria-describedby={errors.password ? "password-error" : undefined}
            />
            {errors.password && (
              <span className="field-error" id="password-error" role="alert">
                {errors.password}
              </span>
            )}
          </div>

          {formError && (
            <p className="form-error" role="alert">
              {formError}
            </p>
          )}

          <button className="btn btn-primary btn-block" disabled={submitting} type="submit">
            {submitting
              ? "Please wait..."
              : isRegister
                ? "Create account"
                : "Log in"}
          </button>
        </form>

        <p className="auth-switch">
          {isRegister ? "Already have an account?" : "New to ReproFirst?"}{" "}
          <Link to={isRegister ? "/login" : "/register"}>
            {isRegister ? "Log in" : "Create an account"}
          </Link>
        </p>

        {!isRegister && (
          <aside className="auth-demo-hint" aria-label="Demo accounts information">
            <strong>Local demo accounts</strong>
            <p>
              Seeded environments provision{" "}
              <code>reporter@reprofirst.local</code> and{" "}
              <code>developer@reprofirst.local</code>. Ask your admin or check your local{" "}
              <code>SEED_PASSWORD</code> environment configuration for credentials.
            </p>
          </aside>
        )}
      </section>
    </main>
  );
}
