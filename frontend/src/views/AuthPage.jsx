import { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { ArrowLeft, ArrowRight, Lock, Mail, ShieldCheck, UserRound } from "lucide-react";
import { Brand } from "../components/Layout";
import { Spinner } from "../components/ui";
import { api } from "../lib/api";
import { useApp } from "../lib/app-context";

const COPY = {
  login: {
    title: "Sign in to Zippy",
    subtitle: "Customer, courier, dispatcher and administrator accounts share one secure sign-in.",
    submit: "Sign in",
  },
  register: {
    title: "Create a customer account",
    subtitle: "Track orders, save addresses and keep your delivery receipts in one place.",
    submit: "Create account",
  },
  forgot: {
    title: "Reset your password",
    subtitle: "Enter your account email. If email delivery is configured, a one-time code is sent.",
    submit: "Send reset code",
  },
  reset: {
    title: "Choose a new password",
    subtitle: "Paste the one-time code from the reset email and choose a strong new password.",
    submit: "Reset password",
  },
};

const HOME_BY_ROLE = {
  SUPER_ADMIN: "/admin",
  OPS_MANAGER: "/ops",
  DISPATCHER: "/dispatch",
  COURIER: "/courier",
  CUSTOMER: "/account",
};

export default function AuthPage({ mode = "login" }) {
  const copy = COPY[mode] || COPY.login;
  const { login, register, notify, user } = useApp();
  const navigate = useNavigate();
  const location = useLocation();
  const [form, setForm] = useState({ name: "", email: "", phone: "", password: "", token: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [done, setDone] = useState(null);

  if (user && mode !== "reset") {
    const disabled = Boolean(user.must_change_password);
    return (
      <div className="mx-auto flex min-h-screen max-w-lg flex-col justify-center px-4 py-12">
        <div className="surface-card p-6 text-center">
          <p className="font-display text-lg font-semibold text-ink">You’re already signed in</p>
          <p className="mt-1 text-sm text-muted">
            {user.name} · {user.role.replace("_", " ").toLowerCase()}
          </p>
          {disabled ? (
            <p className="mt-3 rounded-lg border border-line bg-elevated px-3 py-2 text-[12px] text-warn">
              Your temporary password must be changed before you continue.
            </p>
          ) : null}
          <button
            type="button"
            onClick={() => navigate(disabled ? "/account" : HOME_BY_ROLE[user.role] || "/store")}
            className="btn btn-primary mt-4 w-full"
          >
            Continue <ArrowRight size={14} />
          </button>
        </div>
      </div>
    );
  }

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      if (mode === "login") {
        const account = await login(form.email, form.password);
        notify(`Welcome back, ${account.name.split(" ")[0]}.`);
        navigate(location.state?.from || HOME_BY_ROLE[account.role] || "/store", { replace: true });
      } else if (mode === "register") {
        const account = await register({ email: form.email, password: form.password, name: form.name, phone: form.phone });
        notify("Account created. Welcome to Zippy.");
        navigate(HOME_BY_ROLE[account.role] || "/account", { replace: true });
      } else if (mode === "forgot") {
        const response = await api.requestPasswordReset({ email: form.email });
        setDone(response.message);
      } else {
        const response = await api.confirmPasswordReset({ token: form.token, new_password: form.password });
        setDone(`${response.message} You can sign in now.`);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid min-h-screen lg:grid-cols-[1.05fr_0.95fr]">
      <aside className="relative hidden overflow-hidden border-r border-line bg-surface p-10 lg:flex lg:flex-col">
        <Brand />
        <div className="my-auto max-w-md">
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-brand">Zippy Delivery</p>
          <h1 className="mt-3 font-display text-[34px] font-semibold leading-[1.1] tracking-tight text-ink">
            One secure workspace for every delivery role.
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-muted">
            Operations managers see the network. Dispatchers move orders. Couriers scan handoffs. Customers track
            their parcel. Permissions are enforced by the API on every request.
          </p>
          <ul className="mt-6 space-y-3 text-[12.5px] text-muted">
            {[
              "Argon2id password hashing and rotating refresh sessions.",
              "Five roles with server-side authorization checks.",
              "Every privileged action lands in the audit trail.",
            ].map((line) => (
              <li key={line} className="flex gap-2">
                <ShieldCheck size={15} className="mt-0.5 shrink-0 text-success" />
                {line}
              </li>
            ))}
          </ul>
        </div>
        <p className="text-[10.5px] text-muted">
          Pilot deployment · Bengaluru. <Link to="/privacy" className="underline">Privacy</Link> ·{" "}
          <Link to="/terms" className="underline">Terms</Link>
        </p>
      </aside>

      <main className="flex items-center justify-center px-4 py-12 sm:px-8">
        <div className="w-full max-w-sm">
          <div className="mb-6 lg:hidden">
            <Brand />
          </div>
          <Link to="/" className="mb-4 inline-flex items-center gap-1 text-[11px] font-semibold text-muted hover:text-ink">
            <ArrowLeft size={12} /> Back to site
          </Link>
          <h2 className="font-display text-2xl font-semibold tracking-tight text-ink">{copy.title}</h2>
          <p className="mt-1 text-[13px] leading-relaxed text-muted">{copy.subtitle}</p>

          <form onSubmit={submit} className="mt-6 space-y-3">
            {mode === "register" ? (
              <label className="block">
                <span className="field-label">Full name</span>
                <div className="relative">
                  <UserRound size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
                  <input
                    required
                    minLength={2}
                    className="field pl-9"
                    value={form.name}
                    onChange={(event) => setForm({ ...form, name: event.target.value })}
                    placeholder="Ananya Iyer"
                  />
                </div>
              </label>
            ) : null}

            {mode !== "reset" ? (
              <label className="block">
                <span className="field-label">Email</span>
                <div className="relative">
                  <Mail size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
                  <input
                    required
                    type="email"
                    autoComplete="email"
                    className="field pl-9"
                    value={form.email}
                    onChange={(event) => setForm({ ...form, email: event.target.value })}
                    placeholder="you@company.com"
                  />
                </div>
              </label>
            ) : null}

            {mode === "reset" ? (
              <label className="block">
                <span className="field-label">One-time code</span>
                <input
                  required
                  className="field font-mono text-[12px]"
                  value={form.token}
                  onChange={(event) => setForm({ ...form, token: event.target.value })}
                  placeholder="Paste the code from the email"
                />
              </label>
            ) : null}

            {mode === "register" ? (
              <label className="block">
                <span className="field-label">Phone (optional)</span>
                <input
                  className="field"
                  value={form.phone}
                  onChange={(event) => setForm({ ...form, phone: event.target.value })}
                  placeholder="+91 98860 41221"
                />
              </label>
            ) : null}

            {mode !== "forgot" ? (
              <label className="block">
                <span className="field-label">{mode === "reset" ? "New password" : "Password"}</span>
                <div className="relative">
                  <Lock size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
                  <input
                    required
                    type="password"
                    minLength={mode === "login" ? 1 : 10}
                    autoComplete={mode === "login" ? "current-password" : "new-password"}
                    className="field pl-9"
                    value={form.password}
                    onChange={(event) => setForm({ ...form, password: event.target.value })}
                    placeholder={mode === "login" ? "Your password" : "At least 10 characters"}
                  />
                </div>
                {mode !== "login" ? (
                  <span className="mt-1 block text-[10.5px] text-muted">
                    Minimum 10 characters with at least one letter and one digit.
                  </span>
                ) : null}
              </label>
            ) : null}

            {error ? (
              <p className="rounded-lg border border-line bg-elevated px-3 py-2 text-[12px] text-danger">{error}</p>
            ) : null}
            {done ? (
              <p className="rounded-lg border border-line bg-elevated px-3 py-2 text-[12px] text-success">{done}</p>
            ) : null}

            <button type="submit" disabled={busy} className="btn btn-primary w-full">
              {busy ? <Spinner size={14} /> : <ArrowRight size={14} />}
              {busy ? "Please wait…" : copy.submit}
            </button>
          </form>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-muted">
            {mode === "login" ? (
              <>
                <Link to="/register" className="font-semibold text-brand">
                  Create an account
                </Link>
                <Link to="/forgot-password" className="hover:text-ink">
                  Forgot password?
                </Link>
              </>
            ) : (
              <Link to="/login" className="font-semibold text-brand">
                Back to sign in
              </Link>
            )}
          </div>

          {mode === "login" && import.meta.env.DEV ? (
            <div className="mt-6 rounded-xl border border-dashed border-line p-3">
              <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">
                Development demo accounts
              </p>
              <ul className="mt-1.5 space-y-1 font-mono text-[10.5px] text-muted">
                <li>admin@zippy.dev · SUPER_ADMIN</li>
                <li>dispatcher@zippy.dev · DISPATCHER</li>
                <li>courier@zippy.dev · COURIER</li>
                <li>customer@zippy.dev · CUSTOMER</li>
              </ul>
              <p className="mt-1.5 text-[10px] text-muted">
                Password: <code className="rounded bg-elevated px-1">ZippyDemo!2026</code> — seeded outside production
                only.
              </p>
            </div>
          ) : null}
        </div>
      </main>
    </div>
  );
}
