import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';

export type FrostedBackdropIntensity = 'subtle' | 'standard' | 'strong';
export type FrostedBackdropVariant = 'modal' | 'drawer' | 'panel';

export interface FrostedBackdropProps {
  /** Controls visibility with smooth mount and exit transitions. */
  open: boolean;
  /** Called on backdrop click or Escape press when dismissal is allowed. */
  onDismiss?: () => void;
  /** Defaults to true when onDismiss is provided. */
  dismissOnEscape?: boolean;
  /** Defaults to true when onDismiss is provided. */
  dismissOnBackdropClick?: boolean;
  /** Prevents background page scrolling while active (reference-counted for nested overlays). */
  lockScroll?: boolean;
  /** Backdrop blur intensity calibrated between 8px (subtle), 12px (standard), and 14px (strong). */
  intensity?: FrostedBackdropIntensity;
  /** Determines stacking order, pointer behavior, and animation choreography. */
  variant?: FrostedBackdropVariant;
  /** Render via portal into document.body so local overflow/transform containers never clip the blur. */
  portal?: boolean;
  /** Optional z-index class override. Defaults per variant (panel: z-[45], drawer: z-[55], modal: z-[60]). */
  zIndexClass?: string;
  /** Layout classes applied to the overlay wrapper (e.g., breakpoints or outer padding). */
  className?: string;
  /** Optional alignment classes for the modal inner container (defaults to centered with p-4). */
  contentClassName?: string;
  /** Accessible dialog role labeling. */
  ariaLabel?: string;
  ariaLabelledBy?: string;
  /** Content rendered sharp and unblurred above the frosted scrim. */
  children?: React.ReactNode;
}

const EXIT_DURATION_MS = 220;

const DEFAULT_Z_INDEX: Record<FrostedBackdropVariant, string> = {
  panel: 'z-[45]',
  drawer: 'z-[55]',
  modal: 'z-[60]',
};

// Reference-counted body scroll lock so nested dialogs (e.g., ConfirmDialog over a Modal)
// never unlock the background scroll prematurely.
let activeScrollLocks = 0;
let previousBodyOverflow = '';

function acquireScrollLock() {
  if (typeof document === 'undefined') return;
  if (activeScrollLocks === 0) {
    previousBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
  }
  activeScrollLocks += 1;
}

function releaseScrollLock() {
  if (typeof document === 'undefined') return;
  activeScrollLocks = Math.max(0, activeScrollLocks - 1);
  if (activeScrollLocks === 0) {
    document.body.style.overflow = previousBodyOverflow;
  }
}

/**
 * Reusable global frosted-glass backdrop component for Firework AI.
 *
 * Key architectural guarantees:
 * - Blur is applied ONLY to a dedicated sibling scrim layer behind the foreground content,
 *   keeping modals, drawers, and panels razor sharp and readable.
 * - Supports smooth animated entrance AND exit transitions.
 * - Works uniformly across mobile, tablet, laptop, desktop, LTR, and RTL layouts.
 * - Includes graceful fallbacks via CSS when backdrop-filter is unsupported.
 */
export function FrostedBackdrop({
  open,
  onDismiss,
  dismissOnEscape = true,
  dismissOnBackdropClick = true,
  lockScroll,
  intensity = 'standard',
  variant = 'modal',
  portal = true,
  zIndexClass,
  className = '',
  contentClassName,
  ariaLabel,
  ariaLabelledBy,
  children,
}: FrostedBackdropProps) {
  const [rendered, setRendered] = useState(open);
  const [visualState, setVisualState] = useState<'open' | 'closed'>('closed');

  const isModalBehavior = variant !== 'panel';
  const shouldLockScroll = lockScroll ?? isModalBehavior;

  // Manage smooth enter/exit lifecycle
  useEffect(() => {
    let rafId: number | null = null;
    let rafId2: number | null = null;
    let timerId: number | null = null;

    if (open) {
      setRendered(true);
      // Double rAF guarantees initial closed styles are painted before transitioning to open
      rafId = window.requestAnimationFrame(() => {
        rafId2 = window.requestAnimationFrame(() => {
          setVisualState('open');
        });
      });
    } else if (rendered) {
      setVisualState('closed');
      timerId = window.setTimeout(() => {
        setRendered(false);
      }, EXIT_DURATION_MS);
    }

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      if (rafId2 !== null) window.cancelAnimationFrame(rafId2);
      if (timerId !== null) window.clearTimeout(timerId);
    };
  }, [open, rendered]);

  // Reference-counted body scroll lock
  useEffect(() => {
    if (!open || !shouldLockScroll) return;
    acquireScrollLock();
    return () => {
      releaseScrollLock();
    };
  }, [open, shouldLockScroll]);

  // Keyboard Escape dismissal
  useEffect(() => {
    if (!open || !onDismiss || !dismissOnEscape) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onDismiss();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onDismiss, dismissOnEscape]);

  if (!rendered) return null;

  const resolvedZ = zIndexClass ?? DEFAULT_Z_INDEX[variant];
  const handleScrimClick = (event: React.MouseEvent<HTMLDivElement>) => {
    if (!dismissOnBackdropClick || !onDismiss) return;
    if (event.target === event.currentTarget) {
      onDismiss();
    }
  };

  // Dedicated panel-only backdrop (e.g., floating Lens AI Quick Panel sits above it in its own container)
  if (variant === 'panel') {
    const scrim = (
      <div
        aria-hidden="true"
        data-state={visualState}
        data-intensity={intensity}
        onClick={handleScrimClick}
        className={`fw-backdrop-layer fixed inset-0 ${resolvedZ} ${
          open ? 'pointer-events-auto' : 'pointer-events-none'
        } ${className}`}
      />
    );
    return portal && typeof document !== 'undefined' ? createPortal(scrim, document.body) : scrim;
  }

  const overlay = (
    <div
      className={`fixed inset-0 isolate ${variant === 'drawer' ? 'flex ' : ''}${resolvedZ} ${
        open ? 'pointer-events-auto' : 'pointer-events-none'
      } ${className}`}
      role="dialog"
      aria-modal="true"
      aria-label={ariaLabel}
      aria-labelledby={ariaLabelledBy}
    >
      {/* Dedicated Frosted-Glass Blur Scrim Layer (strictly behind foreground content) */}
      <div
        aria-hidden="true"
        data-state={visualState}
        data-intensity={intensity}
        onClick={handleScrimClick}
        className="fw-backdrop-layer fixed inset-0 z-0"
      />

      {/* Sharp Foreground Surface — never blurred */}
      {variant === 'drawer' ? (
        <div
          data-variant="drawer"
          data-state={visualState}
          className="fw-overlay-content relative z-10 flex h-full w-fit max-w-full pointer-events-auto"
        >
          {children}
        </div>
      ) : (
        <div
          data-variant="modal"
          data-state={visualState}
          onClick={handleScrimClick}
          className={`fw-overlay-content relative z-10 flex h-full w-full pointer-events-auto ${
            contentClassName ?? 'items-center justify-center p-4'
          }`}
        >
          {children}
        </div>
      )}
    </div>
  );

  return portal && typeof document !== 'undefined' ? createPortal(overlay, document.body) : overlay;
}
