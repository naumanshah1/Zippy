import { BrowserRouter, Link, Route, Routes } from "react-router-dom";
import Layout from "./components/Layout";
import Analytics from "./views/Analytics";
import Dispatch from "./views/Dispatch";
import Storefront from "./views/Storefront";
import Track from "./views/Track";
import TrackOrder from "./views/TrackOrder";

function NotFound() {
  return (
    <div className="surface-card mx-auto mt-10 max-w-lg p-10 text-center">
      <p className="font-display text-5xl font-bold text-brand">404</p>
      <h1 className="mt-3 font-display text-xl font-semibold text-ink">Route not found</h1>
      <p className="mt-1 text-sm text-muted">This delivery lane does not exist in the Zippy network.</p>
      <Link to="/" className="btn btn-primary mt-5">
        Back to storefront
      </Link>
    </div>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route element={<Layout />}>
          <Route index element={<Storefront />} />
          <Route path="/track" element={<Track />} />
          <Route path="/track/:orderId" element={<TrackOrder />} />
          <Route path="/dispatch" element={<Dispatch />} />
          <Route path="/analytics" element={<Analytics />} />
          <Route path="*" element={<NotFound />} />
        </Route>
      </Routes>
    </BrowserRouter>
  );
}
