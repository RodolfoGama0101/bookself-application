import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { formatUtcCivilDateIso, parseCivilDateLocal, toCivilDateIso } from './civil-date.ts';

test('toCivilDateIso respects America/Sao_Paulo between 21:00 and 23:59 local time', () => {
  // 2026-12-25 22:30:00 in America/Sao_Paulo (UTC-3) is 2026-12-26 01:30:00 UTC.
  const lateEvening = new Date('2026-12-26T01:30:00.000Z');
  assert.equal(toCivilDateIso(lateEvening, 'America/Sao_Paulo'), '2026-12-25');
  assert.equal(formatUtcCivilDateIso(lateEvening), '2026-12-26');
});

test('toCivilDateIso handles invalid date and unknown timezone safely', () => {
  const fallback = toCivilDateIso(new Date('invalid'), 'Invalid/Timezone');
  assert.match(fallback, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(parseCivilDateLocal('2026-02-30'), undefined);
  assert.ok(parseCivilDateLocal('2026-12-25') instanceof Date);
});

test('production source files do not use toISOString().slice(0, 10)', () => {
  const repoRoot = path.resolve(import.meta.dirname, '..', '..', '..');
  const roots = [
    path.join(repoRoot, 'packages', 'shared', 'src'),
    path.join(repoRoot, 'apps', 'web', 'src'),
    path.join(repoRoot, 'apps', 'mobile', 'src'),
    path.join(repoRoot, 'apps', 'mobile', 'app'),
  ];
  const offenders: string[] = [];

  const walk = (dir: string) => {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === 'node_modules' || entry.name === '.next' || entry.name === 'dist') {
          continue;
        }
        walk(fullPath);
      } else if (/\.(ts|tsx)$/.test(entry.name) && !/\.test\.(ts|tsx)$/.test(entry.name)) {
        const text = fs.readFileSync(fullPath, 'utf8');
        if (text.includes('toISOString().slice(0, 10)')) {
          offenders.push(path.relative(repoRoot, fullPath));
        }
      }
    }
  };

  for (const root of roots) walk(root);
  assert.deepEqual(
    offenders,
    [],
    `Unexpected toISOString().slice(0, 10) in: ${offenders.join(', ')}`,
  );
});
