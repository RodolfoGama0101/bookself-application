package bible

import "sort"

// SelectFallbackActivePlan deterministically chooses the next active plan when
// the current active plan is unavailable, archived, or deleted.
// Priority: active plans over completed plans, then most recently updated,
// then most recently started, then lexicographical ID.
func SelectFallbackActivePlan(plans []Plan, excludeID string) *Plan {
	candidates := make([]Plan, 0, len(plans))
	for _, p := range plans {
		if p.ID == excludeID || p.Status == PlanStatusArchived {
			continue
		}
		candidates = append(candidates, p)
	}
	if len(candidates) == 0 {
		return nil
	}

	sort.Slice(candidates, func(i, j int) bool {
		a, b := candidates[i], candidates[j]
		aRank := statusPriority(a.Status)
		bRank := statusPriority(b.Status)
		if aRank != bRank {
			return aRank < bRank
		}
		if !a.UpdatedAt.Equal(b.UpdatedAt) {
			return a.UpdatedAt.After(b.UpdatedAt)
		}
		if !a.StartedAt.Equal(b.StartedAt) {
			return a.StartedAt.After(b.StartedAt)
		}
		return a.ID < b.ID
	})

	selected := candidates[0]
	return &selected
}

// ResolveActivePlanID validates storedID against plans (requiring it to exist
// and not be archived) or falls back to SelectFallbackActivePlan.
func ResolveActivePlanID(plans []Plan, storedID *string) *string {
	if storedID != nil && *storedID != "" {
		for _, p := range plans {
			if p.ID == *storedID && p.Status != PlanStatusArchived {
				id := p.ID
				return &id
			}
		}
	}

	fallback := SelectFallbackActivePlan(plans, "")
	if fallback == nil {
		return nil
	}
	id := fallback.ID
	return &id
}

func statusPriority(status PlanStatus) int {
	switch status {
	case PlanStatusActive:
		return 0
	case PlanStatusCompleted:
		return 1
	default:
		return 2
	}
}
