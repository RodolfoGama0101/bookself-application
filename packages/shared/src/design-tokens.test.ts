import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { DESIGN_TOKENS, getStatusTone, resolveThemeColors } from './design-tokens.ts';
import type { MediaStatus } from './media.ts';

describe('DESIGN_TOKENS & theme helpers', () => {
  it('provides matching semantic keys and valid color values for light and dark themes', () => {
    const lightKeys = Object.keys(DESIGN_TOKENS.colors.light).sort();
    const darkKeys = Object.keys(DESIGN_TOKENS.colors.dark).sort();

    assert.deepEqual(lightKeys, darkKeys);

    const colorPattern = /^(#[0-9A-Fa-f]{6}|rgba?\(.+\))$/;
    for (const key of lightKeys) {
      const lightValue = DESIGN_TOKENS.colors.light[key as keyof typeof DESIGN_TOKENS.colors.light];
      const darkValue = DESIGN_TOKENS.colors.dark[key as keyof typeof DESIGN_TOKENS.colors.dark];
      assert.match(lightValue, colorPattern);
      assert.match(darkValue, colorPattern);
    }
  });

  it('resolves palettes cleanly via resolveThemeColors', () => {
    assert.equal(resolveThemeColors('light').primary, DESIGN_TOKENS.colors.light.primary);
    assert.equal(resolveThemeColors('dark').primary, DESIGN_TOKENS.colors.dark.primary);
  });

  it('maps every MediaStatus to a semantic status tone', () => {
    const statuses: MediaStatus[] = ['planned', 'in_progress', 'completed', 'paused', 'dropped'];
    const expected = {
      planned: 'muted',
      in_progress: 'primary',
      completed: 'success',
      paused: 'warning',
      dropped: 'destructive',
    } as const;

    for (const status of statuses) {
      assert.equal(getStatusTone(status), expected[status]);
    }
  });
});
