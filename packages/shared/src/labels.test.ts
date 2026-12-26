import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  BOOK_FORMAT_LABELS,
  BOOK_STATUS_LABELS,
  formatLongDatePtBr,
  formatShortDatePtBr,
  MEDIA_STATUS_LABELS,
  MEDIA_TYPE_LABELS,
} from './labels.ts';

describe('shared labels and date formatters', () => {
  it('provides complete status, format and media type labels in Portuguese', () => {
    assert.equal(MEDIA_STATUS_LABELS.planned, 'Planejado');
    assert.equal(MEDIA_STATUS_LABELS.completed, 'Concluído');
    assert.equal(BOOK_STATUS_LABELS.planned, 'Quero ler');
    assert.equal(BOOK_STATUS_LABELS.in_progress, 'Lendo');
    assert.equal(BOOK_FORMAT_LABELS.physical, 'Físico');
    assert.equal(BOOK_FORMAT_LABELS.ebook, 'E-book');
    assert.equal(BOOK_FORMAT_LABELS.audiobook, 'Audiobook');
    assert.equal(MEDIA_TYPE_LABELS.book, 'Livro');
    assert.equal(MEDIA_TYPE_LABELS.movie, 'Filme');
    assert.equal(MEDIA_TYPE_LABELS.series, 'Série');
  });

  it('formats valid ISO dates and returns em-dash for invalid inputs', () => {
    assert.equal(formatShortDatePtBr(null), '—');
    assert.equal(formatShortDatePtBr('invalid'), '—');
    assert.equal(formatLongDatePtBr(undefined), '—');
    assert.match(formatShortDatePtBr('2026-05-10T12:00:00.000Z'), /10/);
    assert.match(formatLongDatePtBr('2026-05-10T12:00:00.000Z'), /2026/);
  });
});
