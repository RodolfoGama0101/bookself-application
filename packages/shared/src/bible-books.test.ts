import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  BIBLE_BOOKS,
  calculateBibleProgress,
  TOTAL_BIBLE_BOOKS,
  TOTAL_BIBLE_CHAPTERS,
} from './bible-books.ts';

describe('BIBLE_BOOKS catalog', () => {
  it('contains all 66 books and 1189 chapters across OT and NT', () => {
    assert.equal(BIBLE_BOOKS.length, TOTAL_BIBLE_BOOKS);

    const otBooks = BIBLE_BOOKS.filter((book) => book.testament === 'OT');
    const ntBooks = BIBLE_BOOKS.filter((book) => book.testament === 'NT');

    assert.equal(otBooks.length, 39);
    assert.equal(ntBooks.length, 27);

    const otChapters = otBooks.reduce((sum, book) => sum + book.chapters, 0);
    const ntChapters = ntBooks.reduce((sum, book) => sum + book.chapters, 0);

    assert.equal(otChapters, 929);
    assert.equal(ntChapters, 260);
    assert.equal(otChapters + ntChapters, TOTAL_BIBLE_CHAPTERS);
  });

  it('has unique codes and sequential order from 1 to 66', () => {
    const codes = new Set(BIBLE_BOOKS.map((book) => book.code));
    assert.equal(codes.size, TOTAL_BIBLE_BOOKS);

    BIBLE_BOOKS.forEach((book, index) => {
      assert.equal(book.order, index + 1);
    });
  });
});

describe('calculateBibleProgress', () => {
  it('ignores invalid or duplicate chapters and calculates percentages accurately', () => {
    const progress = calculateBibleProgress({
      RUT: [1, 2, 3, 4, 4, 99],
      MAT: [1, 2, 0, -1],
    });

    assert.equal(progress.completedBooks, 1);
    assert.equal(progress.oldTestament.completed, 4);
    assert.equal(progress.newTestament.completed, 2);
    assert.equal(progress.completedChapters, 6);
    assert.equal(progress.totalChapters, TOTAL_BIBLE_CHAPTERS);
    assert.equal(progress.percentage, 0.5);
  });
});
