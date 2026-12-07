const BASE = "";

async function request(path, options = {}) {
  const response = await fetch(`${BASE}${path}`, {
    headers: { "Content-Type": "application/json", ...(options.headers || {}) },
    ...options,
  });
  let data = null;
  const text = await response.text();
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { detail: text };
    }
  }
  if (!response.ok) {
    let message = `Request failed (${response.status})`;
    if (data && data.detail) {
      if (Array.isArray(data.detail)) {
        message = data.detail.map((item) => item.msg || JSON.stringify(item)).join(", ");
      } else {
        message = data.detail;
      }
    }
    const error = new Error(message);
    error.status = response.status;
    throw error;
  }
  return data;
}

export const api = {
  health: () => request("/api/health"),
  config: () => request("/api/config"),
  model: () => request("/api/model"),
  analytics: () => request("/api/analytics"),
  predict: (payload) =>
    request("/api/predict", { method: "POST", body: JSON.stringify(payload) }),
  createOrder: (payload) =>
    request("/api/orders", { method: "POST", body: JSON.stringify(payload) }),
  listOrders: (params = {}) => {
    const query = new URLSearchParams();
    Object.entries(params).forEach(([key, value]) => {
      if (value !== undefined && value !== null && value !== "" && value !== "ALL") {
        query.set(key, value);
      }
    });
    const suffix = query.toString() ? `?${query.toString()}` : "";
    return request(`/api/orders${suffix}`);
  },
  getOrder: (orderId) => request(`/api/orders/${encodeURIComponent(orderId)}`),
  dispatch: (orderId) =>
    request(`/api/orders/${encodeURIComponent(orderId)}/dispatch`, { method: "POST" }),
  verifyQr: (orderId, payload) =>
    request(`/api/orders/${encodeURIComponent(orderId)}/verify`, {
      method: "POST",
      body: JSON.stringify({ payload }),
    }),
  logException: (orderId, payload) =>
    request(`/api/orders/${encodeURIComponent(orderId)}/exception`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  retrain: (payload) =>
    request("/api/model/retrain", { method: "POST", body: JSON.stringify(payload) }),
};
