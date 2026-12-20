import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { cn } from '../lib/cn.js';
import { leave } from '../lib/motion.js';
import { CloseIcon, StatusIcon } from './icons.js';

export type ToastTone = 'success' | 'error' | 'info';

export interface ToastOptions {
  title: ReactNode;
  description?: ReactNode;
  tone?: ToastTone;
  /** One action, usually Undo. Gives the toast a longer life. */
  action?: { label: string; onClick: () => void };
}

interface ToastItem extends Required<Pick<ToastOptions, 'title' | 'tone'>> {
  id: number;
  description?: ReactNode;
  action?: ToastOptions['action'];
}

export interface ToastApi {
  show: (options: ToastOptions) => number;
  dismiss: (id: number) => void;
}

/** toast-duration in tokens.md: 5 s, 8 s with an action; errors stay until dismissed. */
export const TOAST_DURATION_MS = 5000;
export const TOAST_ACTION_DURATION_MS = 8000;
const MAX_VISIBLE = 3;

const ToastContext = createContext<ToastApi | null>(null);

/** Shows a toast from anywhere under <ToastProvider>. */
export function useToast(): ToastApi {
  const api = useContext(ToastContext);
  if (!api) throw new Error('useToast must be used inside <ToastProvider>.');
  return api;
}

/**
 * One toast region per app. Toasts confirm finished actions; they never carry
 * the only copy of an error the user must act on (use a Banner or field error).
 */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [paused, setPaused] = useState(false);
  const nextId = useRef(1);

  const dismiss = useCallback((id: number) => {
    setToasts((all) => all.filter((t) => t.id !== id));
  }, []);

  const show = useCallback((options: ToastOptions) => {
    const id = nextId.current++;
    const item: ToastItem = {
      id,
      title: options.title,
      tone: options.tone ?? 'success',
      description: options.description,
      action: options.action,
    };
    setToasts((all) => [...all, item].slice(-MAX_VISIBLE));
    return id;
  }, []);

  const api = useMemo(() => ({ show, dismiss }), [show, dismiss]);
  const polite = toasts.filter((t) => t.tone !== 'error');
  const assertive = toasts.filter((t) => t.tone === 'error');
  const regionClass = 'flex flex-col gap-2 empty:hidden';

  return (
    <ToastContext.Provider value={api}>
      {children}
      <section
        aria-label="Notifications"
        onMouseEnter={() => setPaused(true)}
        onMouseLeave={() => setPaused(false)}
        onFocus={() => setPaused(true)}
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setPaused(false);
        }}
        className={cn(
          'pointer-events-none fixed inset-x-4 bottom-4 z-50 flex flex-col items-center gap-2',
          'sm:right-6 sm:bottom-6 sm:left-auto sm:w-90 sm:items-stretch',
        )}
      >
        <div role="status" aria-live="polite" className={regionClass}>
          {polite.map((t) => (
            <Toast key={t.id} toast={t} paused={paused} onDismiss={dismiss} />
          ))}
        </div>
        <div role="alert" aria-live="assertive" className={regionClass}>
          {assertive.map((t) => (
            <Toast key={t.id} toast={t} paused={paused} onDismiss={dismiss} />
          ))}
        </div>
      </section>
    </ToastContext.Provider>
  );
}

const toneIcon = { success: 'success', error: 'danger', info: 'info' } as const;
const toneText = { success: 'text-success', error: 'text-danger', info: 'text-info' } as const;

function Toast({
  toast,
  paused,
  onDismiss,
}: {
  toast: ToastItem;
  paused: boolean;
  onDismiss: (id: number) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const dismiss = useCallback(
    () => leave(box.current, () => onDismiss(toast.id)),
    [onDismiss, toast.id],
  );
  const duration =
    toast.tone === 'error' ? null : toast.action ? TOAST_ACTION_DURATION_MS : TOAST_DURATION_MS;

  useEffect(() => {
    if (duration === null || paused) return;
    const timer = setTimeout(dismiss, duration);
    return () => clearTimeout(timer);
  }, [duration, paused, dismiss]);

  return (
    <div
      ref={box}
      data-tone={toast.tone}
      className={cn(
        'pointer-events-auto flex w-full max-w-90 items-start gap-3 rounded-lg border border-border bg-surface-raised p-3 shadow-popover',
        'animate-pop-in',
      )}
    >
      <StatusIcon tone={toneIcon[toast.tone]} className={cn('mt-0.5', toneText[toast.tone])} />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <p className="font-medium text-text-primary">{toast.title}</p>
        {toast.description ? (
          <p className="text-sm text-text-secondary">{toast.description}</p>
        ) : null}
      </div>
      {toast.action ? (
        <button
          type="button"
          onClick={() => {
            toast.action?.onClick();
            dismiss();
          }}
          className="-my-1 h-8 shrink-0 rounded-md px-2 font-medium text-accent press hover:bg-surface-sunken pointer-coarse:h-11"
        >
          {toast.action.label}
        </button>
      ) : null}
      <button
        type="button"
        aria-label="Dismiss notification"
        onClick={dismiss}
        className="-my-1 -mr-1 inline-flex size-8 shrink-0 items-center justify-center rounded-md text-text-secondary press hover:bg-surface-sunken pointer-coarse:size-11"
      >
        <CloseIcon />
      </button>
    </div>
  );
}
