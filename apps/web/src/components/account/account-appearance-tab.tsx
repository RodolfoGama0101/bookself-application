'use client';

import { COLOR_THEMES, type ThemeMode } from '@bookself/shared';
import { useState } from 'react';
import { PaletteVisualPicker, ThemeVisualPicker } from '@/components/account/theme-visual-picker';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Label } from '@/components/ui/label';
import { Progress } from '@/components/ui/progress';
import { Switch } from '@/components/ui/switch';
import { useTheme } from '@/lib/theme-provider';

export interface AccountAppearanceTabProps {
  theme: ThemeMode;
  comfortableReading: boolean;
  showHomeStreak: boolean;
  onSelectTheme: (nextTheme: ThemeMode) => Promise<void>;
  onToggleComfortableReading: (next: boolean) => Promise<void>;
  onToggleShowHomeStreak: (next: boolean) => Promise<void>;
}

export function AccountAppearanceTab({
  theme,
  comfortableReading,
  showHomeStreak,
  onSelectTheme,
  onToggleComfortableReading,
  onToggleShowHomeStreak,
}: AccountAppearanceTabProps) {
  const { colorTheme, setColorTheme, resolvedTheme } = useTheme();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  async function runChange(action: () => Promise<void>, successMessage: string) {
    setError(null);
    setSuccess(null);
    setSaving(true);
    try {
      await action();
      setSuccess(successMessage);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Preferência aplicada localmente, mas falhou ao sincronizar.',
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="space-y-3 pt-1">
        <div className="space-y-0.5">
          <h2 className="text-sm font-semibold text-foreground">Paleta de cores</h2>
          <p className="text-xs text-muted-foreground">
            Dê personalidade ao Bookself mantendo superfícies limpas e contraste WCAG AA. Aplicada
            imediatamente neste aparelho.
          </p>
        </div>
        <PaletteVisualPicker
          value={colorTheme}
          resolvedTheme={resolvedTheme}
          onChange={(nextPalette) => {
            setColorTheme(nextPalette);
            setError(null);
            setSuccess(`Paleta "${COLOR_THEMES[nextPalette].label}" ativada neste aparelho.`);
          }}
        />
      </div>

      <div className="space-y-3 border-t border-border/80 pt-5">
        <div className="space-y-0.5">
          <h2 className="text-sm font-semibold text-foreground">Modo de iluminação</h2>
          <p className="text-xs text-muted-foreground">
            Escolha entre claro, escuro ou acompanhar a preferência do sistema.
          </p>
        </div>
        <ThemeVisualPicker
          value={theme}
          colorTheme={colorTheme}
          disabled={saving}
          onChange={(nextTheme) =>
            void runChange(
              () => onSelectTheme(nextTheme),
              'Tema atualizado e sincronizado com sua conta.',
            )
          }
        />
      </div>

      <div className="divide-y divide-border/80 border-t border-border/80">
        <div className="space-y-3 py-5">
          <div className="flex min-h-[44px] items-center justify-between gap-4">
            <div className="min-w-0 space-y-0.5">
              <Label
                htmlFor="pref-comfortable-reading"
                className="cursor-pointer text-sm font-semibold text-foreground"
              >
                Modo de leitura confortável
              </Label>
              <p
                id="pref-comfortable-reading-desc"
                className="text-xs leading-relaxed text-muted-foreground"
              >
                Amplia a tipografia e aumenta o espaçamento entre linhas na Web e no celular.
              </p>
            </div>
            <Switch
              id="pref-comfortable-reading"
              ariaDescribedBy="pref-comfortable-reading-desc"
              checked={comfortableReading}
              disabled={saving}
              onCheckedChange={(checked) =>
                void runChange(
                  () => onToggleComfortableReading(checked),
                  checked
                    ? 'Modo de leitura confortável ativado.'
                    : 'Modo de leitura confortável desativado.',
                )
              }
            />
          </div>

          <div className="space-y-2.5 rounded-xl border border-border/80 bg-surface-subtle/50 px-4 py-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs text-muted-foreground">
                Pré-visualização · {COLOR_THEMES[colorTheme].label}
              </span>
              <Badge variant={comfortableReading ? 'success' : 'accent'}>
                {comfortableReading ? 'Confortável (+12,5%)' : 'Escala padrão'}
              </Badge>
            </div>
            <p className="text-base font-semibold text-foreground">
              Salmos 119:105 · Lâmpada para os meus pés
            </p>
            <p className="text-sm text-muted-foreground">
              Superfícies serenas, movimento fluido e contraste calibrado para leituras longas.
            </p>
            <Progress
              value={64}
              tone="primary"
              size="sm"
              label="Pré-visualização da barra de progresso"
            />
          </div>
        </div>

        <div className="flex min-h-[44px] items-center justify-between gap-4 py-5">
          <div className="min-w-0 space-y-0.5">
            <Label
              htmlFor="pref-show-home-streak"
              className="cursor-pointer text-sm font-semibold text-foreground"
            >
              Exibir sequência no Início
            </Label>
            <p
              id="pref-show-home-streak-desc"
              className="text-xs leading-relaxed text-muted-foreground"
            >
              Mostra o contador de dias consecutivos e o resumo de 7 dias na tela inicial.
            </p>
          </div>
          <Switch
            id="pref-show-home-streak"
            ariaDescribedBy="pref-show-home-streak-desc"
            checked={showHomeStreak}
            disabled={saving}
            onCheckedChange={(checked) =>
              void runChange(
                () => onToggleShowHomeStreak(checked),
                checked ? 'Sequência visível na tela Início.' : 'Sequência oculta na tela Início.',
              )
            }
          />
        </div>
      </div>

      {error ? <Alert tone="warning">{error}</Alert> : null}
      {success ? <Alert tone="success">{success}</Alert> : null}
    </div>
  );
}
