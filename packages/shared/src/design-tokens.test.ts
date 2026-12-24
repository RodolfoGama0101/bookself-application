import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  COLOR_THEME_IDS,
  COLOR_THEMES,
  DEFAULT_COLOR_THEME,
  DESIGN_TOKENS,
  getStatusTone,
  isColorThemeId,
  normalizeColorThemeId,
  resolveThemeColors,
} from './design-tokens.ts';
import type { MediaStatus } from './media.ts';

describe('DESIGN_TOKENS & theme helpers', () => {
  it('provides matching semantic keys and valid color values for all curated palettes', () => {
    const baseKeys = Object.keys(DESIGN_TOKENS.colors.light).sort();
    const colorPattern = /^(#[0-9A-Fa-f]{6}|rgba?\(.+\))$/;

    assert.equal(DEFAULT_COLOR_THEME, 'papel');
    assert.ok(COLOR_THEME_IDS.length >= 4);

    for (const id of COLOR_THEME_IDS) {
      const meta = COLOR_THEMES[id];
      assert.equal(meta.id, id);
      assert.ok(meta.label.trim().length > 0);
      assert.ok(meta.description.trim().length > 0);
      assert.equal(meta.swatches.light.length, 3);
      assert.equal(meta.swatches.dark.length, 3);
      assert.match(meta.ambientGlow.light, colorPattern);
      assert.match(meta.ambientGlow.dark, colorPattern);

      for (const mode of ['light', 'dark'] as const) {
        const palette = meta.colors[mode];
        assert.deepEqual(Object.keys(palette).sort(), baseKeys);
        for (const key of baseKeys) {
          assert.match(palette[key as keyof typeof palette], colorPattern);
        }
      }
    }
  });

  it('resolves palettes cleanly via resolveThemeColors and guards invalid IDs', () => {
    assert.equal(resolveThemeColors('light').primary, DESIGN_TOKENS.colors.light.primary);
    assert.equal(resolveThemeColors('dark').primary, DESIGN_TOKENS.colors.dark.primary);
    assert.equal(resolveThemeColors('light', 'indigo').primary, '#1D4ED8');
    assert.equal(resolveThemeColors('dark', 'plum').primary, '#C4B5FD');
    assert.equal(isColorThemeId('sage'), true);
    assert.equal(isColorThemeId('unknown-theme'), false);
    assert.equal(normalizeColorThemeId('amber'), 'amber');
    assert.equal(normalizeColorThemeId('invalid'), 'papel');
  });

  it('exposes Papel Neutro core colors, layout metrics, and typography scale', () => {
    assert.equal(DESIGN_TOKENS.colors.light.background, '#FAFAFA');
    assert.equal(DESIGN_TOKENS.colors.light.primary, '#18181B');
    assert.equal(DESIGN_TOKENS.colors.light.feature, '#18181B');
    assert.equal(DESIGN_TOKENS.colors.light.success, '#15803D');
    assert.equal(DESIGN_TOKENS.colors.light.secondary, '#F1F1F3');
    assert.equal(DESIGN_TOKENS.colors.light.secondaryForeground, '#18181B');

    assert.equal(DESIGN_TOKENS.colors.dark.background, '#09090B');
    assert.equal(DESIGN_TOKENS.colors.dark.primary, '#FAFAFA');
    assert.equal(DESIGN_TOKENS.colors.dark.success, '#4ADE80');

    assert.equal(DESIGN_TOKENS.layout.sidebarWidth, 224);
    assert.equal(DESIGN_TOKENS.layout.minTouchTarget, 48);
    assert.equal(DESIGN_TOKENS.layout.maxContentWidth, 960);

    assert.match(DESIGN_TOKENS.typography.fontFamilySans, /Plus Jakarta Sans/);
    assert.equal(DESIGN_TOKENS.typography.fontFamilySerif, DESIGN_TOKENS.typography.fontFamilySans);

    assert.equal(DESIGN_TOKENS.typography.scale.displayLg.family, 'sans');
    assert.equal(DESIGN_TOKENS.typography.scale.bodyMd.family, 'sans');
    assert.equal(DESIGN_TOKENS.typography.scale.labelLg.family, 'sans');
    assert.equal(DESIGN_TOKENS.typography.scale.labelLg.tabularNums, true);
    assert.equal(DESIGN_TOKENS.typography.scale.labelMd.tabularNums, true);
    assert.equal(DESIGN_TOKENS.typography.scale.labelSm.tabularNums, true);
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
