import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, Info, X } from "lucide-react";
import { api, setUnauthorizedHandler } from "./api";

const AppContext = createContext(null);

const ROLE_RANK = {
  CUSTOMER: 10,
  COURIER: 20,
  DISPATCHER: 30,
  OPS_MANAGER: 40,
  SUPER_ADMIN: 50,
};

export function AppProvider({ children }) {
  const [config, setConfig] = useState(null);
  const [model, setModel] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [loading, setLoading] = useState(true);
  const [user, setUser] = useState(null);
  const [authReady, setAuthReady] = useState(false);
  const [toasts, setToasts] = useState([]);

  const notify = useCallback((message, tone = "success") => {
    const id = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
    setToasts((current) => [...current, { id, message, tone }]);
    window.setTimeout(() => {
      setToasts((current) => current.filter((toast) => toast.id !== id));
    }, 5200);
  }, []);

  const dismiss = useCallback((id) => {
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);

  const bootstrap = useCallback(async () => {
    setLoading(true);
    try {
      const [nextConfig, nextModel] = await Promise.all([api.config(), api.model()]);
      setConfig(nextConfig);
      setModel(nextModel);
      setLoadError(null);
    } catch (error) {
      setLoadError(error.message);
    } finally {
      setLoading(false);
    }
  }, []);

  const refreshSession = useCallback(async () => {
    try {
      const data = await api.me();
      setUser(data.user);
      return data.user;
    } catch {
      setUser(null);
      return null;
    } finally {
      setAuthReady(true);
    }
  }, []);

  useEffect(() => {
    bootstrap();
    refreshSession();
  }, [bootstrap, refreshSession]);

  useEffect(() => {
    setUnauthorizedHandler(() => setUser(null));
    return () => setUnauthorizedHandler(null);
  }, []);

  const login = useCallback(
    async (email, password) => {
      const data = await api.login({ email, password });
      setUser(data.user);
      return data.user;
    },
    [],
  );

  const register = useCallback(async (payload) => {
    const data = await api.register(payload);
    setUser(data.user);
    return data.user;
  }, []);

  const logout = useCallback(async () => {
    try {
      await api.logout();
    } finally {
      setUser(null);
    }
  }, []);

  const refreshModel = useCallback(async () => {
    try {
      const nextModel = await api.model();
      setModel(nextModel);
      return nextModel;
    } catch (error) {
      notify(error.message, "error");
      return null;
    }
  }, [notify]);

  const refreshConfig = useCallback(async () => {
    try {
      const nextConfig = await api.config();
      setConfig(nextConfig);
      return nextConfig;
    } catch (error) {
      notify(error.message, "error");
      return null;
    }
  }, [notify]);

  const can = useCallback(
    (minimum) => Boolean(user && (ROLE_RANK[user.role] || 0) >= (ROLE_RANK[minimum] || 99)),
    [user],
  );

  const value = useMemo(
    () => ({
      config,
      model,
      loading,
      loadError,
      user,
      authReady,
      notify,
      refreshModel,
      refreshConfig,
      bootstrap,
      login,
      register,
      logout,
      refreshSession,
      can,
      isStaff: Boolean(user && ["DISPATCHER", "OPS_MANAGER", "SUPER_ADMIN"].includes(user.role)),
      isAdmin: user?.role === "SUPER_ADMIN",
      isCourier: user?.role === "COURIER",
    }),
    [
      config,
      model,
      loading,
      loadError,
      user,
      authReady,
      notify,
      refreshModel,
      refreshConfig,
      bootstrap,
      login,
      register,
      logout,
      refreshSession,
      can,
    ],
  );

  return (
    <AppContext.Provider value={value}>
      {children}
      <div className="pointer-events-none fixed bottom-20 right-3 z-[90] flex w-[min(380px,calc(100vw-1.5rem))] flex-col gap-2 sm:bottom-6 sm:right-6">
        {toasts.map((toast) => {
          const Icon = toast.tone === "error" ? AlertTriangle : toast.tone === "info" ? Info : CheckCircle2;
          const toneClass =
            toast.tone === "error" ? "text-danger" : toast.tone === "info" ? "text-accent" : "text-success";
          return (
            <div
              key={toast.id}
              className="animate-pop pointer-events-auto flex items-start gap-2.5 rounded-xl border border-line bg-surface p-3 shadow-lift"
              role="status"
            >
              <Icon size={17} className={`mt-0.5 shrink-0 ${toneClass}`} />
              <p className="flex-1 text-[13px] leading-snug text-ink">{toast.message}</p>
              <button
                type="button"
                onClick={() => dismiss(toast.id)}
                className="rounded p-0.5 text-muted transition hover:text-ink"
                aria-label="Dismiss notification"
              >
                <X size={14} />
              </button>
            </div>
          );
        })}
      </div>
    </AppContext.Provider>
  );
}

export function useApp() {
  const context = useContext(AppContext);
  if (!context) throw new Error("useApp must be used inside AppProvider");
  return context;
}
