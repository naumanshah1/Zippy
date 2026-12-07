import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, X } from "lucide-react";
import { api } from "./api";

const AppContext = createContext(null);

export function AppProvider({ children }) {
  const [config, setConfig] = useState(null);
  const [model, setModel] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [loading, setLoading] = useState(true);
  const [toasts, setToasts] = useState([]);

  const notify = useCallback((message, tone = "success") => {
    const id = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
    setToasts((current) => [...current, { id, message, tone }]);
    window.setTimeout(() => {
      setToasts((current) => current.filter((toast) => toast.id !== id));
    }, 4600);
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

  useEffect(() => {
    bootstrap();
  }, [bootstrap]);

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

  const value = useMemo(
    () => ({ config, model, loading, loadError, notify, refreshModel, bootstrap }),
    [config, model, loading, loadError, notify, refreshModel, bootstrap],
  );

  return (
    <AppContext.Provider value={value}>
      {children}
      <div className="fixed bottom-20 right-3 z-[90] flex w-[min(360px,calc(100vw-1.5rem))] flex-col gap-2 sm:bottom-6 sm:right-6">
        {toasts.map((toast) => (
          <div
            key={toast.id}
            className="animate-pop flex items-start gap-2.5 rounded-xl border border-line bg-surface p-3 shadow-lift"
          >
            {toast.tone === "error" ? (
              <AlertTriangle size={17} className="mt-0.5 shrink-0 text-danger" />
            ) : (
              <CheckCircle2 size={17} className="mt-0.5 shrink-0 text-success" />
            )}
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
        ))}
      </div>
    </AppContext.Provider>
  );
}

export function useApp() {
  const context = useContext(AppContext);
  if (!context) {
    throw new Error("useApp must be used inside AppProvider");
  }
  return context;
}
