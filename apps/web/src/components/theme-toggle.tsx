'use client';

import type { ThemeMode } from '@bookself/shared';
import { Monitor, Moon, Sun } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { useTheme } from '@/lib/theme-provider';
import { cn } from '@/lib/utils';

export function ThemeToggle() {
  const { resolvedTheme, toggleTheme } = useTheme();
  const isDark = resolvedTheme === 'dark';

  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      onClick={toggleTheme}
      aria-label={isDark ? 'Ativar tema claro' : 'Ativar tema escuro'}
      title={isDark ? 'Mudar para tema claro' : 'Mudar para tema escuro'}
      className="h-9 w-9 rounded-lg border border-border bg-card text-muted-foreground hover:text-foreground"
    >
      {isDark ? (
        <Sun className="h-4 w-4 text-warning" />
      ) : (
        <Moon className="h-4 w-4 text-primary" />
      )}
    </Button>
  );
}

const THEME_OPTIONS: { value: ThemeMode; label: string; icon: typeof Sun }[] = [
  { value: 'light', label: 'Claro', icon: Sun },
  { value: 'dark', label: 'Escuro', icon: Moon },
  { value: 'system', label: 'Sistema', icon: Monitor },
];

export function ThemeSegmentedControl() {
  const { theme, setTheme } = useTheme();

  return (
    <ToggleGroup
      type="single"
      value={theme}
      onValueChange={(value) => {
        const option = THEME_OPTIONS.find(({ value: mode }) => mode === value);
        if (option) setTheme(option.value);
      }}
      aria-label="Selecionar tema da interface"
      className="inline-flex flex-wrap gap-1 rounded-xl border border-border bg-muted/60 p-1"
    >
      {THEME_OPTIONS.map((option) => {
        const Icon = option.icon;
        const active = theme === option.value;
        return (
          <ToggleGroupItem key={option.value} value={option.value} className="gap-1.5">
            <Icon className={cn('h-3.5 w-3.5', active && 'text-primary')} />
            <span>{option.label}</span>
          </ToggleGroupItem>
        );
      })}
    </ToggleGroup>
  );
}

export function ThemeSidebarControl() {
  const { theme, setTheme } = useTheme();

  return (
    <ToggleGroup
      type="single"
      value={theme}
      onValueChange={(value) => {
        const option = THEME_OPTIONS.find(({ value: mode }) => mode === value);
        if (option) setTheme(option.value);
      }}
      aria-label="Selecionar tema da interface"
      className="grid w-full grid-cols-3 gap-1 rounded-xl border border-border/80 bg-surface-subtle p-1"
    >
      {THEME_OPTIONS.map((option) => {
        const Icon = option.icon;
        const active = theme === option.value;
        return (
          <ToggleGroupItem
            key={option.value}
            value={option.value}
            aria-label={`Tema ${option.label}`}
            className="h-8 justify-center gap-1 rounded-lg px-2 text-[11px] font-medium"
          >
            <Icon
              aria-hidden="true"
              className={cn('h-3.5 w-3.5 shrink-0', active && 'text-primary')}
            />
            <span className="truncate">{option.label}</span>
          </ToggleGroupItem>
        );
      })}
    </ToggleGroup>
  );
}
