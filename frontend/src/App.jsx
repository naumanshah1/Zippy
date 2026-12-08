import { lazy, Suspense } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import Layout from "./components/Layout";
import MerchantLayout from "./components/MerchantLayout";
import StoreLayout from "./components/StoreLayout";
import { Spinner } from "./components/ui";
import { useApp } from "./lib/app-context";
import { ShopProvider } from "./lib/shop";

const Home = lazy(() => import("./views/Home"));
const Search = lazy(() => import("./views/Search"));
const ProductDetail = lazy(() => import("./views/ProductDetail"));
const Stores = lazy(() => import("./views/Stores"));
const StoreDetail = lazy(() => import("./views/StoreDetail"));
const Cart = lazy(() => import("./views/Cart"));
const Wishlist = lazy(() => import("./views/Wishlist"));
const Account = lazy(() => import("./views/Account"));
const AuthPage = lazy(() => import("./views/AuthPage"));
const Legal = lazy(() => import("./views/Legal"));
const Track = lazy(() => import("./views/Track"));
const TrackOrder = lazy(() => import("./views/TrackOrder"));
const Courier = lazy(() => import("./views/Courier"));
const OpsOverview = lazy(() => import("./views/OpsOverview"));
const Dispatch = lazy(() => import("./views/Dispatch"));
const Analytics = lazy(() => import("./views/Analytics"));
const Admin = lazy(() => import("./views/Admin"));

const MerchantLogin = lazy(() => import("./views/merchant/MerchantLogin"));
const MerchantRegister = lazy(() => import("./views/merchant/MerchantRegister"));
const MerchantDashboard = lazy(() => import("./views/merchant/MerchantDashboard"));
const MerchantOrders = lazy(() => import("./views/merchant/MerchantOrders"));
const MerchantProducts = lazy(() => import("./views/merchant/MerchantProducts"));
const MerchantOffers = lazy(() => import("./views/merchant/MerchantOffers"));
const MerchantEarnings = lazy(() => import("./views/merchant/MerchantEarnings"));
const MerchantAnalytics = lazy(() => import("./views/merchant/MerchantAnalytics"));
const MerchantReviews = lazy(() => import("./views/merchant/MerchantReviews"));
const MerchantStore = lazy(() => import("./views/merchant/MerchantStore"));

function Loading({ label = "Loading…" }) {
  return (
    <div className="flex min-h-[50vh] items-center justify-center gap-2 text-sm text-muted">
      <Spinner size={16} /> {label}
    </div>
  );
}

const RANK = {
  CUSTOMER: 10,
  MERCHANT: 15,
  COURIER: 20,
  DISPATCHER: 30,
  OPS_MANAGER: 40,
  SUPER_ADMIN: 50,
};

function Guard({ children, minimum, roles }) {
  const { user, authReady } = useApp();
  const location = useLocation();
  if (!authReady) return <Loading label="Checking your session…" />;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />;

  const allowedByRole = roles ? roles.includes(user.role) : false;
  const allowedByRank = minimum ? (RANK[user.role] || 0) >= (RANK[minimum] || 99) : false;
  if (allowedByRole || allowedByRank) return children;

  return (
    <div className="mx-auto mt-10 max-w-lg rounded-2xl border border-line bg-surface p-8 text-center">
      <p className="font-display text-lg font-bold text-ink">Not available for your account</p>
      <p className="mt-2 text-sm text-muted">
        You are signed in as {user.role.replace("_", " ").toLowerCase()}. Ask Zippy support if you need access to this
        workspace.
      </p>
    </div>
  );
}

function NotFound() {
  return (
    <div className="mx-auto mt-10 max-w-lg rounded-2xl border border-line bg-surface p-10 text-center">
      <p className="font-display text-5xl font-extrabold text-brand">404</p>
      <h1 className="mt-3 font-display text-xl font-bold text-ink">We couldn’t find that page</h1>
      <p className="mt-1 text-sm text-muted">The link may be old, or the store may have closed.</p>
      <a href="/" className="btn btn-primary mt-5">
        Back to shopping
      </a>
    </div>
  );
}

function Shell() {
  const { config } = useApp();
  return (
    <ShopProvider zones={config?.zones || []}>
      <Suspense fallback={<Loading />}>
        <Routes>
          <Route path="/login" element={<AuthPage mode="login" />} />
          <Route path="/register" element={<AuthPage mode="register" />} />
          <Route path="/forgot-password" element={<AuthPage mode="forgot" />} />
          <Route path="/reset-password" element={<AuthPage mode="reset" />} />
          <Route path="/privacy" element={<Legal doc="privacy" />} />
          <Route path="/terms" element={<Legal doc="terms" />} />
          <Route path="/merchant/login" element={<MerchantLogin />} />
          <Route path="/merchant/register" element={<MerchantRegister />} />

          <Route element={<StoreLayout />}>
            <Route index element={<Home />} />
            <Route path="/search" element={<Search />} />
            <Route path="/product/:id" element={<ProductDetail />} />
            <Route path="/stores" element={<Stores />} />
            <Route path="/store/:id" element={<StoreDetail />} />
            <Route path="/cart" element={<Cart />} />
            <Route path="/wishlist" element={<Wishlist />} />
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
            <Route path="*" element={<NotFound />} />
          </Route>

          <Route
            path="/merchant"
            element={
              <Guard roles={["MERCHANT"]}>
                <MerchantLayout />
              </Guard>
            }
          >
            <Route index element={<Navigate to="/merchant/dashboard" replace />} />
            <Route path="dashboard" element={<MerchantDashboard />} />
            <Route path="orders" element={<MerchantOrders />} />
            <Route path="products" element={<MerchantProducts />} />
            <Route path="offers" element={<MerchantOffers />} />
            <Route path="earnings" element={<MerchantEarnings />} />
            <Route path="analytics" element={<MerchantAnalytics />} />
            <Route path="reviews" element={<MerchantReviews />} />
            <Route path="store" element={<MerchantStore />} />
          </Route>

          <Route element={<Layout />}>
            <Route path="/store" element={<Navigate to="/" replace />} />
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
          </Route>
        </Routes>
      </Suspense>
    </ShopProvider>
  );
}

export default function App() {
  return <Shell />;
}
