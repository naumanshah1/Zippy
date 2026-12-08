import { useCallback, useEffect, useMemo, useState } from "react";
import {
  BadgeCheck,
  Boxes,
  Building2,
  ClipboardList,
  KeyRound,
  Plus,
  RefreshCw,
  Settings2,
  ShieldCheck,
  Store,
  Truck,
  UserRound,
} from "lucide-react";
import { Badge, EmptyState, Field, Modal, PageHeader, Skeleton, Spinner, Stat } from "../components/ui";
import { api } from "../lib/api";
import { useApp } from "../lib/app-context";
import { cx, dateTime, inr, number } from "../lib/format";

const TABS = [
  { id: "overview", label: "System", icon: ShieldCheck },
  { id: "users", label: "Users", icon: UserRound },
  { id: "merchants", label: "Merchants", icon: Store },
  { id: "catalog", label: "Catalog", icon: Boxes },
  { id: "zones", label: "Zones", icon: Building2 },
  { id: "couriers", label: "Couriers", icon: Truck },
  { id: "settings", label: "Settings", icon: Settings2 },
  { id: "audit", label: "Audit", icon: ClipboardList },
];

const EMPTY_PRODUCT = {
  name: "",
  category: "Meals & Food",
  price: 100,
  prep_time: 5,
  weight_g: 300,
  emoji: "📦",
  description: "",
  is_active: true,
  stock: 999,
};

const EMPTY_ZONE = {
  name: "",
  city_type: "Urban",
  lat: 12.97,
  lon: 77.6,
  hub: "Zippy Hub",
  hub_lat: 12.96,
  hub_lon: 77.6,
  sla_minutes: 40,
  delivery_fee: 29,
  is_active: true,
};

export default function Admin() {
  const { notify } = useApp();
  const [tab, setTab] = useState("overview");
  const [loading, setLoading] = useState(true);
  const [system, setSystem] = useState(null);
  const [users, setUsers] = useState([]);
  const [products, setProducts] = useState([]);
  const [zones, setZones] = useState([]);
  const [couriers, setCouriers] = useState([]);
  const [settings, setSettings] = useState([]);
  const [audit, setAudit] = useState([]);
  const [merchants, setMerchants] = useState([]);
  const [merchantStatus, setMerchantStatus] = useState("ALL");
  const [busy, setBusy] = useState("");
  const [userForm, setUserForm] = useState({ name: "", email: "", role: "DISPATCHER", password: "" });
  const [productDraft, setProductDraft] = useState(null);
  const [zoneDraft, setZoneDraft] = useState(null);

  const loadAll = useCallback(async () => {
    try {
      const [systemData, userData, productData, zoneData, courierData, settingData, auditData, merchantData] = await Promise.all([
        api.systemInfo(),
        api.adminUsers({ limit: 100 }),
        api.adminProducts(),
        api.adminZones(),
        api.adminCouriers(),
        api.adminSettings(),
        api.auditLog({ limit: 80 }),
        api.adminMerchants({ limit: 100 }),
      ]);
      setSystem(systemData);
      setUsers(userData.users);
      setProducts(productData.products);
      setZones(zoneData.zones);
      setCouriers(courierData.couriers);
      setSettings(settingData.settings);
      setAudit(auditData.events);
      setMerchants(merchantData.stores || []);
    } catch (error) {
      notify(error.message, "error");
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const stats = useMemo(() => system?.counts || {}, [system]);

  const createUser = async (event) => {
    event.preventDefault();
    setBusy("user");
    try {
      await api.createUser(userForm);
      notify(`User ${userForm.email} created.`);
      setUserForm({ name: "", email: "", role: "DISPATCHER", password: "" });
      await loadAll();
    } catch (error) {
      notify(error.message, "error");
    } finally {
      setBusy("");
    }
  };

  const saveProduct = async (event) => {
    event.preventDefault();
    setBusy("product");
    try {
      if (productDraft.id) {
        await api.updateProduct(productDraft.id, productDraft);
      } else {
        await api.createProduct(productDraft);
      }
      notify("Catalog saved.");
      setProductDraft(null);
      await loadAll();
    } catch (error) {
      notify(error.message, "error");
    } finally {
      setBusy("");
    }
  };

  const saveZone = async (event) => {
    event.preventDefault();
    setBusy("zone");
    try {
      if (zoneDraft.id) {
        await api.updateZone(zoneDraft.id, zoneDraft);
      } else {
        await api.createZone(zoneDraft);
      }
      notify("Zone saved.");
      setZoneDraft(null);
      await loadAll();
    } catch (error) {
      notify(error.message, "error");
    } finally {
      setBusy("");
    }
  };

  const saveSetting = async (key, value) => {
    setBusy(key);
    try {
      await api.updateSetting(key, value);
      setSettings((current) => current.map((row) => (row.key === key ? { ...row, value } : row)));
      notify("Setting saved.");
    } catch (error) {
      notify(error.message, "error");
    } finally {
      setBusy("");
    }
  };

  if (loading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-72 w-full" />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Administration"
        title="Platform control"
        description="Accounts, roles, catalog, zones, fleet, operational settings and the audit trail."
        actions={
          <button type="button" onClick={loadAll} className="btn btn-secondary">
            <RefreshCw size={14} /> Reload
          </button>
        }
      />

      <div className="flex gap-1 overflow-x-auto rounded-xl border border-line bg-surface p-1">
        {TABS.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={cx(
                "flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-2 text-[11.5px] font-semibold transition",
                tab === item.id ? "bg-brand-bg text-brand-ink" : "text-muted hover:text-ink",
              )}
            >
              <Icon size={13} /> {item.label}
            </button>
          );
        })}
      </div>

      {tab === "overview" ? (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="Users" value={stats.users ?? 0} icon={UserRound} sub="All roles" />
            <Stat label="Orders" value={stats.orders ?? 0} icon={ClipboardList} sub="Persisted records" />
            <Stat label="Products" value={stats.products ?? 0} icon={Boxes} sub="Catalog entries" />
            <Stat label="Couriers" value={stats.couriers ?? 0} icon={Truck} sub="Fleet profiles" />
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <section className="surface-card p-4">
              <h2 className="font-display text-[15px] font-semibold text-ink">Integrations</h2>
              <ul className="mt-3 space-y-2 text-[12px]">
                {[
                  ["Online payments (Razorpay)", system?.integrations?.online_payments?.configured, system?.integrations?.online_payments?.provider],
                  ["Payment webhook", system?.integrations?.webhook_configured, "signature verification"],
                  ["Email delivery", system?.integrations?.email?.configured, system?.integrations?.email?.provider],
                  ["SMS delivery", system?.integrations?.sms?.configured, system?.integrations?.sms?.provider],
                  ["Map provider", system?.integrations?.maps?.configured, "optional"],
                ].map(([label, enabled, detail]) => (
                  <li key={label} className="flex items-center justify-between gap-2 border-b border-line pb-2 last:border-0">
                    <span className="text-muted">{label}</span>
                    <span className={cx("chip", enabled ? "chip-success" : "chip-warn")}>
                      {enabled ? "configured" : "not configured"}
                      {detail ? <span className="ml-1 opacity-70">· {detail}</span> : null}
                    </span>
                  </li>
                ))}
              </ul>
              <p className="mt-3 text-[10px] leading-snug text-muted">
                Credentials are read from the server environment. Unconfigured integrations stay disabled rather than
                pretending to send payments or messages.
              </p>
            </section>
            <section className="surface-card p-4">
              <h2 className="font-display text-[15px] font-semibold text-ink">Security posture</h2>
              <ul className="mt-3 space-y-2 text-[12px]">
                {[
                  ["Application secret", system?.security?.secret_configured],
                  ["Secure cookies", system?.security?.cookie_secure],
                  ["Environment", system?.environment === "production"],
                  ["Demo seeding disabled", !system?.security?.demo_data_enabled],
                ].map(([label, ok]) => (
                  <li key={label} className="flex items-center justify-between gap-2 border-b border-line pb-2 last:border-0">
                    <span className="text-muted">{label}</span>
                    <Badge tone={ok ? "success" : "warn"}>{ok ? "ok" : "attention"}</Badge>
                  </li>
                ))}
              </ul>
              <pre className="mt-3 overflow-x-auto rounded-lg border border-line bg-elevated px-3 py-2 font-mono text-[10px] leading-relaxed text-muted">
{`ZIPPY_ENV=production
ZIPPY_SECRET_KEY=<64-char secret>
ZIPPY_COOKIE_SECURE=true
ZIPPY_CORS_ORIGINS=https://your-domain`}
              </pre>
            </section>
          </div>
        </div>
      ) : null}

      {tab === "merchants" ? (
        <section className="surface-card overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
            <div>
              <h2 className="font-display text-[15px] font-semibold text-ink">Merchant verification</h2>
              <p className="text-[11px] text-muted">Approve shops before they appear in the storefront.</p>
            </div>
            <select className="field !w-auto !py-1 text-[11.5px]" value={merchantStatus} onChange={(event) => setMerchantStatus(event.target.value)}>
              {["ALL", "PENDING", "UNDER_REVIEW", "APPROVED", "REJECTED", "SUSPENDED"].map((value) => (
                <option key={value} value={value}>
                  {value.replace("_", " ")}
                </option>
              ))}
            </select>
          </div>
          <ul className="divide-y divide-line">
            {merchants
              .filter((row) => merchantStatus === "ALL" || row.status === merchantStatus)
              .map((row) => (
                <li key={row.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-2 text-[12.5px] font-semibold text-ink">
                      {row.name}
                      <span
                        className={cx(
                          "chip",
                          row.status === "APPROVED"
                            ? "chip-success"
                            : row.status === "REJECTED" || row.status === "SUSPENDED"
                              ? "chip-danger"
                              : "chip-warn",
                        )}
                      >
                        {row.status.replace("_", " ")}
                      </span>
                    </p>
                    <p className="text-[11px] text-muted">
                      {row.category} · {row.city} · {row.products} products · joined {dateTime(row.created_at)}
                    </p>
                    <p className="text-[10.5px] text-muted">
                      {row.owner.name} · {row.owner.email} {row.owner.phone ? `· ${row.owner.phone}` : ""}
                    </p>
                    {row.rejection_reason ? <p className="text-[10.5px] text-danger">Reason: {row.rejection_reason}</p> : null}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {row.status !== "APPROVED" ? (
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={async () => {
                          try {
                            await api.adminMerchantDecision(row.id, { status: "APPROVED", reason: "" });
                            notify(`${row.name} approved and live.`);
                            await loadAll();
                          } catch (error) {
                            notify(error.message, "error");
                          }
                        }}
                      >
                        Approve
                      </button>
                    ) : null}
                    {row.status !== "SUSPENDED" && row.status === "APPROVED" ? (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={async () => {
                          try {
                            await api.adminMerchantDecision(row.id, { status: "SUSPENDED", reason: "Paused by Zippy operations" });
                            notify(`${row.name} suspended.`);
                            await loadAll();
                          } catch (error) {
                            notify(error.message, "error");
                          }
                        }}
                      >
                        Suspend
                      </button>
                    ) : null}
                    {row.status !== "REJECTED" ? (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm text-danger"
                        onClick={async () => {
                          const reason = window.prompt(`Why is ${row.name} being rejected?`, "Complete your store details and resubmit.");
                          if (reason === null) return;
                          try {
                            await api.adminMerchantDecision(row.id, { status: "REJECTED", reason });
                            notify(`${row.name} rejected.`);
                            await loadAll();
                          } catch (error) {
                            notify(error.message, "error");
                          }
                        }}
                      >
                        Reject
                      </button>
                    ) : null}
                  </div>
                </li>
              ))}
            {merchants.filter((row) => merchantStatus === "ALL" || row.status === merchantStatus).length === 0 ? (
              <li className="px-4 py-10 text-center text-[12px] text-muted">No merchants in this status.</li>
            ) : null}
          </ul>
        </section>
      ) : null}

      {tab === "users" ? (
        <div className="grid gap-4 lg:grid-cols-[1.4fr_0.6fr]">
          <section className="surface-card overflow-hidden">
            <div className="border-b border-line px-4 py-3">
              <h2 className="font-display text-[15px] font-semibold text-ink">Accounts</h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[620px] text-left text-[11.5px]">
                <thead className="bg-elevated text-[10px] uppercase tracking-[0.08em] text-muted">
                  <tr>
                    <th className="px-4 py-2 font-semibold">User</th>
                    <th className="px-2 py-2 font-semibold">Role</th>
                    <th className="px-2 py-2 font-semibold">Status</th>
                    <th className="px-4 py-2 text-right font-semibold">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {users.map((row) => (
                    <tr key={row.id}>
                      <td className="px-4 py-2.5">
                        <p className="font-semibold text-ink">{row.name}</p>
                        <p className="text-[10px] text-muted">{row.email}</p>
                      </td>
                      <td className="px-2 py-2.5">
                        <select
                          className="field !py-1 text-[11px]"
                          value={row.role}
                          onChange={async (event) => {
                            try {
                              await api.updateUser(row.id, { role: event.target.value });
                              notify("Role updated.");
                              loadAll();
                            } catch (error) {
                              notify(error.message, "error");
                            }
                          }}
                        >
                          {["SUPER_ADMIN", "OPS_MANAGER", "DISPATCHER", "COURIER", "CUSTOMER"].map((role) => (
                            <option key={role} value={role}>
                              {role.replace("_", " ")}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="px-2 py-2.5">
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await api.updateUser(row.id, { is_active: !row.is_active });
                              notify(row.is_active ? "Account disabled." : "Account enabled.");
                              loadAll();
                            } catch (error) {
                              notify(error.message, "error");
                            }
                          }}
                          className={cx("chip", row.is_active ? "chip-success" : "chip-danger")}
                        >
                          {row.is_active ? "active" : "disabled"}
                        </button>
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={async () => {
                            try {
                              const response = await api.resetUserPassword(row.id, "");
                              notify(`Temporary password: ${response.temporary_password}`, "info");
                            } catch (error) {
                              notify(error.message, "error");
                            }
                          }}
                        >
                          <KeyRound size={12} /> Reset
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <form onSubmit={createUser} className="surface-card space-y-3 p-4">
            <h2 className="font-display text-[15px] font-semibold text-ink">Invite a user</h2>
            <Field label="Name">
              <input
                required
                className="field"
                value={userForm.name}
                onChange={(event) => setUserForm({ ...userForm, name: event.target.value })}
              />
            </Field>
            <Field label="Email">
              <input
                required
                type="email"
                className="field"
                value={userForm.email}
                onChange={(event) => setUserForm({ ...userForm, email: event.target.value })}
              />
            </Field>
            <Field label="Role">
              <select
                className="field"
                value={userForm.role}
                onChange={(event) => setUserForm({ ...userForm, role: event.target.value })}
              >
                {["DISPATCHER", "OPS_MANAGER", "COURIER", "CUSTOMER", "SUPER_ADMIN"].map((role) => (
                  <option key={role} value={role}>
                    {role.replace("_", " ")}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Temporary password" hint="At least 10 characters; user must change it.">
              <input
                required
                minLength={10}
                className="field"
                value={userForm.password}
                onChange={(event) => setUserForm({ ...userForm, password: event.target.value })}
              />
            </Field>
            <button type="submit" className="btn btn-primary w-full" disabled={busy === "user"}>
              {busy === "user" ? <Spinner size={14} /> : <Plus size={14} />} Create user
            </button>
          </form>
        </div>
      ) : null}

      {tab === "catalog" ? (
        <section className="surface-card overflow-hidden">
          <div className="flex items-center justify-between border-b border-line px-4 py-3">
            <h2 className="font-display text-[15px] font-semibold text-ink">Catalog</h2>
            <button type="button" onClick={() => setProductDraft({ ...EMPTY_PRODUCT })} className="btn btn-primary btn-sm">
              <Plus size={13} /> New product
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-[11.5px]">
              <thead className="bg-elevated text-[10px] uppercase tracking-[0.08em] text-muted">
                <tr>
                  <th className="px-4 py-2 font-semibold">Product</th>
                  <th className="px-2 py-2 font-semibold">Category</th>
                  <th className="px-2 py-2 font-semibold">Price</th>
                  <th className="px-2 py-2 font-semibold">Stock</th>
                  <th className="px-2 py-2 font-semibold">Status</th>
                  <th className="px-4 py-2 text-right font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {products.map((row) => (
                  <tr key={row.id}>
                    <td className="px-4 py-2.5">
                      <p className="font-semibold text-ink">
                        {row.emoji} {row.name}
                      </p>
                      <p className="text-[10px] text-muted">{row.id}</p>
                    </td>
                    <td className="px-2 py-2.5 text-muted">{row.category}</td>
                    <td className="tabular px-2 py-2.5 text-muted">{inr(row.price)}</td>
                    <td className="tabular px-2 py-2.5 text-muted">{row.stock}</td>
                    <td className="px-2 py-2.5">
                      <span className={cx("chip", row.is_active ? "chip-success" : "chip-danger")}>
                        {row.is_active ? "active" : "retired"}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setProductDraft({ ...row })}>
                        Edit
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {tab === "zones" ? (
        <section className="surface-card overflow-hidden">
          <div className="flex items-center justify-between border-b border-line px-4 py-3">
            <h2 className="font-display text-[15px] font-semibold text-ink">Delivery zones</h2>
            <button type="button" onClick={() => setZoneDraft({ ...EMPTY_ZONE })} className="btn btn-primary btn-sm">
              <Plus size={13} /> New zone
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-left text-[11.5px]">
              <thead className="bg-elevated text-[10px] uppercase tracking-[0.08em] text-muted">
                <tr>
                  <th className="px-4 py-2 font-semibold">Zone</th>
                  <th className="px-2 py-2 font-semibold">Type</th>
                  <th className="px-2 py-2 font-semibold">SLA</th>
                  <th className="px-2 py-2 font-semibold">Fee</th>
                  <th className="px-2 py-2 font-semibold">Hub</th>
                  <th className="px-4 py-2 text-right font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {zones.map((row) => (
                  <tr key={row.id}>
                    <td className="px-4 py-2.5 font-semibold text-ink">{row.name}</td>
                    <td className="px-2 py-2.5 text-muted">{row.city_type}</td>
                    <td className="tabular px-2 py-2.5 text-muted">{row.sla_minutes}m</td>
                    <td className="tabular px-2 py-2.5 text-muted">{inr(row.delivery_fee)}</td>
                    <td className="px-2 py-2.5 text-muted">{row.hub}</td>
                    <td className="px-4 py-2.5 text-right">
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setZoneDraft({ ...row })}>
                        Edit
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {tab === "couriers" ? (
        <section className="surface-card overflow-hidden">
          <div className="border-b border-line px-4 py-3">
            <h2 className="font-display text-[15px] font-semibold text-ink">Courier fleet</h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-left text-[11.5px]">
              <thead className="bg-elevated text-[10px] uppercase tracking-[0.08em] text-muted">
                <tr>
                  <th className="px-4 py-2 font-semibold">Courier</th>
                  <th className="px-2 py-2 font-semibold">Vehicle</th>
                  <th className="px-2 py-2 font-semibold">Rating</th>
                  <th className="px-2 py-2 font-semibold">Linked account</th>
                  <th className="px-4 py-2 text-right font-semibold">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {couriers.map((row) => (
                  <tr key={row.id}>
                    <td className="px-4 py-2.5">
                      <p className="font-semibold text-ink">{row.name}</p>
                      <p className="text-[10px] text-muted">{row.id}</p>
                    </td>
                    <td className="px-2 py-2.5 text-muted">{row.vehicle_type}</td>
                    <td className="tabular px-2 py-2.5 text-muted">{number(row.rating, 1)}</td>
                    <td className="px-2 py-2.5 text-muted">{row.user_id ? `user #${row.user_id}` : "not linked"}</td>
                    <td className="px-4 py-2.5 text-right">
                      <select
                        className="field !w-auto !py-1 text-[11px]"
                        value={row.status}
                        onChange={async (event) => {
                          try {
                            await api.updateCourier(row.id, {
                              name: row.name,
                              phone: row.phone || "",
                              vehicle_type: row.vehicle_type,
                              vehicle_condition: row.vehicle_condition,
                              status: event.target.value,
                              is_active: row.is_active,
                            });
                            notify("Courier status updated.");
                            loadAll();
                          } catch (error) {
                            notify(error.message, "error");
                          }
                        }}
                      >
                        <option value="available">available</option>
                        <option value="on_delivery">on delivery</option>
                        <option value="off_duty">off duty</option>
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {tab === "settings" ? (
        <section className="surface-card divide-y divide-line">
          {settings.map((row) => (
            <div key={row.key} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
              <div className="min-w-0">
                <p className="font-mono text-[11.5px] font-semibold text-ink">{row.key}</p>
                <p className="text-[10.5px] text-muted">{row.description}</p>
              </div>
              <SettingEditor row={row} busy={busy === row.key} onSave={saveSetting} />
            </div>
          ))}
        </section>
      ) : null}

      {tab === "audit" ? (
        <section className="surface-card overflow-hidden">
          <div className="border-b border-line px-4 py-3">
            <h2 className="font-display text-[15px] font-semibold text-ink">Audit trail</h2>
          </div>
          {audit.length === 0 ? (
            <EmptyState icon={ClipboardList} title="No audit events yet" description="Privileged actions appear here." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-[11px]">
                <thead className="bg-elevated text-[10px] uppercase tracking-[0.08em] text-muted">
                  <tr>
                    <th className="px-4 py-2 font-semibold">Action</th>
                    <th className="px-2 py-2 font-semibold">Actor</th>
                    <th className="px-2 py-2 font-semibold">Entity</th>
                    <th className="px-2 py-2 font-semibold">IP</th>
                    <th className="px-4 py-2 text-right font-semibold">When</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {audit.map((row) => (
                    <tr key={row.id}>
                      <td className="px-4 py-2 font-mono">{row.action}</td>
                      <td className="px-2 py-2 text-muted">
                        {row.actor_id ? `#${row.actor_id}` : "system"} · {row.actor_role}
                      </td>
                      <td className="px-2 py-2 text-muted">
                        {row.entity_type} {row.entity_id}
                      </td>
                      <td className="px-2 py-2 font-mono text-[10px] text-muted">{row.ip_address || "—"}</td>
                      <td className="px-4 py-2 text-right text-[10px] text-muted">{dateTime(row.created_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : null}

      <Modal
        open={Boolean(productDraft)}
        onClose={() => setProductDraft(null)}
        title={productDraft?.id ? "Edit product" : "New product"}
        subtitle="Prices are authoritative on the server; the catalog is read by checkout."
      >
        {productDraft ? (
          <form onSubmit={saveProduct} className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Name">
                <input
                  className="field"
                  required
                  value={productDraft.name}
                  onChange={(event) => setProductDraft({ ...productDraft, name: event.target.value })}
                />
              </Field>
              <Field label="Category">
                <select
                  className="field"
                  value={productDraft.category}
                  onChange={(event) => setProductDraft({ ...productDraft, category: event.target.value })}
                >
                  {["Meals & Food", "Daily Groceries", "Express Parcels"].map((category) => (
                    <option key={category} value={category}>
                      {category}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Price (₹)">
                <input
                  type="number"
                  min="1"
                  step="0.01"
                  className="field"
                  value={productDraft.price}
                  onChange={(event) => setProductDraft({ ...productDraft, price: Number(event.target.value) })}
                />
              </Field>
              <Field label="Stock">
                <input
                  type="number"
                  min="0"
                  className="field"
                  value={productDraft.stock}
                  onChange={(event) => setProductDraft({ ...productDraft, stock: Number(event.target.value) })}
                />
              </Field>
              <Field label="Prep minutes">
                <input
                  type="number"
                  min="0"
                  className="field"
                  value={productDraft.prep_time}
                  onChange={(event) => setProductDraft({ ...productDraft, prep_time: Number(event.target.value) })}
                />
              </Field>
              <Field label="Weight (g)">
                <input
                  type="number"
                  min="0"
                  className="field"
                  value={productDraft.weight_g}
                  onChange={(event) => setProductDraft({ ...productDraft, weight_g: Number(event.target.value) })}
                />
              </Field>
            </div>
            <Field label="Description">
              <textarea
                rows={2}
                className="field"
                value={productDraft.description}
                onChange={(event) => setProductDraft({ ...productDraft, description: event.target.value })}
              />
            </Field>
            <label className="flex items-center gap-2 text-[12px] text-muted">
              <input
                type="checkbox"
                checked={productDraft.is_active}
                onChange={(event) => setProductDraft({ ...productDraft, is_active: event.target.checked })}
              />
              Available in the storefront
            </label>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setProductDraft(null)} className="btn btn-secondary">
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" disabled={busy === "product"}>
                {busy === "product" ? <Spinner size={14} /> : <BadgeCheck size={14} />} Save product
              </button>
            </div>
          </form>
        ) : null}
      </Modal>

      <Modal
        open={Boolean(zoneDraft)}
        onClose={() => setZoneDraft(null)}
        title={zoneDraft?.id ? "Edit zone" : "New zone"}
        subtitle="SLA and coordinates drive ETA features and delivery fees."
      >
        {zoneDraft ? (
          <form onSubmit={saveZone} className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Name">
                <input
                  className="field"
                  required
                  value={zoneDraft.name}
                  onChange={(event) => setZoneDraft({ ...zoneDraft, name: event.target.value })}
                />
              </Field>
              <Field label="City type">
                <select
                  className="field"
                  value={zoneDraft.city_type}
                  onChange={(event) => setZoneDraft({ ...zoneDraft, city_type: event.target.value })}
                >
                  {["Urban", "Suburban", "Rural"].map((type) => (
                    <option key={type} value={type}>
                      {type}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Drop latitude">
                <input
                  type="number"
                  step="0.0001"
                  className="field"
                  value={zoneDraft.lat}
                  onChange={(event) => setZoneDraft({ ...zoneDraft, lat: Number(event.target.value) })}
                />
              </Field>
              <Field label="Drop longitude">
                <input
                  type="number"
                  step="0.0001"
                  className="field"
                  value={zoneDraft.lon}
                  onChange={(event) => setZoneDraft({ ...zoneDraft, lon: Number(event.target.value) })}
                />
              </Field>
              <Field label="Hub label">
                <input
                  className="field"
                  value={zoneDraft.hub}
                  onChange={(event) => setZoneDraft({ ...zoneDraft, hub: event.target.value })}
                />
              </Field>
              <Field label="Hub latitude">
                <input
                  type="number"
                  step="0.0001"
                  className="field"
                  value={zoneDraft.hub_lat}
                  onChange={(event) => setZoneDraft({ ...zoneDraft, hub_lat: Number(event.target.value) })}
                />
              </Field>
              <Field label="Hub longitude">
                <input
                  type="number"
                  step="0.0001"
                  className="field"
                  value={zoneDraft.hub_lon}
                  onChange={(event) => setZoneDraft({ ...zoneDraft, hub_lon: Number(event.target.value) })}
                />
              </Field>
              <Field label="SLA minutes">
                <input
                  type="number"
                  min="5"
                  className="field"
                  value={zoneDraft.sla_minutes}
                  onChange={(event) => setZoneDraft({ ...zoneDraft, sla_minutes: Number(event.target.value) })}
                />
              </Field>
              <Field label="Delivery fee (₹)">
                <input
                  type="number"
                  min="0"
                  className="field"
                  value={zoneDraft.delivery_fee}
                  onChange={(event) => setZoneDraft({ ...zoneDraft, delivery_fee: Number(event.target.value) })}
                />
              </Field>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setZoneDraft(null)} className="btn btn-secondary">
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" disabled={busy === "zone"}>
                {busy === "zone" ? <Spinner size={14} /> : <BadgeCheck size={14} />} Save zone
              </button>
            </div>
          </form>
        ) : null}
      </Modal>
    </div>
  );
}

function SettingEditor({ row, busy, onSave }) {
  const isBool = typeof row.value === "boolean";
  const [value, setValue] = useState(row.value);
  return (
    <div className="flex items-center gap-2">
      {isBool ? (
        <select className="field !w-32 !py-1.5 text-[11.5px]" value={String(value)} onChange={(event) => setValue(event.target.value === "true")}>
          <option value="true">enabled</option>
          <option value="false">disabled</option>
        </select>
      ) : (
        <input
          type="number"
          step="0.01"
          className="field !w-32 !py-1.5 text-[11.5px]"
          value={value}
          onChange={(event) => setValue(Number(event.target.value))}
        />
      )}
      <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => onSave(row.key, value)}>
        {busy ? <Spinner size={12} /> : null} Save
      </button>
    </div>
  );
}
