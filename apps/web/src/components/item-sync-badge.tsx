'use client';

import { getItemSyncBadgeCopy, type ItemSyncState } from '@bookself/shared';
import { Badge, type BadgeProps } from '@/components/ui/badge';

const BADGE_VARIANT_BY_TONE: Record<
  'muted' | 'info' | 'warning' | 'destructive' | 'success',
  BadgeProps['variant']
> = {
  muted: 'muted',
  info: 'info',
  warning: 'warning',
  destructive: 'destructive',
  success: 'success',
};

export function ItemSyncBadge({
  state,
  className,
}: Readonly<{
  state: ItemSyncState;
  className?: string;
}>) {
  const copy = getItemSyncBadgeCopy(state);
  if (!copy) return null;

  return (
    <Badge variant={BADGE_VARIANT_BY_TONE[copy.tone]} className={className}>
      {copy.label}
    </Badge>
  );
}
