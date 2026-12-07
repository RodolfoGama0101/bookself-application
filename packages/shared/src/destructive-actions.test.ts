import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  BIBLE_CLEAR_CONFIRM_THRESHOLD,
  buildArchiveBiblePlanCopy,
  buildArchiveCollectionCopy,
  buildClearBibleBookCopy,
  buildDeleteAccountCopy,
  buildDeleteBiblePlanCopy,
  buildDeleteBookCopy,
  buildDeleteCollectionCopy,
  buildDeleteMediaCopy,
  buildDeleteReadingSessionCopy,
  computeUnreadChapters,
  extractApiErrorMessage,
  shouldConfirmClearBibleBook,
} from './destructive-actions.ts';

describe('shouldConfirmClearBibleBook', () => {
  const cases = [
    { count: -1, expected: false },
    { count: 0, expected: false },
    { count: 1, expected: false },
    { count: BIBLE_CLEAR_CONFIRM_THRESHOLD, expected: true },
    { count: 50, expected: true },
  ];

  for (const testCase of cases) {
    it(`returns ${String(testCase.expected)} for ${testCase.count} read chapters`, () => {
      assert.equal(shouldConfirmClearBibleBook(testCase.count), testCase.expected);
    });
  }
});

describe('computeUnreadChapters', () => {
  it('returns sorted missing chapters within 1..totalChapters', () => {
    assert.deepEqual(computeUnreadChapters(5, [5, 2, 99, 0]), [1, 3, 4]);
    assert.deepEqual(computeUnreadChapters(3, [1, 2, 3]), []);
    assert.deepEqual(computeUnreadChapters(0, [1]), []);
  });
});

describe('extractApiErrorMessage', () => {
  const cases: Array<{ name: string; input: unknown; expected: string }> = [
    {
      name: 'OpenAPI envelope error.error.message',
      input: { error: { code: 'internal_error', message: 'Falha no Firestore' } },
      expected: 'Falha no Firestore',
    },
    {
      name: 'direct object message',
      input: { message: 'Tempo esgotado' },
      expected: 'Tempo esgotado',
    },
    {
      name: 'Error instance',
      input: new Error('Conexão recusada'),
      expected: 'Conexão recusada',
    },
    {
      name: 'non-empty string',
      input: '  Erro ao remover  ',
      expected: 'Erro ao remover',
    },
    {
      name: 'blank or unknown falls back',
      input: { error: { message: '   ' } },
      expected: 'Fallback',
    },
    {
      name: 'null falls back',
      input: null,
      expected: 'Fallback',
    },
  ];

  for (const testCase of cases) {
    it(testCase.name, () => {
      assert.equal(extractApiErrorMessage(testCase.input, 'Fallback'), testCase.expected);
    });
  }
});

describe('destructive impact copy builders', () => {
  it('builds bible plan copy with singular/plural progress and active plan warning', () => {
    const emptyPlan = buildDeleteBiblePlanCopy({
      name: 'Novo Ciclo',
      completedCount: 0,
      completedBooks: 0,
      isActive: false,
    });
    assert.equal(emptyPlan.tone, 'destructive');
    assert.equal(emptyPlan.title, 'Excluir plano "Novo Ciclo"?');
    assert.equal(emptyPlan.confirmLabel, 'Excluir plano');
    assert.match(emptyPlan.details[0] ?? '', /Nenhum capítulo/);

    const activePlan = buildDeleteBiblePlanCopy({
      name: 'Leitura Anual',
      completedCount: 120,
      completedBooks: 4,
      isActive: true,
      remainingActiveFallbackName: 'Plano NT',
    });
    assert.match(
      activePlan.details[0] ?? '',
      /120 capítulos lidos de 1189 \(4 livros concluídos\)/,
    );
    assert.ok(activePlan.details.some((d) => d.includes('Plano NT')));

    const lastActivePlan = buildDeleteBiblePlanCopy({
      name: 'Último Plano',
      completedCount: 5,
      completedBooks: 0,
      isActive: true,
    });
    assert.ok(lastActivePlan.details.some((d) => d.includes('sem plano ativo')));

    const archiveActive = buildArchiveBiblePlanCopy({
      name: 'Leitura Anual',
      completedCount: 45,
      isActive: true,
      remainingActiveFallbackName: 'Novo Testamento',
    });
    assert.equal(archiveActive.tone, 'warning');
    assert.equal(archiveActive.confirmLabel, 'Arquivar plano');
    assert.ok(archiveActive.details.some((d) => d.includes('45 de 1189')));
    assert.ok(archiveActive.details.some((d) => d.includes('Novo Testamento')));
  });

  it('builds clear bible book copy with undo guidance', () => {
    const copy = buildClearBibleBookCopy({
      bookName: 'Salmos',
      readCount: 12,
      totalChapters: 150,
      planName: 'Anual',
    });
    assert.equal(copy.tone, 'warning');
    assert.equal(copy.confirmLabel, 'Limpar capítulos');
    assert.match(copy.description, /12 capítulos marcados/);
    assert.ok(copy.details.some((d) => d.includes('Plano afetado: Anual')));
    assert.ok(copy.details.some((d) => d.includes('desfazer')));
  });

  it('builds delete book copy including progress, rating and notes impact', () => {
    const withMeta = buildDeleteBookCopy({
      title: 'O Peregrino',
      author: 'John Bunyan',
      currentPage: 100,
      totalPages: 200,
      rating: 5,
      hasNotes: true,
    });
    assert.equal(withMeta.tone, 'destructive');
    assert.equal(withMeta.title, 'Excluir "O Peregrino"?');
    assert.ok(withMeta.details.some((d) => d.includes('Página 100 de 200 (50%)')));
    assert.ok(withMeta.details.some((d) => d.includes('5 estrelas')));
    assert.ok(withMeta.details.some((d) => d.includes('anotações')));

    const minimal = buildDeleteBookCopy({
      title: 'Confissões',
      author: 'Agostinho',
      currentPage: 0,
      totalPages: 300,
      rating: null,
      hasNotes: false,
    });
    assert.equal(minimal.details.length, 2);
  });

  it('builds delete media copy for series, movies and music', () => {
    const series = buildDeleteMediaCopy({
      title: 'The Chosen',
      type: 'series',
      statusLabel: 'Em andamento',
      currentEpisode: 8,
      totalEpisodes: 24,
      rating: 5,
      hasNotes: true,
    });
    assert.equal(series.tone, 'destructive');
    assert.ok(series.details.some((d) => d.includes('Série')));
    assert.ok(series.details.some((d) => d.includes('Episódio 8 de 24')));
    assert.ok(series.details.some((d) => d.includes('5 estrelas')));
    assert.ok(series.details.some((d) => d.includes('anotações')));

    const music = buildDeleteMediaCopy({
      title: 'Hinos',
      type: 'music',
      statusLabel: 'Planejado',
      rating: null,
      hasNotes: false,
    });
    assert.equal(music.details.length, 1);
    assert.match(music.details[0] ?? '', /Música · Status: Planejado/);
  });

  it('builds archive and delete collection copies clarifying that member items are preserved', () => {
    const archiveCopy = buildArchiveCollectionCopy({ name: 'Favoritos', itemCount: 3 });
    assert.equal(archiveCopy.tone, 'warning');
    assert.ok(archiveCopy.details.some((d) => d.includes('3 itens')));

    const deleteCopy = buildDeleteCollectionCopy({
      name: 'Favoritos',
      itemCount: 2,
      status: 'archived',
    });
    assert.equal(deleteCopy.tone, 'destructive');
    assert.match(deleteCopy.description, /preserva todos os livros/i);
    assert.ok(deleteCopy.details.some((d) => d.includes('2 itens')));
    assert.ok(deleteCopy.details.some((d) => d.includes('arquivada')));
  });

  it('builds delete reading session copy with revert details', () => {
    const copy = buildDeleteReadingSessionCopy({
      bookTitle: 'Confissões',
      kindLabel: 'Leitura',
      amount: 25,
      loggedDate: '2026-12-07',
      fromPage: 40,
      toPage: 65,
      revertProgress: true,
    });
    assert.equal(copy.tone, 'destructive');
    assert.ok(copy.details.some((d) => d.includes('+25 pág.')));
    assert.ok(copy.details.some((d) => d.includes('voltará para a página 40')));
  });

  it('builds delete account copy with permanent item counts and export warning', () => {
    const copy = buildDeleteAccountCopy({
      email: 'leitor@bookself.app',
      booksCount: 12,
      mediaCount: 4,
      collectionsCount: 2,
      readingSessionsCount: 9,
      biblePlansCount: 1,
    });
    assert.equal(copy.tone, 'destructive');
    assert.match(copy.description, /exportar uma cópia/i);
    assert.ok(copy.details.some((d) => d.includes('leitor@bookself.app')));
    assert.ok(copy.details.some((d) => d.includes('12 livros')));
    assert.ok(copy.details.some((d) => d.includes('1 plano bíblico')));
  });
});
