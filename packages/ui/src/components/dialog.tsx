import {
  useEffect,
  useId,
  useRef,
  type MouseEvent,
  type ReactNode,
  type SyntheticEvent,
} from 'react';
import { cn } from '../lib/cn.js';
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
  center:
    'm-auto w-[calc(100%-2rem)] max-w-120 rounded-lg open:animate-pop-in max-h-[calc(100dvh-2rem)]',
  left: 'my-0 mr-auto ml-0 h-dvh max-h-dvh w-70 max-w-[86vw] border-r open:animate-sheet-left',
  right:
    'my-0 mr-0 ml-auto h-dvh max-h-dvh w-full max-w-full open:animate-sheet-right md:max-w-110 md:border-l',
  bottom:
    'mx-0 mt-auto mb-0 max-h-[85dvh] w-full max-w-full rounded-t-lg border-t open:animate-sheet-bottom',
};

/**
 * Modal dialog on the native <dialog> element: the browser traps focus,
 * makes the page behind it inert and closes it with Escape. Focus goes back
 * to the control that opened it.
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

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      returnFocus.current = document.activeElement as HTMLElement | null;
      dialog.showModal();
      dialog.querySelector<HTMLElement>('[data-autofocus]')?.focus();
    } else if (!open && dialog.open) {
      dialog.close();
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
      aria-describedby={description ? descriptionId : undefined}
      aria-modal="true"
      onCancel={onCancel}
      onClose={() => open && onOpenChange(false)}
      onClick={onBackdropClick}
      className={cn(
        'border-border bg-surface-raised p-0 text-text-primary shadow-dialog backdrop:bg-overlay',
        'open:backdrop:animate-fade-in',
        placementClass[placement],
        className,
      )}
    >
      {open ? (
        <div className="flex max-h-[inherit] min-h-full flex-col">
          <div className={cn('flex items-start gap-3 px-5 pt-5', hideTitle && 'sr-only')}>
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <h2 id={titleId} className="text-lg font-semibold">
                {title}
              </h2>
              {description ? (
                <p id={descriptionId} className="text-base text-text-secondary">
                  {description}
                </p>
              ) : null}
            </div>
            {withClose && !hideTitle ? (
              <button
                type="button"
                aria-label="Close"
                disabled={!dismissible}
                onClick={() => onOpenChange(false)}
                className="-mt-1 -mr-2 inline-flex size-8 shrink-0 items-center justify-center rounded-md text-text-secondary hover:bg-surface-sunken disabled:opacity-50 pointer-coarse:size-11"
              >
                <CloseIcon />
              </button>
            ) : null}
          </div>
          {children ? (
            <div className={cn('min-h-0 flex-1 overflow-y-auto', !hideTitle && 'px-5 pt-4')}>
              {children}
            </div>
          ) : null}
          {footer ? (
            <div className="flex flex-wrap justify-end gap-2 px-5 pt-5 pb-5">{footer}</div>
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
