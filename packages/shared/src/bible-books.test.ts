import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  BIBLE_BOOKS,
  BIBLE_DIVISIONS_BY_TESTAMENT,
  BIBLE_TRANSLATION,
  calculateBibleProgress,
  findNextUnreadChapter,
  groupBibleBooksByDivision,
  searchBibleBooks,
  TOTAL_BIBLE_BOOKS,
  TOTAL_BIBLE_CHAPTERS,
} from './bible-books.ts';

describe('findNextUnreadChapter', () => {
  it('continues after the recorded chapter and skips completed chapters', () => {
    const result = findNextUnreadChapter({ JHN: [3, 4] }, { bookCode: 'JHN', chapter: 3 });
    assert.equal(result?.book.code, 'JHN');
    assert.equal(result?.chapter, 5);
  });

  it('starts with the first pending chapter for plans without a recorded position', () => {
    const result = findNextUnreadChapter({ GEN: [1, 3] });
    assert.equal(result?.book.code, 'GEN');
    assert.equal(result?.chapter, 2);
  });

  it('returns to earlier unread chapters after reaching the end', () => {
    const result = findNextUnreadChapter({ REV: [22] }, { bookCode: 'REV', chapter: 22 });
    assert.equal(result?.book.code, 'GEN');
    assert.equal(result?.chapter, 1);
  });

  it('returns no chapter after completing the whole Bible', () => {
    const completed = Object.fromEntries(
      BIBLE_BOOKS.map((book) => [
        book.code,
        Array.from({ length: book.chapters }, (_, idx) => idx + 1),
      ]),
    );
    assert.equal(findNextUnreadChapter(completed), null);
  });
});

describe('BIBLE_BOOKS catalog (ARC)', () => {
  it('declares ARC translation metadata from SBB 2009', () => {
    assert.equal(BIBLE_TRANSLATION.code, 'ARC');
    assert.equal(BIBLE_TRANSLATION.name, 'Almeida Revista e Corrigida');
  });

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

  it('matches ARC chapter counts for critical books (Joel, Malaquias, Cantares, Salmos)', () => {
    const byCode = new Map(BIBLE_BOOKS.map((book) => [book.code, book]));
    assert.equal(byCode.get('JOL')?.chapters, 3);
    assert.equal(byCode.get('MAL')?.chapters, 4);
    assert.equal(byCode.get('SNG')?.chapters, 8);
    assert.equal(byCode.get('PSA')?.chapters, 150);
  });

  it('has unique codes, unique Portuguese ARC abbreviations, and sequential order 1..66', () => {
    const codes = new Set(BIBLE_BOOKS.map((book) => book.code));
    const abbrs = new Set(BIBLE_BOOKS.map((book) => book.abbrPt));
    assert.equal(codes.size, TOTAL_BIBLE_BOOKS);
    assert.equal(abbrs.size, TOTAL_BIBLE_BOOKS);

    const allowedDivisions = new Set([
      ...BIBLE_DIVISIONS_BY_TESTAMENT.OT,
      ...BIBLE_DIVISIONS_BY_TESTAMENT.NT,
    ]);

    BIBLE_BOOKS.forEach((book, index) => {
      assert.equal(book.order, index + 1);
      assert.ok(allowedDivisions.has(book.division));
    });
  });

  it('searches books ignoring accents and matching ARC abbreviations and divisions', () => {
    const genesisByNoAccent = searchBibleBooks('genesis');
    assert.equal(genesisByNoAccent[0]?.code, 'GEN');

    const psalmsByAbbr = searchBibleBooks('sl', 'OT');
    assert.ok(psalmsByAbbr.some((book) => book.code === 'PSA'));

    const gospels = searchBibleBooks('evangelhos', 'NT');
    assert.equal(gospels.length, 4);
  });

  it('groups books into canonical divisions preserving order', () => {
    const groups = groupBibleBooksByDivision(BIBLE_BOOKS);
    assert.equal(groups.length, 10);
    assert.equal(groups[0]?.division, 'Pentateuco');
    assert.equal(groups[0]?.books.length, 5);
    assert.equal(groups[groups.length - 1]?.division, 'Profético');
    assert.equal(groups[groups.length - 1]?.books[0]?.abbrPt, 'Ap');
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
