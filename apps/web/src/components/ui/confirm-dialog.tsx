'use client';

import type { ActionImpactCopy } from '@bookself/shared';
import { AlertTriangle, Loader2 } from 'lucide-react';
import { type RefObject, useCallback, useRef, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { type ConfirmFlowState, createConfirmController } from '@/lib/confirm-action';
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
  const savedTriggerRef = useRef<HTMLElement | null>(null);
  const submittingRef = useRef(false);

  if (!copy) return null;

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
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (!next && !pending && !submittingRef.current) onCancel();
      }}
    >
      <AlertDialogContent
        aria-busy={pending || undefined}
        onOverlayClick={() => {
          if (!pending && !submittingRef.current) onCancel();
        }}
        onOpenAutoFocus={() => {
          savedTriggerRef.current =
            returnFocusTo ??
            (document.activeElement instanceof HTMLElement ? document.activeElement : null);
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          const target = savedTriggerRef.current;
          savedTriggerRef.current = null;
          if (target?.isConnected) {
            target.focus();
          } else {
            fallbackFocusRef?.current?.focus();
          }
        }}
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
            <AlertDialogTitle className="font-serif text-lg font-semibold leading-snug tracking-[-0.01em] text-foreground">
              {copy.title}
            </AlertDialogTitle>
            <AlertDialogDescription className="text-sm leading-relaxed text-muted-foreground">
              {copy.description}
            </AlertDialogDescription>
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
          <AlertDialogCancel asChild>
            <Button
              type="button"
              variant="outline"
              className="min-h-[44px] sm:min-w-[120px]"
              disabled={pending}
            >
              {copy.cancelLabel}
            </Button>
          </AlertDialogCancel>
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
      </AlertDialogContent>
    </AlertDialog>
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
