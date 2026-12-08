export const inr = (value) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(Number(value || 0));

export const number = (value, digits = 0) =>
  new Intl.NumberFormat("en-IN", {
    maximumFractionDigits: digits,
    minimumFractionDigits: digits,
  }).format(Number(value || 0));

export const minutes = (value, digits = 1) =>
  `${number(value, digits)} min`;

export const dateTime = (iso) => {
  if (!iso) return "—";
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }).format(new Date(iso));
};

export const timeOnly = (iso) => {
  if (!iso) return "—";
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }).format(new Date(iso));
};

export const timeAgo = (iso) => {
  if (!iso) return "—";
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.max(0, Math.round(diff / 60000));
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} hr ago`;
  const days = Math.round(hours / 24);
  return `${days} d ago`;
};

export const STATUS = {
  PRE_DELIVERY: {
    label: "Order placed",
    short: "Confirming",
    tone: "accent",
    helper: "Waiting for the store to accept",
    step: 0,
  },
  CONFIRMED: {
    label: "Store confirmed",
    short: "Confirmed",
    tone: "brand",
    helper: "The store is packing your order",
    step: 1,
  },
  PREPARING: {
    label: "Preparing",
    short: "Preparing",
    tone: "brand",
    helper: "Being packed right now",
    step: 2,
  },
  PACKED: {
    label: "Packed",
    short: "Packed",
    tone: "accent",
    helper: "Waiting for a delivery partner",
    step: 3,
  },
  IN_TRANSIT: {
    label: "Out for delivery",
    short: "On the way",
    tone: "warn",
    helper: "Your delivery partner is on the way",
    step: 4,
  },
  COMPLETED: {
    label: "Delivered",
    short: "Delivered",
    tone: "success",
    helper: "Handed over and verified",
    step: 5,
  },
  CANCELLED: {
    label: "Cancelled",
    short: "Cancelled",
    tone: "danger",
    helper: "This order was cancelled",
    step: 0,
  },
  FAILED: {
    label: "Delivery failed",
    short: "Failed",
    tone: "danger",
    helper: "The courier could not complete this delivery",
    step: 0,
  },
};

export const statusMeta = (status) => STATUS[status] || STATUS.PRE_DELIVERY;

export const riskMeta = (level) => {
  if (level === "high") return { label: "High Delay Risk", tone: "danger" };
  if (level === "medium") return { label: "Moderate Risk", tone: "warn" };
  return { label: "On-Time SLA", tone: "success" };
};

export const cx = (...values) => values.filter(Boolean).join(" ");

export const weightLabel = (grams) =>
  grams >= 1000 ? `${number(grams / 1000, 1)} kg` : `${number(grams)} g`;

export const initials = (name = "") =>
  name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("");
