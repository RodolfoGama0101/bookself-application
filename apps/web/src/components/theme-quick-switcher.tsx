'use client';

import { COLOR_THEME_IDS, COLOR_THEMES, type ColorThemeId, type ThemeMode } from '@bookself/shared';
import { Check, Monitor, Moon, Palette, Sun } from 'lucide-react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Separator } from '@/components/ui/separator';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { useTheme } from '@/lib/theme-provider';
import { cn } from '@/lib/utils';

const MODE_OPTIONS: ReadonlyArray<{ value: ThemeMode; label: string; icon: typeof Sun }> = [
  { value: 'light', label: 'Claro', icon: Sun },
  { value: 'dark', label: 'Escuro', icon: Moon },
  { value: 'system', label: 'Sistema', icon: Monitor },
];

export interface ThemeQuickSwitcherProps {
  className?: string;
  align?: 'start' | 'center' | 'end';
  side?: 'top' | 'right' | 'bottom' | 'left';
}

export function ThemeQuickSwitcher({
  className,
  align = 'end',
  side = 'bottom',
}: ThemeQuickSwitcherProps) {
  const { theme, resolvedTheme, setTheme, colorTheme, setColorTheme } = useTheme();
  const activeMeta = COLOR_THEMES[colorTheme];

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          type="button"
          size="icon"
          variant="ghost"
          aria-label="Personalizar tema e cores"
          title={`Tema: ${activeMeta.label}`}
          className={cn(
            'relative h-9 w-9 shrink-0 rounded-lg text-muted-foreground hover:bg-surface-subtle hover:text-foreground',
            className,
          )}
        >
          <Palette aria-hidden="true" className="h-4 w-4" />
          <span
            aria-hidden="true"
            className="absolute bottom-1.5 right-1.5 h-2 w-2 rounded-full ring-1 ring-background"
            style={{ backgroundColor: activeMeta.swatches[resolvedTheme][1] }}
          />
        </Button>
      </PopoverTrigger>

      <PopoverContent align={align} side={side} className="w-72 space-y-3.5 p-4">
        <div className="space-y-0.5">
          <p className="text-sm font-semibold text-foreground">Aparência</p>
          <p className="text-xs text-muted-foreground">Escolha o modo e a paleta do Bookself.</p>
        </div>

        <ToggleGroup
          type="single"
          aria-label="Modo de luminosidade"
          value={theme}
          onValueChange={(next) => {
            if (next === 'light' || next === 'dark' || next === 'system') {
              setTheme(next);
            }
          }}
          className="grid grid-cols-3 gap-1 rounded-lg bg-surface-subtle p-1"
        >
          {MODE_OPTIONS.map(({ value, label, icon: Icon }) => (
            <ToggleGroupItem
              key={value}
              value={value}
              className="h-8 gap-1.5 rounded-md px-2 text-xs font-medium text-muted-foreground data-[state=on]:bg-card data-[state=on]:text-foreground data-[state=on]:shadow-sm"
            >
              <Icon aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
              <span>{label}</span>
            </ToggleGroupItem>
          ))}
        </ToggleGroup>

        <div className="space-y-1.5">
          <p className="text-xs font-medium text-muted-foreground">Paleta de cores</p>
          <ToggleGroup
            type="single"
            aria-label="Selecionar paleta de cores"
            value={colorTheme}
            onValueChange={(next) => {
              if (next) {
                setColorTheme(next as ColorThemeId);
              }
            }}
            className="flex flex-col items-stretch gap-1"
          >
            {COLOR_THEME_IDS.map((id) => {
              const meta = COLOR_THEMES[id];
              const [bg, primary, highlight] = meta.swatches[resolvedTheme];
              const selected = colorTheme === id;
              return (
                <ToggleGroupItem
                  key={id}
                  value={id}
                  className={cn(
                    'flex h-auto min-h-10 w-full items-center justify-between gap-2.5 rounded-lg border px-2.5 py-2 text-left text-xs transition-colors',
                    selected
                      ? 'border-primary/60 bg-accent text-accent-foreground data-[state=on]:border-primary/60 data-[state=on]:bg-accent data-[state=on]:text-accent-foreground data-[state=on]:ring-0 data-[state=on]:shadow-none'
                      : 'border-transparent bg-transparent text-foreground hover:bg-surface-subtle',
                  )}
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    <span aria-hidden="true" className="flex shrink-0 items-center -space-x-1">
                      <span
                        className="h-4 w-4 rounded-full border border-black/15 dark:border-white/20"
                        style={{ backgroundColor: bg }}
                      />
                      <span
                        className="h-4 w-4 rounded-full border border-black/15 dark:border-white/20"
                        style={{ backgroundColor: primary }}
                      />
                      <span
                        className="h-3.5 w-3.5 rounded-full border border-black/15 dark:border-white/20"
                        style={{ backgroundColor: highlight }}
                      />
                    </span>
                    <span className="truncate font-medium">{meta.label}</span>
                  </span>
                  {selected ? (
                    <Check aria-hidden="true" className="h-3.5 w-3.5 shrink-0 animate-check-pop" />
                  ) : null}
                </ToggleGroupItem>
              );
            })}
          </ToggleGroup>
        </div>

        <Separator />

        <Link
          href="/account?tab=aparencia"
          className="block rounded-md py-1 text-center text-xs font-medium text-primary transition-colors hover:underline"
        >
          Ver todas as opções de leitura
        </Link>
      </PopoverContent>
    </Popover>
  );
}
