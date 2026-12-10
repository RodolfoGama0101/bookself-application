'use client';

import { describeRating, getRatingStarLabel } from '@bookself/shared';
import { Star, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export interface StarRatingProps {
  value: number | null;
  onChange: (next: number | null) => void;
  label: string;
  disabled?: boolean;
  clearStyle?: 'icon' | 'text' | 'none';
  className?: string;
}

export function StarRating({
  value,
  onChange,
  label,
  disabled = false,
  clearStyle = 'icon',
  className,
}: StarRatingProps) {
  return (
    <div
      role="group"
      aria-label={`${label}: ${describeRating(value)}`}
      className={cn('flex flex-wrap items-center gap-0.5', className)}
    >
      {[1, 2, 3, 4, 5].map((star) => {
        const active = (value ?? 0) >= star;
        const selected = value === star;
        return (
          <Button
            variant="ghost"
            size="icon"
            key={star}
            type="button"
            disabled={disabled}
            aria-pressed={selected}
            aria-label={getRatingStarLabel(star, value)}
            onClick={() => onChange(selected ? null : star)}
            className="h-9 w-9 rounded-md"
          >
            <Star
              aria-hidden="true"
              className={cn(
                'h-4 w-4',
                active
                  ? 'fill-warning text-warning'
                  : 'text-muted-foreground/50 hover:text-muted-foreground',
              )}
            />
          </Button>
        );
      })}

      {value !== null && clearStyle === 'icon' ? (
        <Button
          variant="ghost"
          size="icon"
          type="button"
          disabled={disabled}
          aria-label="Limpar avaliação"
          title="Limpar avaliação"
          onClick={() => onChange(null)}
          className="ml-0.5 h-9 w-9 rounded-md"
        >
          <X aria-hidden="true" className="h-3.5 w-3.5" />
        </Button>
      ) : null}

      {value !== null && clearStyle === 'text' ? (
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={disabled}
          aria-label="Limpar avaliação"
          onClick={() => onChange(null)}
          className="h-8 px-2 text-xs text-muted-foreground hover:text-foreground"
        >
          Limpar
        </Button>
      ) : null}
    </div>
  );
}
