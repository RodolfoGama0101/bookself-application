'use client';

import {
  computeNextReadingAlert,
  createReadingAlertId,
  formatReadingAlertDays,
  formatReadingAlertsSummary,
  MAX_READING_ALERTS,
  READING_ALERT_DAY_OPTIONS,
  READING_ALERT_DAY_PRESETS,
  READING_ALERT_TARGET_LABELS,
  READING_ALERT_TEMPLATES,
  READING_ALERT_TIME_PRESETS,
  type ReadingAlert,
  type ReadingAlertDay,
  readingAlertSchema,
  type ReadingAlertTarget,
  type ReadingAlertTemplate,
} from '@bookself/shared';
import {
  Bell,
  BellRing,
  BookOpen,
  CalendarPlus,
  Library,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import type { BookItem } from '@/lib/bookself-provider';
import {
  downloadReadingAlertsIcs,
  getWebNotificationPermission,
  requestWebNotificationPermission,
  showWebReadingNotification,
  type WebNotificationPermissionState,
} from '@/lib/web-reading-alerts';

const ANY_BOOK_SENTINEL = '__any__';

export interface AccountRemindersTabProps {
  alerts: ReadingAlert[];
  books: BookItem[];
  bibleTranslation: string;
  bibleStreakDays: number;
  onSaveAlerts: (next: ReadingAlert[]) => Promise<void>;
}

interface AlertDraftState {
  editingId: string | null;
  target: ReadingAlertTarget;
  label: string;
  time: string;
  daysOfWeek: ReadingAlertDay[];
  bookId: string;
  message: string;
  enabled: boolean;
}

function createEmptyDraft(target: ReadingAlertTarget = 'bible'): AlertDraftState {
  return {
    editingId: null,
    target,
    label: target === 'bible' ? 'Leitura bíblica' : 'Hora do livro',
    time: target === 'bible' ? '07:30' : '21:30',
    daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
    bookId: ANY_BOOK_SENTINEL,
    message: '',
    enabled: true,
  };
}

export function AccountRemindersTab({
  alerts,
  books,
  bibleTranslation,
  bibleStreakDays,
  onSaveAlerts,
}: AccountRemindersTabProps) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [draft, setDraft] = useState<AlertDraftState>(() => createEmptyDraft('bible'));
  const [draftError, setDraftError] = useState<string | null>(null);
  const [permission, setPermission] = useState<WebNotificationPermissionState>('default');

  useEffect(() => {
    setPermission(getWebNotificationPermission());
  }, []);

  const summaryText = useMemo(() => formatReadingAlertsSummary(alerts), [alerts]);
  const nextAlert = useMemo(() => computeNextReadingAlert(alerts), [alerts]);
  const activeCount = useMemo(() => alerts.filter((a) => a.enabled).length, [alerts]);
  const canAddMore = alerts.length < MAX_READING_ALERTS;

  const booksById = useMemo(() => new Map(books.map((book) => [book.id, book])), [books]);

  const selectableBooks = useMemo(() => {
    const active = books.filter((b) => b.status === 'in_progress');
    const others = books.filter((b) => b.status !== 'in_progress');
    return [...active, ...others].slice(0, 40);
  }, [books]);

  const availableTemplates = useMemo(() => {
    return READING_ALERT_TEMPLATES.filter(
      (tpl) =>
        !alerts.some(
          (a) => a.target === tpl.target && a.time === tpl.time && a.label === tpl.label,
        ),
    );
  }, [alerts]);

  async function persist(next: ReadingAlert[], okMessage: string) {
    setError(null);
    setSuccess(null);
    setSaving(true);
    try {
      await onSaveAlerts(next);
      setSuccess(okMessage);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível salvar os alertas.');
    } finally {
      setSaving(false);
    }
  }

  function openNewDialog(target: ReadingAlertTarget = 'bible') {
    setDraft(createEmptyDraft(target));
    setDraftError(null);
    setDialogOpen(true);
  }

  function openEditDialog(alert: ReadingAlert) {
    setDraft({
      editingId: alert.id,
      target: alert.target,
      label: alert.label,
      time: alert.time,
      daysOfWeek: alert.daysOfWeek as ReadingAlertDay[],
      bookId: alert.target === 'books' && alert.bookId ? alert.bookId : ANY_BOOK_SENTINEL,
      message: alert.message ?? '',
      enabled: alert.enabled,
    });
    setDraftError(null);
    setDialogOpen(true);
  }

  function toggleDraftDay(day: ReadingAlertDay) {
    setDraft((prev) => {
      const exists = prev.daysOfWeek.includes(day);
      const nextDays = exists
        ? prev.daysOfWeek.filter((d) => d !== day)
        : [...prev.daysOfWeek, day].sort((a, b) => a - b);
      return { ...prev, daysOfWeek: nextDays };
    });
  }

  async function handleSaveDraft(event: React.FormEvent) {
    event.preventDefault();
    setDraftError(null);

    const existingIds = new Set(alerts.map((a) => a.id));
    const id = draft.editingId ?? createReadingAlertId(draft.target, existingIds);

    const parsed = readingAlertSchema.safeParse({
      id,
      target: draft.target,
      label: draft.label,
      time: draft.time.trim(),
      daysOfWeek: draft.daysOfWeek,
      enabled: draft.enabled,
      ...(draft.target === 'books' && draft.bookId !== ANY_BOOK_SENTINEL
        ? { bookId: draft.bookId }
        : {}),
      ...(draft.message.trim() ? { message: draft.message.trim() } : {}),
    });

    if (!parsed.success) {
      setDraftError(parsed.error.issues[0]?.message ?? 'Confira os campos do alerta.');
      return;
    }

    const nextList = draft.editingId
      ? alerts.map((item) => (item.id === draft.editingId ? parsed.data : item))
      : [...alerts, parsed.data];

    setDialogOpen(false);
    await persist(
      nextList,
      draft.editingId ? 'Alerta atualizado.' : 'Alerta criado e sincronizado com sua conta.',
    );
  }

  async function handleAddTemplate(template: ReadingAlertTemplate) {
    if (!canAddMore || saving) return;
    const existingIds = new Set(alerts.map((a) => a.id));
    const newAlert: ReadingAlert = {
      id: createReadingAlertId(template.target, existingIds),
      target: template.target,
      label: template.label,
      time: template.time,
      daysOfWeek: [...template.daysOfWeek],
      enabled: true,
      ...(template.message ? { message: template.message } : {}),
    };
    await persist([...alerts, newAlert], `Alerta "${template.label}" adicionado.`);
  }

  async function handleToggleAlert(alertId: string, enabled: boolean) {
    const next = alerts.map((item) => (item.id === alertId ? { ...item, enabled } : item));
    await persist(next, enabled ? 'Alerta ativado.' : 'Alerta pausado.');
  }

  async function handleDeleteAlert(alertId: string) {
    const target = alerts.find((a) => a.id === alertId);
    const next = alerts.filter((item) => item.id !== alertId);
    await persist(next, target ? `Alerta "${target.label}" removido.` : 'Alerta removido.');
  }

  async function handleRequestPermission() {
    const result = await requestWebNotificationPermission();
    setPermission(result);
    if (result === 'granted') {
      setSuccess('Notificações do navegador ativadas!');
    } else if (result === 'denied') {
      setError('Notificações bloqueadas no navegador. Use o arquivo .ics para receber na agenda.');
    }
  }

  function handleSendTestNotification() {
    const sample: ReadingAlert = nextAlert?.alert ??
      alerts[0] ?? {
        id: 'test-alert',
        target: 'bible',
        label: 'Teste de alerta Bookself',
        time: '08:00',
        daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
        enabled: true,
      };
    const shown = showWebReadingNotification(sample, {
      bibleTranslation,
      bibleStreakDays,
      books,
    });
    if (shown) {
      setSuccess('Notificação de teste enviada!');
    } else {
      setError('Ative as notificações do navegador primeiro para testar.');
    }
  }

  function handleExportIcs() {
    const exported = downloadReadingAlertsIcs(alerts, { bibleTranslation, books });
    if (exported) {
      setSuccess('Arquivo .ics baixado! Importe no Google, Apple ou Outlook Agenda.');
    } else {
      setError('Ative pelo menos um alerta antes de exportar para a agenda.');
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/80 bg-surface-subtle/50 px-4 py-3.5">
        <div className="flex min-w-0 items-center gap-2.5">
          <Bell aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground" />
          <div className="min-w-0">
            <p className="text-sm font-medium text-foreground">{summaryText}</p>
            <p className="text-xs text-muted-foreground">
              {alerts.length}/{MAX_READING_ALERTS} alertas configurados · sincronizam entre Web e
              Mobile
            </p>
          </div>
        </div>
        <Button
          type="button"
          size="sm"
          disabled={!canAddMore || saving}
          onClick={() => openNewDialog('bible')}
        >
          <Plus aria-hidden="true" className="h-4 w-4" />
          <span>Novo alerta</span>
        </Button>
      </div>

      {error ? <Alert tone="error">{error}</Alert> : null}
      {success ? <Alert tone="success">{success}</Alert> : null}

      <section aria-label="Seus alertas programados" className="space-y-3">
        {alerts.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border bg-card p-6 text-center">
            <BellRing aria-hidden="true" className="mx-auto mb-2.5 h-6 w-6 text-muted-foreground" />
            <p className="text-sm font-semibold text-foreground">Nenhum alerta programado ainda</p>
            <p className="mx-auto mt-1 max-w-md text-xs text-muted-foreground">
              Crie horários fixos para ler a Bíblia ou avançar nos seus livros. Escolha uma rotina
              sugerida abaixo ou crie a sua.
            </p>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => openNewDialog('bible')}
              >
                <BookOpen aria-hidden="true" className="h-4 w-4" />
                <span>Alerta da Bíblia</span>
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => openNewDialog('books')}
              >
                <Library aria-hidden="true" className="h-4 w-4" />
                <span>Alerta de livros</span>
              </Button>
            </div>
          </div>
        ) : (
          <div className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
            {alerts.map((alert) => {
              const linkedBook =
                alert.target === 'books' && alert.bookId ? booksById.get(alert.bookId) : undefined;
              const isNext = nextAlert?.alert.id === alert.id;
              return (
                <div
                  key={alert.id}
                  className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex min-w-0 items-start gap-3">
                    <div
                      className={
                        alert.enabled
                          ? 'flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-success-subtle text-success-foreground'
                          : 'flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-muted text-muted-foreground'
                      }
                      aria-hidden="true"
                    >
                      {alert.target === 'bible' ? (
                        <BookOpen className="h-4 w-4" />
                      ) : (
                        <Library className="h-4 w-4" />
                      )}
                    </div>

                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-metric text-lg font-semibold leading-none text-foreground">
                          {alert.time}
                        </span>
                        <span className="truncate text-sm font-semibold text-foreground">
                          {alert.label}
                        </span>
                        <Badge variant={alert.target === 'bible' ? 'success' : 'secondary'}>
                          {READING_ALERT_TARGET_LABELS[alert.target]}
                        </Badge>
                        {isNext ? <Badge variant="outline">Próximo</Badge> : null}
                      </div>

                      <p className="text-xs text-muted-foreground">
                        {formatReadingAlertDays(alert.daysOfWeek)}
                        {linkedBook ? ` · Livro: ${linkedBook.title}` : ''}
                        {!alert.enabled ? ' · Pausado' : ''}
                      </p>

                      {alert.message ? (
                        <p className="truncate text-xs italic text-muted-foreground">
                          “{alert.message}”
                        </p>
                      ) : null}
                    </div>
                  </div>

                  <div className="flex items-center justify-end gap-2 sm:shrink-0">
                    <Switch
                      id={`alert-switch-${alert.id}`}
                      ariaLabel={`Ativar alerta ${alert.label}`}
                      checked={alert.enabled}
                      disabled={saving}
                      onCheckedChange={(checked) => void handleToggleAlert(alert.id, checked)}
                    />
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      aria-label={`Editar alerta ${alert.label}`}
                      disabled={saving}
                      onClick={() => openEditDialog(alert)}
                    >
                      <Pencil aria-hidden="true" className="h-4 w-4" />
                    </Button>
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      aria-label={`Remover alerta ${alert.label}`}
                      disabled={saving}
                      onClick={() => void handleDeleteAlert(alert.id)}
                      className="text-muted-foreground hover:text-destructive-foreground"
                    >
                      <Trash2 aria-hidden="true" className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {availableTemplates.length > 0 && canAddMore ? (
        <section aria-label="Rotinas sugeridas" className="space-y-2.5">
          <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
            <Sparkles aria-hidden="true" className="h-3.5 w-3.5" />
            <span>Adicionar rapidamente</span>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {availableTemplates.map((template) => (
              <Button
                key={template.key}
                type="button"
                variant="outline"
                size="bare"
                disabled={saving}
                onClick={() => void handleAddTemplate(template)}
                className="flex h-auto items-center justify-between gap-3 rounded-xl bg-card px-3.5 py-3 text-left hover:bg-surface-subtle"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  {template.target === 'bible' ? (
                    <BookOpen aria-hidden="true" className="h-4 w-4 shrink-0 text-success" />
                  ) : (
                    <Library aria-hidden="true" className="h-4 w-4 shrink-0 text-primary" />
                  )}
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-foreground">{template.label}</p>
                    <p className="font-metric truncate text-xs text-muted-foreground">
                      {template.description}
                    </p>
                  </div>
                </div>
                <Plus aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground" />
              </Button>
            ))}
          </div>
        </section>
      ) : null}

      <section
        aria-label="Como receber os alertas"
        className="space-y-3 rounded-xl border border-border bg-card p-4"
      >
        <div className="space-y-0.5">
          <h3 className="text-sm font-semibold text-foreground">Entrega de notificações</h3>
          <p className="text-xs text-muted-foreground">
            No aplicativo para celular, os alertas disparam nativamente mesmo com o app fechado. Na
            Web, use as notificações do navegador ou adicione à sua agenda (.ics).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {permission === 'granted' ? (
            <Button type="button" size="sm" variant="outline" onClick={handleSendTestNotification}>
              <BellRing aria-hidden="true" className="h-4 w-4" />
              <span>Testar notificação</span>
            </Button>
          ) : permission === 'unsupported' ? (
            <Badge variant="muted">Navegador sem suporte a Notification API</Badge>
          ) : (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={permission === 'denied'}
              onClick={() => void handleRequestPermission()}
            >
              <Bell aria-hidden="true" className="h-4 w-4" />
              <span>
                {permission === 'denied'
                  ? 'Notificações bloqueadas no navegador'
                  : 'Ativar notificações no navegador'}
              </span>
            </Button>
          )}

          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={activeCount === 0}
            onClick={handleExportIcs}
          >
            <CalendarPlus aria-hidden="true" className="h-4 w-4" />
            <span>Adicionar à agenda (.ics)</span>
          </Button>
        </div>
      </section>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {draft.editingId ? 'Editar alerta' : 'Novo alerta de leitura'}
            </DialogTitle>
            <DialogDescription>
              Programe um horário fixo para manter sua constância na Bíblia ou nos livros.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={(e) => void handleSaveDraft(e)} className="space-y-4">
            <div className="space-y-1.5">
              <Label>Tipo de leitura</Label>
              <ToggleGroup
                type="single"
                aria-label="Tipo de alerta"
                value={draft.target}
                onValueChange={(value) => {
                  if (value !== 'bible' && value !== 'books') return;
                  setDraft((prev) => ({
                    ...prev,
                    target: value,
                    label:
                      prev.editingId || prev.label.trim() !== ''
                        ? prev.label === 'Leitura bíblica' || prev.label === 'Hora do livro'
                          ? value === 'bible'
                            ? 'Leitura bíblica'
                            : 'Hora do livro'
                          : prev.label
                        : value === 'bible'
                          ? 'Leitura bíblica'
                          : 'Hora do livro',
                    ...(value === 'bible' ? { bookId: ANY_BOOK_SENTINEL } : {}),
                  }));
                }}
                className="grid grid-cols-2 gap-2"
              >
                <ToggleGroupItem
                  value="bible"
                  className="min-h-10 gap-2 rounded-lg border border-border bg-card text-sm data-[state=on]:border-primary data-[state=on]:bg-primary data-[state=on]:text-primary-foreground data-[state=on]:ring-0"
                >
                  <BookOpen aria-hidden="true" className="h-4 w-4" />
                  <span>Bíblia</span>
                </ToggleGroupItem>
                <ToggleGroupItem
                  value="books"
                  className="min-h-10 gap-2 rounded-lg border border-border bg-card text-sm data-[state=on]:border-primary data-[state=on]:bg-primary data-[state=on]:text-primary-foreground data-[state=on]:ring-0"
                >
                  <Library aria-hidden="true" className="h-4 w-4" />
                  <span>Livros</span>
                </ToggleGroupItem>
              </ToggleGroup>
            </div>

            <Field>
              <Label htmlFor="alert-label-input">Nome do alerta</Label>
              <Input
                id="alert-label-input"
                maxLength={60}
                placeholder={
                  draft.target === 'bible' ? 'Ex.: Devocional da manhã' : 'Ex.: Leitura noturna'
                }
                value={draft.label}
                onChange={(e) => setDraft((prev) => ({ ...prev, label: e.target.value }))}
                className="text-base sm:text-sm"
              />
            </Field>

            <div className="space-y-2">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-[140px_1fr] sm:items-end">
                <Field>
                  <Label htmlFor="alert-time-input">Horário</Label>
                  <Input
                    id="alert-time-input"
                    type="time"
                    value={draft.time}
                    onChange={(e) => setDraft((prev) => ({ ...prev, time: e.target.value }))}
                    className="font-metric text-base sm:text-sm"
                  />
                </Field>
                <div className="flex flex-wrap gap-1.5">
                  {READING_ALERT_TIME_PRESETS.slice(0, 6).map((preset) => (
                    <Button
                      key={preset}
                      type="button"
                      size="sm"
                      variant={draft.time === preset ? 'secondary' : 'outline'}
                      aria-pressed={draft.time === preset}
                      onClick={() => setDraft((prev) => ({ ...prev, time: preset }))}
                      className="font-metric min-h-9"
                    >
                      {preset}
                    </Button>
                  ))}
                </div>
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Label>Dias da semana</Label>
                <div className="flex flex-wrap gap-1">
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-7 px-2 text-xs"
                    onClick={() =>
                      setDraft((prev) => ({
                        ...prev,
                        daysOfWeek: [...READING_ALERT_DAY_PRESETS.all],
                      }))
                    }
                  >
                    Todos
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-7 px-2 text-xs"
                    onClick={() =>
                      setDraft((prev) => ({
                        ...prev,
                        daysOfWeek: [...READING_ALERT_DAY_PRESETS.weekdays],
                      }))
                    }
                  >
                    Seg–Sex
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-7 px-2 text-xs"
                    onClick={() =>
                      setDraft((prev) => ({
                        ...prev,
                        daysOfWeek: [...READING_ALERT_DAY_PRESETS.weekends],
                      }))
                    }
                  >
                    Fim de sem.
                  </Button>
                </div>
              </div>

              <div className="grid grid-cols-7 gap-1.5">
                {READING_ALERT_DAY_OPTIONS.map((day) => {
                  const selected = draft.daysOfWeek.includes(day.value);
                  return (
                    <Button
                      key={day.value}
                      type="button"
                      size="sm"
                      variant={selected ? 'default' : 'outline'}
                      aria-pressed={selected}
                      aria-label={day.label}
                      onClick={() => toggleDraftDay(day.value)}
                      className="min-h-10 px-0 text-xs"
                    >
                      {day.shortLabel}
                    </Button>
                  );
                })}
              </div>
            </div>

            {draft.target === 'books' ? (
              <Field>
                <Label htmlFor="alert-book-select">Livro (opcional)</Label>
                <Select
                  value={draft.bookId}
                  onValueChange={(value) => setDraft((prev) => ({ ...prev, bookId: value }))}
                >
                  <SelectTrigger id="alert-book-select">
                    <SelectValue placeholder="Qualquer livro em andamento" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={ANY_BOOK_SENTINEL}>Qualquer livro em andamento</SelectItem>
                    {selectableBooks.map((book) => (
                      <SelectItem key={book.id} value={book.id}>
                        {book.title}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            ) : null}

            <Field>
              <Label htmlFor="alert-message-input">Mensagem personalizada (opcional)</Label>
              <Input
                id="alert-message-input"
                maxLength={120}
                placeholder="Ex.: Ler pelo menos 15 páginas hoje"
                value={draft.message}
                onChange={(e) => setDraft((prev) => ({ ...prev, message: e.target.value }))}
                className="text-base sm:text-sm"
              />
            </Field>

            {draftError ? <Alert tone="error">{draftError}</Alert> : null}

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setDialogOpen(false)}
                disabled={saving}
              >
                Cancelar
              </Button>
              <Button type="submit" disabled={saving}>
                {saving ? 'Salvando…' : draft.editingId ? 'Salvar alterações' : 'Criar alerta'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
