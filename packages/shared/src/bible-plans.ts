export type BiblePlanStatus = 'active' | 'completed' | 'archived';

export interface BiblePlanLike {
  id: string;
  status: BiblePlanStatus;
  updatedAt: string;
  startedAt: string;
}

function statusPriority(status: BiblePlanStatus): number {
  switch (status) {
    case 'active':
      return 0;
    case 'completed':
      return 1;
    default:
      return 2;
  }
}

function compareDescIso(a: string, b: string): number {
  const timeA = Date.parse(a);
  const timeB = Date.parse(b);
  if (Number.isFinite(timeA) && Number.isFinite(timeB) && timeA !== timeB) {
    return timeB - timeA;
  }
  if (a !== b) {
    return b.localeCompare(a);
  }
  return 0;
}

/**
 * Deterministically picks the fallback active plan among non-archived plans.
 * Matches backend Go `SelectFallbackActivePlan` ordering:
 * active > completed, then updatedAt desc, then startedAt desc, then id asc.
 */
export function selectFallbackActiveBiblePlan<T extends BiblePlanLike>(
  plans: readonly T[],
  excludePlanId?: string | null,
): T | null {
  const candidates = plans.filter(
    (plan) => plan.id !== excludePlanId && plan.status !== 'archived',
  );
  if (candidates.length === 0) return null;

  candidates.sort((a, b) => {
    const rankDiff = statusPriority(a.status) - statusPriority(b.status);
    if (rankDiff !== 0) return rankDiff;
    const updatedDiff = compareDescIso(a.updatedAt, b.updatedAt);
    if (updatedDiff !== 0) return updatedDiff;
    const startedDiff = compareDescIso(a.startedAt, b.startedAt);
    if (startedDiff !== 0) return startedDiff;
    return a.id.localeCompare(b.id);
  });

  return candidates[0] ?? null;
}

export function resolveActiveBiblePlanId<T extends BiblePlanLike>(
  plans: readonly T[],
  persistedActivePlanId?: string | null,
): string | null {
  if (persistedActivePlanId) {
    const match = plans.find(
      (plan) => plan.id === persistedActivePlanId && plan.status !== 'archived',
    );
    if (match) return match.id;
  }

  return selectFallbackActiveBiblePlan(plans)?.id ?? null;
}

export function resolveViewingBiblePlanId<T extends Pick<BiblePlanLike, 'id'>>(
  plans: readonly T[],
  currentViewingId: string | null | undefined,
  activePlanId: string | null | undefined,
): string | null {
  if (currentViewingId && plans.some((plan) => plan.id === currentViewingId)) {
    return currentViewingId;
  }
  if (activePlanId && plans.some((plan) => plan.id === activePlanId)) {
    return activePlanId;
  }
  return plans[0]?.id ?? null;
}
