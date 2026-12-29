import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { resolveSafeTopInset } from './safe-area-helpers.ts';

describe('resolveSafeTopInset', () => {
  it('prefers insetsTop on Android when larger than statusBarHeight', () => {
    assert.equal(
      resolveSafeTopInset({ insetsTop: 42, platformOs: 'android', statusBarHeight: 28 }),
      42,
    );
  });

  it('falls back to statusBarHeight on Android when insetsTop is 0', () => {
    assert.equal(
      resolveSafeTopInset({ insetsTop: 0, platformOs: 'android', statusBarHeight: 36 }),
      36,
    );
  });

  it('handles missing or null statusBarHeight on Android', () => {
    assert.equal(
      resolveSafeTopInset({ insetsTop: 0, platformOs: 'android', statusBarHeight: null }),
      0,
    );
    assert.equal(resolveSafeTopInset({ insetsTop: 24, platformOs: 'android' }), 24);
  });

  it('uses clamped insetsTop on iOS and web', () => {
    assert.equal(
      resolveSafeTopInset({ insetsTop: 47, platformOs: 'ios', statusBarHeight: 60 }),
      47,
    );
    assert.equal(resolveSafeTopInset({ insetsTop: 0, platformOs: 'web', statusBarHeight: 24 }), 0);
    assert.equal(resolveSafeTopInset({ insetsTop: -10, platformOs: 'ios' }), 0);
  });
});
