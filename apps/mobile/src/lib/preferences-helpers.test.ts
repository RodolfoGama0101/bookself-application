import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { resolveBibleTranslationDisplay, shouldSyncRemoteTheme } from './preferences-helpers.ts';

describe('Mobile preferences helpers', () => {
  it('syncs remote theme only when profile has updatedAt and no local preference is stored', () => {
    assert.equal(shouldSyncRemoteTheme(false, '2026-12-25T10:00:00Z'), true);
    assert.equal(shouldSyncRemoteTheme(true, '2026-12-25T10:00:00Z'), false);
    assert.equal(shouldSyncRemoteTheme(false, undefined), false);
    assert.equal(shouldSyncRemoteTheme(false, ''), false);
  });

  it('resolves bible translation code and label from user preference with ARC fallback', () => {
    const fallback = resolveBibleTranslationDisplay(undefined);
    assert.equal(fallback.code, 'ARC');
    assert.match(fallback.description, /ARC/);

    const nvi = resolveBibleTranslationDisplay('NVI');
    assert.equal(nvi.code, 'NVI');
    assert.match(nvi.description, /Nova Versão Internacional \(NVI\)/);

    const ntlh = resolveBibleTranslationDisplay('NTLH');
    assert.equal(ntlh.code, 'NTLH');
    assert.match(ntlh.description, /NTLH/);
  });
});
