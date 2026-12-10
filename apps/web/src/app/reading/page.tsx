'use client';

import {
  buildDeleteReadingSessionCopy,
  createReadingSessionSchema,
  extractApiErrorMessage,
  formatReadingGoalSummary,
  getReadingPeriodPreset,
  READING_GOAL_METRIC_LABELS,
  READING_GOAL_PERIOD_LABELS,
  READING_PERIOD_PRESET_LABELS,
  READING_SESSION_KIND_LABELS,
  READING_SESSION_SOURCE_LABELS,
  type ReadingGoalMetric,
  type ReadingGoalPeriod,
  type ReadingPeriodPresetKey,
  type ReadingSessionKind,
  upsertReadingGoalSchema,
} from '@bookself/shared';
import {
  Award,
  BarChart3,
  BookCheck,
  BookOpen,
  CalendarRange,
  CheckCircle2,
  Clock,
  Layers,
  Plus,
  RefreshCw,
  Target,
  Trash2,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { ItemSyncBadge } from '@/components/item-sync-badge';
import { Field } from '@/components/ui/field';
import { ActionFeedbackBanner } from '@/components/ui/action-feedback-banner';
import { Alert } from '@/components/ui/alert';
import { Badge, type BadgeProps } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ConfirmDialog, useConfirmDialog } from '@/components/ui/confirm-dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PageHeader } from '@/components/ui/page-header';
import { Progress } from '@/components/ui/progress';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { Skeleton } from '@/components/ui/skeleton';
import { StatCard } from '@/components/ui/stat-card';
import { Textarea } from '@/components/ui/textarea';
import { type ReadingSession, useBookself } from '@/lib/bookself-provider';
import { cn } from '@/lib/utils';

const KIND_BADGE_VARIANT: Record<ReadingSessionKind, BadgeProps['variant']> = {
  reading: 'secondary',
  reread: 'info',
  correction: 'warning',
  edition_change: 'outline',
};

function formatDeltaBadge(delta: number, unit: string): string {
  if (delta === 0) return `0 ${unit} vs período anterior`;
  const sign = delta > 0 ? '+' : '';
  return `${sign}${delta} ${unit} vs período anterior`;
}

export default function ReadingPage() {
  return (
    <Suspense fallback={<p role="status">Carregando histórico de leitura…</p>}>
      <ReadingRoute />
    </Suspense>
  );
}

function ReadingRoute() {
  const params = useSearchParams();
  const initialBookId = params.get('book') ?? '';
  const openLog = params.has('log') || Boolean(initialBookId);
  return (
    <ReadingWorkspace
      key={`${initialBookId}:${openLog ? '1' : '0'}`}
      initialBookId={initialBookId}
      initialOpenForm={openLog}
    />
  );
}

function ReadingWorkspace({
  initialBookId,
  initialOpenForm,
}: {
  initialBookId: string;
  initialOpenForm: boolean;
}) {
  const {
    books,
    readingSessions,
    readingFilter,
    readingSessionsHasMore,
    readingSessionsLoading,
    readingSessionsLoadingMore,
    readingSessionsError,
    readingSummary,
    readingSummaryLoading,
    readingSummaryError,
    readingGoal,
    ensureBooksLoaded,
    ensureReadingLoaded,
    setReadingFilter,
    loadMoreReadingSessions,
    retryReading,
    logReadingSession,
    deleteReadingSession,
    saveReadingGoal,
    getItemSyncState,
  } = useBookself();

  useEffect(() => {
    void ensureBooksLoaded();
    void ensureReadingLoaded();
  }, [ensureBooksLoaded, ensureReadingLoaded]);

  const todayStr = readingSummary?.today ?? new Date().toISOString().slice(0, 10);

  const [showSessionForm, setShowSessionForm] = useState(initialOpenForm);
  const [selectedBookId, setSelectedBookId] = useState(initialBookId);
  const [sessionKind, setSessionKind] = useState<ReadingSessionKind>('reading');
  const [inputMode, setInputMode] = useState<'delta' | 'toPage'>('delta');
  const [pagesDeltaInput, setPagesDeltaInput] = useState('20');
  const [toPageInput, setToPageInput] = useState('');
  const [toTotalPagesInput, setToTotalPagesInput] = useState('');
  const [durationInput, setDurationInput] = useState('');
  const [loggedDateInput, setLoggedDateInput] = useState(todayStr);
  const [noteInput, setNoteInput] = useState('');
  const [syncBookProgress, setSyncBookProgress] = useState(true);
  const [sessionFormError, setSessionFormError] = useState<string | null>(null);
  const [sessionPending, setSessionPending] = useState(false);

  const [showGoalEditor, setShowGoalEditor] = useState(false);
  const [goalMetric, setGoalMetric] = useState<ReadingGoalMetric>(readingGoal?.metric ?? 'pages');
  const [goalPeriod, setGoalPeriod] = useState<ReadingGoalPeriod>(readingGoal?.period ?? 'weekly');
  const [goalTarget, setGoalTarget] = useState(String(readingGoal?.target ?? 100));
  const [goalActive, setGoalActive] = useState(readingGoal?.active ?? true);
  const [goalError, setGoalError] = useState<string | null>(null);
  const [goalPending, setGoalPending] = useState(false);

  const [revertOnDelete, setRevertOnDelete] = useState(true);
  const [feedback, setFeedback] = useState<{
    tone: 'success' | 'warning' | 'error' | 'info';
    message: string;
  } | null>(null);

  const fallbackFocusRef = useRef<HTMLDivElement | null>(null);
  const deleteDialog = useConfirmDialog<ReadingSession>();

  useEffect(() => {
    if (!selectedBookId && books.length > 0) {
      const preferred = books.find((b) => b.status === 'in_progress') ?? books[0];
      if (preferred) {
        setSelectedBookId(preferred.id);
      }
    }
  }, [books, selectedBookId]);

  useEffect(() => {
    if (!readingGoal) return;
    setGoalMetric(readingGoal.metric);
    setGoalPeriod(readingGoal.period);
    setGoalTarget(String(readingGoal.target));
    setGoalActive(readingGoal.active);
  }, [readingGoal]);

  const selectedBook = useMemo(
    () => books.find((b) => b.id === selectedBookId) ?? null,
    [books, selectedBookId],
  );

  useEffect(() => {
    if (!selectedBook) return;
    if (sessionKind === 'edition_change') {
      setToTotalPagesInput(String(selectedBook.details.totalPages));
      setToPageInput(String(selectedBook.details.currentPage));
      setSyncBookProgress(true);
    } else if (sessionKind === 'correction') {
      setInputMode('toPage');
      setToPageInput(String(selectedBook.details.currentPage));
    } else if (sessionKind === 'reread') {
      const startPage = selectedBook.status === 'completed' ? 0 : selectedBook.details.currentPage;
      setToPageInput(String(Math.min(selectedBook.details.totalPages, startPage + 20)));
    } else {
      setToPageInput(
        String(Math.min(selectedBook.details.totalPages, selectedBook.details.currentPage + 20)),
      );
    }
  }, [selectedBook, sessionKind]);

  const previewTransition = useMemo(() => {
    if (!selectedBook) return null;
    const fromPage =
      sessionKind === 'reread' && selectedBook.status === 'completed'
        ? 0
        : selectedBook.details.currentPage;
    if (sessionKind === 'edition_change') {
      const newTotal = Number(toTotalPagesInput) || selectedBook.details.totalPages;
      const nextPage = toPageInput.trim() ? Number(toPageInput) : fromPage;
      return {
        fromPage,
        toPage: nextPage,
        delta: 0,
        subtitle: `Total: ${selectedBook.details.totalPages} → ${newTotal} pág. (0 pág. somadas ao ritmo)`,
      };
    }
    const useToPage = sessionKind === 'correction' || inputMode === 'toPage';
    const nextPage = useToPage
      ? Number(toPageInput || fromPage)
      : fromPage + Number(pagesDeltaInput || 0);
    const delta = nextPage - fromPage;
    const sign = delta > 0 ? '+' : '';
    return {
      fromPage,
      toPage: nextPage,
      delta,
      subtitle: `Pág. ${fromPage} → ${nextPage} (${sign}${delta} pág.)`,
    };
  }, [inputMode, pagesDeltaInput, selectedBook, sessionKind, toPageInput, toTotalPagesInput]);

  const activePreset = useMemo<ReadingPeriodPresetKey | null>(() => {
    for (const preset of ['7d', '28d', 'month', '90d'] as const) {
      const range = getReadingPeriodPreset(preset, todayStr);
      if (range.from === readingFilter.from && range.to === readingFilter.to) {
        return preset;
      }
    }
    return null;
  }, [readingFilter.from, readingFilter.to, todayStr]);

  const weeklyStats = useMemo(() => {
    const weeks = readingSummary?.weekly ?? [];
    const maxPages = Math.max(...weeks.map((w) => Math.abs(w.pagesRead)), 1);
    const totalPages = weeks.reduce((sum, w) => sum + w.pagesRead, 0);
    const totalSessions = weeks.reduce((sum, w) => sum + w.sessionsCount, 0);
    return { weeks, maxPages, totalPages, totalSessions };
  }, [readingSummary?.weekly]);

  const deleteCopy = useMemo(() => {
    const target = deleteDialog.target;
    if (!target) return null;
    return buildDeleteReadingSessionCopy({
      bookTitle: target.bookTitle,
      kindLabel: READING_SESSION_KIND_LABELS[target.kind],
      amount: target.amount,
      loggedDate: target.loggedDate,
      fromPage: target.fromPage,
      toPage: target.toPage,
      revertProgress: revertOnDelete,
    });
  }, [deleteDialog.target, revertOnDelete]);

  async function handleSaveSession(event: React.FormEvent) {
    event.preventDefault();
    setSessionFormError(null);

    if (!selectedBookId) {
      setSessionFormError('Selecione um livro para registrar a sessão.');
      return;
    }

    const useToPage =
      sessionKind === 'correction' || sessionKind === 'edition_change' || inputMode === 'toPage';

    const parsed = createReadingSessionSchema.safeParse({
      bookId: selectedBookId,
      kind: sessionKind,
      source: 'manual',
      ...(sessionKind === 'edition_change'
        ? {
            toTotalPages: toTotalPagesInput.trim() ? Number(toTotalPagesInput) : undefined,
            toPage: toPageInput.trim() ? Number(toPageInput) : undefined,
            syncBookProgress: true,
          }
        : useToPage
          ? {
              toPage: toPageInput.trim() ? Number(toPageInput) : undefined,
              syncBookProgress,
            }
          : {
              pagesDelta: pagesDeltaInput.trim() ? Number(pagesDeltaInput) : undefined,
              syncBookProgress,
            }),
      durationMinutes: durationInput.trim() ? Number(durationInput) : null,
      loggedDate: loggedDateInput.trim() || null,
      note: noteInput,
    });

    if (!parsed.success) {
      setSessionFormError(parsed.error.issues[0]?.message ?? 'Dados inválidos para a sessão.');
      return;
    }

    setSessionPending(true);
    try {
      const outcome = await logReadingSession(parsed.data);
      setNoteInput('');
      setDurationInput('');
      setShowSessionForm(false);
      setFeedback({
        tone: outcome.status === 'queued' ? 'warning' : 'success',
        message:
          outcome.status === 'queued'
            ? 'Registro salvo na fila pendente para envio ao reconectar.'
            : outcome.status === 'local'
              ? 'Registro salvo no modo demonstração local.'
              : 'Sessão de leitura confirmada e sincronizada com a estante.',
      });
    } catch (err) {
      setSessionFormError(
        extractApiErrorMessage(err, 'Não foi possível registrar a sessão de leitura.'),
      );
    } finally {
      setSessionPending(false);
    }
  }

  async function handleSaveGoal(event: React.FormEvent) {
    event.preventDefault();
    setGoalError(null);

    const parsed = upsertReadingGoalSchema.safeParse({
      metric: goalMetric,
      period: goalPeriod,
      target: Number(goalTarget),
      active: goalActive,
    });
    if (!parsed.success) {
      setGoalError(parsed.error.issues[0]?.message ?? 'Meta inválida.');
      return;
    }

    setGoalPending(true);
    try {
      await saveReadingGoal(parsed.data);
      setShowGoalEditor(false);
      setFeedback({
        tone: 'success',
        message: 'Meta de leitura atualizada.',
      });
    } catch (err) {
      setGoalError(extractApiErrorMessage(err, 'Não foi possível salvar a meta de leitura.'));
    } finally {
      setGoalPending(false);
    }
  }

  async function handleConfirmDelete() {
    await deleteDialog.confirm(async (target) => {
      const outcome = await deleteReadingSession(target.id, revertOnDelete);
      setFeedback({
        tone: outcome.status === 'queued' ? 'warning' : 'success',
        message:
          outcome.status === 'local'
            ? 'Registro removido do modo demonstração.'
            : 'Registro de leitura removido e totais recalculados.',
      });
    }, 'Não foi possível remover o registro de leitura.');
  }

  const periodMetrics = readingSummary?.period;
  const previous = readingSummary?.previousPeriod;
  const goalProgress = readingSummary?.goal;

  return (
    <div ref={fallbackFocusRef} tabIndex={-1} className="space-y-6 focus:outline-none">
      <PageHeader
        title="Sessões e metas de leitura"
        description="Acompanhe seu ritmo diário, compare períodos e registre sessões, releituras, correções ou trocas de edição."
        badge={
          <Badge variant="secondary" className="tabular-nums">
            {periodMetrics?.pagesRead ?? 0} pág. no período
          </Badge>
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button asChild size="sm" variant="outline">
              <Link href="/books">
                <Layers className="h-4 w-4" />
                Estante
              </Link>
            </Button>
            <Button
              type="button"
              size="sm"
              variant={showSessionForm ? 'outline' : 'default'}
              onClick={() => setShowSessionForm((prev) => !prev)}
            >
              <Plus className="h-4 w-4" />
              {showSessionForm ? 'Fechar registro' : 'Registrar sessão'}
            </Button>
          </div>
        }
      />

      {feedback ? (
        <ActionFeedbackBanner
          tone={feedback.tone}
          message={feedback.message}
          onDismiss={() => setFeedback(null)}
        />
      ) : null}

      {(readingSessionsError || readingSummaryError) && (
        <Alert tone="error" className="flex flex-wrap items-center justify-between gap-3">
          <span>{readingSessionsError ?? readingSummaryError}</span>
          <Button type="button" size="sm" variant="outline" onClick={retryReading}>
            <RefreshCw className="h-3.5 w-3.5" />
            Tentar novamente
          </Button>
        </Alert>
      )}

      {/* Goal Card */}
      <Card className="border-primary/25">
        <CardHeader className="flex-row flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Target className="h-4 w-4 text-primary" />
              <CardTitle className="font-serif text-lg">Meta de leitura</CardTitle>
              {goalProgress?.achieved ? <Badge variant="success">Meta atingida</Badge> : null}
              {readingGoal && !readingGoal.active ? <Badge variant="muted">Pausada</Badge> : null}
            </div>
            <CardDescription>
              {goalProgress
                ? `${formatReadingGoalSummary(goalProgress.goal)} · Janela ${goalProgress.windowStart} a ${goalProgress.windowEnd}`
                : 'Defina uma meta simples de páginas, sessões ou livros concluídos.'}
            </CardDescription>
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => setShowGoalEditor((prev) => !prev)}
          >
            {showGoalEditor ? 'Cancelar' : readingGoal ? 'Editar meta' : 'Definir meta'}
          </Button>
        </CardHeader>

        <CardContent className="space-y-4">
          {goalProgress ? (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums">
                <span className="font-medium text-foreground">
                  {goalProgress.current} de {goalProgress.target}{' '}
                  {READING_GOAL_METRIC_LABELS[goalProgress.goal.metric].toLowerCase()}
                </span>
                <span className="text-muted-foreground">
                  {goalProgress.achieved
                    ? 'Objetivo cumprido no ciclo atual'
                    : `Faltam ${goalProgress.remaining} (${goalProgress.percentage}%)`}
                </span>
              </div>
              <Progress
                value={goalProgress.percentage}
                label="Progresso da meta de leitura"
                valueText={`${goalProgress.current} de ${goalProgress.target} (${goalProgress.percentage}%)`}
                tone={goalProgress.achieved ? 'success' : 'primary'}
                size="sm"
              />
            </div>
          ) : null}

          {showGoalEditor ? (
            <form
              onSubmit={handleSaveGoal}
              className="grid gap-4 rounded-xl border border-border bg-surface-subtle/60 p-4 sm:grid-cols-3"
            >
              <Field>
                <Label htmlFor="goal-metric">Métrica</Label>
                <NativeSelect
                  id="goal-metric"
                  value={goalMetric}
                  onChange={(e) => setGoalMetric(e.target.value as ReadingGoalMetric)}
                >
                  {(['pages', 'sessions', 'books_completed'] as const).map((m) => (
                    <NativeSelectOption key={m} value={m}>
                      {READING_GOAL_METRIC_LABELS[m]}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </Field>
              <Field>
                <Label htmlFor="goal-period">Periodicidade</Label>
                <NativeSelect
                  id="goal-period"
                  value={goalPeriod}
                  onChange={(e) => setGoalPeriod(e.target.value as ReadingGoalPeriod)}
                >
                  {(['daily', 'weekly', 'monthly'] as const).map((p) => (
                    <NativeSelectOption key={p} value={p}>
                      {READING_GOAL_PERIOD_LABELS[p]}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </Field>
              <Field>
                <Label htmlFor="goal-target">Alvo</Label>
                <Input
                  id="goal-target"
                  type="number"
                  min={1}
                  max={50000}
                  value={goalTarget}
                  onChange={(e) => setGoalTarget(e.target.value)}
                />
              </Field>

              <div className="flex flex-wrap items-center justify-between gap-3 sm:col-span-3">
                <div className="flex items-center gap-2 text-xs font-medium text-foreground">
                  <Checkbox
                    id="goal-active"
                    checked={goalActive}
                    onCheckedChange={(checked) => setGoalActive(checked === true)}
                  />
                  <Label
                    htmlFor="goal-active"
                    className="cursor-pointer text-inherit peer-disabled:cursor-not-allowed peer-disabled:opacity-60"
                  >
                    Meta ativa
                  </Label>
                </div>
                <Button type="submit" size="sm" disabled={goalPending}>
                  {goalPending ? 'Salvando...' : 'Salvar meta'}
                </Button>
              </div>
              {goalError ? (
                <Alert tone="error" className="sm:col-span-3">
                  {goalError}
                </Alert>
              ) : null}
            </form>
          ) : null}
        </CardContent>
      </Card>

      {/* Session Registration Form */}
      {showSessionForm ? (
        <Card className="border-primary/35">
          <CardHeader>
            <CardTitle className="font-serif">Registrar evento de leitura</CardTitle>
            <CardDescription>
              Sessões manuais e avanços sincronizam a página atual do livro na mesma transação.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {books.length === 0 ? (
              <EmptyState
                icon={BookOpen}
                title="Cadastre um livro primeiro"
                description="Para registrar sessões de leitura, adicione ao menos um livro à sua estante."
                action={
                  <Button asChild size="sm">
                    <Link href="/books?new=1">Adicionar livro</Link>
                  </Button>
                }
              />
            ) : (
              <form onSubmit={handleSaveSession} className="grid gap-4 sm:grid-cols-2">
                <Field>
                  <Label htmlFor="session-book">Livro</Label>
                  <NativeSelect
                    id="session-book"
                    value={selectedBookId}
                    onChange={(e) => setSelectedBookId(e.target.value)}
                  >
                    {books.map((book) => (
                      <NativeSelectOption key={book.id} value={book.id}>
                        {book.title} ({book.details.currentPage}/{book.details.totalPages} pág.)
                      </NativeSelectOption>
                    ))}
                  </NativeSelect>
                </Field>

                <Field>
                  <Label htmlFor="session-kind">Tipo de registro</Label>
                  <NativeSelect
                    id="session-kind"
                    value={sessionKind}
                    onChange={(e) => setSessionKind(e.target.value as ReadingSessionKind)}
                  >
                    {(['reading', 'reread', 'correction', 'edition_change'] as const).map((k) => (
                      <NativeSelectOption key={k} value={k}>
                        {READING_SESSION_KIND_LABELS[k]}
                      </NativeSelectOption>
                    ))}
                  </NativeSelect>
                </Field>

                {sessionKind === 'edition_change' ? (
                  <>
                    <Field>
                      <Label htmlFor="session-to-total">Novo total de páginas da edição</Label>
                      <Input
                        id="session-to-total"
                        type="number"
                        min={1}
                        max={50000}
                        value={toTotalPagesInput}
                        onChange={(e) => setToTotalPagesInput(e.target.value)}
                      />
                    </Field>
                    <Field>
                      <Label htmlFor="session-edition-page">Página equivalente atual</Label>
                      <Input
                        id="session-edition-page"
                        type="number"
                        min={0}
                        max={50000}
                        value={toPageInput}
                        onChange={(e) => setToPageInput(e.target.value)}
                      />
                    </Field>
                  </>
                ) : sessionKind === 'correction' ? (
                  <Field className="sm:col-span-2">
                    <Label htmlFor="session-correction-page">
                      Página corrigida (atual: {selectedBook ? selectedBook.details.currentPage : 0}
                      )
                    </Label>
                    <Input
                      id="session-correction-page"
                      type="number"
                      min={0}
                      max={selectedBook?.details.totalPages ?? 50000}
                      value={toPageInput}
                      onChange={(e) => setToPageInput(e.target.value)}
                    />
                  </Field>
                ) : (
                  <>
                    <Field>
                      <Label htmlFor="session-input-mode">Informar por</Label>
                      <NativeSelect
                        id="session-input-mode"
                        value={inputMode}
                        onChange={(e) => setInputMode(e.target.value as 'delta' | 'toPage')}
                      >
                        <NativeSelectOption value="delta">
                          Quantidade de páginas lidas
                        </NativeSelectOption>
                        <NativeSelectOption value="toPage">Página em que parei</NativeSelectOption>
                      </NativeSelect>
                    </Field>
                    {inputMode === 'delta' ? (
                      <Field>
                        <Label htmlFor="session-pages-delta">Páginas lidas</Label>
                        <Input
                          id="session-pages-delta"
                          type="number"
                          min={1}
                          max={50000}
                          value={pagesDeltaInput}
                          onChange={(e) => setPagesDeltaInput(e.target.value)}
                        />
                      </Field>
                    ) : (
                      <Field>
                        <Label htmlFor="session-to-page">Página final</Label>
                        <Input
                          id="session-to-page"
                          type="number"
                          min={0}
                          max={selectedBook?.details.totalPages ?? 50000}
                          value={toPageInput}
                          onChange={(e) => setToPageInput(e.target.value)}
                        />
                      </Field>
                    )}
                  </>
                )}

                <Field>
                  <Label htmlFor="session-date">Data da leitura</Label>
                  <Input
                    id="session-date"
                    type="date"
                    value={loggedDateInput}
                    onChange={(e) => setLoggedDateInput(e.target.value)}
                  />
                </Field>

                <Field>
                  <Label htmlFor="session-duration">Duração (minutos, opcional)</Label>
                  <Input
                    id="session-duration"
                    type="number"
                    min={1}
                    max={1440}
                    placeholder="Ex: 30"
                    value={durationInput}
                    onChange={(e) => setDurationInput(e.target.value)}
                  />
                </Field>

                <Field className="sm:col-span-2">
                  <Label htmlFor="session-note">Observação (opcional)</Label>
                  <Textarea
                    id="session-note"
                    placeholder="Capítulo lido, reflexões ou motivo da correção..."
                    value={noteInput}
                    onChange={(e) => setNoteInput(e.target.value)}
                  />
                </Field>

                {previewTransition ? (
                  <div className="rounded-xl border border-border bg-surface-subtle/60 px-3 py-2 text-xs text-muted-foreground sm:col-span-2">
                    <span className="font-medium text-foreground">Prévia: </span>
                    {previewTransition.subtitle}
                  </div>
                ) : null}

                <div className="flex flex-wrap items-center justify-between gap-3 sm:col-span-2">
                  <div className="flex items-center gap-2 text-xs font-medium text-foreground">
                    <Checkbox
                      id="session-sync-book"
                      checked={syncBookProgress}
                      disabled={sessionKind === 'edition_change'}
                      onCheckedChange={(checked) => setSyncBookProgress(checked === true)}
                    />
                    <Label
                      htmlFor="session-sync-book"
                      className="cursor-pointer text-inherit peer-disabled:cursor-not-allowed peer-disabled:opacity-60"
                    >
                      Atualizar página atual do livro na estante
                    </Label>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setShowSessionForm(false)}
                    >
                      Cancelar
                    </Button>
                    <Button type="submit" disabled={sessionPending}>
                      {sessionPending ? 'Salvando...' : 'Salvar registro'}
                    </Button>
                  </div>
                </div>

                {sessionFormError ? (
                  <Alert tone="error" className="sm:col-span-2">
                    {sessionFormError}
                  </Alert>
                ) : null}
              </form>
            )}
          </CardContent>
        </Card>
      ) : null}

      {/* Period and Book Filter */}
      <Card>
        <CardContent className="space-y-4 pt-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Período">
              {(['7d', '28d', 'month', '90d'] as const).map((preset) => {
                const active = activePreset === preset;
                return (
                  <Button
                    variant="ghost"
                    size="bare"
                    key={preset}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      const range = getReadingPeriodPreset(preset, todayStr);
                      setReadingFilter({ from: range.from, to: range.to });
                    }}
                    className={cn(
                      'rounded-full px-3 py-1.5 text-xs font-semibold transition-colors',
                      active
                        ? 'bg-primary text-primary-foreground'
                        : 'bg-surface-subtle text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {READING_PERIOD_PRESET_LABELS[preset]}
                  </Button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1.5">
                <Label htmlFor="filter-from" className="text-xs text-muted-foreground">
                  De
                </Label>
                <Input
                  id="filter-from"
                  type="date"
                  value={readingFilter.from}
                  onChange={(e) => {
                    if (e.target.value) setReadingFilter({ from: e.target.value });
                  }}
                  className="h-9 w-36 text-xs"
                />
              </div>
              <div className="flex items-center gap-1.5">
                <Label htmlFor="filter-to" className="text-xs text-muted-foreground">
                  Até
                </Label>
                <Input
                  id="filter-to"
                  type="date"
                  value={readingFilter.to}
                  onChange={(e) => {
                    if (e.target.value) setReadingFilter({ to: e.target.value });
                  }}
                  className="h-9 w-36 text-xs"
                />
              </div>
            </div>
          </div>

          <div className="grid gap-3 md:grid-cols-[260px_1fr] md:items-center">
            <NativeSelect
              id="filter-book"
              aria-label="Filtrar por livro"
              value={readingFilter.bookId}
              onChange={(e) => setReadingFilter({ bookId: e.target.value })}
            >
              <NativeSelectOption value="">Todos os livros</NativeSelectOption>
              {books.map((book) => (
                <NativeSelectOption key={book.id} value={book.id}>
                  {book.title}
                </NativeSelectOption>
              ))}
            </NativeSelect>

            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Tipo de sessão">
              {(['all', 'reading', 'reread', 'correction', 'edition_change'] as const).map(
                (kind) => {
                  const active = readingFilter.kind === kind;
                  const label =
                    kind === 'all' ? 'Todos os tipos' : READING_SESSION_KIND_LABELS[kind];
                  return (
                    <Button
                      variant="ghost"
                      size="bare"
                      key={kind}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setReadingFilter({ kind })}
                      className={cn(
                        'rounded-full border px-3 py-1 text-xs font-medium transition-colors',
                        active
                          ? 'border-primary bg-secondary text-secondary-foreground'
                          : 'border-border bg-card text-muted-foreground hover:text-foreground',
                      )}
                    >
                      {label}
                    </Button>
                  );
                },
              )}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* KPIs + Previous Period Comparison */}
      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {readingSummaryLoading && !periodMetrics ? (
          Array.from({ length: 4 }).map((_, idx) => (
            <Card key={idx} className="p-5">
              <Skeleton className="h-4 w-28" />
              <Skeleton className="mt-3 h-8 w-20" />
              <Skeleton className="mt-2 h-3 w-36" />
            </Card>
          ))
        ) : (
          <>
            <StatCard
              label="Páginas lidas"
              value={periodMetrics?.pagesRead ?? 0}
              icon={BookOpen}
              tone="primary"
              subtitle={
                previous
                  ? formatDeltaBadge(previous.delta.pagesRead, 'pág.')
                  : 'Soma líquida do período'
              }
            >
              {(periodMetrics?.correctionsCount ?? 0) > 0 ||
              (periodMetrics?.editionChangesCount ?? 0) > 0 ? (
                <span className="inline-flex items-center gap-1 text-[11px]">
                  {periodMetrics?.correctionsCount ?? 0} correções ·{' '}
                  {periodMetrics?.editionChangesCount ?? 0} trocas de edição
                </span>
              ) : null}
            </StatCard>

            <StatCard
              label="Sessões registradas"
              value={periodMetrics?.sessionsCount ?? 0}
              icon={CalendarRange}
              tone="info"
              subtitle={
                previous
                  ? formatDeltaBadge(previous.delta.sessionsCount, 'sessões')
                  : `${periodMetrics?.activeDays ?? 0} dias ativos`
              }
            >
              <span className="inline-flex items-center gap-1 text-[11px] tabular-nums">
                {periodMetrics?.activeDays ?? 0} dias com leitura ativa
              </span>
            </StatCard>

            <StatCard
              label="Livros concluídos"
              value={periodMetrics?.booksCompleted ?? 0}
              icon={BookCheck}
              tone="success"
              subtitle={
                previous
                  ? formatDeltaBadge(previous.delta.booksCompleted, 'livros')
                  : 'Conclusões no período'
              }
            />

            <StatCard
              label="Tempo registrado"
              value={`${periodMetrics?.durationMinutes ?? 0} min`}
              icon={Clock}
              tone="warning"
              subtitle={
                previous
                  ? formatDeltaBadge(previous.delta.durationMinutes, 'min')
                  : 'Duração informada nas sessões'
              }
            />
          </>
        )}
      </section>

      {/* Weekly Evolution Chart */}
      <Card>
        <CardHeader className="flex-row flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <BarChart3 className="h-4 w-4 text-primary" />
              <CardTitle className="font-serif text-lg">Evolução semanal</CardTitle>
            </div>
            <CardDescription>
              Total por semana no intervalo selecionado ({readingFilter.from} a {readingFilter.to}).
            </CardDescription>
          </div>
          {previous ? (
            <Badge
              variant={previous.delta.pagesRead >= 0 ? 'success' : 'warning'}
              className="gap-1 tabular-nums"
            >
              {previous.delta.pagesRead >= 0 ? (
                <TrendingUp className="h-3 w-3" />
              ) : (
                <TrendingDown className="h-3 w-3" />
              )}
              {previous.delta.pagesRead >= 0
                ? `+${previous.delta.pagesRead}`
                : previous.delta.pagesRead}{' '}
              pág. vs período anterior
            </Badge>
          ) : null}
        </CardHeader>
        <CardContent className="space-y-4">
          {weeklyStats.weeks.length === 0 ? (
            <p className="text-sm text-muted-foreground">Sem dados no intervalo selecionado.</p>
          ) : (
            <div className="space-y-3">
              {weeklyStats.weeks.map((week) => {
                const widthPct = Math.max(
                  week.pagesRead !== 0 ? 6 : 0,
                  Math.round((Math.abs(week.pagesRead) / weeklyStats.maxPages) * 100),
                );
                return (
                  <div
                    key={week.weekStart}
                    className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 text-xs sm:grid-cols-[110px_minmax(0,1fr)_auto]"
                  >
                    <span className="font-medium tabular-nums text-muted-foreground">
                      {week.label}
                    </span>
                    <Progress
                      aria-hidden="true"
                      label={week.label}
                      value={widthPct}
                      tone={week.pagesRead < 0 ? 'warning' : 'primary'}
                      className="col-span-2 row-start-2 h-3 sm:col-span-1 sm:col-start-2 sm:row-start-1"
                    />
                    <span className="text-right font-semibold tabular-nums text-foreground">
                      {week.pagesRead} pág. · {week.sessionsCount}{' '}
                      {week.sessionsCount === 1 ? 'sessão' : 'sessões'}
                    </span>
                  </div>
                );
              })}
              <p className="border-t border-border/70 pt-2 text-[11px] tabular-nums text-muted-foreground">
                Total consolidado do gráfico: {weeklyStats.totalPages} páginas e{' '}
                {weeklyStats.totalSessions} {weeklyStats.totalSessions === 1 ? 'sessão' : 'sessões'}{' '}
                (coincide com os totais e registros do período).
              </p>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Paginated Sessions Timeline */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-serif text-lg font-semibold text-foreground">
            Histórico de registros
          </h2>
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <Checkbox
              id="revert-on-delete"
              checked={revertOnDelete}
              onCheckedChange={(checked) => setRevertOnDelete(checked === true)}
            />
            <Label
              htmlFor="revert-on-delete"
              className="cursor-pointer text-inherit peer-disabled:cursor-not-allowed peer-disabled:opacity-60"
            >
              Reverter página do livro ao excluir registro
            </Label>
          </div>
        </div>

        {readingSessionsLoading && readingSessions.length === 0 ? (
          <div className="space-y-3">
            {Array.from({ length: 3 }).map((_, idx) => (
              <Card key={idx} className="p-4">
                <Skeleton className="h-5 w-48" />
                <Skeleton className="mt-2 h-4 w-72" />
              </Card>
            ))}
          </div>
        ) : readingSessions.length === 0 ? (
          <EmptyState
            icon={Award}
            title="Nenhuma sessão registrada neste filtro"
            description="Registre uma sessão manual ou avance as páginas de um livro na estante para construir sua linha do tempo."
            action={
              <Button type="button" size="sm" onClick={() => setShowSessionForm(true)}>
                <Plus className="h-4 w-4" />
                Registrar sessão
              </Button>
            }
          />
        ) : (
          <div className="space-y-3">
            {readingSessions.map((item) => {
              const deltaDisplay =
                item.kind === 'edition_change'
                  ? `Edição ${item.fromTotalPages ?? '?'} → ${item.toTotalPages ?? '?'} pág.`
                  : `${item.amount > 0 ? `+${item.amount}` : item.amount} pág.`;

              return (
                <Card key={item.id}>
                  <CardContent className="flex flex-wrap items-start justify-between gap-4 pt-5">
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-serif text-base font-semibold text-foreground">
                          {item.bookTitle}
                        </span>
                        <Badge variant={KIND_BADGE_VARIANT[item.kind]}>
                          {READING_SESSION_KIND_LABELS[item.kind]}
                        </Badge>
                        <Badge variant="outline" className="text-[11px]">
                          {READING_SESSION_SOURCE_LABELS[item.source]}
                        </Badge>
                        {item.completedBook ? (
                          <Badge variant="success" className="gap-1">
                            <CheckCircle2 className="h-3 w-3" />
                            Concluído
                          </Badge>
                        ) : null}
                        <ItemSyncBadge state={getItemSyncState('reading_session', item.id)} />
                      </div>

                      <p className="text-xs text-muted-foreground">
                        {item.bookAuthor} · <span className="tabular-nums">{item.loggedDate}</span>{' '}
                        ·{' '}
                        <span className="font-medium text-foreground tabular-nums">
                          Pág. {item.fromPage} → {item.toPage}
                        </span>{' '}
                        ({deltaDisplay})
                        {item.durationMinutes ? ` · ${item.durationMinutes} min` : ''}
                      </p>

                      {item.note ? (
                        <p className="text-xs leading-relaxed text-muted-foreground">{item.note}</p>
                      ) : null}
                    </div>

                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="h-9 w-9 text-muted-foreground hover:bg-destructive-subtle hover:text-destructive-foreground"
                      aria-label={`Remover registro de ${item.bookTitle}`}
                      disabled={deleteDialog.pending && deleteDialog.target?.id === item.id}
                      onClick={(event) => deleteDialog.open(item, event.currentTarget)}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </CardContent>
                </Card>
              );
            })}

            {readingSessionsHasMore ? (
              <div className="flex justify-center pt-2">
                <Button
                  type="button"
                  variant="outline"
                  disabled={readingSessionsLoadingMore}
                  onClick={() => void loadMoreReadingSessions()}
                >
                  {readingSessionsLoadingMore ? 'Carregando...' : 'Carregar mais sessões'}
                </Button>
              </div>
            ) : null}
          </div>
        )}
      </section>

      <ConfirmDialog
        open={deleteDialog.isOpen}
        copy={deleteCopy}
        pending={deleteDialog.pending}
        error={deleteDialog.error}
        returnFocusTo={deleteDialog.returnFocusTo}
        fallbackFocusRef={fallbackFocusRef}
        onCancel={() => deleteDialog.cancel('button')}
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
}
