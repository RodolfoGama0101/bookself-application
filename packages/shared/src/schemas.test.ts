import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  biblePlanScheduleSchema,
  createBibleNoteSchema,
  createBiblePlanSchema,
  createBookSchema,
  createCollectionSchema,
  createMediaItemSchema,
  createReadingSessionSchema,
  setActiveBiblePlanSchema,
  toggleBibleChaptersBatchSchema,
  toggleBibleChaptersSchema,
  updateBiblePlanSchema,
  updateBookSchema,
  updateCollectionSchema,
  updateMediaItemSchema,
} from './schemas.ts';

describe('shared zod schemas', () => {
  it('validates createBookSchema and rejects currentPage > totalPages', () => {
    const valid = createBookSchema.safeParse({
      title: 'Confissões',
      author: 'Agostinho de Hipona',
      totalPages: 400,
      currentPage: 120,
      format: 'physical',
    });
    assert.equal(valid.success, true);

    const invalid = createBookSchema.safeParse({
      title: 'Confissões',
      author: 'Agostinho de Hipona',
      totalPages: 200,
      currentPage: 250,
    });
    assert.equal(invalid.success, false);
  });

  it('validates createBiblePlanSchema and setActiveBiblePlanSchema', () => {
    const res = createBiblePlanSchema.safeParse({
      name: 'Leitura Anual 2026',
      planType: 'sequential',
    });
    assert.equal(res.success, true);

    assert.equal(setActiveBiblePlanSchema.safeParse({ planId: 'plan-1' }).success, true);
    assert.equal(setActiveBiblePlanSchema.safeParse({ planId: '   ' }).success, false);
    assert.equal(
      setActiveBiblePlanSchema.safeParse({ planId: 'plan-1', extra: true }).success,
      false,
    );
  });

  it('validates toggleBibleChaptersSchema against book code and max chapters', () => {
    const valid = toggleBibleChaptersSchema.safeParse({
      bookCode: 'GEN',
      chapters: [1, 2, 50],
      completed: true,
    });
    assert.equal(valid.success, true);

    const invalidCode = toggleBibleChaptersSchema.safeParse({
      bookCode: 'XYZ',
      chapters: [1],
      completed: true,
    });
    assert.equal(invalidCode.success, false);

    const invalidChapter = toggleBibleChaptersSchema.safeParse({
      bookCode: 'OBA',
      chapters: [2],
      completed: true,
    });
    assert.equal(invalidChapter.success, false);
  });

  it('validates biblePlanScheduleSchema, updateBiblePlanSchema and toggleBibleChaptersBatchSchema', () => {
    assert.equal(
      biblePlanScheduleSchema.safeParse({
        startDate: '2026-12-05',
        chaptersPerDay: 3,
        frequency: 'daily',
        catchUpPolicy: 'recalculate',
        pausedAt: null,
      }).success,
      true,
    );
    assert.equal(
      biblePlanScheduleSchema.safeParse({
        startDate: '2026-02-30',
        chaptersPerDay: 3,
        frequency: 'daily',
        catchUpPolicy: 'recalculate',
      }).success,
      false,
    );
    assert.equal(
      biblePlanScheduleSchema.safeParse({
        startDate: '2026-12-05',
        chaptersPerDay: 3,
        frequency: 'custom',
        catchUpPolicy: 'recalculate',
      }).success,
      false,
    );
    assert.equal(
      updateBiblePlanSchema.safeParse({
        schedule: {
          startDate: '2026-12-05',
          chaptersPerDay: 4,
          frequency: 'custom',
          daysOfWeek: [1, 3, 5],
          catchUpPolicy: 'keep_schedule',
        },
      }).success,
      true,
    );
    assert.equal(
      toggleBibleChaptersBatchSchema.safeParse({
        items: [
          { bookCode: 'GEN', chapters: [11] },
          { bookCode: 'JOB', chapters: [1, 2] },
        ],
        completed: true,
      }).success,
      true,
    );
    assert.equal(
      toggleBibleChaptersBatchSchema.safeParse({
        items: [{ bookCode: 'JOL', chapters: [4] }],
        completed: true,
      }).success,
      false,
    );
  });

  it('validates createMediaItemSchema for movies, series and music', () => {
    const movie = createMediaItemSchema.safeParse({
      title: 'O Príncipe do Egito',
      type: 'movie',
      creator: 'Brenda Chapman',
      releaseYear: 1998,
      runtimeMinutes: 99,
      status: 'completed',
    });
    assert.equal(movie.success, true);

    const series = createMediaItemSchema.safeParse({
      title: 'The Chosen',
      type: 'series',
      totalEpisodes: 32,
      currentEpisode: 16,
      status: 'in_progress',
    });
    assert.equal(series.success, true);

    const invalidSeries = createMediaItemSchema.safeParse({
      title: 'The Chosen',
      type: 'series',
      totalEpisodes: 8,
      currentEpisode: 10,
    });
    assert.equal(invalidSeries.success, false);

    const music = createMediaItemSchema.safeParse({
      title: 'Messiah',
      type: 'music',
      coverUrl: 'https://is1-ssl.mzstatic.com/image/thumb/album/600x600bb.jpg',
      creator: 'Georg Friedrich Händel',
      album: 'Oratorio HWV 56',
      totalTracks: 53,
      releaseYear: 1741,
    });
    assert.equal(music.success, true);

    const invalidCover = createMediaItemSchema.safeParse({
      title: 'Invalid Cover',
      type: 'movie',
      coverUrl: 'not-a-url',
    });
    assert.equal(invalidCover.success, false);

    const validUpdateCover = updateMediaItemSchema.safeParse({
      coverUrl: 'https://is1-ssl.mzstatic.com/image/thumb/poster/600x600bb.jpg',
    });
    assert.equal(validUpdateCover.success, true);

    const invalidUpdateCover = updateMediaItemSchema.safeParse({
      coverUrl: 'not-a-url',
    });
    assert.equal(invalidUpdateCover.success, false);
  });

  it('rejects upper-bound violations on books, media and bible chapters', () => {
    const tooManyPages = createBookSchema.safeParse({
      title: 'Livro',
      author: 'Autor',
      totalPages: 50001,
    });
    assert.equal(tooManyPages.success, false);

    const tooManyTags = createBookSchema.safeParse({
      title: 'Livro',
      author: 'Autor',
      totalPages: 100,
      tags: Array.from({ length: 21 }, (_, idx) => `tag-${idx}`),
    });
    assert.equal(tooManyTags.success, false);

    const longTag = createMediaItemSchema.safeParse({
      title: 'Filme',
      type: 'movie',
      tags: ['x'.repeat(41)],
    });
    assert.equal(longTag.success, false);

    const longCover = createMediaItemSchema.safeParse({
      title: 'Filme',
      type: 'movie',
      coverUrl: `https://example.com/${'a'.repeat(1025)}`,
    });
    assert.equal(longCover.success, false);

    const tooManyChapters = toggleBibleChaptersSchema.safeParse({
      bookCode: 'PSA',
      chapters: Array.from({ length: 151 }, () => 1),
      completed: true,
    });
    assert.equal(tooManyChapters.success, false);
  });

  it('validates createBibleNoteSchema against book bounds and field limits', () => {
    const valid = createBibleNoteSchema.safeParse({
      bookCode: 'psa',
      chapter: 23,
      verse: '1-2',
      verseText: 'O Senhor é o meu pastor; nada me faltará.',
      note: 'Reflexão sobre confiança e descanso',
    });
    assert.equal(valid.success, true);
    if (valid.success) {
      assert.equal(valid.data.bookCode, 'PSA');
    }

    assert.equal(
      createBibleNoteSchema.safeParse({ bookCode: 'PSA', chapter: 151, note: 'Ok' }).success,
      false,
    );
    assert.equal(
      createBibleNoteSchema.safeParse({ bookCode: 'PSA', chapter: 23, note: '   ' }).success,
      false,
    );
    assert.equal(
      createBibleNoteSchema.safeParse({
        bookCode: 'PSA',
        chapter: 23,
        verse: 'x'.repeat(25),
        note: 'Ok',
      }).success,
      false,
    );
    assert.equal(
      createBibleNoteSchema.safeParse({
        bookCode: 'PSA',
        chapter: 23,
        verseText: 'x'.repeat(601),
        note: 'Ok',
      }).success,
      false,
    );
  });

  it('enforces tri-state nullable fields and rejects unknown keys on updateBookSchema', () => {
    const validClear = updateBookSchema.safeParse({
      coverUrl: null,
      rating: null,
      isbn: null,
      publisher: null,
    });
    assert.equal(validClear.success, true);

    for (const nonNullable of [
      { title: null },
      { author: null },
      { status: null },
      { totalPages: null },
      { currentPage: null },
      { format: null },
      { tags: null },
      { notes: null },
    ]) {
      assert.equal(updateBookSchema.safeParse(nonNullable).success, false);
    }

    assert.equal(updateBookSchema.safeParse({ coverUrl: '' }).success, false);
    assert.equal(
      updateBookSchema.safeParse({ previewUrl: 'https://example.com/p' }).success,
      false,
    );
    assert.equal(updateBookSchema.safeParse({ externalRating: 4.5 }).success, false);
    assert.equal(updateBookSchema.safeParse({ extraField: 'nope' }).success, false);
  });

  it('enforces tri-state nullable fields and rejects unknown keys on updateMediaItemSchema', () => {
    const validClear = updateMediaItemSchema.safeParse({
      coverUrl: null,
      rating: null,
      creator: null,
      releaseYear: null,
      runtimeMinutes: null,
      totalEpisodes: null,
      currentEpisode: null,
      album: null,
      totalTracks: null,
    });
    assert.equal(validClear.success, true);

    for (const nonNullable of [
      { title: null },
      { status: null },
      { tags: null },
      { notes: null },
    ]) {
      assert.equal(updateMediaItemSchema.safeParse(nonNullable).success, false);
    }

    assert.equal(updateMediaItemSchema.safeParse({ coverUrl: '' }).success, false);
    assert.equal(
      updateMediaItemSchema.safeParse({ previewUrl: 'https://example.com/a.mp3' }).success,
      false,
    );
    assert.equal(updateMediaItemSchema.safeParse({ externalRating: 8.7 }).success, false);
    assert.equal(updateMediaItemSchema.safeParse({ extraField: 'nope' }).success, false);
  });

  it('validates createCollectionSchema and updateCollectionSchema', () => {
    const validCreate = createCollectionSchema.safeParse({
      name: 'Favoritos',
      description: 'Livros e filmes',
      allowedTypes: ['book', 'movie'],
    });
    assert.equal(validCreate.success, true);

    assert.equal(createCollectionSchema.safeParse({ name: '  ' }).success, false);
    assert.equal(
      createCollectionSchema.safeParse({ name: 'Teste', allowedTypes: ['invalid'] }).success,
      false,
    );

    assert.equal(updateCollectionSchema.safeParse({}).success, false);
    assert.equal(updateCollectionSchema.safeParse({ name: 'Novo nome' }).success, true);
    assert.equal(updateCollectionSchema.safeParse({ status: 'archived' }).success, true);
    assert.equal(updateCollectionSchema.safeParse({ status: 'deleted' }).success, false);
    assert.equal(updateCollectionSchema.safeParse({ extra: true }).success, false);
  });

  it('accepts timer source in createReadingSessionSchema', () => {
    const timerSession = createReadingSessionSchema.safeParse({
      bookId: 'book-1',
      kind: 'reading',
      source: 'timer',
      pagesDelta: 18,
      durationMinutes: 25,
      loggedDate: '2026-12-14',
      note: 'Sessão Pomodoro',
    });
    assert.equal(timerSession.success, true);

    const invalidSource = createReadingSessionSchema.safeParse({
      bookId: 'book-1',
      kind: 'reading',
      source: 'unknown',
      pagesDelta: 18,
    });
    assert.equal(invalidSource.success, false);
  });
});
