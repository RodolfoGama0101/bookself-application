'use client';

import type { ActionImpactCopy } from '@bookself/shared';
import { AlertTriangle, Loader2 } from 'lucide-react';
import { type RefObject, useCallback, useEffect, useId, useRef, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  type ConfirmFlowState,
  computeTrappedFocusIndex,
  createConfirmController,
} from '@/lib/confirm-action';
import { cn } from '@/lib/utils';

export interface ConfirmDialogProps {
  open: boolean;
  copy: ActionImpactCopy | null;
  pending: boolean;
  error: string | null;
  returnFocusTo?: HTMLElement | null;
  fallbackFocusRef?: RefObject<HTMLElement | null>;
  onCancel: () => void;
  onConfirm: () => Promise<void> | void;
}

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  const selector = [
    'button:not([disabled])',
    '[href]',
    'input:not([disabled])',
    'select:not([disabled])',
    'textarea:not([disabled])',
    '[tabindex]:not([tabindex="-1"])',
  ].join(', ');

  return Array.from(container.querySelectorAll<HTMLElement>(selector)).filter(
    (el) => !el.hasAttribute('disabled') && el.getAttribute('aria-hidden') !== 'true',
  );
}

export function ConfirmDialog({
  open,
  copy,
  pending,
  error,
  returnFocusTo,
  fallbackFocusRef,
  onCancel,
  onConfirm,
}: ConfirmDialogProps) {
  const titleId = useId();
  const descriptionId = useId();
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const cancelButtonRef = useRef<HTMLButtonElement | null>(null);
  const savedTriggerRef = useRef<HTMLElement | null>(null);
  const fallbackRef = useRef(fallbackFocusRef);
  fallbackRef.current = fallbackFocusRef;
  const submittingRef = useRef(false);
  const pendingRef = useRef(pending);
  pendingRef.current = pending;
  const onCancelRef = useRef(onCancel);
  onCancelRef.current = onCancel;

  useEffect(() => {
    if (!pending) {
      submittingRef.current = false;
    }
  }, [pending]);

  useEffect(() => {
    if (!open) return;

    const triggerEl =
      returnFocusTo ??
      (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    savedTriggerRef.current = triggerEl;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const focusFrame = window.requestAnimationFrame(() => {
      cancelButtonRef.current?.focus();
    });

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault();
        if (!pendingRef.current && !submittingRef.current) {
          onCancelRef.current();
        }
        return;
      }

      if (event.key === 'Tab' && dialogRef.current) {
        const focusables = getFocusableElements(dialogRef.current);
        if (focusables.length === 0) {
          event.preventDefault();
          return;
        }
        const active =
          document.activeElement instanceof HTMLElement ? document.activeElement : null;
        const currentIndex = active ? focusables.indexOf(active) : -1;
        const nextIndex = computeTrappedFocusIndex(currentIndex, focusables.length, event.shiftKey);
        const nextTarget = focusables[nextIndex];
        if (nextTarget) {
          event.preventDefault();
          nextTarget.focus();
        }
      }
    }

    document.addEventListener('keydown', handleKeyDown);

    return () => {
      window.cancelAnimationFrame(focusFrame);
      document.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = previousOverflow;

      const targetToRestore = savedTriggerRef.current;
      savedTriggerRef.current = null;
      window.requestAnimationFrame(() => {
        if (targetToRestore && targetToRestore.isConnected) {
          targetToRestore.focus();
          return;
        }
        const fallback = fallbackRef.current?.current;
        if (fallback && fallback.isConnected) {
          fallback.focus();
        }
      });
    };
  }, [open, returnFocusTo]);

  if (!open || !copy) return null;

  const isWarning = copy.tone === 'warning';

  async function handleConfirmClick() {
    if (pending || submittingRef.current) return;
    submittingRef.current = true;
    try {
      await onConfirm();
    } finally {
      submittingRef.current = false;
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        aria-hidden="true"
        className="fixed inset-0 bg-[var(--overlay)] backdrop-blur-sm"
        onClick={() => {
          if (!pending && !submittingRef.current) {
            onCancel();
          }
        }}
      />

      <div
        ref={dialogRef}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        aria-busy={pending || undefined}
        className="relative z-10 max-h-full w-full max-w-md overflow-y-auto rounded-2xl border border-border bg-card p-6 text-card-foreground shadow-lg"
      >
        <div className="flex items-start gap-3.5">
          <div
            className={cn(
              'flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border',
              isWarning
                ? 'border-warning/35 bg-warning-subtle text-warning-foreground'
                : 'border-destructive/35 bg-destructive-subtle text-destructive-foreground',
            )}
          >
            <AlertTriangle aria-hidden="true" className="h-5 w-5" />
          </div>

          <div className="min-w-0 flex-1 space-y-1.5">
            <h2
              id={titleId}
              className="font-serif text-lg font-semibold leading-snug tracking-[-0.01em] text-foreground"
            >
              {copy.title}
            </h2>
            <p id={descriptionId} className="text-sm leading-relaxed text-muted-foreground">
              {copy.description}
            </p>
          </div>
        </div>

        {copy.details.length > 0 ? (
          <ul className="mt-4 space-y-1.5 rounded-xl border border-border/80 bg-surface-subtle/60 px-3.5 py-3 text-xs leading-relaxed text-foreground">
            {copy.details.map((detail) => (
              <li key={detail} className="flex items-start gap-2">
                <span
                  aria-hidden="true"
                  className={cn(
                    'mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full',
                    isWarning ? 'bg-warning' : 'bg-destructive',
                  )}
                />
                <span>{detail}</span>
              </li>
            ))}
          </ul>
        ) : null}

        {error ? (
          <Alert tone="error" className="mt-4">
            {error}
          </Alert>
        ) : null}

        <div className="mt-6 flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-end">
          <Button
            ref={cancelButtonRef}
            type="button"
            variant="outline"
            className="min-h-[44px] sm:min-w-[120px]"
            disabled={pending}
            onClick={onCancel}
          >
            {copy.cancelLabel}
          </Button>
          <Button
            type="button"
            variant="ghost"
            className={cn(
              'min-h-[44px] sm:min-w-[140px]',
              isWarning
                ? 'border border-warning/40 bg-warning-subtle text-warning-foreground hover:bg-warning/20 hover:text-warning-foreground'
                : 'border border-destructive/40 bg-destructive-subtle text-destructive-foreground hover:bg-destructive/20 hover:text-destructive-foreground',
            )}
            disabled={pending}
            onClick={() => void handleConfirmClick()}
          >
            {pending ? (
              <>
                <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
                <span>{copy.pendingLabel}</span>
              </>
            ) : (
              copy.confirmLabel
            )}
          </Button>
        </div>
      </div>
    </div>
  );
}

export function useConfirmDialog<T>() {
  const controllerRef = useRef<ReturnType<typeof createConfirmController<T>> | null>(null);
  if (!controllerRef.current) {
    controllerRef.current = createConfirmController<T>();
  }

  const [flowState, setFlowState] = useState<ConfirmFlowState<T>>(() =>
    controllerRef.current!.getState(),
  );
  const [returnFocusTo, setReturnFocusTo] = useState<HTMLElement | null>(null);

  const open = useCallback((target: T, triggerEl?: HTMLElement | null) => {
    setReturnFocusTo(triggerEl ?? null);
    setFlowState(controllerRef.current!.open(target));
  }, []);

  const cancel = useCallback((reason: 'button' | 'escape' | 'backdrop' = 'button') => {
    const closed = controllerRef.current!.cancel(reason);
    if (closed) {
      setFlowState(controllerRef.current!.getState());
      setReturnFocusTo(null);
    }
    return closed;
  }, []);

  const confirm = useCallback(
    async (executor: (target: T) => Promise<void>, fallbackError: string) => {
      const controller = controllerRef.current!;
      const promise = controller.confirm(executor, fallbackError);
      setFlowState(controller.getState());
      const result = await promise;
      setFlowState(controller.getState());
      if (result.ok) {
        setReturnFocusTo(null);
      }
      return result;
    },
    [],
  );

  return {
    target: flowState.target,
    isOpen: flowState.target !== null,
    pending: flowState.pending,
    error: flowState.error,
    returnFocusTo,
    open,
    cancel,
    confirm,
  };
}
