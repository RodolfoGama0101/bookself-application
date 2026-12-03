import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createBiblePlanSchema, createBookSchema, toggleBibleChaptersSchema } from './schemas.ts';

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

  it('validates createBiblePlanSchema', () => {
    const res = createBiblePlanSchema.safeParse({
      name: 'Leitura Anual 2026',
      planType: 'sequential',
    });
    assert.equal(res.success, true);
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
});
