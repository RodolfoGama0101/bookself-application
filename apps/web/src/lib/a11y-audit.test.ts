import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { findJsxOpeningTags, hasJsxAttribute, hasJsxSpread } from '@bookself/shared';

const WEB_SRC_DIR = fileURLToPath(new URL('..', import.meta.url));

function collectTsxFiles(dir: string): string[] {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectTsxFiles(fullPath));
    } else if (entry.isFile() && entry.name.endsWith('.tsx')) {
      files.push(fullPath);
    }
  }
  return files.sort();
}

describe('web TSX accessibility audit', () => {
  const files = collectTsxFiles(WEB_SRC_DIR);

  it('discovers web TSX source files', () => {
    assert.ok(files.length > 0, 'Expected at least one TSX file under apps/web/src');
  });

  it('enforces accessible names, button types, form labels, image alts, and progress labels', () => {
    const violations: string[] = [];

    for (const filePath of files) {
      const relPath = path.relative(WEB_SRC_DIR, filePath).replaceAll('\\', '/');
      const source = fs.readFileSync(filePath, 'utf8');

      for (const tag of findJsxOpeningTags(source, 'Button')) {
        if (hasJsxSpread(tag.text)) continue;
        if (
          /size\s*=\s*["']icon["']/.test(tag.text) &&
          !hasJsxAttribute(tag.text, 'aria-label') &&
          !hasJsxAttribute(tag.text, 'aria-labelledby')
        ) {
          violations.push(
            `${relPath}:${tag.line} <Button size="icon"> missing aria-label/labelledby`,
          );
        }
      }

      for (const tag of findJsxOpeningTags(source, 'button')) {
        if (hasJsxSpread(tag.text)) continue;
        if (!hasJsxAttribute(tag.text, 'type')) {
          violations.push(`${relPath}:${tag.line} <button> missing explicit type attribute`);
        }
      }

      for (const controlTag of [
        'Input',
        'SelectTrigger',
        'Checkbox',
        'Textarea',
        'input',
        'select',
        'textarea',
      ]) {
        for (const tag of findJsxOpeningTags(source, controlTag)) {
          if (hasJsxSpread(tag.text)) continue;
          if (
            !hasJsxAttribute(tag.text, 'id') &&
            !hasJsxAttribute(tag.text, 'aria-label') &&
            !hasJsxAttribute(tag.text, 'aria-labelledby')
          ) {
            violations.push(
              `${relPath}:${tag.line} <${controlTag}> missing id, aria-label, or aria-labelledby`,
            );
          }
        }
      }

      for (const tag of findJsxOpeningTags(source, 'img')) {
        if (hasJsxSpread(tag.text)) continue;
        if (!hasJsxAttribute(tag.text, 'alt')) {
          violations.push(`${relPath}:${tag.line} <img> missing alt attribute`);
        }
      }

      for (const nonInteractive of ['div', 'span']) {
        for (const tag of findJsxOpeningTags(source, nonInteractive)) {
          if (hasJsxSpread(tag.text)) continue;
          if (
            hasJsxAttribute(tag.text, 'onClick') &&
            !/aria-hidden\s*=\s*["']true["']/.test(tag.text) &&
            !hasJsxAttribute(tag.text, 'aria-hidden')
          ) {
            violations.push(
              `${relPath}:${tag.line} <${nonInteractive} onClick> must be a native button/link or aria-hidden="true"`,
            );
          }
        }
      }

      for (const tag of findJsxOpeningTags(source, 'Progress')) {
        if (hasJsxSpread(tag.text)) continue;
        if (!hasJsxAttribute(tag.text, 'label')) {
          violations.push(`${relPath}:${tag.line} <Progress> missing required label prop`);
        }
      }
    }

    assert.deepEqual(violations, []);
  });

  it('enforces shadcn/ui components instead of raw native controls outside components/ui', () => {
    const violations: string[] = [];

    for (const filePath of files) {
      const relPath = path.relative(WEB_SRC_DIR, filePath).replaceAll('\\', '/');
      if (relPath.startsWith('components/ui/')) continue;

      const source = fs.readFileSync(filePath, 'utf8');

      if (/native-select|NativeSelect/.test(source)) {
        violations.push(`${relPath}: must use shadcn/ui Select instead of NativeSelect`);
      }

      for (const rawTag of ['button', 'input', 'select', 'textarea']) {
        for (const tag of findJsxOpeningTags(source, rawTag)) {
          violations.push(
            `${relPath}:${tag.line} raw <${rawTag}> is forbidden outside components/ui; use shadcn/ui component`,
          );
        }
      }
    }

    assert.deepEqual(violations, []);
  });
});
