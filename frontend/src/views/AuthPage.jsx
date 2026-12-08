import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { ArrowLeft, ArrowRight, Lock, Mail, ShieldCheck, ShoppingBag, Store, UserRound } from "lucide-react";
import { ShopBrand } from "../components/StoreLayout";
import { Spinner } from "../components/ui";
import { api } from "../lib/api";
import { useApp } from "../lib/app-context";

const COPY = {
  login: {
    title: "Welcome back",
    subtitle: "Sign in to track orders, save addresses and reorder in one tap.",
    submit: "Sign in",
  },
  register: {
    title: "Create your account",
    subtitle: "Order from neighbourhood shops, track deliveries and keep your receipts together.",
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
  MERCHANT: "/merchant/dashboard",
};

export default function AuthPage({ mode = "login" }) {
  const copy = COPY[mode] || COPY.login;
  const { login, register, notify, user } = useApp();
  const navigate = useNavigate();
  const location = useLocation();
  const [params] = useSearchParams();
  const next = params.get("next") || location.state?.from || "";
  const [form, setForm] = useState({
    name: "",
    email: "",
    phone: "",
    password: "",
    confirm: "",
    token: params.get("token") || location.state?.token || "",
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [done, setDone] = useState(null);
  const [devCode, setDevCode] = useState("");

  // /forgot-password and /reset-password share this component, so state settles
  // only once — pull a code handed over by the switch between those two modes.
  useEffect(() => {
    const fromUrl = params.get("token");
    if (!fromUrl) return;
    setForm((current) => (current.token === fromUrl ? current : { ...current, token: fromUrl }));
  }, [params]);

  if (user && mode !== "reset") {
    const disabled = Boolean(user.must_change_password);
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas px-4 py-12">
        <div className="w-full max-w-sm rounded-2xl border border-line bg-surface p-6 text-center shadow-lift">
          <p className="font-display text-lg font-bold text-ink">You’re already signed in</p>
          <p className="mt-1 text-[12px] text-muted">
            {user.name} · {user.role.replace("_", " ").toLowerCase()}
          </p>
          {disabled ? (
            <p className="mt-3 rounded-lg border border-line bg-elevated px-3 py-2 text-[11.5px] text-warn">
              Your temporary password must be changed before you continue.
            </p>
          ) : null}
          <button
            type="button"
            onClick={() => navigate(disabled ? "/account?tab=profile" : next || HOME_BY_ROLE[user.role] || "/")}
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
    setError(null);
    setDone(null);
    setDevCode("");
    if (mode === "register" && form.password !== form.confirm) {
      setError("The two passwords don’t match.");
      return;
    }
    setBusy(true);
    try {
      if (mode === "login") {
        const account = await login(form.email, form.password);
        notify(`Welcome back, ${account.name.split(" ")[0]}.`);
        navigate(next || HOME_BY_ROLE[account.role] || "/", { replace: true });
      } else if (mode === "register") {
        const account = await register({ email: form.email, password: form.password, name: form.name, phone: form.phone });
        notify("Account created. Welcome to Zippy.");
        navigate(next || HOME_BY_ROLE[account.role] || "/account", { replace: true });
      } else if (mode === "forgot") {
        const response = await api.requestPasswordReset({ email: form.email });
        setDone(response.message);
        if (response.dev_code) setDevCode(response.dev_code);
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
    <div className="grid min-h-screen bg-canvas lg:grid-cols-[1fr_1.05fr]">
      <aside className="relative hidden overflow-hidden bg-brand p-10 text-white lg:flex lg:flex-col">
        <img
          src="/images/banners/hero-store.jpg"
          alt="A local shop counter with fresh produce"
          className="absolute inset-0 h-full w-full object-cover opacity-30"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#0d2b1c] via-[#0d2b1c]/70 to-[#0d2b1c]/30" />
        <div className="relative flex flex-1 flex-col">
          <ShopBrand />
          <div className="my-auto max-w-md">
            <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-white/60">Your neighbourhood, delivered faster</p>
            <h1 className="mt-3 font-display text-[34px] font-extrabold leading-[1.08] tracking-tight">
              The shops around the corner, at your door in minutes.
            </h1>
            <p className="mt-3 text-[13px] leading-relaxed text-white/75">
              Fresh groceries, snacks, pharmacy runs and local favourites — packed by a shop you know and tracked from
              basket to doorstep.
            </p>
            <ul className="mt-6 space-y-2.5 text-[12px] text-white/80">
              {[
                "Live tracking from packing to handover.",
                "Saved addresses, reorders and receipts.",
                "Pay online or cash on delivery.",
              ].map((line) => (
                <li key={line} className="flex gap-2">
                  <ShieldCheck size={15} className="mt-0.5 shrink-0 text-white/60" />
                  {line}
                </li>
              ))}
            </ul>
          </div>
          <p className="text-[10.5px] text-white/50">
            Bengaluru pilot · <Link to="/privacy" className="underline">Privacy</Link> ·{" "}
            <Link to="/terms" className="underline">Terms</Link>
          </p>
        </div>
      </aside>

      <main className="flex items-center justify-center px-4 py-10 sm:px-8">
        <div className="w-full max-w-sm">
          <div className="mb-6 flex items-center justify-between lg:hidden">
            <ShopBrand compact />
            <Link to="/" className="text-[11px] font-semibold text-muted">
              Skip to shop
            </Link>
          </div>
          <Link to="/" className="mb-4 hidden items-center gap-1 text-[11px] font-semibold text-muted hover:text-ink lg:inline-flex">
            <ArrowLeft size={12} /> Back to shopping
          </Link>
          <h2 className="font-display text-[24px] font-extrabold tracking-tight text-ink">{copy.title}</h2>
          <p className="mt-1 text-[12.5px] leading-relaxed text-muted">{copy.subtitle}</p>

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
                    autoComplete="name"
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
                    placeholder="you@email.com"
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
                  autoComplete="tel"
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

            {mode === "register" || mode === "reset" ? (
              <label className="block">
                <span className="field-label">{mode === "reset" ? "Confirm new password" : "Confirm password"}</span>
                <div className="relative">
                  <Lock size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
                  <input
                    required
                    type="password"
                    minLength={10}
                    autoComplete="new-password"
                    className="field pl-9"
                    value={form.confirm}
                    onChange={(event) => setForm({ ...form, confirm: event.target.value })}
                    placeholder="Repeat the password"
                  />
                </div>
              </label>
            ) : null}

            {error ? (
              <p className="rounded-lg border border-line bg-[#fdf3ea] px-3 py-2 text-[11.5px] text-danger">{error}</p>
            ) : null}
            {done ? (
              <p className="rounded-lg border border-line bg-[#eff6ee] px-3 py-2 text-[11.5px] text-success">{done}</p>
            ) : null}
            {devCode ? (
              <div className="rounded-lg border border-dashed border-line bg-elevated px-3 py-2 text-[11px] text-ink">
                <p className="font-semibold">
                  Email delivery isn’t configured here, so use this one-time code instead:
                </p>
                <p className="mt-1 break-all rounded bg-surface px-2 py-1 font-mono text-[10.5px]">{devCode}</p>
                <button
                  type="button"
                  onClick={() => navigate(`/reset-password?token=${encodeURIComponent(devCode)}`)}
                  className="btn btn-secondary btn-sm mt-2"
                >
                  Reset password with this code
                </button>
              </div>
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
              <>
                <Link to="/login" className="font-semibold text-brand">
                  Back to sign in
                </Link>
                {mode === "forgot" ? (
                  <Link to="/reset-password" className="hover:text-ink">
                    I already have a code
                  </Link>
                ) : null}
              </>
            )}
          </div>

          <div className="mt-6 space-y-2 border-t border-line pt-4">
            <Link
              to="/merchant/login"
              className="flex items-center justify-between rounded-xl border border-line bg-surface px-3 py-2.5 text-[11.5px] font-semibold text-ink transition hover:border-brand/40"
            >
              <span className="flex items-center gap-2">
                <Store size={14} className="text-brand" /> Are you a shop? Merchant sign in
              </span>
              <ArrowRight size={12} className="text-muted" />
            </Link>
            <Link
              to="/track"
              className="flex items-center justify-between rounded-xl border border-line bg-surface px-3 py-2.5 text-[11.5px] font-semibold text-ink transition hover:border-brand/40"
            >
              <span className="flex items-center gap-2">
                <ShoppingBag size={14} className="text-brand" /> Track an order without signing in
              </span>
              <ArrowRight size={12} className="text-muted" />
            </Link>
          </div>

          {mode === "login" && import.meta.env.DEV ? (
            <div className="mt-5 rounded-xl border border-dashed border-line p-3">
              <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">Development demo accounts</p>
              <ul className="mt-1.5 space-y-1 font-mono text-[10.5px] text-muted">
                <li>customer@zippy.dev · customer</li>
                <li>merchant@zippy.dev · merchant</li>
                <li>courier@zippy.dev · courier</li>
                <li>admin@zippy.dev · administrator</li>
              </ul>
              <p className="mt-1.5 text-[10px] text-muted">
                Password: <code className="rounded bg-elevated px-1">ZippyDemo!2026</code> — seeded outside production only.
              </p>
            </div>
          ) : null}
        </div>
      </main>
    </div>
  );
}
