import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowLeft, ArrowRight, Lock, Mail, Store } from "lucide-react";
import { ShopBrand } from "../../components/StoreLayout";
import { Spinner } from "../../components/ui";
import { api } from "../../lib/api";
import { useApp } from "../../lib/app-context";

export default function MerchantLogin() {
  const { login, notify } = useApp();
  const navigate = useNavigate();
  const [form, setForm] = useState({ email: "", password: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const account = await login(form.email, form.password);
      if (account.role !== "MERCHANT") {
        notify(`Signed in as ${account.role.replace("_", " ").toLowerCase()}. This portal is for merchant accounts.`, "info");
        navigate(account.role === "SUPER_ADMIN" ? "/admin" : account.role === "COURIER" ? "/courier" : "/account");
        return;
      }
      notify("Welcome back to your shop.");
      navigate("/merchant/dashboard", { replace: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid min-h-screen bg-canvas lg:grid-cols-[1.05fr_1fr]">
      <aside className="relative hidden overflow-hidden bg-[#0d2b1c] p-10 text-white lg:flex lg:flex-col">
        <img src="/images/banners/hero-store.jpg" alt="" className="absolute inset-0 h-full w-full object-cover opacity-25" />
        <div className="absolute inset-0 bg-gradient-to-t from-[#0d2b1c] via-[#0d2b1c]/75 to-[#0d2b1c]/40" />
        <div className="relative flex flex-1 flex-col">
          <ShopBrand />
          <div className="my-auto max-w-md">
            <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-white/60">Zippy for shops</p>
            <h1 className="mt-3 font-display text-[34px] font-extrabold leading-[1.08] tracking-tight">
              Run your shop from one calm dashboard.
            </h1>
            <p className="mt-3 text-[13px] leading-relaxed text-white/75">
              Accept orders, pack in minutes, manage stock and see exactly what you earn. Every order is tied to your
              store — nobody else sees it.
            </p>
            <ul className="mt-6 space-y-2.5 text-[12px] text-white/80">
              {["Orders arrive the moment a customer checks out.", "Stock updates itself as items sell.", "Weekly settlements with a clear commission breakdown."].map((line) => (
                <li key={line} className="flex gap-2">
                  <Store size={15} className="mt-0.5 shrink-0 text-white/60" />
                  {line}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </aside>

      <main className="flex items-center justify-center px-4 py-12">
        <div className="w-full max-w-sm">
          <div className="mb-6 lg:hidden">
            <ShopBrand />
          </div>
          <Link to="/" className="mb-4 inline-flex items-center gap-1 text-[11px] font-semibold text-muted hover:text-ink">
            <ArrowLeft size={12} /> Back to shopping
          </Link>
          <h2 className="font-display text-[24px] font-extrabold tracking-tight text-ink">Merchant sign in</h2>
          <p className="mt-1 text-[12.5px] text-muted">Use the email you registered your shop with.</p>

          <form onSubmit={submit} className="mt-6 space-y-3">
            <label className="block">
              <span className="field-label">Shop email</span>
              <div className="relative">
                <Mail size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
                <input
                  required
                  type="email"
                  autoComplete="email"
                  className="field pl-9"
                  value={form.email}
                  onChange={(event) => setForm({ ...form, email: event.target.value })}
                  placeholder="shop@email.com"
                />
              </div>
            </label>
            <label className="block">
              <span className="field-label">Password</span>
              <div className="relative">
                <Lock size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
                <input
                  required
                  type="password"
                  autoComplete="current-password"
                  className="field pl-9"
                  value={form.password}
                  onChange={(event) => setForm({ ...form, password: event.target.value })}
                  placeholder="Your password"
                />
              </div>
            </label>
            {error ? <p className="rounded-lg border border-line bg-[#fdf3ea] px-3 py-2 text-[11.5px] text-danger">{error}</p> : null}
            <button type="submit" className="btn btn-primary w-full" disabled={busy}>
              {busy ? <Spinner size={14} /> : <ArrowRight size={14} />} {busy ? "Signing in…" : "Open my shop"}
            </button>
          </form>

          <div className="mt-5 flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-muted">
            <Link to="/merchant/register" className="font-semibold text-brand">
              Register your shop
            </Link>
            <Link to="/login" className="hover:text-ink">
              Customer sign in
            </Link>
          </div>

          {import.meta.env.DEV ? (
            <div className="mt-6 rounded-xl border border-dashed border-line p-3">
              <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">Demo merchant accounts</p>
              <ul className="mt-1.5 space-y-1 font-mono text-[10.5px] text-muted">
                <li>merchant@zippy.dev · grocery store</li>
                <li>doodh@zippy.dev · dairy &amp; bakery</li>
                <li>paper@zippy.dev · awaits admin approval</li>
              </ul>
              <p className="mt-1.5 text-[10px] text-muted">
                Password: <code className="rounded bg-elevated px-1">ZippyDemo!2026</code>
              </p>
            </div>
          ) : null}
        </div>
      </main>
    </div>
  );
}
