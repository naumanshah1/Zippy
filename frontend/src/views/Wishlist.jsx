import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Heart } from "lucide-react";
import { api } from "../lib/api";
import { useApp } from "../lib/app-context";
import { ProductCard, QuickView } from "../components/shop";
import { EmptyState, Skeleton } from "../components/ui";

export default function Wishlist() {
  const { user, notify } = useApp();
  const [items, setItems] = useState(null);
  const [quick, setQuick] = useState(null);

  useEffect(() => {
    if (!user) {
      setItems([]);
      return;
    }
    api
      .wishlist()
      .then((data) => setItems(data.items || []))
      .catch((error) => {
        notify(error.message, "error");
        setItems([]);
      });
  }, [user, notify]);

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-[22px] font-extrabold tracking-tight text-ink sm:text-[26px]">Your wishlist</h1>
          <p className="mt-0.5 text-[12px] text-muted">Products you saved from shops near you.</p>
        </div>
        {items?.length ? <span className="chip chip-brand">{items.length} saved</span> : null}
      </div>

      {!user ? (
        <EmptyState
          icon={Heart}
          title="Sign in to see your wishlist"
          description="Saved products follow your account across devices."
          action={
            <Link to="/login" className="btn btn-primary btn-sm">
              Sign in
            </Link>
          }
        />
      ) : items === null ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
          {Array.from({ length: 8 }).map((_, index) => (
            <Skeleton key={index} className="h-64" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <EmptyState
          icon={Heart}
          title="Nothing saved yet"
          description="Tap the heart on any product to keep it here for later."
          action={
            <Link to="/search" className="btn btn-primary btn-sm">
              Browse products
            </Link>
          }
        />
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
          {items.map((product) => (
            <ProductCard key={product.id} product={product} onQuickView={setQuick} />
          ))}
        </div>
      )}

      <QuickView product={quick} onClose={() => setQuick(null)} />
    </div>
  );
}
