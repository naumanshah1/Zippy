import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";

const ShopContext = createContext(null);

const CART_KEY = "zippy-cart-v2";
const ZONE_KEY = "zippy-zone";
const SEARCH_KEY = "zippy-searches";

function read(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

const money = (value) => Math.round(Number(value || 0) * 100) / 100;

export function ShopProvider({ children, zones = [] }) {
  const [items, setItems] = useState(() => read(CART_KEY, []));
  const [zoneId, setZoneIdState] = useState(() => localStorage.getItem(ZONE_KEY) || "");
  const [recent, setRecent] = useState(() => read(SEARCH_KEY, []));
  const [flash, setFlash] = useState(null);
  const flashTimer = useRef(null);

  useEffect(() => {
    localStorage.setItem(CART_KEY, JSON.stringify(items));
  }, [items]);

  useEffect(() => {
    if (zoneId) localStorage.setItem(ZONE_KEY, zoneId);
  }, [zoneId]);

  useEffect(() => {
    if (!zoneId && zones.length > 0) {
      setZoneIdState(localStorage.getItem(ZONE_KEY) || zones[0].id);
    }
  }, [zones, zoneId]);

  const toast = useCallback((message, tone = "success") => {
    setFlash({ message, tone, id: Date.now() });
    window.clearTimeout(flashTimer.current);
    flashTimer.current = window.setTimeout(() => setFlash(null), 3200);
  }, []);

  const setZoneId = useCallback(
    (next) => {
      setZoneIdState(next);
      // A different neighbourhood means a different basket of stores.
      setItems((current) => (current.length ? [] : current));
    },
    [],
  );

  const rememberSearch = useCallback((term) => {
    const clean = term.trim();
    if (clean.length < 2) return;
    setRecent((current) => {
      const next = [clean, ...current.filter((row) => row.toLowerCase() !== clean.toLowerCase())].slice(0, 6);
      localStorage.setItem(SEARCH_KEY, JSON.stringify(next));
      return next;
    });
  }, []);

  const add = useCallback(
    (product, quantity = 1) => {
      setItems((current) => {
        if (current.length && current[0].store_id !== product.store_id) {
          return [
            {
              id: product.id,
              name: product.name,
              price: money(product.price),
              mrp: money(product.mrp || product.price),
              unit: product.unit || "",
              image_url: product.image_url || "",
              store_id: product.store_id,
              store_name: product.store_name || "",
              stock: Number(product.stock ?? 99),
              quantity,
            },
          ];
        }
        const existing = current.find((row) => row.id === product.id);
        const stock = Number(product.stock ?? existing?.stock ?? 99);
        if (existing) {
          return current.map((row) =>
            row.id === product.id ? { ...row, quantity: Math.min(stock, row.quantity + quantity) } : row,
          );
        }
        return [
          ...current,
          {
            id: product.id,
            name: product.name,
            price: money(product.price),
            mrp: money(product.mrp || product.price),
            unit: product.unit || "",
            image_url: product.image_url || "",
            store_id: product.store_id,
            store_name: product.store_name || "",
            stock,
            quantity,
          },
        ];
      });
      toast(`${product.name} added to cart`);
    },
    [toast],
  );

  const setQuantity = useCallback((id, quantity) => {
    setItems((current) =>
      current
        .map((row) => (row.id === id ? { ...row, quantity: Math.max(0, Math.min(row.stock || 99, quantity)) } : row))
        .filter((row) => row.quantity > 0),
    );
  }, []);

  const remove = useCallback((id) => {
    setItems((current) => current.filter((row) => row.id !== id));
  }, []);

  const clear = useCallback(() => setItems([]), []);

  const value = useMemo(() => {
    const count = items.reduce((sum, row) => sum + row.quantity, 0);
    const subtotal = money(items.reduce((sum, row) => sum + row.price * row.quantity, 0));
    const mrpTotal = money(items.reduce((sum, row) => sum + row.mrp * row.quantity, 0));
    return {
      items,
      count,
      subtotal,
      savings: money(Math.max(0, mrpTotal - subtotal)),
      storeId: items[0]?.store_id || "",
      storeName: items[0]?.store_name || "",
      quantityOf: (id) => items.find((row) => row.id === id)?.quantity || 0,
      add,
      setQuantity,
      remove,
      clear,
      zoneId,
      setZoneId,
      recent,
      rememberSearch,
      flash,
      toast,
    };
  }, [items, add, setQuantity, remove, clear, zoneId, setZoneId, recent, rememberSearch, flash, toast]);

  return <ShopContext.Provider value={value}>{children}</ShopContext.Provider>;
}

export function useShop() {
  const ctx = useContext(ShopContext);
  if (!ctx) throw new Error("useShop must be used inside ShopProvider");
  return ctx;
}
