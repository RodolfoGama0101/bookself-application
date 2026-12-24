import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  describeRating,
  findJsxOpeningTags,
  getAccountLinkLabel,
  getChapterButtonLabel,
  getContrastRatio,
  getRatingStarLabel,
  getRelativeLuminance,
  hasJsxAttribute,
  hasJsxSpread,
  WCAG_AA_NON_TEXT_CONTRAST,
  WCAG_AA_TEXT_CONTRAST,
} from './accessibility.ts';
import { COLOR_THEME_IDS, COLOR_THEMES, type ResolvedTheme } from './design-tokens.ts';

describe('accessibility helpers', () => {
  it('computes relative luminance and contrast ratio for hex colors', () => {
    assert.equal(getRelativeLuminance('#000000'), 0);
    assert.equal(getRelativeLuminance('#FFFFFF'), 1);
    assert.equal(Math.round(getContrastRatio('#000000', '#FFFFFF')), 21);
    assert.throws(() => getRelativeLuminance('red'), /Invalid hex color/);
  });

  it('describes ratings with singular and plural grammar', () => {
    assert.equal(describeRating(null), 'Sem avaliação');
    assert.equal(describeRating(0), 'Sem avaliação');
    assert.equal(describeRating(1), '1 de 5 estrelas');
    assert.equal(describeRating(4), '4 de 5 estrelas');
  });

  it('builds accessible star labels for selection and removal', () => {
    assert.equal(getRatingStarLabel(1, null), 'Avaliar com 1 estrela');
    assert.equal(getRatingStarLabel(3, 1), 'Avaliar com 3 estrelas');
    assert.equal(getRatingStarLabel(1, 1), 'Remover avaliação de 1 estrela');
    assert.equal(getRatingStarLabel(5, 5), 'Remover avaliação de 5 estrelas');
  });

  it('formats chapter and account link labels across auth modes', () => {
    assert.equal(getChapterButtonLabel('Gênesis', 12), 'Gênesis, capítulo 12');
    assert.equal(
      getAccountLinkLabel({ authMode: 'firebase', email: 'ana@example.com', uid: 'u1' }),
      'Conta: ana@example.com',
    );
    assert.equal(
      getAccountLinkLabel({ authMode: 'firebase', email: null, uid: 'uid-99' }),
      'Conta: uid-99',
    );
    assert.equal(
      getAccountLinkLabel({ authMode: 'dev', devUid: 'dev-user' }),
      'Conta em modo de desenvolvimento (dev-user)',
    );
    assert.equal(getAccountLinkLabel({ authMode: 'unauthenticated' }), 'Entrar na conta');
  });

  it('parses multiline JSX opening tags with arrow functions and > inside strings', () => {
    const sample = [
      '<div>',
      '  <Button',
      '    type="button"',
      '    title="1 > 0"',
      '    onClick={() => handleOpen()}',
      '    aria-label="Abrir"',
      '  >',
      '    Ok',
      '  </Button>',
      '  <Button {...props} />',
      '</div>',
    ].join('\n');

    const tags = findJsxOpeningTags(sample, 'Button');
    assert.equal(tags.length, 2);
    assert.equal(tags[0]?.line, 2);
    assert.equal(hasJsxAttribute(tags[0]!.text, 'type'), true);
    assert.equal(hasJsxAttribute(tags[0]!.text, 'aria-label'), true);
    assert.equal(hasJsxAttribute(tags[0]!.text, 'disabled'), false);
    assert.equal(hasJsxSpread(tags[0]!.text), false);

    assert.equal(tags[1]?.line, 10);
    assert.equal(hasJsxSpread(tags[1]!.text), true);
  });
});

describe('DESIGN_TOKENS WCAG 2.2 AA contrast', () => {
  const themes: ResolvedTheme[] = ['light', 'dark'];

  for (const colorThemeId of COLOR_THEME_IDS) {
    const meta = COLOR_THEMES[colorThemeId];
    for (const theme of themes) {
      const palette = meta.colors[theme];

      const textPairs = [
        ['foreground', 'background'],
        ['foreground', 'card'],
        ['mutedForeground', 'background'],
        ['mutedForeground', 'card'],
        ['mutedForeground', 'muted'],
        ['mutedForeground', 'surfaceSubtle'],
        ['primaryForeground', 'primary'],
        ['primaryForeground', 'primaryHover'],
        ['primary', 'background'],
        ['primary', 'card'],
        ['success', 'background'],
        ['success', 'card'],
        ['secondaryForeground', 'secondary'],
        ['accentForeground', 'accent'],
        ['successForeground', 'successSubtle'],
        ['warningForeground', 'warningSubtle'],
        ['destructiveForeground', 'destructiveSubtle'],
        ['infoForeground', 'infoSubtle'],
        ['featureForeground', 'feature'],
        ['featureMuted', 'feature'],
        ['featureAccent', 'feature'],
      ] as const;

      it(`${colorThemeId} (${theme}) meets WCAG AA text contrast (>= ${WCAG_AA_TEXT_CONTRAST}:1)`, () => {
        for (const [fgKey, bgKey] of textPairs) {
          const ratio = getContrastRatio(palette[fgKey], palette[bgKey]);
          assert.ok(
            ratio >= WCAG_AA_TEXT_CONTRAST,
            `${colorThemeId} ${theme} ${fgKey} (${palette[fgKey]}) on ${bgKey} (${palette[bgKey]}) has contrast ${ratio.toFixed(2)}:1 (< ${WCAG_AA_TEXT_CONTRAST}:1)`,
          );
        }
      });

      const nonTextPairs = [
        ['ring', 'background'],
        ['ring', 'card'],
        ['input', 'background'],
        ['input', 'card'],
      ] as const;

      it(`${colorThemeId} (${theme}) meets WCAG AA non-text focus contrast (>= ${WCAG_AA_NON_TEXT_CONTRAST}:1)`, () => {
        for (const [fgKey, bgKey] of nonTextPairs) {
          const ratio = getContrastRatio(palette[fgKey], palette[bgKey]);
          assert.ok(
            ratio >= WCAG_AA_NON_TEXT_CONTRAST,
            `${colorThemeId} ${theme} ${fgKey} (${palette[fgKey]}) on ${bgKey} (${palette[bgKey]}) has contrast ${ratio.toFixed(2)}:1 (< ${WCAG_AA_NON_TEXT_CONTRAST}:1)`,
          );
        }
      });
    }
  }
});
