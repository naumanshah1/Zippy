import { lazy, Suspense } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import Layout from "./components/Layout";
import { Spinner } from "./components/ui";
import { useApp } from "./lib/app-context";

const Landing = lazy(() => import("./views/Landing"));
const AuthPage = lazy(() => import("./views/AuthPage"));
const Legal = lazy(() => import("./views/Legal"));
const Storefront = lazy(() => import("./views/Storefront"));
const Track = lazy(() => import("./views/Track"));
const TrackOrder = lazy(() => import("./views/TrackOrder"));
const Account = lazy(() => import("./views/Account"));
const Courier = lazy(() => import("./views/Courier"));
const OpsOverview = lazy(() => import("./views/OpsOverview"));
const Dispatch = lazy(() => import("./views/Dispatch"));
const Analytics = lazy(() => import("./views/Analytics"));
const Admin = lazy(() => import("./views/Admin"));

function Loading({ label = "Loading workspace…" }) {
  return (
    <div className="flex min-h-[50vh] items-center justify-center gap-2 text-sm text-muted">
      <Spinner size={16} /> {label}
    </div>
  );
}

function Guard({ children, minimum, roles }) {
  const { user, authReady } = useApp();
  const location = useLocation();
  if (!authReady) return <Loading label="Checking your session…" />;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />;

  const rank = { CUSTOMER: 10, COURIER: 20, DISPATCHER: 30, OPS_MANAGER: 40, SUPER_ADMIN: 50 };
  const allowedByRole = roles ? roles.includes(user.role) : false;
  const allowedByRank = minimum ? (rank[user.role] || 0) >= (rank[minimum] || 99) : false;
  if (allowedByRole || allowedByRank) return children;

  return (
    <div className="surface-card mx-auto mt-8 max-w-lg p-8 text-center">
      <p className="font-display text-lg font-semibold text-ink">Not available for your role</p>
      <p className="mt-2 text-sm text-muted">
        You are signed in as {user.role.replace("_", " ").toLowerCase()}. Ask an administrator if you need access to
        this workspace.
      </p>
    </div>
  );
}

function NotFound() {
  return (
    <div className="surface-card mx-auto mt-10 max-w-lg p-10 text-center">
      <p className="font-display text-5xl font-bold text-brand">404</p>
      <h1 className="mt-3 font-display text-xl font-semibold text-ink">Route not found</h1>
      <p className="mt-1 text-sm text-muted">This delivery lane does not exist in the Zippy network.</p>
      <a href="/store" className="btn btn-primary mt-5">
        Back to the store
      </a>
    </div>
  );
}

export default function App() {
  return (
    <Suspense fallback={<Loading />}>
      <Routes>
        <Route path="/" element={<Landing />} />
        <Route path="/login" element={<AuthPage mode="login" />} />
        <Route path="/register" element={<AuthPage mode="register" />} />
        <Route path="/forgot-password" element={<AuthPage mode="forgot" />} />
        <Route path="/reset-password" element={<AuthPage mode="reset" />} />
        <Route path="/privacy" element={<Legal doc="privacy" />} />
        <Route path="/terms" element={<Legal doc="terms" />} />

        <Route element={<Layout />}>
          <Route path="/store" element={<Storefront />} />
          <Route path="/track" element={<Track />} />
          <Route path="/track/:orderId" element={<TrackOrder />} />
          <Route
            path="/account"
            element={
              <Guard minimum="CUSTOMER">
                <Account />
              </Guard>
            }
          />
          <Route
            path="/courier"
            element={
              <Guard roles={["COURIER"]}>
                <Courier />
              </Guard>
            }
          />
          <Route
            path="/ops"
            element={
              <Guard minimum="DISPATCHER">
                <OpsOverview />
              </Guard>
            }
          />
          <Route
            path="/dispatch"
            element={
              <Guard minimum="DISPATCHER">
                <Dispatch />
              </Guard>
            }
          />
          <Route
            path="/analytics"
            element={
              <Guard minimum="DISPATCHER">
                <Analytics />
              </Guard>
            }
          />
          <Route
            path="/admin"
            element={
              <Guard roles={["SUPER_ADMIN"]}>
                <Admin />
              </Guard>
            }
          />
          <Route path="*" element={<NotFound />} />
        </Route>
      </Routes>
    </Suspense>
  );
}
