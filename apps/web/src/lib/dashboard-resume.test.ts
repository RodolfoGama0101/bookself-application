import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { getDashboardResume } from './dashboard-resume.ts';

describe('getDashboardResume', () => {
  it('routes chronological plans from Genesis 11 directly to Job 1 with daily batch hint', () => {
    const [top] = getDashboardResume(
      [],
      {
        id: 'plan-chron',
        name: 'Bíblia Cronológica',
        translation: 'ARC',
        planType: 'chronological',
        status: 'active',
        completedCount: 11,
        completedChapters: { GEN: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] },
        lastRead: {
          bookCode: 'GEN',
          chapter: 11,
          readAt: '2026-12-05T10:00:00Z',
        },
        schedule: {
          startDate: '2026-12-02',
          chaptersPerDay: 3,
          frequency: 'daily',
          catchUpPolicy: 'recalculate',
          pausedAt: null,
        },
        startedAt: '2026-12-02T00:00:00Z',
        finishedAt: null,
        updatedAt: '2026-12-05T10:00:00Z',
      },
      null,
      '2026-12-05',
    );

    assert.equal(top?.kind, 'bible');
    assert.equal(top?.href, '/bible?plan=plan-chron&book=JOB&chapter=1');
    assert.equal(top?.next, 'Próximo capítulo: Jó 1');
  });

  it('shows multi-chapter daily batch hint for new sequential plans', () => {
    const [top] = getDashboardResume(
      [],
      {
        id: 'plan-seq',
        name: 'Plano Sequencial',
        translation: 'ARC',
        planType: 'sequential',
        status: 'active',
        completedCount: 0,
        completedChapters: {},
        schedule: {
          startDate: '2026-12-05',
          chaptersPerDay: 3,
          frequency: 'daily',
          catchUpPolicy: 'recalculate',
          pausedAt: null,
        },
        startedAt: '2026-12-05T00:00:00Z',
        finishedAt: null,
        updatedAt: '2026-12-05T00:00:00Z',
      },
      null,
      '2026-12-05',
    );

    assert.equal(top?.href, '/bible?plan=plan-seq&book=GEN&chapter=1');
    assert.equal(top?.next, 'Leitura de hoje: Gênesis 1–3');
  });
});
