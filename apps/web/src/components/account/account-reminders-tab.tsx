'use client';

import {
  formatReminderSummary,
  isValidReminderTime,
  REMINDER_TIME_PRESETS,
  WEEKLY_SUMMARY_DAY_OPTIONS,
  type WeeklySummaryDay,
} from '@bookself/shared';
import { Bell, Save } from 'lucide-react';
import { useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';

export interface AccountRemindersTabProps {
  dailyEnabled: boolean;
  dailyTime: string;
  weeklyEnabled: boolean;
  weeklyDay: WeeklySummaryDay;
  weeklyTime: string;
  onDailyEnabledChange: (value: boolean) => void;
  onDailyTimeChange: (value: string) => void;
  onWeeklyEnabledChange: (value: boolean) => void;
  onWeeklyDayChange: (value: WeeklySummaryDay) => void;
  onWeeklyTimeChange: (value: string) => void;
  onPersist: (overrides?: {
    dailyEnabled?: boolean;
    dailyTime?: string;
    weeklyEnabled?: boolean;
    weeklyDay?: WeeklySummaryDay;
    weeklyTime?: string;
  }) => Promise<void>;
}

const WEEKLY_TIME_PRESETS = ['08:00', '12:00', '19:00', '21:00', '22:00'] as const;

export function AccountRemindersTab({
  dailyEnabled,
  dailyTime,
  weeklyEnabled,
  weeklyDay,
  weeklyTime,
  onDailyEnabledChange,
  onDailyTimeChange,
  onWeeklyEnabledChange,
  onWeeklyDayChange,
  onWeeklyTimeChange,
  onPersist,
}: AccountRemindersTabProps) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const summaryText = formatReminderSummary({
    dailyBibleReminderEnabled: dailyEnabled,
    dailyBibleReminderTime: dailyTime,
    weeklyGoalsSummaryEnabled: weeklyEnabled,
    weeklyGoalsSummaryDay: weeklyDay,
    weeklyGoalsSummaryTime: weeklyTime,
  });

  const weeklyDayOption =
    WEEKLY_SUMMARY_DAY_OPTIONS.find((item) => item.value === weeklyDay) ??
    WEEKLY_SUMMARY_DAY_OPTIONS[0];

  async function saveWithValidation(
    overrides?: Parameters<AccountRemindersTabProps['onPersist']>[0],
  ) {
    const nextDailyTime = (overrides?.dailyTime ?? dailyTime).trim();
    const nextWeeklyTime = (overrides?.weeklyTime ?? weeklyTime).trim();

    if (!isValidReminderTime(nextDailyTime) || !isValidReminderTime(nextWeeklyTime)) {
      setError('Informe horários válidos no formato HH:MM (ex.: 08:00).');
      return;
    }

    setError(null);
    setSuccess(null);
    setSaving(true);
    try {
      await onPersist(overrides);
      setSuccess('Preferências de lembretes salvas.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível salvar os lembretes.');
    } finally {
      setSaving(false);
    }
  }

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    void saveWithValidation();
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/80 bg-surface-subtle/50 px-4 py-3">
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <Bell aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
          <span>Status atual</span>
        </div>
        <Badge variant={dailyEnabled || weeklyEnabled ? 'success' : 'outline'}>{summaryText}</Badge>
      </div>

      <div className="divide-y divide-border/80">
        <div className="space-y-4 py-5 first:pt-1">
          <div className="flex min-h-[44px] items-center justify-between gap-4">
            <div className="min-w-0 space-y-0.5">
              <Label
                htmlFor="pref-daily-reminder-enabled"
                className="cursor-pointer text-sm font-semibold text-foreground"
              >
                Lembrete diário de leitura bíblica
              </Label>
              <p className="text-xs text-muted-foreground">
                {dailyEnabled
                  ? 'Notificação diária para manter seu plano bíblico em dia.'
                  : `Desativado · horário salvo: ${dailyTime}`}
              </p>
            </div>
            <Switch
              id="pref-daily-reminder-enabled"
              checked={dailyEnabled}
              disabled={saving}
              onCheckedChange={(checked) => {
                onDailyEnabledChange(checked);
                void saveWithValidation({ dailyEnabled: checked });
              }}
            />
          </div>

          {dailyEnabled ? (
            <div className="grid grid-cols-1 gap-3 border-l-2 border-border pl-4 sm:grid-cols-[148px_1fr] sm:items-end">
              <Field>
                <Label htmlFor="pref-daily-reminder-time">Horário</Label>
                <Input
                  id="pref-daily-reminder-time"
                  type="time"
                  value={dailyTime}
                  disabled={saving}
                  onChange={(e) => onDailyTimeChange(e.target.value)}
                />
              </Field>
              <div className="flex flex-wrap gap-1.5">
                {REMINDER_TIME_PRESETS.slice(0, 6).map((preset) => (
                  <Button
                    key={preset}
                    type="button"
                    size="sm"
                    variant={dailyTime === preset ? 'secondary' : 'outline'}
                    aria-pressed={dailyTime === preset}
                    disabled={saving}
                    onClick={() => onDailyTimeChange(preset)}
                    className="min-h-9 font-metric"
                  >
                    {preset}
                  </Button>
                ))}
              </div>
            </div>
          ) : null}
        </div>

        <div className="space-y-4 py-5">
          <div className="flex min-h-[44px] items-center justify-between gap-4">
            <div className="min-w-0 space-y-0.5">
              <Label
                htmlFor="pref-weekly-summary-enabled"
                className="cursor-pointer text-sm font-semibold text-foreground"
              >
                Resumo semanal de metas
              </Label>
              <p className="text-xs text-muted-foreground">
                {weeklyEnabled
                  ? 'Revisão semanal de páginas lidas, sessões e marcos.'
                  : `Desativado · salvo para ${weeklyDayOption.shortLabel} às ${weeklyTime}`}
              </p>
            </div>
            <Switch
              id="pref-weekly-summary-enabled"
              checked={weeklyEnabled}
              disabled={saving}
              onCheckedChange={(checked) => {
                onWeeklyEnabledChange(checked);
                void saveWithValidation({ weeklyEnabled: checked });
              }}
            />
          </div>

          {weeklyEnabled ? (
            <div className="space-y-4 border-l-2 border-border pl-4">
              <div className="space-y-1.5">
                <p className="text-xs font-medium text-foreground">Dia da semana</p>
                <ToggleGroup
                  type="single"
                  aria-label="Dia da semana do resumo semanal"
                  value={String(weeklyDay)}
                  onValueChange={(value) => {
                    if (!value) return;
                    onWeeklyDayChange(Number(value) as WeeklySummaryDay);
                  }}
                  className="gap-1.5"
                >
                  {WEEKLY_SUMMARY_DAY_OPTIONS.map((day) => (
                    <ToggleGroupItem
                      key={day.value}
                      value={String(day.value)}
                      disabled={saving}
                      className="min-h-9 border border-border bg-card px-3 text-xs data-[state=on]:border-primary/40 data-[state=on]:bg-secondary data-[state=on]:text-secondary-foreground data-[state=on]:ring-0"
                    >
                      {day.shortLabel}
                    </ToggleGroupItem>
                  ))}
                </ToggleGroup>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-[148px_1fr] sm:items-end">
                <Field>
                  <Label htmlFor="pref-weekly-summary-time">Horário</Label>
                  <Input
                    id="pref-weekly-summary-time"
                    type="time"
                    value={weeklyTime}
                    disabled={saving}
                    onChange={(e) => onWeeklyTimeChange(e.target.value)}
                  />
                </Field>
                <div className="flex flex-wrap gap-1.5">
                  {WEEKLY_TIME_PRESETS.map((preset) => (
                    <Button
                      key={preset}
                      type="button"
                      size="sm"
                      variant={weeklyTime === preset ? 'secondary' : 'outline'}
                      aria-pressed={weeklyTime === preset}
                      disabled={saving}
                      onClick={() => onWeeklyTimeChange(preset)}
                      className="min-h-9 font-metric"
                    >
                      {preset}
                    </Button>
                  ))}
                </div>
              </div>
            </div>
          ) : null}
        </div>
      </div>

      {error ? <Alert tone="error">{error}</Alert> : null}
      {success ? <Alert tone="success">{success}</Alert> : null}

      <div className="flex flex-col gap-3 border-t border-border/80 pt-4 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-xs leading-relaxed text-muted-foreground">
          Sincroniza com sua conta e agenda notificações locais no aplicativo para celular.
        </p>
        <Button type="submit" disabled={saving} className="w-full shrink-0 sm:w-auto">
          <Save className="h-4 w-4" />
          <span>{saving ? 'Salvando…' : 'Salvar lembretes'}</span>
        </Button>
      </div>
    </form>
  );
}
