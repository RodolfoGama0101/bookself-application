'use client';

import {
  COLOR_THEME_IDS,
  COLOR_THEMES,
  type ColorThemeId,
  type ResolvedTheme,
  type ThemeMode,
} from '@bookself/shared';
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
    description: 'Superfície luminosa',
    icon: Sun,
  },
  {
    value: 'dark',
    label: 'Escuro',
    description: 'Conforto noturno',
    icon: Moon,
  },
  {
    value: 'system',
    label: 'Sistema',
    description: 'Acompanha o aparelho',
    icon: Monitor,
  },
];

function ThemeMiniPreview({ mode, colorTheme }: { mode: ThemeMode; colorTheme: ColorThemeId }) {
  const light = COLOR_THEMES[colorTheme].colors.light;
  const dark = COLOR_THEMES[colorTheme].colors.dark;

  if (mode === 'light') {
    return (
      <div
        aria-hidden="true"
        className="flex h-16 w-full overflow-hidden rounded-lg border p-1.5"
        style={{ backgroundColor: light.background, borderColor: light.border }}
      >
        <div
          className="flex w-1/3 flex-col justify-between rounded border p-1"
          style={{ backgroundColor: light.card, borderColor: light.border }}
        >
          <span className="h-1.5 w-5 rounded-full" style={{ backgroundColor: light.primary }} />
          <div className="space-y-1">
            <span
              className="block h-1 w-full rounded-full"
              style={{ backgroundColor: light.secondary }}
            />
            <span
              className="block h-1 w-3/4 rounded-full"
              style={{ backgroundColor: light.border }}
            />
          </div>
        </div>
        <div className="flex flex-1 flex-col gap-1.5 pl-1.5">
          <div
            className="h-5 rounded border p-1"
            style={{ backgroundColor: light.card, borderColor: light.border }}
          >
            <span
              className="block h-1 w-7 rounded-full"
              style={{ backgroundColor: light.success }}
            />
          </div>
          <div
            className="flex flex-1 items-end justify-between rounded border p-1"
            style={{ backgroundColor: light.card, borderColor: light.border }}
          >
            <span
              className="h-1.5 w-8 rounded-full opacity-25"
              style={{ backgroundColor: light.foreground }}
            />
            <span className="h-2.5 w-5 rounded" style={{ backgroundColor: light.primary }} />
          </div>
        </div>
      </div>
    );
  }

  if (mode === 'dark') {
    return (
      <div
        aria-hidden="true"
        className="flex h-16 w-full overflow-hidden rounded-lg border p-1.5"
        style={{ backgroundColor: dark.background, borderColor: dark.border }}
      >
        <div
          className="flex w-1/3 flex-col justify-between rounded border p-1"
          style={{ backgroundColor: dark.card, borderColor: dark.border }}
        >
          <span className="h-1.5 w-5 rounded-full" style={{ backgroundColor: dark.primary }} />
          <div className="space-y-1">
            <span
              className="block h-1 w-full rounded-full"
              style={{ backgroundColor: dark.secondary }}
            />
            <span
              className="block h-1 w-3/4 rounded-full"
              style={{ backgroundColor: dark.border }}
            />
          </div>
        </div>
        <div className="flex flex-1 flex-col gap-1.5 pl-1.5">
          <div
            className="h-5 rounded border p-1"
            style={{ backgroundColor: dark.card, borderColor: dark.border }}
          >
            <span
              className="block h-1 w-7 rounded-full"
              style={{ backgroundColor: dark.success }}
            />
          </div>
          <div
            className="flex flex-1 items-end justify-between rounded border p-1"
            style={{ backgroundColor: dark.card, borderColor: dark.border }}
          >
            <span
              className="h-1.5 w-8 rounded-full opacity-25"
              style={{ backgroundColor: dark.foreground }}
            />
            <span className="h-2.5 w-5 rounded" style={{ backgroundColor: dark.primary }} />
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
      <div
        className="flex flex-col justify-between p-1.5"
        style={{ backgroundColor: light.background }}
      >
        <div
          className="h-4 rounded border p-1"
          style={{ backgroundColor: light.card, borderColor: light.border }}
        >
          <span className="block h-1 w-5 rounded-full" style={{ backgroundColor: light.success }} />
        </div>
        <div
          className="flex items-center justify-between rounded border p-1"
          style={{ backgroundColor: light.card, borderColor: light.border }}
        >
          <span
            className="h-1.5 w-4 rounded-full opacity-25"
            style={{ backgroundColor: light.foreground }}
          />
          <span className="h-2 w-3 rounded" style={{ backgroundColor: light.primary }} />
        </div>
      </div>
      <div
        className="flex flex-col justify-between p-1.5"
        style={{ backgroundColor: dark.background }}
      >
        <div
          className="h-4 rounded border p-1"
          style={{ backgroundColor: dark.card, borderColor: dark.border }}
        >
          <span className="block h-1 w-5 rounded-full" style={{ backgroundColor: dark.success }} />
        </div>
        <div
          className="flex items-center justify-between rounded border p-1"
          style={{ backgroundColor: dark.card, borderColor: dark.border }}
        >
          <span
            className="h-1.5 w-4 rounded-full opacity-25"
            style={{ backgroundColor: dark.foreground }}
          />
          <span className="h-2 w-3 rounded" style={{ backgroundColor: dark.primary }} />
        </div>
      </div>
    </div>
  );
}

export function ThemeVisualPicker({
  value,
  colorTheme = 'papel',
  onChange,
  disabled = false,
}: {
  value: ThemeMode;
  colorTheme?: ColorThemeId;
  onChange: (mode: ThemeMode) => void;
  disabled?: boolean;
}) {
  return (
    <ToggleGroup
      type="single"
      aria-label="Selecionar modo de iluminação"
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
              'flex h-auto min-h-[112px] w-full flex-col items-stretch justify-start gap-2.5 whitespace-normal rounded-xl border p-3 text-left transition-all duration-200',
              active
                ? 'border-primary bg-accent/55 ring-1 ring-primary/35 data-[state=on]:bg-accent/55 data-[state=on]:ring-primary/35'
                : 'border-border bg-card hover:border-primary/40 hover:bg-surface-subtle/60',
            )}
          >
            <ThemeMiniPreview mode={option.value} colorTheme={colorTheme} />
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
                <CheckCircle2
                  aria-hidden="true"
                  className="h-4 w-4 shrink-0 animate-check-pop text-primary"
                />
              ) : null}
            </div>
          </ToggleGroupItem>
        );
      })}
    </ToggleGroup>
  );
}

export function PaletteVisualPicker({
  value,
  resolvedTheme,
  onChange,
}: {
  value: ColorThemeId;
  resolvedTheme: ResolvedTheme;
  onChange: (palette: ColorThemeId) => void;
}) {
  return (
    <ToggleGroup
      type="single"
      aria-label="Selecionar paleta de cores"
      value={value}
      onValueChange={(next) => {
        if (next) onChange(next as ColorThemeId);
      }}
      className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3"
    >
      {COLOR_THEME_IDS.map((id) => {
        const meta = COLOR_THEMES[id];
        const palette = meta.colors[resolvedTheme];
        const active = value === id;
        return (
          <ToggleGroupItem
            key={id}
            value={id}
            className={cn(
              'flex h-auto min-h-[118px] w-full flex-col items-stretch justify-start gap-2.5 whitespace-normal rounded-xl border p-3 text-left transition-all duration-200',
              active
                ? 'border-primary bg-accent/45 ring-1 ring-primary/35 data-[state=on]:bg-accent/45 data-[state=on]:ring-primary/35'
                : 'border-border bg-card hover:-translate-y-px hover:border-primary/40 hover:bg-surface-subtle/60',
            )}
          >
            <div
              aria-hidden="true"
              className="flex h-12 w-full items-center justify-between gap-2 overflow-hidden rounded-lg border px-2.5"
              style={{
                backgroundColor: palette.background,
                borderColor: palette.border,
              }}
            >
              <div className="flex min-w-0 flex-1 items-center gap-1.5">
                <span
                  className="h-5 w-5 shrink-0 rounded-full border border-black/10 dark:border-white/15"
                  style={{ backgroundColor: palette.primary }}
                />
                <div className="min-w-0 flex-1 space-y-1">
                  <span
                    className="block h-1.5 w-3/4 rounded-full"
                    style={{ backgroundColor: palette.foreground, opacity: 0.78 }}
                  />
                  <span
                    className="block h-1 w-1/2 rounded-full"
                    style={{ backgroundColor: palette.success }}
                  />
                </div>
              </div>
              <span
                className="h-5 w-10 shrink-0 rounded-md"
                style={{ backgroundColor: palette.primary }}
              />
            </div>

            <div className="flex w-full items-start justify-between gap-2">
              <div className="min-w-0 space-y-0.5">
                <p className="truncate text-sm font-semibold text-foreground">{meta.label}</p>
                <p className="line-clamp-2 text-[11px] font-normal leading-snug text-muted-foreground">
                  {meta.description}
                </p>
              </div>
              {active ? (
                <CheckCircle2
                  aria-hidden="true"
                  className="mt-0.5 h-4 w-4 shrink-0 animate-check-pop text-primary"
                />
              ) : null}
            </div>
          </ToggleGroupItem>
        );
      })}
    </ToggleGroup>
  );
}
