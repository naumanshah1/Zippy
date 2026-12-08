const BASE = "";

let unauthorizedHandler = null;
let refreshing = null;

export function setUnauthorizedHandler(handler) {
  unauthorizedHandler = handler;
}

export class ApiError extends Error {
  constructor(message, { status, code, requestId } = {}) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.requestId = requestId;
  }
}

function parseBody(text) {
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return { detail: text };
  }
}

function messageFrom(data, status) {
  if (data?.detail) {
    if (Array.isArray(data.detail)) {
      return data.detail
        .map((item) => (item.field ? `${item.field}: ${item.message}` : item.msg || JSON.stringify(item)))
        .join(", ");
    }
    return data.detail;
  }
  if (status === 429) return "Too many requests. Please slow down and retry.";
  if (status === 503) return "That integration is not configured on this deployment.";
  return `Request failed (${status})`;
}

async function rawRequest(path, { method = "GET", body, headers = {}, signal } = {}) {
  const options = {
    method,
    credentials: "same-origin",
    headers: { "X-Requested-With": "zippy", ...headers },
    signal,
  };
  if (body !== undefined && !(body instanceof FormData)) {
    options.headers["Content-Type"] = "application/json";
    options.body = JSON.stringify(body);
  } else if (body instanceof FormData) {
    options.body = body;
  }
  const response = await fetch(`${BASE}${path}`, options);
  const text = await response.text();
  return { response, data: parseBody(text) };
}

const RETRYABLE = new Set([502, 503, 504]);

/** GETs are retried briefly so a page opened while the API is booting still loads. */
async function rawRequestWithRetry(path, options) {
  const canRetry = (options.method || "GET").toUpperCase() === "GET";
  const attempts = canRetry ? 4 : 1;
  let lastError;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      const result = await rawRequest(path, options);
      if (attempt < attempts - 1 && RETRYABLE.has(result.response.status)) {
        await new Promise((resolve) => window.setTimeout(resolve, 800 * (attempt + 1)));
        continue;
      }
      return result;
    } catch (error) {
      lastError = error;
      if (attempt < attempts - 1) {
        await new Promise((resolve) => window.setTimeout(resolve, 800 * (attempt + 1)));
      }
    }
  }
  throw lastError;
}

async function request(path, options = {}, retried = false) {
  let result;
  try {
    result = await rawRequestWithRetry(path, options);
  } catch {
    throw new ApiError("The Zippy API is unreachable. Check your connection and retry.", { status: 0 });
  }
  const { response, data } = result;

  if (response.status === 401 && !retried && !path.startsWith("/api/auth/")) {
    const refreshed = await refreshSession();
    if (refreshed) return request(path, options, true);
    unauthorizedHandler?.();
  }

  if (!response.ok) {
    throw new ApiError(messageFrom(data, response.status), {
      status: response.status,
      code: data?.code,
      requestId: data?.request_id,
    });
  }
  return data;
}

async function refreshSession() {
  if (!refreshing) {
    refreshing = rawRequest("/api/auth/refresh", { method: "POST" })
      .then(({ response }) => response.ok)
      .catch(() => false)
      .finally(() => {
        refreshing = null;
      });
  }
  return refreshing;
}

const query = (params = {}) => {
  const search = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== "" && value !== "ALL") {
      search.set(key, value);
    }
  });
  return search.toString() ? `?${search.toString()}` : "";
};

const post = (path, body) => request(path, { method: "POST", body });
const patch = (path, body) => request(path, { method: "PATCH", body });
const put = (path, body) => request(path, { method: "PUT", body });
const del = (path) => request(path, { method: "DELETE" });

export const api = {
  // ---------------------------------------------------------------- system
  health: () => request("/api/health"),
  config: () => request("/api/config"),
  integrations: () => request("/api/integrations"),
  contact: (payload) => post("/api/contact", payload),

  // ------------------------------------------------------------------ auth
  login: (payload) => post("/api/auth/login", payload),
  register: (payload) => post("/api/auth/register", payload),
  logout: () => post("/api/auth/logout"),
  me: () => request("/api/auth/me"),
  updateProfile: (payload) => patch("/api/auth/me", payload),
  changePassword: (payload) => post("/api/auth/password", payload),
  requestPasswordReset: (payload) => post("/api/auth/password-reset/request", payload),
  confirmPasswordReset: (payload) => post("/api/auth/password-reset/confirm", payload),
  addresses: () => request("/api/auth/addresses"),
  createAddress: (payload) => post("/api/auth/addresses", payload),
  updateAddress: (id, payload) => patch(`/api/auth/addresses/${id}`, payload),
  deleteAddress: (id) => del(`/api/auth/addresses/${id}`),
  notifications: (params = {}) => request(`/api/auth/notifications${query(params)}`),
  markNotificationRead: (id) => post(`/api/auth/notifications/${id}/read`),
  markAllNotificationsRead: () => post("/api/auth/notifications/read-all"),

  // ---------------------------------------------------------------- catalog
  predict: (payload) => post("/api/predict", payload),
  createOrder: (payload) => post("/api/orders", payload),
  listOrders: (params = {}) => request(`/api/orders${query(params)}`),
  getOrder: (orderRef) => request(`/api/orders/${encodeURIComponent(orderRef)}`),
  trackOrder: (orderRef) => request(`/api/orders/${encodeURIComponent(orderRef)}/track`),
  orderEvents: (orderRef) => request(`/api/orders/${encodeURIComponent(orderRef)}/events`),
  dispatch: (orderRef, payload) => post(`/api/orders/${encodeURIComponent(orderRef)}/dispatch`, payload || {}),
  assignCourier: (orderRef, courierId, note = "") =>
    patch(`/api/dispatch/orders/${encodeURIComponent(orderRef)}/courier`, { courier_id: courierId, note }),
  verifyQr: (orderRef, payload) =>
    post(`/api/orders/${encodeURIComponent(orderRef)}/verify`, { payload }),
  rotateQr: (orderRef) => post(`/api/orders/${encodeURIComponent(orderRef)}/qr/rotate`),
  logException: (orderRef, payload) =>
    post(`/api/orders/${encodeURIComponent(orderRef)}/exception`, payload),
  cancelOrder: (orderRef, reason) =>
    post(`/api/orders/${encodeURIComponent(orderRef)}/cancel`, { reason }),
  submitFeedback: (orderRef, payload) =>
    post(`/api/orders/${encodeURIComponent(orderRef)}/feedback`, payload),
  receipt: (orderRef) => request(`/api/orders/${encodeURIComponent(orderRef)}/receipt`),
  myOrders: (params = {}) => request(`/api/account/orders${query(params)}`),
  accountSummary: () => request("/api/account/summary"),

  // --------------------------------------------------------------- dispatch
  board: (params = {}) => request(`/api/dispatch/board${query(params)}`),
  exceptions: (params = {}) => request(`/api/dispatch/exceptions${query(params)}`),
  resolveException: (id) => post(`/api/dispatch/exceptions/${id}/resolve`),

  // ---------------------------------------------------------------- courier
  courierMe: () => request("/api/courier/me"),
  courierAssignments: () => request("/api/courier/assignments"),
  courierHistory: (limit = 20) => request(`/api/courier/history?limit=${limit}`),
  courierPerformance: () => request("/api/courier/performance"),
  courierStatus: (status) => post("/api/courier/status", { status }),
  acceptAssignment: (orderRef) => post(`/api/courier/orders/${orderRef}/accept`),
  rejectAssignment: (orderRef) => post(`/api/courier/orders/${orderRef}/reject`),
  pickupOrder: (orderRef) => post(`/api/courier/orders/${orderRef}/pickup`),
  arriveOrder: (orderRef) => post(`/api/courier/orders/${orderRef}/arrive`),
  courierVerify: (orderRef, payload) => post(`/api/courier/orders/${orderRef}/verify`, { payload }),
  shareLocation: (orderRef, payload) => post(`/api/courier/orders/${orderRef}/location`, payload),
  reportCourierException: (orderRef, payload) =>
    post(`/api/courier/orders/${orderRef}/exception`, payload),
  failDelivery: (orderRef, reason) => post(`/api/courier/orders/${orderRef}/fail`, { reason }),

  // -------------------------------------------------------------- telemetry
  ingestTelemetry: (payload, deviceKey) =>
    request("/api/telemetry", {
      method: "POST",
      body: payload,
      headers: deviceKey ? { "X-Device-Key": deviceKey } : {},
    }),
  orderTelemetry: (orderRef) => request(`/api/telemetry/${encodeURIComponent(orderRef)}`),
  devices: () => request("/api/telemetry/devices"),
  registerDevice: (payload) => post("/api/telemetry/devices", payload),

  // -------------------------------------------------------------- analytics
  analytics: () => request("/api/analytics"),
  analyticsOverview: () => request("/api/analytics/overview"),
  monitoring: () => request("/api/analytics/monitoring"),
  model: () => request("/api/model"),
  modelVersions: () => request("/api/model/versions"),
  activateModel: (version) => post("/api/model/activate", { version }),
  retrain: (payload) => post("/api/model/retrain", payload),

  // --------------------------------------------------------------- admin
  adminUsers: (params = {}) => request(`/api/admin/users${query(params)}`),
  createUser: (payload) => post("/api/admin/users", payload),
  updateUser: (id, payload) => patch(`/api/admin/users/${id}`, payload),
  resetUserPassword: (id, password) => post(`/api/admin/users/${id}/reset-password`, { password }),
  auditLog: (params = {}) => request(`/api/admin/audit${query(params)}`),
  adminProducts: () => request("/api/admin/products"),
  createProduct: (payload) => post("/api/admin/products", payload),
  updateProduct: (id, payload) => patch(`/api/admin/products/${id}`, payload),
  retireProduct: (id) => del(`/api/admin/products/${id}`),
  adminZones: () => request("/api/admin/zones"),
  createZone: (payload) => post("/api/admin/zones", payload),
  updateZone: (id, payload) => patch(`/api/admin/zones/${id}`, payload),
  adminCouriers: () => request("/api/admin/couriers"),
  createCourier: (payload) => post("/api/admin/couriers", payload),
  updateCourier: (id, payload) => patch(`/api/admin/couriers/${id}`, payload),
  linkCourierUser: (id, userId) => post(`/api/admin/couriers/${id}/link-user`, { user_id: userId }),
  adminSettings: () => request("/api/admin/settings"),
  updateSetting: (key, value) => patch(`/api/admin/settings/${encodeURIComponent(key)}`, { value }),
  systemInfo: () => request("/api/admin/system"),

  // ------------------------------------------------------------- payments
  paymentStatus: () => request("/api/payments/status"),
  paymentIntent: (orderRef) => post(`/api/payments/intent/${encodeURIComponent(orderRef)}`),

  // ------------------------------------------------------------- realtime
  realtimeTicket: () => post("/api/realtime/ticket"),

  // ------------------------------------------------------------ marketplace
  shopHome: (zoneId = "") => request(`/api/shop/home${query({ zone_id: zoneId })}`),
  shopCategories: () => request("/api/shop/categories"),
  shopProducts: (params = {}) => request(`/api/shop/products${query(params)}`),
  shopProduct: (id) => request(`/api/shop/products/${encodeURIComponent(id)}`),
  shopStores: (params = {}) => request(`/api/shop/stores${query(params)}`),
  shopStore: (id) => request(`/api/shop/stores/${encodeURIComponent(id)}`),
  wishlist: () => request("/api/wishlist"),
  addWishlist: (productId) => post("/api/wishlist", { product_id: productId }),
  removeWishlist: (productId) => del(`/api/wishlist/${encodeURIComponent(productId)}`),
  createReview: (payload) => post("/api/reviews", payload),
  accountPayments: () => request("/api/account/payments"),

  // --------------------------------------------------------------- merchant
  merchantRegister: (payload) => post("/api/merchant/register", payload),
  merchantMe: () => request("/api/merchant/me"),
  merchantDashboard: () => request("/api/merchant/dashboard"),
  merchantOrders: (params = {}) => request(`/api/merchant/orders${query(params)}`),
  merchantAccept: (code) => post(`/api/merchant/orders/${encodeURIComponent(code)}/accept`),
  merchantReject: (code, reason) =>
    post(`/api/merchant/orders/${encodeURIComponent(code)}/reject`, { reason }),
  merchantPreparing: (code) => post(`/api/merchant/orders/${encodeURIComponent(code)}/preparing`),
  merchantPacked: (code) => post(`/api/merchant/orders/${encodeURIComponent(code)}/packed`),
  merchantProducts: (params = {}) => request(`/api/merchant/products${query(params)}`),
  merchantCreateProduct: (payload) => post("/api/merchant/products", payload),
  merchantUpdateProduct: (id, payload) => patch(`/api/merchant/products/${encodeURIComponent(id)}`, payload),
  merchantArchiveProduct: (id) => del(`/api/merchant/products/${encodeURIComponent(id)}`),
  merchantStock: (id, payload) => post(`/api/merchant/products/${encodeURIComponent(id)}/stock`, payload),
  merchantInventory: () => request("/api/merchant/inventory"),
  merchantUpdateStore: (payload) => patch("/api/merchant/store", payload),
  merchantEarnings: () => request("/api/merchant/earnings"),
  merchantAnalytics: () => request("/api/merchant/analytics"),
  merchantReviews: () => request("/api/merchant/reviews"),
  merchantReplyReview: (id, message) =>
    post(`/api/merchant/reviews/${encodeURIComponent(id)}/reply`, { message }),
  merchantReportReview: (id, reason) =>
    post(`/api/merchant/reviews/${encodeURIComponent(id)}/report`, { reason }),
  merchantOffers: () => request("/api/merchant/offers"),
  merchantCreateOffer: (payload) => post("/api/merchant/offers", payload),
  merchantUpdateOffer: (id, payload) => patch(`/api/merchant/offers/${encodeURIComponent(id)}`, payload),
  merchantUpload: (file, kind = "product") => {
    const form = new FormData();
    form.append("file", file);
    form.append("kind", kind);
    return request("/api/merchant/uploads", { method: "POST", body: form });
  },

  // ------------------------------------------------------------------ admin
  adminMerchants: (params = {}) => request(`/api/admin/merchants${query(params)}`),
  adminMerchantDecision: (storeId, payload) =>
    post(`/api/admin/merchants/${encodeURIComponent(storeId)}/decision`, payload),
};

export { put };
