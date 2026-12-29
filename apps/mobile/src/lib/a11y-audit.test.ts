import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { findJsxOpeningTags, hasJsxAttribute, hasJsxSpread } from '@bookself/shared';

const MOBILE_ROOT_DIR = fileURLToPath(new URL('../..', import.meta.url));
const SCAN_DIRS = [path.join(MOBILE_ROOT_DIR, 'app'), path.join(MOBILE_ROOT_DIR, 'src')];

function collectTsxFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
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

describe('mobile TSX accessibility audit', () => {
  const files = SCAN_DIRS.flatMap(collectTsxFiles);

  it('discovers mobile TSX source files', () => {
    assert.ok(files.length > 0, 'Expected at least one TSX file under apps/mobile');
  });

  it('checks accessibility roles and labels on native controls', () => {
    const violations: string[] = [];

    for (const filePath of files) {
      const relPath = path.relative(MOBILE_ROOT_DIR, filePath).replaceAll('\\', '/');
      const source = fs.readFileSync(filePath, 'utf8');

      for (const tag of findJsxOpeningTags(source, 'Pressable')) {
        if (hasJsxSpread(tag.text)) continue;
        if (!hasJsxAttribute(tag.text, 'accessibilityRole')) {
          violations.push(`${relPath}:${tag.line} <Pressable> missing accessibilityRole`);
        }
      }

      for (const [component, attribute] of [
        ['ProgressBar', 'label'],
        ['SwitchField', 'label'],
        ['Checkbox', 'accessibilityLabel'],
      ] as const) {
        for (const tag of findJsxOpeningTags(source, component)) {
          if (hasJsxSpread(tag.text)) continue;
          if (!hasJsxAttribute(tag.text, attribute)) {
            violations.push(
              `${relPath}:${tag.line} <${component}> missing required ${attribute} prop`,
            );
          }
        }
      }
    }

    assert.deepEqual(violations, []);
  });

  it('ensures Sheet wraps content in KeyboardAvoidingView and allows backdrop close', () => {
    const sheetSource = fs.readFileSync(
      path.join(MOBILE_ROOT_DIR, 'src', 'components', 'ui', 'sheet.tsx'),
      'utf8',
    );
    assert.ok(
      sheetSource.includes('KeyboardAvoidingView'),
      'Sheet must wrap modal content in KeyboardAvoidingView',
    );
    assert.ok(
      sheetSource.includes('onPress={onClose}'),
      'Sheet backdrop must support dismissing via onPress={onClose}',
    );
  });

  it('prevents FilterChip from collapsing inside horizontal ScrollViews on Android', () => {
    const chipSource = fs.readFileSync(
      path.join(MOBILE_ROOT_DIR, 'src', 'components', 'ui', 'filter-chip.tsx'),
      'utf8',
    );
    assert.ok(
      !/maxWidth\s*:\s*['"]100%['"]/.test(chipSource),
      "FilterChip must not set maxWidth: '100%' (collapses pills inside horizontal ScrollViews on Android)",
    );
  });

  it('ensures read Bible chapters pair successSubtle with successForeground contrast', () => {
    const checkboxSource = fs.readFileSync(
      path.join(MOBILE_ROOT_DIR, 'src', 'components', 'ui', 'checkbox.tsx'),
      'utf8',
    );
    const bibleSource = fs.readFileSync(
      path.join(MOBILE_ROOT_DIR, 'app', '(tabs)', 'bible.tsx'),
      'utf8',
    );
    assert.ok(
      checkboxSource.includes('colors.successForeground'),
      'Checkbox must use colors.successForeground for the success tone',
    );
    const checkboxTags = findJsxOpeningTags(bibleSource, 'Checkbox');
    assert.ok(checkboxTags.length > 0, 'Expected at least one <Checkbox> in bible.tsx');
    for (const tag of checkboxTags) {
      assert.ok(
        tag.text.includes('tone="success"'),
        `bible.tsx:${tag.line} <Checkbox> must pass tone="success" for readable read-chapter contrast`,
      );
    }
  });

  it('uses custom StackHeader with resolveSafeTopInset to prevent Android status bar overlap', () => {
    const layoutSource = fs.readFileSync(path.join(MOBILE_ROOT_DIR, 'app', '_layout.tsx'), 'utf8');
    const stackHeaderSource = fs.readFileSync(
      path.join(MOBILE_ROOT_DIR, 'src', 'components', 'ui', 'stack-header.tsx'),
      'utf8',
    );
    const screenSource = fs.readFileSync(
      path.join(MOBILE_ROOT_DIR, 'src', 'components', 'ui', 'screen.tsx'),
      'utf8',
    );
    assert.ok(
      layoutSource.includes('<StackHeader'),
      '_layout.tsx must render <StackHeader> in pushHeaderOptions instead of the native Android toolbar',
    );
    assert.ok(
      stackHeaderSource.includes('resolveSafeTopInset'),
      'stack-header.tsx must use resolveSafeTopInset for Android status bar padding',
    );
    assert.ok(
      screenSource.includes('resolveSafeTopInset'),
      'screen.tsx must use resolveSafeTopInset for top safe-area padding',
    );
  });
});
