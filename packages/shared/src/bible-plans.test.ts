import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  type BiblePlanLike,
  resolveActiveBiblePlanId,
  resolveViewingBiblePlanId,
  selectFallbackActiveBiblePlan,
} from './bible-plans.ts';

const basePlans: BiblePlanLike[] = [
  {
    id: 'plan-archived',
    status: 'archived',
    updatedAt: '2026-12-04T12:00:00Z',
    startedAt: '2026-12-01T00:00:00Z',
  },
  {
    id: 'plan-completed',
    status: 'completed',
    updatedAt: '2026-12-03T12:00:00Z',
    startedAt: '2026-11-01T00:00:00Z',
  },
  {
    id: 'plan-active-older',
    status: 'active',
    updatedAt: '2026-12-01T10:00:00Z',
    startedAt: '2026-10-01T00:00:00Z',
  },
  {
    id: 'plan-active-newer',
    status: 'active',
    updatedAt: '2026-12-02T10:00:00Z',
    startedAt: '2026-11-15T00:00:00Z',
  },
];

describe('bible plan active resolution', () => {
  it('selects active plans over completed, ignoring archived and excluded plans', () => {
    assert.equal(selectFallbackActiveBiblePlan(basePlans)?.id, 'plan-active-newer');
    assert.equal(
      selectFallbackActiveBiblePlan(basePlans, 'plan-active-newer')?.id,
      'plan-active-older',
    );
    assert.equal(
      selectFallbackActiveBiblePlan(basePlans.filter((p) => p.status !== 'active'))?.id,
      'plan-completed',
    );
    assert.equal(
      selectFallbackActiveBiblePlan(basePlans.filter((p) => p.status === 'archived')),
      null,
    );
  });

  it('uses deterministic tie-breaking on updatedAt, startedAt, and id', () => {
    const tied: BiblePlanLike[] = [
      {
        id: 'plan-b',
        status: 'active',
        updatedAt: '2026-12-01T10:00:00Z',
        startedAt: '2026-11-01T00:00:00Z',
      },
      {
        id: 'plan-a',
        status: 'active',
        updatedAt: '2026-12-01T10:00:00Z',
        startedAt: '2026-11-01T00:00:00Z',
      },
    ];
    assert.equal(selectFallbackActiveBiblePlan(tied)?.id, 'plan-a');
  });

  it('resolves persisted activePlanId only when present and non-archived', () => {
    assert.equal(resolveActiveBiblePlanId(basePlans, 'plan-active-older'), 'plan-active-older');
    assert.equal(resolveActiveBiblePlanId(basePlans, 'plan-completed'), 'plan-completed');
    assert.equal(resolveActiveBiblePlanId(basePlans, 'plan-archived'), 'plan-active-newer');
    assert.equal(resolveActiveBiblePlanId(basePlans, 'missing'), 'plan-active-newer');
    assert.equal(resolveActiveBiblePlanId([], 'plan-active-older'), null);
  });

  it('keeps viewingPlanId independent of activePlanId, including archived plans', () => {
    assert.equal(
      resolveViewingBiblePlanId(basePlans, 'plan-archived', 'plan-active-newer'),
      'plan-archived',
    );
    assert.equal(
      resolveViewingBiblePlanId(basePlans, 'deleted', 'plan-active-newer'),
      'plan-active-newer',
    );
    assert.equal(resolveViewingBiblePlanId(basePlans, null, null), 'plan-archived');
    assert.equal(resolveViewingBiblePlanId([], 'plan-archived', null), null);
  });
});
