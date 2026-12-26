import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { abortableDelay, isAbortError, retryOnRateLimit, sha256Hex } from './import-runner.ts';
import { SyncMutationError } from './sync.ts';

describe('import-runner helpers', () => {
  it('computes sha256 hex digest deterministically', async () => {
    const digest = await sha256Hex('bookself');
    assert.equal(digest.length, 64);
    assert.equal(digest, await sha256Hex('bookself'));
  });

  it('detects abort errors and cancels abortableDelay', async () => {
    const controller = new AbortController();
    const promise = abortableDelay(5000, controller.signal);
    controller.abort();
    await assert.rejects(promise, (err: unknown) => isAbortError(err));
  });

  it('retries on 429 SyncMutationError and succeeds', async () => {
    let attempts = 0;
    const result = await retryOnRateLimit(
      async () => {
        attempts += 1;
        if (attempts === 1) {
          throw new SyncMutationError('Too many requests', {
            kind: 'rate_limit',
            status: 429,
            retryAfterSeconds: 1,
            recoverable: true,
          });
        }
        return 'ok';
      },
      { maxRetries: 1 },
    );
    assert.equal(result, 'ok');
    assert.equal(attempts, 2);
  });
});
