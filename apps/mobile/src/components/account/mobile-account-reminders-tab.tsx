import {
  buildReadingAlertsIcs,
  computeNextReadingAlert,
  createReadingAlertId,
  formatReadingAlertDays,
  MAX_READING_ALERTS,
  READING_ALERT_TEMPLATES,
  type ReadingAlert,
  readingAlertSchema,
  type ReadingAlertTarget,
  type ReadingAlertTemplate,
  REMINDER_TIME_PRESETS,
  WEEKLY_SUMMARY_DAY_OPTIONS,
} from '@bookself/shared';
import { Ionicons } from '@expo/vector-icons';
import { useMemo, useState } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { exportTextFile } from '../../lib/file-io';
import { type ReminderSyncResult, sendTestReadingAlertNotification } from '../../lib/reminders';
import { useMobileTheme } from '../../lib/theme-provider';
import {
  AlertBanner,
  Badge,
  Button,
  Card,
  FilterChip,
  InputField,
  SegmentedControl,
  Sheet,
  SwitchField,
} from '../ui';

interface AlertBookOption {
  id: string;
  title: string;
}

interface MobileAccountRemindersTabProps {
  alerts: ReadingAlert[];
  bibleTranslation: string;
  books: AlertBookOption[];
  saving: boolean;
  error: string | null;
  success: string | null;
  syncResult: ReminderSyncResult | null;
  onSaveAlerts: (nextAlerts: ReadingAlert[]) => Promise<boolean>;
}

const DAY_PRESETS: ReadonlyArray<{ label: string; days: number[] }> = [
  { label: 'Todos', days: [0, 1, 2, 3, 4, 5, 6] },
  { label: 'Seg–Sex', days: [1, 2, 3, 4, 5] },
  { label: 'Fim de sem.', days: [0, 6] },
];

export function MobileAccountRemindersTab({
  alerts,
  bibleTranslation,
  books,
  saving,
  error,
  success,
  syncResult,
  onSaveAlerts,
}: MobileAccountRemindersTabProps) {
  const { colors } = useMobileTheme();
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [target, setTarget] = useState<ReadingAlertTarget>('bible');
  const [label, setLabel] = useState('');
  const [time, setTime] = useState('08:00');
  const [daysOfWeek, setDaysOfWeek] = useState<number[]>([0, 1, 2, 3, 4, 5, 6]);
  const [bookId, setBookId] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [localNotice, setLocalNotice] = useState<{
    tone: 'success' | 'warning' | 'error';
    text: string;
  } | null>(null);

  const bookTitleMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const book of books) map.set(book.id, book.title);
    return map;
  }, [books]);

  const nextAlert = useMemo(() => computeNextReadingAlert(alerts), [alerts]);
  const atLimit = alerts.length >= MAX_READING_ALERTS;

  function openNewAlert() {
    setEditingId(null);
    setTarget('bible');
    setLabel('');
    setTime('08:00');
    setDaysOfWeek([0, 1, 2, 3, 4, 5, 6]);
    setBookId(null);
    setMessage('');
    setFormError(null);
    setEditorOpen(true);
  }

  function openEditAlert(alert: ReadingAlert) {
    setEditingId(alert.id);
    setTarget(alert.target);
    setLabel(alert.label);
    setTime(alert.time);
    setDaysOfWeek([...alert.daysOfWeek]);
    setBookId(alert.bookId ?? null);
    setMessage(alert.message ?? '');
    setFormError(null);
    setEditorOpen(true);
  }

  function toggleDay(day: number) {
    setDaysOfWeek((prev) => {
      if (prev.includes(day)) {
        if (prev.length === 1) return prev;
        return prev.filter((item) => item !== day);
      }
      return [...prev, day].sort((a, b) => a - b);
    });
  }

  async function handleSaveEditor() {
    setFormError(null);
    const parsed = readingAlertSchema.safeParse({
      id: editingId ?? createReadingAlertId(target),
      target,
      label: label.trim() || (target === 'bible' ? 'Leitura da Bíblia' : 'Leitura de livros'),
      time: time.trim(),
      daysOfWeek,
      enabled: editingId ? (alerts.find((item) => item.id === editingId)?.enabled ?? true) : true,
      bookId: target === 'books' ? bookId : null,
      message: message.trim() || null,
    });
    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message ?? 'Revise os campos do alerta.');
      return;
    }

    const nextList = editingId
      ? alerts.map((item) => (item.id === editingId ? parsed.data : item))
      : [...alerts, parsed.data];

    const ok = await onSaveAlerts(nextList);
    if (ok) {
      setEditorOpen(false);
    }
  }

  async function handleApplyTemplate(template: ReadingAlertTemplate) {
    if (atLimit || saving) return;
    const nextAlertItem: ReadingAlert = {
      id: createReadingAlertId(template.target),
      target: template.target,
      label: template.label,
      time: template.time,
      daysOfWeek: [...template.daysOfWeek],
      enabled: true,
      bookId: null,
      message: template.message,
    };
    await onSaveAlerts([...alerts, nextAlertItem]);
  }

  async function handleToggleEnabled(alert: ReadingAlert, enabled: boolean) {
    const nextList = alerts.map((item) => (item.id === alert.id ? { ...item, enabled } : item));
    await onSaveAlerts(nextList);
  }

  async function handleDeleteAlert(alertId: string) {
    const nextList = alerts.filter((item) => item.id !== alertId);
    await onSaveAlerts(nextList);
  }

  async function handleTestAlert(alert: ReadingAlert) {
    setLocalNotice(null);
    const res = await sendTestReadingAlertNotification(alert, {
      bibleTranslation,
      bookTitle: alert.bookId ? (bookTitleMap.get(alert.bookId) ?? null) : null,
    });
    if (res.status === 'synced') {
      setLocalNotice({ tone: 'success', text: 'Notificação de teste disparada neste aparelho.' });
    } else if (res.status === 'permission_denied') {
      setLocalNotice({
        tone: 'warning',
        text: res.message ?? 'Permita notificações nas configurações do aparelho.',
      });
    } else {
      setLocalNotice({
        tone: 'warning',
        text: res.message ?? 'Não foi possível enviar a notificação de teste.',
      });
    }
  }

  async function handleExportIcs() {
    setLocalNotice(null);
    const enabledAlerts = alerts.filter((item) => item.enabled);
    if (enabledAlerts.length === 0) {
      setLocalNotice({
        tone: 'warning',
        text: 'Ative pelo menos um alerta antes de exportar para a agenda.',
      });
      return;
    }
    try {
      const booksById: Record<string, { title: string }> = {};
      for (const [id, title] of bookTitleMap.entries()) {
        booksById[id] = { title };
      }
      const ics = buildReadingAlertsIcs(alerts, {
        bibleTranslation,
        booksById,
      });
      await exportTextFile('bookself-alertas-leitura.ics', ics, 'text/calendar');
      setLocalNotice({
        tone: 'success',
        text: 'Arquivo .ics pronto para adicionar à sua agenda.',
      });
    } catch (err) {
      setLocalNotice({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Não foi possível exportar o arquivo .ics.',
      });
    }
  }

  return (
    <View style={{ gap: 14 }}>
      {/* Next alert banner */}
      <Card subtle style={{ gap: 4 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Ionicons
            name="notifications-outline"
            size={16}
            color={nextAlert ? colors.success : colors.mutedForeground}
          />
          <Text style={{ fontSize: 13, fontWeight: '600', color: colors.foreground }}>
            {nextAlert ? 'Próximo alerta agendado' : 'Nenhum alerta ativo'}
          </Text>
        </View>
        <Text style={{ fontSize: 13, color: colors.mutedForeground }}>
          {nextAlert
            ? `${nextAlert.alert.label} · ${nextAlert.relativeLabel}`
            : 'Crie alertas diários ou semanais para lembrar de ler livros e a Bíblia.'}
        </Text>
      </Card>

      {/* Quick actions */}
      <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
        <View style={{ flex: 1, minWidth: 150 }}>
          <Button
            label={atLimit ? `Limite (${MAX_READING_ALERTS})` : 'Novo alerta'}
            icon="add"
            size="md"
            fullWidth
            disabled={saving || atLimit}
            onPress={openNewAlert}
          />
        </View>
        <Button
          label="Exportar .ics"
          icon="calendar-outline"
          variant="outline"
          size="md"
          disabled={saving || alerts.every((item) => !item.enabled)}
          onPress={() => void handleExportIcs()}
        />
      </View>

      {/* Templates */}
      {!atLimit ? (
        <View style={{ gap: 6 }}>
          <Text style={{ fontSize: 12, fontWeight: '600', color: colors.mutedForeground }}>
            Sugestões rápidas
          </Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: 8, paddingEnd: 8, paddingVertical: 2 }}
          >
            {READING_ALERT_TEMPLATES.map((tpl) => (
              <FilterChip
                key={tpl.key}
                label={`${tpl.label} · ${tpl.time}`}
                active={false}
                onPress={() => void handleApplyTemplate(tpl)}
              />
            ))}
          </ScrollView>
        </View>
      ) : null}

      {/* List */}
      <View style={{ gap: 10 }}>
        {alerts.length === 0 ? (
          <Card subtle style={{ gap: 4 }}>
            <Text style={{ fontSize: 14, fontWeight: '600', color: colors.foreground }}>
              Você ainda não programou alertas
            </Text>
            <Text style={{ fontSize: 12, color: colors.mutedForeground }}>
              Use uma sugestão rápida acima ou toque em &ldquo;Novo alerta&rdquo;.
            </Text>
          </Card>
        ) : (
          alerts.map((alert) => {
            const linkedTitle = alert.bookId ? bookTitleMap.get(alert.bookId) : null;
            return (
              <Card key={alert.id} style={{ gap: 10 }}>
                <SwitchField
                  label={alert.label}
                  checked={alert.enabled}
                  disabled={saving}
                  onCheckedChange={(checked) => void handleToggleEnabled(alert, checked)}
                />
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                  <Badge
                    label={alert.target === 'bible' ? 'Bíblia' : 'Livros'}
                    tone={alert.target === 'bible' ? 'success' : 'secondary'}
                  />
                  <Badge label={alert.time} tone="muted" />
                  <Badge label={formatReadingAlertDays(alert.daysOfWeek)} tone="muted" />
                </View>
                {linkedTitle ? (
                  <Text style={{ fontSize: 12, color: colors.mutedForeground }}>
                    Livro: {linkedTitle}
                  </Text>
                ) : null}
                {alert.message ? (
                  <Text style={{ fontSize: 12, color: colors.mutedForeground }}>
                    &ldquo;{alert.message}&rdquo;
                  </Text>
                ) : null}
                <View
                  style={{
                    flexDirection: 'row',
                    gap: 8,
                    borderTopWidth: StyleSheet.hairlineWidth,
                    borderTopColor: colors.border,
                    paddingTop: 8,
                    flexWrap: 'wrap',
                  }}
                >
                  <Button
                    label="Testar"
                    icon="notifications-outline"
                    variant="ghost"
                    size="sm"
                    disabled={saving}
                    onPress={() => void handleTestAlert(alert)}
                  />
                  <Button
                    label="Editar"
                    icon="create-outline"
                    variant="ghost"
                    size="sm"
                    disabled={saving}
                    onPress={() => openEditAlert(alert)}
                  />
                  <Button
                    label="Remover"
                    icon="trash-outline"
                    variant="ghost"
                    size="sm"
                    disabled={saving}
                    onPress={() => void handleDeleteAlert(alert.id)}
                  />
                </View>
              </Card>
            );
          })
        )}
      </View>

      {error ? <AlertBanner tone="error" message={error} /> : null}
      {success ? <AlertBanner tone="success" message={success} /> : null}
      {localNotice ? <AlertBanner tone={localNotice.tone} message={localNotice.text} /> : null}
      {syncResult?.status === 'permission_denied' ? (
        <AlertBanner
          tone="warning"
          title="Permissão de notificações necessária"
          message={syncResult.message ?? 'Ative as notificações nas configurações do aparelho.'}
          actionLabel="Abrir ajustes"
          onAction={() => void Linking.openSettings()}
        />
      ) : null}

      {/* Editor sheet */}
      <Sheet open={editorOpen} onClose={() => setEditorOpen(false)}>
        <ScrollView
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ gap: 14, paddingBottom: 18 }}
        >
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
            }}
          >
            <Text style={{ fontSize: 18, fontWeight: '700', color: colors.foreground }}>
              {editingId ? 'Editar alerta' : 'Novo alerta de leitura'}
            </Text>
            <Button
              size="icon"
              variant="ghost"
              icon="close"
              accessibilityLabel="Fechar editor de alerta"
              onPress={() => setEditorOpen(false)}
            />
          </View>

          <SegmentedControl
            role="tab"
            label="O que lembrar de ler"
            value={target}
            onValueChange={(next) => {
              setTarget(next);
              if (next === 'bible') setBookId(null);
            }}
            options={[
              { value: 'bible', label: 'Bíblia', icon: 'book-outline' },
              { value: 'books', label: 'Livros', icon: 'library-outline' },
            ]}
          />

          <InputField
            label="Nome do alerta"
            placeholder={target === 'bible' ? 'Ex.: Bíblia pela manhã' : 'Ex.: Leitura noturna'}
            value={label}
            onChangeText={setLabel}
            maxLength={60}
          />

          <View style={{ gap: 8 }}>
            <InputField
              label="Horário (HH:MM)"
              icon="time-outline"
              placeholder="08:00"
              value={time}
              onChangeText={setTime}
              maxLength={5}
              keyboardType="numbers-and-punctuation"
            />
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: 8, paddingEnd: 8, paddingVertical: 2 }}
            >
              {REMINDER_TIME_PRESETS.slice(0, 8).map((preset) => (
                <FilterChip
                  key={preset}
                  label={preset}
                  active={time === preset}
                  onPress={() => setTime(preset)}
                />
              ))}
            </ScrollView>
          </View>

          <View style={{ gap: 8 }}>
            <Text style={{ fontSize: 13, fontWeight: '600', color: colors.foreground }}>
              Dias da semana
            </Text>
            <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
              {DAY_PRESETS.map((preset) => {
                const active =
                  preset.days.length === daysOfWeek.length &&
                  preset.days.every((d) => daysOfWeek.includes(d));
                return (
                  <FilterChip
                    key={preset.label}
                    label={preset.label}
                    active={active}
                    onPress={() => setDaysOfWeek([...preset.days])}
                  />
                );
              })}
            </View>
            <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
              {WEEKLY_SUMMARY_DAY_OPTIONS.map((day) => {
                const active = daysOfWeek.includes(day.value);
                return (
                  <Pressable
                    key={day.value}
                    accessibilityRole="button"
                    accessibilityLabel={day.label}
                    accessibilityState={{ selected: active }}
                    onPress={() => toggleDay(day.value)}
                    style={{
                      minWidth: 44,
                      height: 40,
                      borderRadius: 10,
                      borderWidth: 1,
                      borderColor: active ? colors.primary : colors.border,
                      backgroundColor: active ? colors.primary : colors.card,
                      alignItems: 'center',
                      justifyContent: 'center',
                      paddingHorizontal: 8,
                    }}
                  >
                    <Text
                      style={{
                        fontSize: 12,
                        fontWeight: '600',
                        color: active ? colors.primaryForeground : colors.foreground,
                      }}
                    >
                      {day.shortLabel}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          {target === 'books' && books.length > 0 ? (
            <View style={{ gap: 6 }}>
              <Text style={{ fontSize: 13, fontWeight: '600', color: colors.foreground }}>
                Vincular a um livro (opcional)
              </Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={{ gap: 8, paddingEnd: 8, paddingVertical: 2 }}
              >
                <FilterChip
                  label="Qualquer livro"
                  active={bookId === null}
                  onPress={() => setBookId(null)}
                />
                {books.slice(0, 12).map((book) => (
                  <FilterChip
                    key={book.id}
                    label={book.title}
                    active={bookId === book.id}
                    onPress={() => setBookId(book.id)}
                  />
                ))}
              </ScrollView>
            </View>
          ) : null}

          <InputField
            label="Mensagem personalizada (opcional)"
            placeholder="Ex.: Ler 10 páginas sem distrações."
            value={message}
            onChangeText={setMessage}
            maxLength={120}
          />

          {formError ? <AlertBanner tone="error" message={formError} /> : null}

          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Button label="Cancelar" variant="outline" onPress={() => setEditorOpen(false)} />
            <View style={{ flex: 1 }}>
              <Button
                label={saving ? 'Salvando...' : editingId ? 'Salvar alerta' : 'Criar alerta'}
                fullWidth
                disabled={saving}
                onPress={() => void handleSaveEditor()}
              />
            </View>
          </View>
        </ScrollView>
      </Sheet>
    </View>
  );
}
