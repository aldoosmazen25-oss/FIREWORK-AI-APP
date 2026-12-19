import React from 'react';
import { X } from 'lucide-react';
import { FrostedBackdrop } from './FrostedBackdrop';

export interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  destructive = false,
  busy = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  return (
    <FrostedBackdrop
      open={open}
      variant="modal"
      intensity="standard"
      zIndexClass="z-[65]"
      onDismiss={busy ? undefined : onCancel}
      ariaLabelledBy="confirm-dialog-title"
    >
      <div className="glass-popover w-full max-w-md rounded-lg p-6 text-ink">
        <div className="flex items-start justify-between gap-4">
          <h3 id="confirm-dialog-title" className="text-base font-semibold text-ink">
            {title}
          </h3>
          <button
            type="button"
            onClick={onCancel}
            aria-label={cancelLabel}
            className="rounded-md p-1.5 text-ink-muted hover:bg-surface-hover hover:text-ink"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <p className="mt-2.5 text-sm leading-relaxed text-ink-secondary">
          {description}
        </p>
        <div className="mt-6 flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="rounded-md border border-line bg-surface px-4 py-2 text-sm font-medium text-ink hover:bg-surface-hover transition-colors whitespace-nowrap"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={busy}
            className={`rounded-md px-4 py-2 text-sm font-medium text-brand-contrast transition-colors whitespace-nowrap disabled:opacity-60 ${
              destructive
                ? 'bg-danger hover:opacity-90'
                : 'bg-brand hover:bg-brand-hover active:bg-brand-active'
            }`}
          >
            {busy ? '...' : confirmLabel}
          </button>
        </div>
      </div>
    </FrostedBackdrop>
  );
}
