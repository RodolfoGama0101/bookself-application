import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  applyPendingChaptersToMap,
  BIBLE_TOGGLE_MAX_CHAPTERS_PER_REQUEST,
  buildChapterToggleChunks,
  chunkToPendingMap,
  countPendingChapters,
  mergePendingChapterMaps,
  recordChapterToggles,
} from './bible-toggle-queue.ts';

describe('bible-toggle-queue', () => {
  it('coalesces rapid toggles in the same book into a single sorted request', () => {
    let pending = {};
    pending = recordChapterToggles(pending, [{ bookCode: 'EXO', chapters: [3] }], true);
    pending = recordChapterToggles(pending, [{ bookCode: 'EXO', chapters: [1] }], true);
    pending = recordChapterToggles(pending, [{ bookCode: 'EXO', chapters: [2, 3] }], true);

    assert.equal(countPendingChapters(pending), 3);
    assert.deepEqual(buildChapterToggleChunks(pending), [
      { kind: 'single', bookCode: 'EXO', chapters: [1, 2, 3], completed: true },
    ]);
  });

  it('cancels out toggles that return a chapter to its confirmed baseline state', () => {
    const baseline = { EXO: [1, 2] };
    let pending = {};
    // Mark 3 -> pending { EXO: { 3: true } }
    pending = recordChapterToggles(pending, [{ bookCode: 'EXO', chapters: [3] }], true, baseline);
    assert.equal(countPendingChapters(pending), 1);
    // Unmark 3 before flush -> cancels out!
    pending = recordChapterToggles(pending, [{ bookCode: 'EXO', chapters: [3] }], false, baseline);
    assert.equal(countPendingChapters(pending), 0);
    assert.deepEqual(buildChapterToggleChunks(pending), []);

    // Unmark 2 then re-mark 2 -> cancels out!
    pending = recordChapterToggles(pending, [{ bookCode: 'EXO', chapters: [2] }], false, baseline);
    pending = recordChapterToggles(pending, [{ bookCode: 'EXO', chapters: [2] }], true, baseline);
    assert.equal(countPendingChapters(pending), 0);
  });

  it('splits mixed complete/unmark intents across multiple books cleanly', () => {
    let pending = {};
    pending = recordChapterToggles(pending, [{ bookCode: 'EXO', chapters: [2, 1] }], true);
    pending = recordChapterToggles(pending, [{ bookCode: 'GEN', chapters: [5] }], true);
    pending = recordChapterToggles(pending, [{ bookCode: 'EXO', chapters: [3] }], false);

    assert.deepEqual(buildChapterToggleChunks(pending), [
      {
        kind: 'batch',
        items: [
          { bookCode: 'GEN', chapters: [5] },
          { bookCode: 'EXO', chapters: [1, 2] },
        ],
        completed: true,
      },
      {
        kind: 'single',
        bookCode: 'EXO',
        chapters: [3],
        completed: false,
      },
    ]);
  });

  it('chunks batches larger than the API limit of 150 chapters', () => {
    const manyChapters = Array.from({ length: 150 }, (_, i) => i + 1);
    let pending = {};
    pending = recordChapterToggles(pending, [{ bookCode: 'PSA', chapters: manyChapters }], true);
    pending = recordChapterToggles(pending, [{ bookCode: 'GEN', chapters: [1, 2] }], true);

    const chunks = buildChapterToggleChunks(pending);
    assert.equal(chunks.length, 2);
    for (const chunk of chunks) {
      const total =
        chunk.kind === 'single'
          ? chunk.chapters.length
          : chunk.items.reduce((sum, item) => sum + item.chapters.length, 0);
      assert.ok(total <= BIBLE_TOGGLE_MAX_CHAPTERS_PER_REQUEST);
    }
  });

  it('applies pending overlay on top of server completedChapters accurately', () => {
    const serverMap = { EXO: [1, 2, 3] };
    // User unmarked 1 and marked 4 while previous batch was in flight
    const overlay = mergePendingChapterMaps(
      chunkToPendingMap({ kind: 'single', bookCode: 'EXO', chapters: [4], completed: true }),
      chunkToPendingMap({ kind: 'single', bookCode: 'EXO', chapters: [1], completed: false }),
    );
    const result = applyPendingChaptersToMap(serverMap, overlay);

    assert.deepEqual(result.completedChapters, { EXO: [2, 3, 4] });
    assert.equal(result.completedCount, 3);
    assert.equal(result.addedDelta, 1);
    assert.equal(result.removedDelta, 1);
    assert.deepEqual(result.lastAdded, { bookCode: 'EXO', chapter: 4 });
  });
});
