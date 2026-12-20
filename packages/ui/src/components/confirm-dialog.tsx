import { useState, type ReactNode } from 'react';
import { Button } from './button.js';
import { Dialog } from './dialog.js';

export interface ConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The question, naming the object: "Cancel order #1042?" */
  title: ReactNode;
  /** The consequence: "Stock will be returned. The customer gets an email." */
  description: ReactNode;
  /** The verb, never "OK": "Cancel order". */
  confirmLabel: string;
  /** The safe choice, never "Cancel" alone: "Keep order". */
  cancelLabel: string;
  /** Runs the action. While it runs the dialog cannot be dismissed. Throw to show the error. */
  onConfirm: () => void | Promise<void>;
  /** Danger-colored confirm button. Default true. */
  destructive?: boolean;
  /** Message shown inside the dialog when onConfirm throws. */
  errorMessage?: ReactNode;
}

/**
 * Confirmation before a destructive or hard-to-undo action. Focus starts on
 * the safe button; the dialog closes only when the action succeeds.
 */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  cancelLabel,
  onConfirm,
  destructive = true,
  errorMessage = 'That did not work. Nothing was changed; try again.',
}: ConfirmDialogProps) {
  const [running, setRunning] = useState(false);
  const [failed, setFailed] = useState(false);

  function change(next: boolean) {
    if (running) return;
    if (!next) setFailed(false);
    onOpenChange(next);
  }

  async function confirm() {
    setRunning(true);
    setFailed(false);
    try {
      await onConfirm();
      setRunning(false);
      onOpenChange(false);
    } catch {
      // The caller's onConfirm reports details (problem details, requestId);
      // the dialog only says it failed and stays open.
      setRunning(false);
      setFailed(true);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={change}
      role="alertdialog"
      title={title}
      description={description}
      dismissible={!running}
      footer={
        <>
          <Button data-autofocus disabled={running} onClick={() => change(false)}>
            {cancelLabel}
          </Button>
          <Button
            variant={destructive ? 'destructive' : 'primary'}
            loading={running}
            onClick={confirm}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      {failed ? (
        <p role="alert" className="animate-enter text-base text-danger">
          {errorMessage}
        </p>
      ) : null}
    </Dialog>
  );
}
