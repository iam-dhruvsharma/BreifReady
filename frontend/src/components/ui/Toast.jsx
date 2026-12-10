import { useCallback, useEffect, useState } from 'react';
import {
  CheckIcon,
  CrossIcon,
  ExclamationIcon,
  QuestionIcon,
} from '../Icons';
import { ToastContext } from './toastContext';

const TOAST_STYLES = {
  success: {
    container: 'bg-sage text-black border-2 border-black',
    Icon: CheckIcon,
  },
  warning: {
    container: 'bg-yellow text-black border-2 border-black',
    Icon: QuestionIcon,
  },
  error: {
    container: 'bg-white text-black border-2 border-dashed border-black',
    Icon: ExclamationIcon,
  },
  info: {
    container: 'bg-charcoal text-white border-2 border-black',
    Icon: CheckIcon,
  },
};

export function Toast({
  message,
  type = 'info',
  onDismiss,
  duration = 4000,
}) {
  const style = TOAST_STYLES[type] || TOAST_STYLES.info;
  const { Icon } = style;

  useEffect(() => {
    if (!duration || !onDismiss) return undefined;
    const timer = setTimeout(onDismiss, duration);
    return () => clearTimeout(timer);
  }, [duration, onDismiss]);

  return (
    <div
      role="status"
      aria-live="polite"
      className={`flex items-center justify-between gap-3 min-w-[260px] max-w-sm px-4 py-3 rounded-xl shadow-brutal ${style.container}`}
    >
      <div className="flex items-center gap-2.5">
        <Icon className="w-4 h-4 shrink-0" />
        <span className="font-sans font-medium text-sm">{message}</span>
      </div>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss notification"
          className="p-1 rounded-md hover:bg-black/10 transition-colors cursor-pointer shrink-0"
        >
          <CrossIcon className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );
}

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);

  const removeToast = useCallback((id) => {
    setToasts((prev) => prev.filter((toast) => toast.id !== id));
  }, []);

  const addToast = useCallback((message, type = 'info', duration = 4000) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev, { id, message, type, duration }]);
    return id;
  }, []);

  return (
    <ToastContext.Provider value={{ addToast, removeToast }}>
      {children}
      <div
        aria-label="Notifications"
        className="no-print fixed bottom-4 right-4 z-50 flex flex-col gap-2.5 max-w-[calc(100vw-2rem)]"
      >
        {toasts.map((toast) => (
          <Toast
            key={toast.id}
            message={toast.message}
            type={toast.type}
            duration={toast.duration}
            onDismiss={() => removeToast(toast.id)}
          />
        ))}
      </div>
    </ToastContext.Provider>
  );
}
