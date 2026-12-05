export const WCAG_AA_TEXT_CONTRAST = 4.5;
export const WCAG_AA_NON_TEXT_CONTRAST = 3;

const HEX_COLOR_RE = /^#([0-9A-Fa-f]{6})$/;

function linearizeChannel(channelByte: number): number {
  const srgb = channelByte / 255;
  return srgb <= 0.03928 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
}

/**
 * Computes WCAG 2.x relative luminance for a `#RRGGBB` color string.
 */
export function getRelativeLuminance(hex: string): number {
  const match = HEX_COLOR_RE.exec(hex.trim());
  if (!match?.[1]) {
    throw new Error(`Invalid hex color "${hex}": expected #RRGGBB format`);
  }
  const value = match[1];
  const r = linearizeChannel(Number.parseInt(value.slice(0, 2), 16));
  const g = linearizeChannel(Number.parseInt(value.slice(2, 4), 16));
  const b = linearizeChannel(Number.parseInt(value.slice(4, 6), 16));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/**
 * Computes the WCAG 2.x contrast ratio between two `#RRGGBB` colors.
 */
export function getContrastRatio(foregroundHex: string, backgroundHex: string): number {
  const l1 = getRelativeLuminance(foregroundHex);
  const l2 = getRelativeLuminance(backgroundHex);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

export function describeRating(value: number | null, max = 5): string {
  if (value === null || value <= 0) {
    return 'Sem avaliação';
  }
  const unit = max === 1 ? 'estrela' : 'estrelas';
  return `${value} de ${max} ${unit}`;
}

export function getRatingStarLabel(star: number, current: number | null): string {
  const unit = star === 1 ? 'estrela' : 'estrelas';
  if (current === star) {
    return `Remover avaliação de ${star} ${unit}`;
  }
  return `Avaliar com ${star} ${unit}`;
}

export function getChapterButtonLabel(bookName: string, chapter: number): string {
  return `${bookName}, capítulo ${chapter}`;
}

export interface AccountLinkLabelInput {
  authMode: 'firebase' | 'dev' | 'demo';
  email?: string | null;
  uid?: string | null;
  devUid?: string | null;
}

export function getAccountLinkLabel(input: AccountLinkLabelInput): string {
  if (input.authMode === 'firebase') {
    const identity = input.email?.trim() || input.uid?.trim() || 'usuário autenticado';
    return `Conta: ${identity}`;
  }
  if (input.authMode === 'dev') {
    const devUid = input.devUid?.trim() || 'local';
    return `Conta em modo de desenvolvimento (${devUid})`;
  }
  return 'Entrar na conta (modo demonstração)';
}

export interface JsxOpeningTagMatch {
  line: number;
  text: string;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function countNewlinesBefore(source: string, index: number): number {
  let line = 1;
  for (let i = 0; i < index; i += 1) {
    if (source.charCodeAt(i) === 10) {
      line += 1;
    }
  }
  return line;
}

/**
 * Finds JSX opening/self-closing tags for `tagName`, skipping `>` inside `{...}`
 * expressions (such as arrow functions) or top-level quoted attributes.
 */
export function findJsxOpeningTags(source: string, tagName: string): JsxOpeningTagMatch[] {
  const results: JsxOpeningTagMatch[] = [];
  const prefix = `<${tagName}`;
  let searchFrom = 0;

  while (searchFrom < source.length) {
    const idx = source.indexOf(prefix, searchFrom);
    if (idx === -1) break;

    const afterName = source[idx + prefix.length];
    if (
      afterName !== undefined &&
      afterName !== ' ' &&
      afterName !== '\t' &&
      afterName !== '\n' &&
      afterName !== '\r' &&
      afterName !== '>' &&
      afterName !== '/'
    ) {
      searchFrom = idx + prefix.length;
      continue;
    }

    let cursor = idx + prefix.length;
    let braceDepth = 0;
    let quote: '"' | "'" | null = null;
    let escaped = false;
    let closedAt = -1;

    while (cursor < source.length) {
      const ch = source[cursor]!;
      if (quote !== null) {
        if (escaped) {
          escaped = false;
        } else if (ch === '\\') {
          escaped = true;
        } else if (ch === quote) {
          quote = null;
        }
        cursor += 1;
        continue;
      }

      if (braceDepth === 0) {
        if (ch === '"' || ch === "'") {
          quote = ch;
        } else if (ch === '{') {
          braceDepth = 1;
        } else if (ch === '>') {
          closedAt = cursor;
          break;
        }
      } else {
        if (ch === '{') {
          braceDepth += 1;
        } else if (ch === '}') {
          braceDepth -= 1;
        }
      }
      cursor += 1;
    }

    if (closedAt === -1) {
      break;
    }

    results.push({
      line: countNewlinesBefore(source, idx),
      text: source.slice(idx, closedAt + 1),
    });
    searchFrom = closedAt + 1;
  }

  return results;
}

export function hasJsxAttribute(tagText: string, name: string): boolean {
  const escaped = escapeRegExp(name);
  const pattern = new RegExp(`[\\s{]${escaped}(=|\\s|/|>|$)`);
  return pattern.test(tagText);
}

export function hasJsxSpread(tagText: string): boolean {
  return /\{\s*\.\.\./.test(tagText);
}
