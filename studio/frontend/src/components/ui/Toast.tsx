import { X, CheckCircle, AlertTriangle, Info, XCircle } from 'lucide-react';
import { clsx } from 'clsx';
import { useStore, Toast as ToastType } from '../../store/useStore';

const ICONS = {
  info:    <Info size={14} className="text-info flex-shrink-0" />,
  success: <CheckCircle size={14} className="text-success flex-shrink-0" />,
  warning: <AlertTriangle size={14} className="text-warning flex-shrink-0" />,
  error:   <XCircle size={14} className="text-error flex-shrink-0" />,
};

const BG = {
  info:    'border-info/30 bg-bg-raised',
  success: 'border-success/30 bg-bg-raised',
  warning: 'border-warning/30 bg-bg-raised',
  error:   'border-error/30 bg-bg-raised',
};

function ToastItem({ toast }: { toast: ToastType }) {
  const removeToast = useStore(s => s.removeToast);
  return (
    <div className={clsx(
      'toast-enter flex items-center gap-2 px-3 py-2.5 rounded-lg border shadow-lg min-w-64 max-w-sm',
      BG[toast.level]
    )}>
      {ICONS[toast.level]}
      <span className="text-sm text-text-primary flex-1">{toast.message}</span>
      <button
        onClick={() => removeToast(toast.id)}
        className="text-text-muted hover:text-text-secondary ml-1"
      >
        <X size={12} />
      </button>
    </div>
  );
}

export function ToastStack() {
  const toasts = useStore(s => s.toasts);
  if (toasts.length === 0) return null;

  return (
    <div className="fixed bottom-6 right-4 z-50 flex flex-col gap-2 pointer-events-none">
      {toasts.map(t => (
        <div key={t.id} className="pointer-events-auto">
          <ToastItem toast={t} />
        </div>
      ))}
    </div>
  );
}
