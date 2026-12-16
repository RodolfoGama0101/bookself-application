import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createBookselfClient } from './client.ts';

describe('createBookselfClient', () => {
  it('calls GET /health without auth header when no token provider is configured', async () => {
    let capturedUrl = '';
    let capturedAuth: string | null = null;

    const mockFetch: typeof globalThis.fetch = async (input) => {
      const req = input instanceof Request ? input : new Request(input);
      capturedUrl = req.url;
      capturedAuth = req.headers.get('Authorization');

      return new Response(JSON.stringify({ status: 'ok', service: 'bookself-api' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    };

    const client = createBookselfClient({
      baseUrl: 'http://localhost:8080',
      fetch: mockFetch,
    });

    const { data, error } = await client.GET('/health');
    assert.equal(error, undefined);
    assert.equal(capturedUrl, 'http://localhost:8080/health');
    assert.equal(capturedAuth, null);
    assert.deepEqual(data, { status: 'ok', service: 'bookself-api' });
  });

  it('injects Authorization Bearer header when getAuthToken returns a token', async () => {
    let capturedAuth: string | null = null;

    const mockFetch: typeof globalThis.fetch = async (input) => {
      const req = input instanceof Request ? input : new Request(input);
      capturedAuth = req.headers.get('Authorization');

      return new Response(
        JSON.stringify({
          uid: 'user-123',
          email: 'user@example.com',
          emailVerified: true,
          authProvider: 'password',
          displayName: 'Rodolfo',
          timezone: 'America/Sao_Paulo',
          preferences: {
            theme: 'system',
            locale: 'pt-BR',
            bibleTranslation: 'ARC',
            comfortableReading: false,
            showHomeStreak: true,
            dailyBibleReminderEnabled: false,
            dailyBibleReminderTime: '08:00',
            weeklyGoalsSummaryEnabled: false,
            weeklyGoalsSummaryDay: 0,
            weeklyGoalsSummaryTime: '19:00',
          },
          createdAt: '2026-12-01T00:00:00Z',
          updatedAt: '2026-12-01T00:00:00Z',
        }),
        {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        },
      );
    };

    const client = createBookselfClient({
      baseUrl: 'http://localhost:8080',
      getAuthToken: async () => 'dev:user-123',
      fetch: mockFetch,
    });

    const { data, error } = await client.GET('/v1/me');
    assert.equal(error, undefined);
    assert.equal(capturedAuth, 'Bearer dev:user-123');
    assert.equal(data?.uid, 'user-123');
  });

  it('sends explicit null fields and omits undefined keys on PATCH /v1/books/{bookId}', async () => {
    let capturedBody = '';
    const mockFetch: typeof globalThis.fetch = async (input) => {
      const req = input instanceof Request ? input : new Request(input);
      capturedBody = await req.text();
      return new Response(
        JSON.stringify({
          id: 'book-1',
          type: 'book',
          title: 'Institutas',
          coverUrl: null,
          status: 'in_progress',
          rating: null,
          tags: [],
          collectionIds: [],
          notes: '',
          details: {
            author: 'João Calvino',
            isbn: null,
            publisher: null,
            totalPages: 600,
            currentPage: 100,
            format: 'physical',
          },
          startedAt: null,
          finishedAt: null,
          createdAt: '2026-12-04T00:00:00Z',
          updatedAt: '2026-12-04T00:00:00Z',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    };

    const client = createBookselfClient({
      baseUrl: 'http://localhost:8080',
      fetch: mockFetch,
    });

    const { error } = await client.PATCH('/v1/books/{bookId}', {
      params: { path: { bookId: 'book-1' } },
      body: {
        rating: null,
        coverUrl: null,
        isbn: null,
        publisher: null,
        notes: undefined,
      },
    });
    assert.equal(error, undefined);

    const parsed = JSON.parse(capturedBody) as Record<string, unknown>;
    assert.equal('rating' in parsed && parsed.rating === null, true);
    assert.equal('coverUrl' in parsed && parsed.coverUrl === null, true);
    assert.equal('isbn' in parsed && parsed.isbn === null, true);
    assert.equal('publisher' in parsed && parsed.publisher === null, true);
    assert.equal('notes' in parsed, false);
  });

  it('sends explicit null fields and omits undefined keys on PATCH /v1/media/{itemId}', async () => {
    let capturedBody = '';
    const mockFetch: typeof globalThis.fetch = async (input) => {
      const req = input instanceof Request ? input : new Request(input);
      capturedBody = await req.text();
      return new Response(
        JSON.stringify({
          id: 'media-1',
          type: 'series',
          title: 'The Chosen',
          coverUrl: null,
          status: 'in_progress',
          rating: null,
          tags: [],
          collectionIds: [],
          notes: '',
          details: {
            creator: null,
            releaseYear: null,
            runtimeMinutes: null,
            totalEpisodes: null,
            currentEpisode: null,
            album: null,
            totalTracks: null,
          },
          createdAt: '2026-12-04T00:00:00Z',
          updatedAt: '2026-12-04T00:00:00Z',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    };

    const client = createBookselfClient({
      baseUrl: 'http://localhost:8080',
      fetch: mockFetch,
    });

    const { error } = await client.PATCH('/v1/media/{itemId}', {
      params: { path: { itemId: 'media-1' } },
      body: {
        rating: null,
        coverUrl: null,
        creator: null,
        releaseYear: null,
        runtimeMinutes: null,
        totalEpisodes: null,
        currentEpisode: null,
        album: null,
        totalTracks: null,
        title: undefined,
      },
    });
    assert.equal(error, undefined);

    const parsed = JSON.parse(capturedBody) as Record<string, unknown>;
    for (const key of [
      'rating',
      'coverUrl',
      'creator',
      'releaseYear',
      'runtimeMinutes',
      'totalEpisodes',
      'currentEpisode',
      'album',
      'totalTracks',
    ]) {
      assert.equal(key in parsed && parsed[key] === null, true, `${key} should be explicit null`);
    }
    assert.equal('title' in parsed, false);
  });

  it('reads activePlanId on GET /v1/bible/plans and calls PUT /v1/bible/active-plan', async () => {
    let lastMethod = '';
    let lastUrl = '';
    let lastBody = '';
    const mockFetch: typeof globalThis.fetch = async (input) => {
      const req = input instanceof Request ? input : new Request(input);
      lastMethod = req.method;
      lastUrl = req.url;
      lastBody = req.method === 'PUT' ? await req.text() : '';
      if (req.url.endsWith('/v1/bible/plans')) {
        return new Response(
          JSON.stringify({
            items: [],
            activePlanId: 'plan-42',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(
        JSON.stringify({
          activePlanId: 'plan-42',
          chaptersRead: 12,
          totalChapters: 1189,
          currentStreakDays: 2,
          longestStreakDays: 4,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    };

    const client = createBookselfClient({
      baseUrl: 'http://localhost:8080',
      fetch: mockFetch,
    });

    const listRes = await client.GET('/v1/bible/plans');
    assert.equal(listRes.error, undefined);
    assert.equal(listRes.data?.activePlanId, 'plan-42');

    const putRes = await client.PUT('/v1/bible/active-plan', {
      body: { planId: 'plan-42' },
    });
    assert.equal(putRes.error, undefined);
    assert.equal(lastMethod, 'PUT');
    assert.equal(lastUrl, 'http://localhost:8080/v1/bible/active-plan');
    assert.deepEqual(JSON.parse(lastBody), { planId: 'plan-42' });
    assert.equal(putRes.data?.activePlanId, 'plan-42');
  });

  it('forwards Idempotency-Key header on book, bible and media mutations', async () => {
    const capturedHeaders: Array<{ method: string; key: string | null }> = [];
    const mockFetch: typeof globalThis.fetch = async (input) => {
      const req = input instanceof Request ? input : new Request(input);
      capturedHeaders.push({
        method: req.method,
        key: req.headers.get('Idempotency-Key'),
      });
      return new Response(
        JSON.stringify({
          id: 'res-1',
          type: 'book',
          title: 'Confissões',
          coverUrl: null,
          status: 'in_progress',
          rating: null,
          tags: [],
          collectionIds: [],
          notes: '',
          details: {
            author: 'Agostinho',
            isbn: null,
            publisher: null,
            totalPages: 400,
            currentPage: 10,
            format: 'physical',
          },
          startedAt: null,
          finishedAt: null,
          createdAt: '2026-12-04T00:00:00Z',
          updatedAt: '2026-12-04T00:00:00Z',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    };

    const client = createBookselfClient({
      baseUrl: 'http://localhost:8080',
      fetch: mockFetch,
    });

    await client.POST('/v1/books', {
      params: { header: { 'Idempotency-Key': 'book-create-1' } },
      body: {
        title: 'Confissões',
        author: 'Agostinho',
        totalPages: 400,
      },
    });
    await client.PUT('/v1/bible/plans/{planId}/chapters', {
      params: { path: { planId: 'plan-1' }, header: { 'Idempotency-Key': 'bible-ch-1' } },
      body: { bookCode: 'GEN', chapters: [1], completed: true },
    });
    await client.PATCH('/v1/media/{itemId}', {
      params: { path: { itemId: 'media-1' }, header: { 'Idempotency-Key': 'media-patch-1' } },
      body: { status: 'completed' },
    });

    assert.deepEqual(capturedHeaders, [
      { method: 'POST', key: 'book-create-1' },
      { method: 'PUT', key: 'bible-ch-1' },
      { method: 'PATCH', key: 'media-patch-1' },
    ]);
  });

  it('sends PUT /v1/bible/plans/{planId}/chapters/batch and PATCH schedule with Idempotency-Key', async () => {
    const captured: Array<{ method: string; url: string; key: string | null; body: unknown }> = [];
    const mockFetch: typeof globalThis.fetch = async (input) => {
      const req = input instanceof Request ? input : new Request(input);
      captured.push({
        method: req.method,
        url: req.url,
        key: req.headers.get('Idempotency-Key'),
        body: JSON.parse(await req.text()),
      });
      return new Response(
        JSON.stringify({
          id: 'plan-1',
          name: 'Cronológico 2026',
          translation: 'ARC',
          planType: 'chronological',
          status: 'active',
          completedCount: 3,
          completedChapters: { GEN: [11], JOB: [1, 2] },
          lastRead: { bookCode: 'JOB', chapter: 2, readAt: '2026-12-05T12:00:00Z' },
          schedule: {
            startDate: '2026-12-01',
            chaptersPerDay: 3,
            frequency: 'weekdays',
            catchUpPolicy: 'recalculate',
            pausedAt: null,
          },
          startedAt: '2026-12-01T00:00:00Z',
          finishedAt: null,
          updatedAt: '2026-12-05T12:00:00Z',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    };

    const client = createBookselfClient({
      baseUrl: 'http://localhost:8080',
      fetch: mockFetch,
    });

    const batchRes = await client.PUT('/v1/bible/plans/{planId}/chapters/batch', {
      params: { path: { planId: 'plan-1' }, header: { 'Idempotency-Key': 'batch-1' } },
      body: {
        items: [
          { bookCode: 'GEN', chapters: [11] },
          { bookCode: 'JOB', chapters: [1, 2] },
        ],
        completed: true,
      },
    });
    assert.equal(batchRes.error, undefined);
    assert.equal(batchRes.data?.lastRead?.bookCode, 'JOB');

    const patchRes = await client.PATCH('/v1/bible/plans/{planId}', {
      params: { path: { planId: 'plan-1' }, header: { 'Idempotency-Key': 'sched-1' } },
      body: {
        schedule: {
          startDate: '2026-12-01',
          chaptersPerDay: 4,
          frequency: 'custom',
          daysOfWeek: [1, 3, 5],
          catchUpPolicy: 'keep_schedule',
          pausedAt: '2026-12-05',
        },
      },
    });
    assert.equal(patchRes.error, undefined);
    assert.deepEqual(captured, [
      {
        method: 'PUT',
        url: 'http://localhost:8080/v1/bible/plans/plan-1/chapters/batch',
        key: 'batch-1',
        body: {
          items: [
            { bookCode: 'GEN', chapters: [11] },
            { bookCode: 'JOB', chapters: [1, 2] },
          ],
          completed: true,
        },
      },
      {
        method: 'PATCH',
        url: 'http://localhost:8080/v1/bible/plans/plan-1',
        key: 'sched-1',
        body: {
          schedule: {
            startDate: '2026-12-01',
            chaptersPerDay: 4,
            frequency: 'custom',
            daysOfWeek: [1, 3, 5],
            catchUpPolicy: 'keep_schedule',
            pausedAt: '2026-12-05',
          },
        },
      },
    ]);
  });

  it('supports typed collection CRUD, item listing, membership, and showcase sharing operations', async () => {
    const calls: Array<{ method: string; url: string; key: string | null }> = [];
    const sampleCollection = {
      id: 'col-1',
      name: 'Favoritos',
      description: 'Livros e filmes',
      status: 'active',
      allowedTypes: [],
      itemCount: 1,
      previewItems: [],
      shareId: null,
      sharedAt: null,
      createdAt: '2026-12-06T10:00:00Z',
      updatedAt: '2026-12-06T10:00:00Z',
    };
    const sampleShowcase = {
      shareId: 'tok_abc123',
      name: 'Favoritos',
      description: 'Livros e filmes',
      allowedTypes: [],
      itemCount: 1,
      completedCount: 1,
      averageRating: 5,
      ratedCount: 1,
      typeCounts: { book: 1, movie: 0, series: 0, music: 0 },
      previewItems: [],
      items: [],
      truncated: false,
      sharedAt: '2026-12-06T10:05:00Z',
      updatedAt: '2026-12-06T10:05:00Z',
    };

    const mockFetch: typeof globalThis.fetch = async (input) => {
      const req = input instanceof Request ? input : new Request(input);
      calls.push({
        method: req.method,
        url: req.url,
        key: req.headers.get('Idempotency-Key'),
      });

      if (req.method === 'POST' && req.url.endsWith('/v1/collections/col-1/share')) {
        return new Response(
          JSON.stringify({
            collection: {
              ...sampleCollection,
              shareId: 'tok_abc123',
              sharedAt: '2026-12-06T10:05:00Z',
            },
            showcase: sampleShowcase,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }

      if (req.method === 'DELETE' && req.url.endsWith('/v1/collections/col-1/share')) {
        return new Response(JSON.stringify(sampleCollection), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      if (req.method === 'GET' && req.url.endsWith('/v1/shared/collections/tok_abc123')) {
        return new Response(JSON.stringify(sampleShowcase), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      if (req.method === 'GET' && req.url.endsWith('/items?type=book&limit=10')) {
        return new Response(
          JSON.stringify({
            collection: sampleCollection,
            items: [],
            nextCursor: null,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }

      if (req.url.includes('/items/book-1')) {
        return new Response(
          JSON.stringify({
            collection: sampleCollection,
            itemId: 'book-1',
            collectionIds: req.method === 'PUT' ? ['col-1'] : [],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }

      if (req.method === 'GET') {
        return new Response(JSON.stringify({ items: [sampleCollection], nextCursor: null }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      return new Response(JSON.stringify(sampleCollection), {
        status: req.method === 'POST' ? 201 : 200,
        headers: { 'Content-Type': 'application/json' },
      });
    };

    const client = createBookselfClient({
      baseUrl: 'http://localhost:8080',
      fetch: mockFetch,
    });

    const listRes = await client.GET('/v1/collections', {
      params: { query: { status: 'active', limit: 20 } },
    });
    assert.equal(listRes.error, undefined);
    assert.equal(listRes.data?.items[0]?.name, 'Favoritos');

    const patchRes = await client.PATCH('/v1/collections/{collectionId}', {
      params: { path: { collectionId: 'col-1' }, header: { 'Idempotency-Key': 'col-upd-1' } },
      body: { name: 'Favoritos 2026', status: 'archived' },
    });
    assert.equal(patchRes.error, undefined);

    const addRes = await client.PUT('/v1/collections/{collectionId}/items/{itemId}', {
      params: {
        path: { collectionId: 'col-1', itemId: 'book-1' },
        header: { 'Idempotency-Key': 'col-add-1' },
      },
    });
    assert.equal(addRes.error, undefined);
    assert.deepEqual(addRes.data?.collectionIds, ['col-1']);

    const itemsRes = await client.GET('/v1/collections/{collectionId}/items', {
      params: { path: { collectionId: 'col-1' }, query: { type: 'book', limit: 10 } },
    });
    assert.equal(itemsRes.error, undefined);
    assert.equal(itemsRes.data?.collection.id, 'col-1');

    const remRes = await client.DELETE('/v1/collections/{collectionId}/items/{itemId}', {
      params: {
        path: { collectionId: 'col-1', itemId: 'book-1' },
        header: { 'Idempotency-Key': 'col-rem-1' },
      },
    });
    assert.equal(remRes.error, undefined);
    assert.deepEqual(remRes.data?.collectionIds, []);

    const shareRes = await client.POST('/v1/collections/{collectionId}/share', {
      params: {
        path: { collectionId: 'col-1' },
        header: { 'Idempotency-Key': 'col-share-1' },
      },
    });
    assert.equal(shareRes.error, undefined);
    assert.equal(shareRes.data?.collection.shareId, 'tok_abc123');
    assert.equal(shareRes.data?.showcase.averageRating, 5);

    const publicShowcaseRes = await client.GET('/v1/shared/collections/{shareId}', {
      params: { path: { shareId: 'tok_abc123' } },
    });
    assert.equal(publicShowcaseRes.error, undefined);
    assert.equal(publicShowcaseRes.data?.name, 'Favoritos');

    const revokeRes = await client.DELETE('/v1/collections/{collectionId}/share', {
      params: {
        path: { collectionId: 'col-1' },
        header: { 'Idempotency-Key': 'col-revoke-1' },
      },
    });
    assert.equal(revokeRes.error, undefined);
    assert.equal(revokeRes.data?.shareId, null);

    assert.equal(calls.length, 8);
  });

  it('calls reading sessions, summary, and goal endpoints with Idempotency-Key', async () => {
    const calls: Array<{ method: string; url: string; key: string | null }> = [];
    const sampleSession = {
      id: 'rsess-1',
      bookId: 'book-1',
      bookTitle: 'Confissões',
      bookAuthor: 'Agostinho',
      mediaType: 'book',
      kind: 'reading',
      source: 'manual',
      amount: 25,
      unit: 'pages',
      fromPage: 10,
      toPage: 35,
      fromTotalPages: null,
      toTotalPages: null,
      durationMinutes: 30,
      completedBook: false,
      loggedDate: '2026-12-07',
      timezone: 'America/Sao_Paulo',
      note: 'Boa leitura',
      createdAt: '2026-12-07T12:00:00Z',
    };
    const sampleBook = {
      id: 'book-1',
      type: 'book',
      title: 'Confissões',
      coverUrl: null,
      status: 'in_progress',
      rating: null,
      tags: [],
      collectionIds: [],
      notes: '',
      details: {
        author: 'Agostinho',
        isbn: null,
        publisher: null,
        totalPages: 400,
        currentPage: 35,
        format: 'physical',
      },
      startedAt: '2026-12-07T12:00:00Z',
      finishedAt: null,
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-07T12:00:00Z',
    };
    const sampleGoal = {
      metric: 'pages',
      period: 'weekly',
      target: 100,
      active: true,
      updatedAt: '2026-12-07T12:00:00Z',
    };

    const mockFetch: typeof globalThis.fetch = async (input) => {
      const req = input instanceof Request ? input : new Request(input);
      calls.push({
        method: req.method,
        url: req.url,
        key: req.headers.get('Idempotency-Key'),
      });

      if (req.method === 'POST' && req.url.endsWith('/v1/reading/sessions')) {
        return new Response(JSON.stringify({ session: sampleSession, book: sampleBook }), {
          status: 201,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (req.method === 'GET' && req.url.includes('/v1/reading/sessions')) {
        return new Response(JSON.stringify({ items: [sampleSession], nextCursor: null }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (req.method === 'GET' && req.url.includes('/v1/reading/summary')) {
        return new Response(
          JSON.stringify({
            today: '2026-12-07',
            timezone: 'America/Sao_Paulo',
            bookId: null,
            period: {
              from: '2026-12-01',
              to: '2026-12-07',
              days: 7,
              pagesRead: 25,
              sessionsCount: 1,
              correctionsCount: 0,
              editionChangesCount: 0,
              booksCompleted: 0,
              durationMinutes: 30,
              activeDays: 1,
            },
            previousPeriod: null,
            daily: [],
            weekly: [],
            goal: null,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (req.url.endsWith('/v1/reading/goal')) {
        return new Response(JSON.stringify({ goal: sampleGoal }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(null, { status: 204 });
    };

    const client = createBookselfClient({
      baseUrl: 'http://localhost:8080',
      fetch: mockFetch,
    });

    const createRes = await client.POST('/v1/reading/sessions', {
      params: { header: { 'Idempotency-Key': 'sess-1' } },
      body: { bookId: 'book-1', kind: 'reading', pagesDelta: 25 },
    });
    assert.equal(createRes.error, undefined);
    assert.equal(createRes.data?.session.amount, 25);

    const listRes = await client.GET('/v1/reading/sessions', {
      params: { query: { bookId: 'book-1', from: '2026-12-01', to: '2026-12-07' } },
    });
    assert.equal(listRes.error, undefined);
    assert.equal(listRes.data?.items.length, 1);

    const summaryRes = await client.GET('/v1/reading/summary', {
      params: { query: { from: '2026-12-01', to: '2026-12-07', compare: false } },
    });
    assert.equal(summaryRes.error, undefined);
    assert.equal(summaryRes.data?.period.pagesRead, 25);

    const goalRes = await client.PUT('/v1/reading/goal', {
      params: { header: { 'Idempotency-Key': 'goal-1' } },
      body: { metric: 'pages', period: 'weekly', target: 100, active: true },
    });
    assert.equal(goalRes.error, undefined);
    assert.equal(goalRes.data?.goal?.target, 100);

    const delRes = await client.DELETE('/v1/reading/sessions/{sessionId}', {
      params: {
        path: { sessionId: 'rsess-1' },
        query: { revertProgress: true },
        header: { 'Idempotency-Key': 'sess-del-1' },
      },
    });
    assert.equal(delRes.error, undefined);
    assert.equal(calls.length, 5);
    assert.equal(calls[0]?.key, 'sess-1');
    assert.equal(calls[3]?.key, 'goal-1');
  });

  it('supports profile update, versioned account export, and confirmed account deletion', async () => {
    const calls: Array<{ method: string; url: string; key: string | null; body: string }> = [];
    const baseProfile = {
      uid: 'user-123',
      email: 'reader@bookself.app',
      emailVerified: true,
      authProvider: 'password' as const,
      displayName: 'Leitor Bookself',
      timezone: 'America/Recife',
      preferences: {
        theme: 'dark' as const,
        locale: 'pt-BR' as const,
        bibleTranslation: 'NVI' as const,
        comfortableReading: true,
        showHomeStreak: false,
        dailyBibleReminderEnabled: true,
        dailyBibleReminderTime: '07:30',
        weeklyGoalsSummaryEnabled: true,
        weeklyGoalsSummaryDay: 0,
        weeklyGoalsSummaryTime: '19:00',
      },
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-07T12:00:00Z',
    };

    const mockFetch: typeof globalThis.fetch = async (input) => {
      const req = input instanceof Request ? input : new Request(input);
      const body = req.method === 'PATCH' || req.method === 'DELETE' ? await req.text() : '';
      calls.push({
        method: req.method,
        url: req.url,
        key: req.headers.get('Idempotency-Key'),
        body,
      });

      if (req.method === 'PATCH' && req.url.endsWith('/v1/me')) {
        return new Response(JSON.stringify(baseProfile), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      if (req.method === 'GET' && req.url.endsWith('/v1/me/export')) {
        return new Response(
          JSON.stringify({
            schemaVersion: '1.0.0',
            exportedAt: '2026-12-07T12:05:00Z',
            account: {
              ...baseProfile,
              activeBiblePlanId: null,
              readingGoal: null,
            },
            summary: {
              books: { total: 0, planned: 0, inProgress: 0, completed: 0, pagesReadTotal: 0 },
              media: {
                total: 0,
                movies: 0,
                series: 0,
                music: 0,
                planned: 0,
                inProgress: 0,
                completed: 0,
              },
              bible: {
                activePlanId: null,
                activePlanName: null,
                chaptersRead: 0,
                totalChapters: 1189,
                completedBooks: 0,
                oldTestamentChaptersRead: 0,
                newTestamentChaptersRead: 0,
                bookChapterCounts: {},
                currentStreakDays: 0,
                longestStreakDays: 0,
                today: '2026-12-07',
                recentDays: {},
              },
              updatedAt: '2026-12-07T12:05:00Z',
            },
            books: [],
            mediaItems: [],
            collections: [],
            readingSessions: [],
            biblePlans: [],
            bibleActivity: [],
            counts: {
              books: 0,
              mediaItems: 0,
              collections: 0,
              readingSessions: 0,
              biblePlans: 0,
              bibleActivityMonths: 0,
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }

      if (req.method === 'DELETE' && req.url.endsWith('/v1/me')) {
        if (req.headers.get('Idempotency-Key') === 'del-stale') {
          return new Response(
            JSON.stringify({
              code: 'reauthentication_required',
              message: 'Reautenticação recente obrigatória antes de excluir a conta.',
            }),
            { status: 403, headers: { 'Content-Type': 'application/json' } },
          );
        }
        return new Response(
          JSON.stringify({
            deleted: true,
            uid: 'user-123',
            deletedAt: '2026-12-07T12:06:00Z',
            authDeleted: true,
            verifiedEmpty: true,
            deletedCounts: {
              profile: 1,
              stats: 1,
              mediaItems: 2,
              collections: 1,
              consumptionLogs: 3,
              biblePlans: 1,
              bibleActivity: 1,
              idempotencyKeys: 2,
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }

      return new Response(null, { status: 404 });
    };

    const client = createBookselfClient({
      baseUrl: 'http://localhost:8080',
      fetch: mockFetch,
    });

    const patchRes = await client.PATCH('/v1/me', {
      params: { header: { 'Idempotency-Key': 'me-upd-1' } },
      body: {
        displayName: 'Leitor Bookself',
        timezone: 'America/Recife',
        preferences: {
          theme: 'dark',
          locale: 'pt-BR',
          bibleTranslation: 'NVI',
          comfortableReading: true,
          showHomeStreak: false,
          dailyBibleReminderEnabled: true,
          dailyBibleReminderTime: '07:30',
          weeklyGoalsSummaryEnabled: true,
          weeklyGoalsSummaryDay: 0,
          weeklyGoalsSummaryTime: '19:00',
        },
      },
    });
    assert.equal(patchRes.error, undefined);
    assert.equal(patchRes.data?.preferences.bibleTranslation, 'NVI');
    assert.equal(patchRes.data?.preferences.comfortableReading, true);
    assert.equal(patchRes.data?.preferences.showHomeStreak, false);
    assert.equal(patchRes.data?.preferences.dailyBibleReminderTime, '07:30');

    const exportRes = await client.GET('/v1/me/export');
    assert.equal(exportRes.error, undefined);
    assert.equal(exportRes.data?.schemaVersion, '1.0.0');
    assert.equal(exportRes.data?.account.email, 'reader@bookself.app');

    const staleDeleteRes = await client.DELETE('/v1/me', {
      params: { header: { 'Idempotency-Key': 'del-stale' } },
      body: { confirmation: 'EXCLUIR' },
    });
    assert.equal(staleDeleteRes.response.status, 403);
    assert.equal(staleDeleteRes.error?.code, 'reauthentication_required');

    const deleteRes = await client.DELETE('/v1/me', {
      params: { header: { 'Idempotency-Key': 'del-fresh' } },
      body: { confirmation: 'EXCLUIR' },
    });
    assert.equal(deleteRes.error, undefined);
    assert.equal(deleteRes.data?.verifiedEmpty, true);
    assert.equal(deleteRes.data?.authDeleted, true);
    assert.equal(calls.length, 4);
    assert.equal(calls[0]?.key, 'me-upd-1');
    assert.deepEqual(JSON.parse(calls[3]?.body ?? '{}'), { confirmation: 'EXCLUIR' });
  });

  it('supports Bible notes list, create with Idempotency-Key, and delete', async () => {
    const calls: Array<{ method: string; url: string; key: string | null; body: string }> = [];
    const mockFetch: typeof globalThis.fetch = async (input, init) => {
      const req = input instanceof Request ? input : new Request(input, init);
      const body = await req.text();
      calls.push({
        method: req.method,
        url: req.url,
        key: req.headers.get('Idempotency-Key'),
        body,
      });

      if (req.method === 'GET' && req.url.includes('/v1/bible/notes')) {
        return new Response(
          JSON.stringify({
            items: [
              {
                id: 'bnote-1',
                bookCode: 'PSA',
                chapter: 23,
                verse: '1',
                verseText: 'O Senhor é o meu pastor',
                note: 'Confiança diária',
                createdAt: '2026-12-14T10:00:00Z',
                updatedAt: '2026-12-14T10:00:00Z',
              },
            ],
            nextCursor: null,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }

      if (req.method === 'POST' && req.url.endsWith('/v1/bible/notes')) {
        return new Response(
          JSON.stringify({
            id: 'bnote-2',
            bookCode: 'ROM',
            chapter: 8,
            verse: '1',
            verseText: null,
            note: 'Sem condenação',
            createdAt: '2026-12-14T10:05:00Z',
            updatedAt: '2026-12-14T10:05:00Z',
          }),
          { status: 201, headers: { 'Content-Type': 'application/json' } },
        );
      }

      if (req.method === 'DELETE' && req.url.endsWith('/v1/bible/notes/bnote-2')) {
        return new Response(null, { status: 204 });
      }

      return new Response(null, { status: 404 });
    };

    const client = createBookselfClient({
      baseUrl: 'http://localhost:8080',
      fetch: mockFetch,
    });

    const listRes = await client.GET('/v1/bible/notes', {
      params: { query: { bookCode: 'PSA', limit: 20 } },
    });
    assert.equal(listRes.error, undefined);
    assert.equal(listRes.data?.items.length, 1);

    const createRes = await client.POST('/v1/bible/notes', {
      params: { header: { 'Idempotency-Key': 'bnote-create-1' } },
      body: { bookCode: 'ROM', chapter: 8, verse: '1', note: 'Sem condenação' },
    });
    assert.equal(createRes.error, undefined);
    assert.equal(createRes.data?.id, 'bnote-2');

    const deleteRes = await client.DELETE('/v1/bible/notes/{noteId}', {
      params: {
        path: { noteId: 'bnote-2' },
        header: { 'Idempotency-Key': 'bnote-del-1' },
      },
    });
    assert.equal(deleteRes.response.status, 204);
    assert.equal(calls[1]?.key, 'bnote-create-1');
    assert.equal(calls[2]?.key, 'bnote-del-1');
  });
});
