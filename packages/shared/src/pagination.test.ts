import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  DEFAULT_LIBRARY_PAGE_SIZE,
  matchesSearchTokens,
  mergeUniqueById,
  normalizeSearchText,
  paginateLocalSlice,
  sortLibraryItemsDesc,
  tokenizeSearchQuery,
} from './pagination.ts';

describe('library pagination and search helpers', () => {
  it('normalizes accents and matches multi-word prefixes across fields', () => {
    assert.equal(normalizeSearchText('Confissões — Agostinho!'), 'confissoes agostinho');
    const tokens = tokenizeSearchQuery('  Confissoes   agost confissoes ');
    assert.deepEqual(tokens, ['confissoes', 'agost']);
    assert.equal(matchesSearchTokens(tokens, ['Confissões', 'Agostinho de Hipona']), true);
    assert.equal(matchesSearchTokens(tokens, ['Confissões', 'Tomás de Aquino']), false);
  });

  it('paginates >100 items with identical titles and timestamps without duplicates or omissions', () => {
    const sameTs = '2026-12-04T12:00:00.000Z';
    type TestRecord = { id: string; title: string; updatedAt: string };
    const records: TestRecord[] = Array.from({ length: 105 }, (_, i) => ({
      id: `book-${String(i).padStart(3, '0')}`,
      title: 'Título Idêntico',
      updatedAt: i < 25 ? sameTs : new Date(Date.UTC(2026, 11, 4, 12, 0, i)).toISOString(),
    }));

    const collected: TestRecord[] = [];
    let cursor: string | null = null;
    while (true) {
      const page: { items: TestRecord[]; nextCursor: string | null } = paginateLocalSlice(
        records,
        DEFAULT_LIBRARY_PAGE_SIZE,
        cursor,
      );
      collected.push(...page.items);
      if (!page.nextCursor) break;
      cursor = page.nextCursor;
    }

    assert.equal(collected.length, 105);
    assert.equal(new Set(collected.map((item) => item.id)).size, 105);
    assert.deepEqual(
      collected.map((item) => item.id),
      sortLibraryItemsDesc(records).map((item) => item.id),
    );
  });

  it('merges incoming pages while deduplicating repeated IDs', () => {
    const merged = mergeUniqueById(
      [
        { id: '1', title: 'A' },
        { id: '2', title: 'B' },
      ],
      [
        { id: '2', title: 'B-dup' },
        { id: '3', title: 'C' },
      ],
    );
    assert.deepEqual(
      merged.map((item) => item.id),
      ['1', '2', '3'],
    );
  });
});
