import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { GoogleBookSuggestion } from './google-books.ts';
import {
  buildBookImportIdentity,
  buildBookImportQuery,
  buildCreateBookInputFromImport,
  buildCreateMediaInputFromImport,
  buildMediaImportIdentity,
  parseImportJson,
  rankBookImportCandidates,
  rankMediaImportCandidates,
} from './library-import.ts';
import type { MediaSearchSuggestion } from './media-search.ts';

describe('parseImportJson', () => {
  it('parses a plain array of strings for books', () => {
    const result = parseImportJson('["Dom Casmurro", "O Senhor dos Anéis"]', {
      defaultKind: 'book',
    });
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.items.length, 2);
    assert.equal(result.items[0]?.kind, 'book');
    assert.equal(result.items[0]?.rawQuery, 'Dom Casmurro');
    assert.equal(result.items[1]?.title, 'O Senhor dos Anéis');
  });

  it('strips markdown code fences, smart quotes, and trailing commas', () => {
    const raw = [
      '```json',
      '[',
      '  { “titulo”: “Duna”, “autor”: “Frank Herbert”, “status”: “lendo”, },',
      '  “O Peregrino”,',
      ']',
      '```',
    ].join('\n');

    const result = parseImportJson(raw, { defaultKind: 'book' });
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.items.length, 2);
    assert.equal(result.items[0]?.title, 'Duna');
    assert.equal(result.items[0]?.author, 'Frank Herbert');
    assert.equal(result.items[0]?.status, 'in_progress');
    assert.equal(result.items[0]?.rawQuery, 'Duna Frank Herbert');
    assert.equal(result.items[1]?.title, 'O Peregrino');
  });

  it('parses wrapped mixed JSON for auto mode and filters incompatible sections', () => {
    const raw = JSON.stringify({
      livros: [{ titulo: 'O Hobbit', autor: 'J.R.R. Tolkien', isbn: '0-306-40615-2' }],
      filmes: [{ titulo: 'Interestelar', ano: 2014, status: 'assistido' }],
      series: ['Dark'],
    });

    const autoResult = parseImportJson(raw, { defaultKind: 'auto' });
    assert.equal(autoResult.ok, true);
    if (!autoResult.ok) return;
    assert.deepEqual(
      autoResult.items.map((item) => item.kind),
      ['book', 'movie', 'series'],
    );
    assert.equal(autoResult.items[0]?.isbn, '9780306406157');
    assert.equal(autoResult.items[0]?.rawQuery, 'isbn:9780306406157');
    assert.equal(autoResult.items[1]?.status, 'completed');
    assert.equal(autoResult.items[1]?.releaseYear, 2014);
    assert.equal(autoResult.items[1]?.rawQuery, 'Interestelar');

    const mediaOnly = parseImportJson(raw, { defaultKind: 'media' });
    assert.equal(mediaOnly.ok, true);
    if (!mediaOnly.ok) return;
    assert.deepEqual(
      mediaOnly.items.map((item) => item.kind),
      ['movie', 'series'],
    );
    assert.ok(mediaOnly.warnings.length > 0);
  });

  it('rejects empty or invalid JSON with clear error', () => {
    assert.equal(parseImportJson('', { defaultKind: 'book' }).ok, false);
    assert.equal(parseImportJson('Dom Casmurro\nDuna', { defaultKind: 'book' }).ok, false);
  });

  it('enforces maxItems limit with warning', () => {
    const list = Array.from({ length: 60 }, (_, idx) => `Livro ${idx + 1}`);
    const result = parseImportJson(JSON.stringify(list), { defaultKind: 'book' });
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.items.length, 50);
    assert.ok(result.warnings.some((w) => w.includes('50')));
  });
});

describe('ranking and identities', () => {
  it('prefers exact ISBN and PT-BR complete book candidates', () => {
    const draft = { title: 'Duna', author: 'Frank Herbert', isbn: '9788576573135' };
    assert.equal(buildBookImportQuery(draft), 'isbn:9788576573135');

    const candidates: GoogleBookSuggestion[] = [
      {
        id: 'en-1',
        title: 'Dune',
        subtitle: null,
        author: 'Frank Herbert',
        authors: ['Frank Herbert'],
        publisher: 'Ace',
        publishedDate: '1990',
        publishYear: 1990,
        totalPages: 600,
        isbn: '9780441172719',
        categories: ['Fiction'],
        description: null,
        coverUrl: null,
        language: 'en',
      },
      {
        id: 'pt-1',
        title: 'Duna',
        subtitle: null,
        author: 'Frank Herbert',
        authors: ['Frank Herbert'],
        publisher: 'Aleph',
        publishedDate: '2017',
        publishYear: 2017,
        totalPages: 680,
        isbn: '9788576573135',
        categories: ['Ficção Científica'],
        description: 'Clássico.',
        coverUrl: 'https://books.google.com/cover.jpg',
        language: 'pt-BR',
      },
    ];

    const ranked = rankBookImportCandidates(draft, candidates);
    assert.equal(ranked[0]?.id, 'pt-1');
    assert.equal(
      buildBookImportIdentity('Duna', 'Frank Herbert', '0-306-40615-2'),
      buildBookImportIdentity('Outro', 'Outro', '9780306406157'),
    );

    const graphicNovel: GoogleBookSuggestion = {
      ...candidates[1]!,
      id: 'gn-1',
      title: 'Duna - Graphic Novel Volume 1',
      isbn: '9786586064001',
    };
    const novelRanked = rankBookImportCandidates(
      { title: 'Duna', author: 'Frank Herbert', isbn: null },
      [graphicNovel, candidates[1]!],
    );
    assert.equal(novelRanked[0]?.id, 'pt-1');
  });

  it('prefers matching releaseYear and type for media candidates', () => {
    const candidates: MediaSearchSuggestion[] = [
      {
        id: 'm-old',
        type: 'movie',
        kind: 'movie',
        source: 'tmdb',
        title: 'Duna',
        originalTitle: 'Dune',
        creator: 'David Lynch',
        releaseYear: 1984,
        runtimeMinutes: 137,
        totalEpisodes: null,
        genres: ['Ficção científica'],
        description: null,
        coverUrl: 'https://image.tmdb.org/old.jpg',
        externalRating: 6.3,
      },
      {
        id: 'm-new',
        type: 'movie',
        kind: 'movie',
        source: 'tmdb',
        title: 'Duna',
        originalTitle: 'Dune',
        creator: 'Denis Villeneuve',
        releaseYear: 2021,
        runtimeMinutes: 155,
        totalEpisodes: null,
        genres: ['Ficção científica'],
        description: 'Adaptação épica.',
        coverUrl: 'https://image.tmdb.org/new.jpg',
        externalRating: 8.0,
      },
    ];

    const ranked = rankMediaImportCandidates(
      { title: 'Duna', creator: null, releaseYear: 2021, kind: 'movie' },
      candidates,
    );
    assert.equal(ranked[0]?.id, 'm-new');
    assert.equal(
      buildMediaImportIdentity('movie', 'Duna', 2021, { provider: 'tmdb', id: 'm-new' }),
      'ext:movie|tmdb|m-new',
    );
  });

  it('requires pages when missing from both Google Books and draft', () => {
    const suggestion: GoogleBookSuggestion = {
      id: 'no-pages',
      title: 'Sem Páginas',
      subtitle: null,
      author: 'Autora',
      authors: ['Autora'],
      publisher: null,
      publishedDate: null,
      publishYear: null,
      totalPages: null,
      isbn: null,
      categories: [],
      description: null,
      coverUrl: null,
      language: 'pt',
    };

    const missing = buildCreateBookInputFromImport(
      suggestion,
      { author: null, isbn: null, totalPages: null, format: null, status: null, notes: '' },
      'planned',
    );
    assert.equal(missing.ok, false);
    if (!missing.ok) assert.equal(missing.missingPages, true);

    const fixed = buildCreateBookInputFromImport(
      suggestion,
      { author: null, isbn: null, totalPages: null, format: null, status: 'completed', notes: '' },
      'planned',
      320,
    );
    assert.equal(fixed.ok, true);
    if (fixed.ok) {
      assert.equal(fixed.data.totalPages, 320);
      assert.equal(fixed.data.currentPage, 320);
    }
  });

  it('builds media create input honoring draft status and notes', () => {
    const suggestion: MediaSearchSuggestion = {
      id: 'tmdb-123',
      type: 'series',
      kind: 'series',
      source: 'tmdb',
      title: 'Dark',
      originalTitle: 'Dark',
      creator: 'Baran bo Odar',
      releaseYear: 2017,
      runtimeMinutes: null,
      totalEpisodes: 26,
      genres: ['Mistério'],
      description: 'Sinopse',
      coverUrl: 'https://image.tmdb.org/dark.jpg',
      externalRating: 8.7,
    };

    const built = buildCreateMediaInputFromImport(
      suggestion,
      { status: 'in_progress', notes: 'Indicação do amigo' },
      'planned',
    );
    assert.equal(built.ok, true);
    if (built.ok) {
      assert.equal(built.data.status, 'in_progress');
      assert.equal(built.data.notes, 'Indicação do amigo');
      assert.equal(built.data.externalSource?.id, 'tmdb-123');
    }
  });
});
