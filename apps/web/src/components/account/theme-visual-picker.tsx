'use client';

import type { ThemeMode } from '@bookself/shared';
import { CheckCircle2, Monitor, Moon, Sun } from 'lucide-react';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { cn } from '@/lib/utils';

const VISUAL_THEME_OPTIONS: ReadonlyArray<{
  value: ThemeMode;
  label: string;
  description: string;
  icon: typeof Sun;
}> = [
  {
    value: 'light',
    label: 'Claro',
    description: 'Superfície clara neutra',
    icon: Sun,
  },
  {
    value: 'dark',
    label: 'Escuro',
    description: 'Fundo escuro neutro',
    icon: Moon,
  },
  {
    value: 'system',
    label: 'Sistema',
    description: 'Acompanha o aparelho',
    icon: Monitor,
  },
];

function ThemeMiniPreview({ mode }: { mode: ThemeMode }) {
  if (mode === 'light') {
    return (
      <div
        aria-hidden="true"
        className="flex h-16 w-full overflow-hidden rounded-lg border border-[#E4E4E7] bg-[#FAFAFA] p-1.5"
      >
        <div className="flex w-1/3 flex-col justify-between rounded bg-[#FFFFFF] p-1 border border-[#E4E4E7]/70">
          <span className="h-1.5 w-5 rounded-full bg-[#18181B]" />
          <div className="space-y-1">
            <span className="block h-1 w-full rounded-full bg-[#F1F1F3]" />
            <span className="block h-1 w-3/4 rounded-full bg-[#E4E4E7]" />
          </div>
        </div>
        <div className="flex flex-1 flex-col gap-1.5 pl-1.5">
          <div className="h-5 rounded bg-[#FFFFFF] border border-[#E4E4E7]/70 p-1">
            <span className="block h-1 w-7 rounded-full bg-[#15803D]" />
          </div>
          <div className="flex flex-1 items-end justify-between rounded bg-[#FFFFFF] border border-[#E4E4E7]/70 p-1">
            <span className="h-1.5 w-8 rounded-full bg-[#111827]/20" />
            <span className="h-2.5 w-5 rounded bg-[#18181B]" />
          </div>
        </div>
      </div>
    );
  }

  if (mode === 'dark') {
    return (
      <div
        aria-hidden="true"
        className="flex h-16 w-full overflow-hidden rounded-lg border border-[#27272A] bg-[#09090B] p-1.5"
      >
        <div className="flex w-1/3 flex-col justify-between rounded bg-[#111113] border border-[#27272A] p-1">
          <span className="h-1.5 w-5 rounded-full bg-[#FAFAFA]" />
          <div className="space-y-1">
            <span className="block h-1 w-full rounded-full bg-[#1F1F23]" />
            <span className="block h-1 w-3/4 rounded-full bg-[#27272A]" />
          </div>
        </div>
        <div className="flex flex-1 flex-col gap-1.5 pl-1.5">
          <div className="h-5 rounded bg-[#111113] border border-[#27272A] p-1">
            <span className="block h-1 w-7 rounded-full bg-[#4ADE80]" />
          </div>
          <div className="flex flex-1 items-end justify-between rounded bg-[#111113] border border-[#27272A] p-1">
            <span className="h-1.5 w-8 rounded-full bg-[#FAFAFA]/20" />
            <span className="h-2.5 w-5 rounded bg-[#FAFAFA]" />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      aria-hidden="true"
      className="grid h-16 w-full grid-cols-2 overflow-hidden rounded-lg border border-border"
    >
      <div className="flex flex-col justify-between bg-[#FAFAFA] p-1.5">
        <div className="h-4 rounded bg-[#FFFFFF] border border-[#E4E4E7] p-1">
          <span className="block h-1 w-5 rounded-full bg-[#15803D]" />
        </div>
        <div className="flex items-center justify-between rounded bg-[#FFFFFF] border border-[#E4E4E7] p-1">
          <span className="h-1.5 w-4 rounded-full bg-[#111827]/25" />
          <span className="h-2 w-3 rounded bg-[#18181B]" />
        </div>
      </div>
      <div className="flex flex-col justify-between bg-[#09090B] p-1.5">
        <div className="h-4 rounded bg-[#111113] border border-[#27272A] p-1">
          <span className="block h-1 w-5 rounded-full bg-[#4ADE80]" />
        </div>
        <div className="flex items-center justify-between rounded bg-[#111113] border border-[#27272A] p-1">
          <span className="h-1.5 w-4 rounded-full bg-[#FAFAFA]/25" />
          <span className="h-2 w-3 rounded bg-[#FAFAFA]" />
        </div>
      </div>
    </div>
  );
}

export function ThemeVisualPicker({
  value,
  onChange,
  disabled = false,
}: {
  value: ThemeMode;
  onChange: (mode: ThemeMode) => void;
  disabled?: boolean;
}) {
  return (
    <ToggleGroup
      type="single"
      aria-label="Selecionar tema visual"
      value={value}
      onValueChange={(next) => {
        if (next) onChange(next as ThemeMode);
      }}
      className="grid gap-3 sm:grid-cols-3"
    >
      {VISUAL_THEME_OPTIONS.map((option) => {
        const Icon = option.icon;
        const active = value === option.value;
        return (
          <ToggleGroupItem
            key={option.value}
            value={option.value}
            disabled={disabled}
            className={cn(
              'flex h-auto min-h-[112px] w-full flex-col items-stretch justify-start gap-2.5 whitespace-normal rounded-xl border p-3 text-left transition-colors',
              active
                ? 'border-primary bg-secondary/45 ring-1 ring-primary/35 data-[state=on]:bg-secondary/45 data-[state=on]:ring-primary/35'
                : 'border-border bg-card hover:border-primary/40 hover:bg-surface-subtle/60',
            )}
          >
            <ThemeMiniPreview mode={option.value} />
            <div className="flex w-full items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
                  <Icon
                    aria-hidden="true"
                    className={cn(
                      'h-3.5 w-3.5 shrink-0',
                      active ? 'text-primary' : 'text-muted-foreground',
                    )}
                  />
                  <span>{option.label}</span>
                </p>
                <p className="text-[11px] font-normal leading-snug text-muted-foreground">
                  {option.description}
                </p>
              </div>
              {active ? (
                <CheckCircle2 aria-hidden="true" className="h-4 w-4 shrink-0 text-primary" />
              ) : null}
            </div>
          </ToggleGroupItem>
        );
      })}
    </ToggleGroup>
  );
}
