import { extractApiErrorMessage } from '@bookself/shared';

export interface FocusableElementLike {
  focus(): void;
  isConnected?: boolean;
}

export interface ConfirmFlowState<T> {
  target: T | null;
  pending: boolean;
  error: string | null;
}

export function computeTrappedFocusIndex(
  currentIndex: number,
  totalCount: number,
  shiftKey: boolean,
): number {
  if (totalCount <= 0) return -1;
  if (currentIndex < 0 || currentIndex >= totalCount) {
    return shiftKey ? totalCount - 1 : 0;
  }
  if (shiftKey) {
    return currentIndex === 0 ? totalCount - 1 : currentIndex - 1;
  }
  return currentIndex === totalCount - 1 ? 0 : currentIndex + 1;
}

export function createPendingKeyLock() {
  const keys = new Set<string>();

  return {
    acquire(key: string): boolean {
      if (keys.has(key)) return false;
      keys.add(key);
      return true;
    },
    release(key: string): void {
      keys.delete(key);
    },
    has(key: string): boolean {
      return keys.has(key);
    },
  };
}

function restoreFocus(
  triggerEl: FocusableElementLike | null | undefined,
  fallbackEl?: FocusableElementLike | null,
): void {
  if (triggerEl && triggerEl.isConnected !== false) {
    triggerEl.focus();
    return;
  }
  if (fallbackEl && fallbackEl.isConnected !== false) {
    fallbackEl.focus();
  }
}

export function createConfirmController<T>() {
  let state: ConfirmFlowState<T> = {
    target: null,
    pending: false,
    error: null,
  };
  let inFlight = false;
  let activeTriggerEl: FocusableElementLike | null = null;

  return {
    getState(): ConfirmFlowState<T> {
      return { ...state };
    },

    open(target: T, triggerEl?: FocusableElementLike | null): ConfirmFlowState<T> {
      if (inFlight) {
        return { ...state };
      }
      activeTriggerEl = triggerEl ?? null;
      state = {
        target,
        pending: false,
        error: null,
      };
      return { ...state };
    },

    cancel(
      _reason: 'button' | 'escape' | 'backdrop',
      fallbackEl?: FocusableElementLike | null,
    ): boolean {
      if (inFlight || state.pending) {
        return false;
      }
      const triggerToRestore = activeTriggerEl;
      activeTriggerEl = null;
      state = {
        target: null,
        pending: false,
        error: null,
      };
      restoreFocus(triggerToRestore, fallbackEl);
      return true;
    },

    async confirm(
      executor: (target: T) => Promise<void>,
      fallbackError: string,
      onSuccessFocusFallback?: FocusableElementLike | null,
    ): Promise<{ ok: boolean; duplicate?: boolean; error?: string }> {
      if (inFlight || state.target === null) {
        return { ok: false, duplicate: inFlight };
      }

      const currentTarget = state.target;
      inFlight = true;
      state = {
        target: currentTarget,
        pending: true,
        error: null,
      };

      try {
        await executor(currentTarget);
        const triggerToRestore = activeTriggerEl;
        activeTriggerEl = null;
        inFlight = false;
        state = {
          target: null,
          pending: false,
          error: null,
        };
        restoreFocus(triggerToRestore, onSuccessFocusFallback);
        return { ok: true };
      } catch (err) {
        const message = extractApiErrorMessage(err, fallbackError);
        inFlight = false;
        state = {
          target: currentTarget,
          pending: false,
          error: message,
        };
        return { ok: false, error: message };
      }
    },
  };
}
