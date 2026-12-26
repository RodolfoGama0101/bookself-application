import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  markOnboardingSeen,
  MOBILE_ONBOARDING_STORAGE_KEY,
  readOnboardingSeen,
  readSyncOnboardingSeen,
  resetOnboardingSeen,
} from './onboarding.ts';

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    async getItem(key: string) {
      return map.get(key) ?? null;
    },
    async setItem(key: string, value: string) {
      map.set(key, value);
    },
    async removeItem(key: string) {
      map.delete(key);
    },
    getSync(key: string) {
      return map.get(key) ?? null;
    },
    setSync(key: string, value: string) {
      map.set(key, value);
    },
    removeSync(key: string) {
      map.delete(key);
    },
  };
}

describe('mobile onboarding persistence', () => {
  it('defaults to false before onboarding is completed', async () => {
    const store = createMemoryStorage();
    assert.equal(await readOnboardingSeen(store, undefined), false);
    assert.equal(readSyncOnboardingSeen(undefined), null);
  });

  it('persists completion and resets cleanly', async () => {
    const store = createMemoryStorage();
    const webMock = {
      getItem: (k: string) => store.getSync(k),
      setItem: (k: string, v: string) => store.setSync(k, v),
      removeItem: (k: string) => store.removeSync(k),
    } as Storage;

    await markOnboardingSeen(store, webMock);
    assert.equal(store.getSync(MOBILE_ONBOARDING_STORAGE_KEY), 'true');
    assert.equal(readSyncOnboardingSeen(webMock), true);
    assert.equal(await readOnboardingSeen(store, webMock), true);

    await resetOnboardingSeen(store, webMock);
    assert.equal(readSyncOnboardingSeen(webMock), null);
    assert.equal(await readOnboardingSeen(store, webMock), false);
  });
});
