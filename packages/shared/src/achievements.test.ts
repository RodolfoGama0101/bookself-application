import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { BIBLE_BOOKS } from './bible-books.ts';
import { computeReaderRank, deriveAchievements } from './achievements.ts';

function buildChaptersForCodes(codes: readonly string[]): Record<string, number[]> {
  const out: Record<string, number[]> = {};
  for (const code of codes) {
    const book = BIBLE_BOOKS.find((b) => b.code === code);
    if (book) {
      out[code] = Array.from({ length: book.chapters }, (_, i) => i + 1);
    }
  }
  return out;
}

describe('achievements engine', () => {
  it('returns starter state with 28 badges and level 1 rank for empty account', () => {
    const overview = deriveAchievements({});
    assert.equal(overview.totalCount, 28);
    assert.equal(overview.unlockedCount, 0);
    assert.equal(overview.totalPoints, 0);
    assert.equal(overview.rank.level, 1);
    assert.equal(overview.rank.title, 'Leitor Iniciante');
    assert.equal(overview.nextUp.length, 3);
    assert.equal(overview.byCategory.bible.total, 12);
    assert.equal(overview.byCategory.pages.total, 5);
    assert.equal(overview.byCategory.books.total, 5);
    assert.equal(overview.byCategory.journey.total, 6);
  });

  it('unlocks bible division badges by merging summary counts and active plan chapters', () => {
    const gospelsCodes = ['MAT', 'MRK', 'LUK', 'JHN'];
    const psalmsAndPentateuch = buildChaptersForCodes(['GEN', 'EXO', 'LEV', 'NUM', 'DEU', 'PSA']);
    const overview = deriveAchievements({
      bible: {
        activePlanId: 'p1',
        activePlanName: 'Plano',
        chaptersRead: 337,
        totalChapters: 1189,
        completedBooks: 6,
        oldTestamentChaptersRead: 337,
        newTestamentChaptersRead: 0,
        bookChapterCounts: {
          MAT: 28,
          MRK: 16,
          LUK: 24,
          JHN: 21,
        },
        currentStreakDays: 8,
        longestStreakDays: 22,
        today: '2026-12-29',
        recentDays: {},
      },
      activePlanCompletedChapters: psalmsAndPentateuch,
    });

    const byId = new Map(overview.items.map((item) => [item.id, item]));
    assert.equal(byId.get('bible-first-chapter')?.unlocked, true);
    assert.equal(byId.get('bible-100-chapters')?.unlocked, true);
    assert.equal(byId.get('bible-300-chapters')?.unlocked, true);
    assert.equal(byId.get('bible-pentateuch')?.unlocked, true);
    assert.equal(byId.get('bible-psalms')?.unlocked, true);
    assert.equal(byId.get('bible-gospels')?.unlocked, true);
    assert.equal(byId.get('bible-wisdom')?.unlocked, false);
    assert.equal(byId.get('streak-7')?.unlocked, true);
    assert.equal(byId.get('streak-21')?.unlocked, true);
    assert.equal(byId.get('streak-60')?.unlocked, false);
    assert.equal(gospelsCodes.length, 4);
    assert.ok(overview.stats.bibleChaptersRead >= 426);
    assert.equal(overview.totalPoints, 155);
    assert.equal(overview.rank.level, 3);
  });

  it('unlocks pages, books, collections and multimedia badges accurately', () => {
    const overview = deriveAchievements({
      books: {
        total: 15,
        planned: 2,
        inProgress: 1,
        completed: 12,
        pagesReadTotal: 3450,
      },
      media: {
        total: 12,
        movies: 8,
        series: 4,
        planned: 1,
        inProgress: 1,
        completed: 10,
      },
      collectionsCount: 2,
    });

    const byId = new Map(overview.items.map((item) => [item.id, item]));
    assert.equal(byId.get('pages-100')?.unlocked, true);
    assert.equal(byId.get('pages-500')?.unlocked, true);
    assert.equal(byId.get('pages-1000')?.unlocked, true);
    assert.equal(byId.get('pages-5000')?.unlocked, false);
    assert.equal(byId.get('books-1')?.unlocked, true);
    assert.equal(byId.get('books-5')?.unlocked, true);
    assert.equal(byId.get('books-12')?.unlocked, true);
    assert.equal(byId.get('books-25')?.unlocked, false);
    assert.equal(byId.get('collections-1')?.unlocked, true);
    assert.equal(byId.get('multimedia-curator')?.unlocked, true);
    assert.equal(byId.get('media-10')?.unlocked, true);

    assert.equal(overview.nextUp.length, 3);
    assert.ok(overview.nextUp.every((item) => !item.unlocked && item.percentage > 0));
    assert.ok((overview.nextUp[0]?.percentage ?? 0) >= (overview.nextUp[1]?.percentage ?? 0));
  });

  it('caps rank at max level once threshold is reached', () => {
    const maxRank = computeReaderRank(950);
    assert.equal(maxRank.level, 7);
    assert.equal(maxRank.title, 'Lenda da Biblioteca');
    assert.equal(maxRank.nextLevelPoints, null);
    assert.equal(maxRank.progressPercentage, 100);
    assert.equal(maxRank.nextTitle, null);
  });
});
