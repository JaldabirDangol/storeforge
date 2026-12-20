import {
  useEffect,
  useId,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
  type SyntheticEvent,
} from 'react';
import { cn } from '../lib/cn.js';
import { afterMotion } from '../lib/motion.js';
import { CloseIcon } from './icons.js';

export type DialogPlacement = 'center' | 'left' | 'right' | 'bottom';

export interface DialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Visible heading; it is the dialog's accessible name. */
  title: ReactNode;
  /** Visible text under the title; it is the dialog's accessible description. */
  description?: ReactNode;
  children?: ReactNode;
  /** Buttons, right-aligned at the bottom. */
  footer?: ReactNode;
  /** `alertdialog` for confirmations of destructive or hard-to-undo actions. */
  role?: 'dialog' | 'alertdialog';
  /**
   * When false, Escape, the scrim and the close button do nothing. Used while
   * a destructive action is running.
   */
  dismissible?: boolean;
  /** `center` for dialogs; `left`, `right` and `bottom` for sheets and drawers. */
  placement?: DialogPlacement;
  /** Hide the title visually (the drawer shows its own header). */
  hideTitle?: boolean;
  /** Show the × button in the header. Defaults to true except for alert dialogs. */
  showClose?: boolean;
  className?: string;
}

const placementClass: Record<DialogPlacement, string> = {
  center: 'm-auto h-fit w-[calc(100%-2rem)] max-w-120 rounded-lg max-h-[calc(100dvh-2rem)]',
  left: 'my-0 mr-auto ml-0 h-dvh max-h-dvh w-70 max-w-[86vw] border-r',
  right: 'my-0 mr-0 ml-auto h-dvh max-h-dvh w-full max-w-full md:max-w-110 md:border-l',
  bottom: 'mx-0 mt-auto mb-0 h-fit max-h-[85dvh] w-full max-w-full rounded-t-lg border-t',
};

/**
 * Modal dialog on the native <dialog> element: the browser traps focus,
 * makes the page behind it inert and closes it with Escape. Focus goes back
 * to the control that opened it. It closes at once for the keyboard and screen
 * readers; its last content stays painted while it moves out.
 */
export function Dialog({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
  role = 'dialog',
  dismissible = true,
  placement = 'center',
  hideTitle = false,
  showClose,
  className,
}: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const titleId = useId();
  const descriptionId = useId();
  const withClose = showClose ?? role === 'dialog';
  const content = { title, description, children, footer };
  const last = useRef(content);
  const [leaving, setLeaving] = useState(false);
  const shown = open ? content : leaving ? last.current : null;

  useEffect(() => {
    if (open) last.current = content;
  });

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      returnFocus.current = document.activeElement as HTMLElement | null;
      dialog.showModal();
      setLeaving(true);
      dialog.querySelector<HTMLElement>('[data-autofocus]')?.focus();
    } else if (!open && dialog.open) {
      dialog.close();
      afterMotion(dialog, () => {
        if (!dialog.open) setLeaving(false);
      });
    }
  }, [open]);

  useEffect(() => {
    if (open) return;
    const target = returnFocus.current;
    returnFocus.current = null;
    if (target && target.isConnected) target.focus();
  }, [open]);

  function onCancel(event: SyntheticEvent<HTMLDialogElement>) {
    // Escape: the browser would close the dialog itself; React state decides.
    event.preventDefault();
    if (dismissible) onOpenChange(false);
  }

  function onBackdropClick(event: MouseEvent<HTMLDialogElement>) {
    // The content fills the dialog box, so a click on the element itself is the scrim.
    if (event.target === event.currentTarget && dismissible) onOpenChange(false);
  }

  return (
    <dialog
      ref={ref}
      role={role === 'alertdialog' ? 'alertdialog' : undefined}
      aria-labelledby={titleId}
      aria-describedby={shown?.description ? descriptionId : undefined}
      aria-modal="true"
      onCancel={onCancel}
      onClose={() => open && onOpenChange(false)}
      onClick={onBackdropClick}
      data-placement={placement}
      className={cn(
        'sf-dialog border-border bg-surface-raised p-0 text-text-primary shadow-dialog backdrop:bg-overlay',
        placementClass[placement],
        className,
      )}
    >
      {shown ? (
        <div
          className={cn(
            'flex max-h-[inherit] min-h-full flex-col',
            // A definite height, so a side sheet's content can fill it.
            (placement === 'left' || placement === 'right') && 'h-full',
          )}
        >
          <div className={cn('flex items-start gap-3 px-5 pt-5', hideTitle && 'sr-only')}>
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <h2 id={titleId} className="text-lg font-semibold">
                {shown.title}
              </h2>
              {shown.description ? (
                <p id={descriptionId} className="text-base text-text-secondary">
                  {shown.description}
                </p>
              ) : null}
            </div>
            {withClose && !hideTitle ? (
              <button
                type="button"
                aria-label="Close"
                disabled={!dismissible}
                onClick={() => onOpenChange(false)}
                className="-mt-1 -mr-2 inline-flex size-8 shrink-0 items-center justify-center rounded-md text-text-secondary press hover:bg-surface-sunken disabled:opacity-50 pointer-coarse:size-11"
              >
                <CloseIcon />
              </button>
            ) : null}
          </div>
          {shown.children ? (
            <div className={cn('min-h-0 flex-1 overflow-y-auto', !hideTitle && 'px-5 pt-4')}>
              {shown.children}
            </div>
          ) : null}
          {shown.footer ? (
            <div className="flex flex-wrap justify-end gap-2 px-5 pt-5 pb-5">{shown.footer}</div>
          ) : !hideTitle ? (
            <div className="pb-5" />
          ) : null}
        </div>
      ) : null}
    </dialog>
  );
}

export type SheetProps = Omit<DialogProps, 'placement' | 'role'> & {
  /** `right` (details, 440 px from 768 px), `left` (navigation drawer) or `bottom`. */
  side?: 'left' | 'right' | 'bottom';
};

/** Side sheet or drawer: a Dialog pinned to one edge of the screen. */
export function Sheet({ side = 'right', ...props }: SheetProps) {
  return <Dialog {...props} placement={side} />;
}
