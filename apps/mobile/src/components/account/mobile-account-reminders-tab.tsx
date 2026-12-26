import {
  DESIGN_TOKENS,
  REMINDER_TIME_PRESETS,
  WEEKLY_SUMMARY_DAY_OPTIONS,
  type WeeklySummaryDay,
} from '@bookself/shared';
import { Linking, ScrollView, Text, View } from 'react-native';
import type { ReminderSyncResult } from '../../lib/reminders';
import { useMobileTheme } from '../../lib/theme-provider';
import {
  AlertBanner,
  Badge,
  Button,
  FilterChip,
  InputField,
  SettingsSection,
  SwitchField,
} from '../ui';

interface MobileAccountRemindersTabProps {
  reminderSummaryText: string;
  dailyEnabled: boolean;
  dailyTime: string;
  weeklyEnabled: boolean;
  weeklyDay: WeeklySummaryDay;
  weeklyTime: string;
  saving: boolean;
  error: string | null;
  success: string | null;
  syncResult: ReminderSyncResult | null;
  onChangeDailyEnabled: (next: boolean) => void;
  onChangeDailyTime: (next: string) => void;
  onChangeWeeklyEnabled: (next: boolean) => void;
  onChangeWeeklyDay: (next: WeeklySummaryDay) => void;
  onChangeWeeklyTime: (next: string) => void;
  onSave: () => void;
}

export function MobileAccountRemindersTab({
  reminderSummaryText,
  dailyEnabled,
  dailyTime,
  weeklyEnabled,
  weeklyDay,
  weeklyTime,
  saving,
  error,
  success,
  syncResult,
  onChangeDailyEnabled,
  onChangeDailyTime,
  onChangeWeeklyEnabled,
  onChangeWeeklyDay,
  onChangeWeeklyTime,
  onSave,
}: MobileAccountRemindersTabProps) {
  const { colors } = useMobileTheme();

  return (
    <SettingsSection title="Agenda de lembretes">
      <View style={{ padding: DESIGN_TOKENS.spacing.lg, gap: 16 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <Badge
            label={reminderSummaryText}
            tone={dailyEnabled || weeklyEnabled ? 'success' : 'muted'}
          />
        </View>
        <View style={{ gap: 10 }}>
          <SwitchField
            label="Lembrete diário de leitura bíblica"
            checked={dailyEnabled}
            disabled={saving}
            onCheckedChange={onChangeDailyEnabled}
          />
          {dailyEnabled ? (
            <>
              <InputField
                label="Horário diário (HH:MM)"
                icon="time-outline"
                placeholder="08:00"
                value={dailyTime}
                onChangeText={onChangeDailyTime}
                maxLength={5}
                keyboardType="numbers-and-punctuation"
              />
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={{ gap: 8 }}
              >
                {REMINDER_TIME_PRESETS.slice(0, 6).map((preset) => (
                  <FilterChip
                    key={preset}
                    label={preset}
                    active={dailyTime === preset}
                    onPress={() => onChangeDailyTime(preset)}
                  />
                ))}
              </ScrollView>
            </>
          ) : (
            <Text style={{ fontSize: 12, color: colors.mutedForeground }}>
              Desativado · horário salvo: {dailyTime}
            </Text>
          )}
        </View>

        <View style={{ height: 1, backgroundColor: colors.border }} />

        <View style={{ gap: 10 }}>
          <SwitchField
            label="Resumo semanal de metas"
            checked={weeklyEnabled}
            disabled={saving}
            onCheckedChange={onChangeWeeklyEnabled}
          />
          {weeklyEnabled ? (
            <>
              <View style={{ gap: 6 }}>
                <Text style={{ fontSize: 12, fontWeight: '600', color: colors.foreground }}>
                  Dia da semana
                </Text>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={{ gap: 8 }}
                >
                  {WEEKLY_SUMMARY_DAY_OPTIONS.map((day) => (
                    <FilterChip
                      key={day.value}
                      label={day.shortLabel}
                      active={weeklyDay === day.value}
                      onPress={() => onChangeWeeklyDay(day.value)}
                    />
                  ))}
                </ScrollView>
              </View>

              <InputField
                label="Horário semanal (HH:MM)"
                icon="calendar-outline"
                placeholder="19:00"
                value={weeklyTime}
                onChangeText={onChangeWeeklyTime}
                maxLength={5}
                keyboardType="numbers-and-punctuation"
              />
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={{ gap: 8 }}
              >
                {(['08:00', '12:00', '19:00', '21:00', '22:00'] as const).map((preset) => (
                  <FilterChip
                    key={preset}
                    label={preset}
                    active={weeklyTime === preset}
                    onPress={() => onChangeWeeklyTime(preset)}
                  />
                ))}
              </ScrollView>
            </>
          ) : (
            <Text style={{ fontSize: 12, color: colors.mutedForeground }}>
              Desativado · salvo para{' '}
              {
                (
                  WEEKLY_SUMMARY_DAY_OPTIONS.find((item) => item.value === weeklyDay) ??
                  WEEKLY_SUMMARY_DAY_OPTIONS[0]
                ).shortLabel
              }{' '}
              às {weeklyTime}
            </Text>
          )}
        </View>

        {error ? <AlertBanner tone="error" message={error} /> : null}
        {success ? <AlertBanner tone="success" message={success} /> : null}
        {syncResult?.status === 'permission_denied' ? (
          <AlertBanner
            tone="warning"
            title="Permissão de notificações necessária"
            message={syncResult.message ?? 'Ative as notificações nas configurações do aparelho.'}
            actionLabel="Abrir ajustes"
            onAction={() => void Linking.openSettings()}
          />
        ) : null}

        <Button
          label={saving ? 'Salvando lembretes...' : 'Salvar lembretes'}
          icon="notifications-outline"
          fullWidth
          disabled={saving}
          onPress={onSave}
        />
      </View>
    </SettingsSection>
  );
}
