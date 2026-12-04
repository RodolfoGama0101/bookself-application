import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  computeTrappedFocusIndex,
  createConfirmController,
  createPendingKeyLock,
  type FocusableElementLike,
} from './confirm-action.ts';

function createMockFocusable(connected = true): FocusableElementLike & {
  focusCount: number;
  setConnected(next: boolean): void;
} {
  let isConnected = connected;
  const el = {
    focusCount: 0,
    get isConnected() {
      return isConnected;
    },
    setConnected(next: boolean) {
      isConnected = next;
    },
    focus() {
      el.focusCount += 1;
    },
  };
  return el;
}

describe('computeTrappedFocusIndex', () => {
  it('wraps forward and backward focus inside dialog boundaries', () => {
    assert.equal(computeTrappedFocusIndex(-1, 0, false), -1);
    assert.equal(computeTrappedFocusIndex(0, 3, false), 1);
    assert.equal(computeTrappedFocusIndex(2, 3, false), 0);
    assert.equal(computeTrappedFocusIndex(0, 3, true), 2);
    assert.equal(computeTrappedFocusIndex(2, 3, true), 1);
    assert.equal(computeTrappedFocusIndex(-1, 3, false), 0);
    assert.equal(computeTrappedFocusIndex(-1, 3, true), 2);
  });
});

describe('createPendingKeyLock', () => {
  it('prevents concurrent duplicate submissions and releases cleanly', () => {
    const lock = createPendingKeyLock();
    assert.equal(lock.acquire('clear:GEN'), true);
    assert.equal(lock.has('clear:GEN'), true);
    assert.equal(lock.acquire('clear:GEN'), false);
    assert.equal(lock.acquire('clear:EXO'), true);
    lock.release('clear:GEN');
    assert.equal(lock.has('clear:GEN'), false);
    assert.equal(lock.acquire('clear:GEN'), true);
  });
});

describe('createConfirmController', () => {
  it('preserves record and restores trigger focus on cancel via button, escape, or backdrop', () => {
    const records = ['book-1', 'book-2'];
    const controller = createConfirmController<string>();
    const trigger = createMockFocusable();

    for (const reason of ['button', 'escape', 'backdrop'] as const) {
      const opened = controller.open('book-1', trigger);
      assert.equal(opened.target, 'book-1');
      assert.equal(opened.pending, false);

      const closed = controller.cancel(reason);
      assert.equal(closed, true);
      assert.equal(controller.getState().target, null);
      assert.deepEqual(records, ['book-1', 'book-2']);
    }

    assert.equal(trigger.focusCount, 3);
  });

  it('blocks duplicate confirmations and cancel while request is pending', async () => {
    const controller = createConfirmController<{ id: string }>();
    const trigger = createMockFocusable();
    const fallback = createMockFocusable();
    controller.open({ id: 'plan-1' }, trigger);

    let calls = 0;
    let resolveRequest!: () => void;
    const executor = () => {
      calls += 1;
      return new Promise<void>((resolve) => {
        resolveRequest = resolve;
      });
    };

    const firstPromise = controller.confirm(executor, 'Erro', fallback);
    const secondResult = await controller.confirm(executor, 'Erro', fallback);

    assert.deepEqual(secondResult, { ok: false, duplicate: true });
    assert.equal(calls, 1);
    assert.equal(controller.getState().pending, true);
    assert.equal(controller.cancel('escape', fallback), false);
    assert.equal(controller.cancel('backdrop', fallback), false);
    assert.equal(controller.cancel('button', fallback), false);

    trigger.setConnected(false);
    resolveRequest();

    const firstResult = await firstPromise;
    assert.deepEqual(firstResult, { ok: true });
    assert.equal(controller.getState().target, null);
    assert.equal(trigger.focusCount, 0);
    assert.equal(fallback.focusCount, 1);
  });

  it('keeps dialog open with error on network failure, preserves records, and allows retry or cancel', async () => {
    let records = ['media-1', 'media-2'];
    const controller = createConfirmController<string>();
    const trigger = createMockFocusable();
    const fallback = createMockFocusable();
    controller.open('media-1', trigger);

    const failure = await controller.confirm(
      async () => {
        throw new Error('Falha de rede ao remover mídia');
      },
      'Erro padrão',
      fallback,
    );

    assert.deepEqual(failure, { ok: false, error: 'Falha de rede ao remover mídia' });
    assert.equal(controller.getState().target, 'media-1');
    assert.equal(controller.getState().pending, false);
    assert.equal(controller.getState().error, 'Falha de rede ao remover mídia');
    assert.deepEqual(records, ['media-1', 'media-2']);

    // Cancel after failure restores focus and keeps records intact
    assert.equal(controller.cancel('escape', fallback), true);
    assert.equal(trigger.focusCount, 1);
    assert.deepEqual(records, ['media-1', 'media-2']);

    // Re-open and retry succeeds
    controller.open('media-1', trigger);
    const success = await controller.confirm(
      async (id) => {
        records = records.filter((item) => item !== id);
      },
      'Erro padrão',
      fallback,
    );
    assert.deepEqual(success, { ok: true });
    assert.deepEqual(records, ['media-2']);
  });
});
