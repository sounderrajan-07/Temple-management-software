import { createContext, useContext, useState, useCallback } from 'react';

const ToastContext = createContext(null);

const TONE_CLASSES = {
  success: 'bg-status-confirmed-bg text-status-confirmed border-status-confirmed/30',
  warning: 'bg-status-pending-bg text-status-pending border-status-pending/30',
  error: 'bg-status-cancelled-bg text-status-cancelled border-status-cancelled/30',
  info: 'bg-surface-container-lowest text-on-surface border-outline-variant',
};

const TONE_ICONS = {
  success: 'check_circle',
  warning: 'warning',
  error: 'error',
  info: 'info',
};

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);

  const dismiss = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const push = useCallback(
    (message, { tone = 'info', title, duration = 4000 } = {}) => {
      const id = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev, { id, message, tone, title }]);
      if (duration > 0) {
        setTimeout(() => dismiss(id), duration);
      }
      return id;
    },
    [dismiss]
  );

  return (
    <ToastContext.Provider value={{ push, dismiss }}>
      {children}
      <div
        aria-live="polite"
        className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm w-[calc(100vw-2rem)] pointer-events-none"
      >
        {toasts.map((t) => (
          <div
            key={t.id}
            role="status"
            className={`pointer-events-auto rounded-md border px-4 py-3 shadow-popover flex items-start gap-3 ${
              TONE_CLASSES[t.tone] || TONE_CLASSES.info
            }`}
          >
            <span className="material-symbols-outlined text-[20px] shrink-0 mt-0.5">
              {TONE_ICONS[t.tone] || 'info'}
            </span>
            <div className="min-w-0 flex-1">
              {t.title && <div className="font-label text-label-md font-semibold">{t.title}</div>}
              <div className="text-body-md break-words">{t.message}</div>
            </div>
            <button
              type="button"
              onClick={() => dismiss(t.id)}
              className="p-0.5 rounded hover:bg-black/5 shrink-0"
              aria-label="Dismiss notification"
            >
              <span className="material-symbols-outlined text-[18px]">close</span>
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    return { push: () => {}, dismiss: () => {} };
  }
  return ctx;
}
