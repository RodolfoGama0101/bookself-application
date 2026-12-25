'use client';

import {
  buildBibleReadingGuidance,
  type CreateReadingSessionInput,
  elapsedSecondsToDurationMinutes,
  extractApiErrorMessage,
  formatFocusTimerClock,
  type MutationOutcome,
} from '@bookself/shared';
import { BookOpen, CheckCircle2, Pause, Play, RotateCcw, Sparkles, Timer } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import type { BiblePlan, BookItem, CreateReadingSessionResult } from '@/lib/bookself-provider';
import { getFocusTimerStorageKey } from '@/lib/sync-storage';
import { cn } from '@/lib/utils';

type TimerMode = 'pomodoro' | 'livre';
type TimerStatus = 'idle' | 'running' | 'paused';

interface PersistedFocusTimerState {
  targetKey: string;
  mode: TimerMode;
  status: TimerStatus;
  accumulatedMs: number;
  startedAtMs: number | null;
}

const POMODORO_SECONDS = 25 * 60;

export interface FocusTimerCardProps {
  books: readonly BookItem[];
  activePlan: BiblePlan | null;
  todayStr: string;
  todayBibleReadCount: number;
  storageScope?: string | null;
  initialBookId?: string;
  initialMode?: TimerMode;
  autoStart?: boolean;
  onLogSession: (
    input: CreateReadingSessionInput,
  ) => Promise<MutationOutcome<CreateReadingSessionResult>>;
  onToggleBibleBatch: (
    items: Array<{ bookCode: string; chapters: number[] }>,
    completed: boolean,
    planId?: string,
  ) => Promise<MutationOutcome>;
  onFeedback: (feedback: {
    tone: 'success' | 'warning' | 'error' | 'info';
    message: string;
  }) => void;
}

function resolveDefaultTargetKey(
  books: readonly BookItem[],
  activePlan: BiblePlan | null,
  initialBookId?: string,
): string {
  if (initialBookId && books.some((b) => b.id === initialBookId)) {
    return `book:${initialBookId}`;
  }
  const reading = books.find((b) => b.status === 'in_progress');
  if (reading) return `book:${reading.id}`;
  if (books[0]) return `book:${books[0].id}`;
  if (activePlan) return 'bible';
  return '';
}

function readPersistedTimer(storageKey: string): PersistedFocusTimerState | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(storageKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedFocusTimerState>;
    if (
      (parsed.mode === 'pomodoro' || parsed.mode === 'livre') &&
      (parsed.status === 'idle' || parsed.status === 'running' || parsed.status === 'paused') &&
      typeof parsed.accumulatedMs === 'number' &&
      Number.isFinite(parsed.accumulatedMs)
    ) {
      return {
        targetKey: typeof parsed.targetKey === 'string' ? parsed.targetKey : '',
        mode: parsed.mode,
        status: parsed.status,
        accumulatedMs: Math.max(0, parsed.accumulatedMs),
        startedAtMs: typeof parsed.startedAtMs === 'number' ? parsed.startedAtMs : null,
      };
    }
  } catch {
    return null;
  }
  return null;
}

export function FocusTimerCard({
  books,
  activePlan,
  todayStr,
  todayBibleReadCount,
  storageScope,
  initialBookId,
  initialMode,
  autoStart = false,
  onLogSession,
  onToggleBibleBatch,
  onFeedback,
}: FocusTimerCardProps) {
  const storageKey = getFocusTimerStorageKey(storageScope);
  const defaultTarget = useMemo(
    () => resolveDefaultTargetKey(books, activePlan, initialBookId),
    [activePlan, books, initialBookId],
  );

  const [timer, setTimer] = useState<PersistedFocusTimerState>(() => {
    const saved = readPersistedTimer(storageKey);
    if (autoStart) {
      return {
        targetKey: defaultTarget,
        mode: initialMode ?? 'pomodoro',
        status: 'running',
        accumulatedMs: 0,
        startedAtMs: Date.now(),
      };
    }
    if (saved) {
      return {
        ...saved,
        targetKey: initialBookId ? `book:${initialBookId}` : saved.targetKey || defaultTarget,
        mode: initialMode ?? saved.mode,
      };
    }
    return {
      targetKey: defaultTarget,
      mode: initialMode ?? 'pomodoro',
      status: 'idle',
      accumulatedMs: 0,
      startedAtMs: null,
    };
  });

  const [nowMs, setNowMs] = useState(() => Date.now());
  const [liveStatusAnnouncement, setLiveStatusAnnouncement] = useState('');
  const [pomodoroNotified, setPomodoroNotified] = useState(false);

  const [showFinishDrawer, setShowFinishDrawer] = useState(false);
  const [finishInputMode, setFinishInputMode] = useState<'delta' | 'toPage'>('delta');
  const [pagesDeltaInput, setPagesDeltaInput] = useState('15');
  const [toPageInput, setToPageInput] = useState('');
  const [noteInput, setNoteInput] = useState('');
  const [finishError, setFinishError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!timer.targetKey && defaultTarget) {
      setTimer((prev) => ({ ...prev, targetKey: defaultTarget }));
    }
  }, [defaultTarget, timer.targetKey]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      window.sessionStorage.setItem(storageKey, JSON.stringify(timer));
    } catch {
      // Ignore storage quota errors cleanly.
    }
  }, [storageKey, timer]);

  useEffect(() => {
    if (timer.status !== 'running') return;
    setNowMs(Date.now());
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 250);
    return () => window.clearInterval(id);
  }, [timer.status]);

  const elapsedMs =
    timer.status === 'running' && timer.startedAtMs !== null
      ? timer.accumulatedMs + Math.max(0, nowMs - timer.startedAtMs)
      : timer.accumulatedMs;
  const elapsedSeconds = Math.floor(elapsedMs / 1000);
  const pomodoroCompleted = timer.mode === 'pomodoro' && elapsedSeconds >= POMODORO_SECONDS;

  useEffect(() => {
    if (timer.mode === 'pomodoro' && pomodoroCompleted && !pomodoroNotified) {
      setPomodoroNotified(true);
      setLiveStatusAnnouncement('Ciclo Pomodoro de 25 minutos concluído.');
    } else if (!pomodoroCompleted && pomodoroNotified) {
      setPomodoroNotified(false);
    }
  }, [pomodoroCompleted, pomodoroNotified, timer.mode]);

  const selectedBook = useMemo(() => {
    if (!timer.targetKey.startsWith('book:')) return null;
    const bookId = timer.targetKey.slice(5);
    return books.find((b) => b.id === bookId) ?? null;
  }, [books, timer.targetKey]);

  const bibleGuidance = useMemo(() => {
    if (!activePlan) return null;
    return buildBibleReadingGuidance(activePlan, todayStr, {
      todayReadCount: todayBibleReadCount,
    });
  }, [activePlan, todayBibleReadCount, todayStr]);

  useEffect(() => {
    if (selectedBook) {
      const next = Math.min(selectedBook.details.totalPages, selectedBook.details.currentPage + 15);
      setToPageInput(String(next));
    }
  }, [selectedBook]);

  const clockDisplay = useMemo(() => {
    if (timer.mode === 'livre') {
      return formatFocusTimerClock(elapsedSeconds);
    }
    if (elapsedSeconds <= POMODORO_SECONDS) {
      return formatFocusTimerClock(POMODORO_SECONDS - elapsedSeconds);
    }
    return `+${formatFocusTimerClock(elapsedSeconds - POMODORO_SECONDS)}`;
  }, [elapsedSeconds, timer.mode]);

  const durationMinutes = elapsedSecondsToDurationMinutes(elapsedSeconds);

  const targetBadgeLabel = useMemo(() => {
    if (timer.targetKey === 'bible' && activePlan) {
      return bibleGuidance?.todaySummaryLabel
        ? `Bíblia · ${bibleGuidance.todaySummaryLabel}`
        : `Bíblia · ${activePlan.name}`;
    }
    if (selectedBook) {
      return `${selectedBook.title} · Pág. ${selectedBook.details.currentPage}`;
    }
    return 'Selecione uma leitura';
  }, [activePlan, bibleGuidance?.todaySummaryLabel, selectedBook, timer.targetKey]);

  function handleStartOrToggle() {
    const now = Date.now();
    if (timer.status === 'running') {
      const nextAcc =
        timer.startedAtMs !== null
          ? timer.accumulatedMs + Math.max(0, now - timer.startedAtMs)
          : timer.accumulatedMs;
      setTimer((prev) => ({
        ...prev,
        status: 'paused',
        accumulatedMs: nextAcc,
        startedAtMs: null,
      }));
      setLiveStatusAnnouncement('Cronômetro pausado.');
      return;
    }

    setNowMs(now);
    setShowFinishDrawer(false);
    setFinishError(null);
    setTimer((prev) => ({
      ...prev,
      status: 'running',
      startedAtMs: now,
    }));
    setLiveStatusAnnouncement(
      timer.status === 'paused' ? 'Cronômetro retomado.' : 'Sessão de foco iniciada.',
    );
  }

  function handleReset() {
    setTimer((prev) => ({
      ...prev,
      status: 'idle',
      accumulatedMs: 0,
      startedAtMs: null,
    }));
    setShowFinishDrawer(false);
    setFinishError(null);
    setPomodoroNotified(false);
    setLiveStatusAnnouncement('Cronômetro reiniciado.');
  }

  function handleOpenFinish() {
    const now = Date.now();
    if (timer.status === 'running') {
      const nextAcc =
        timer.startedAtMs !== null
          ? timer.accumulatedMs + Math.max(0, now - timer.startedAtMs)
          : timer.accumulatedMs;
      setTimer((prev) => ({
        ...prev,
        status: 'paused',
        accumulatedMs: nextAcc,
        startedAtMs: null,
      }));
    }
    setFinishError(null);
    setShowFinishDrawer((prev) => !prev);
  }

  async function handleFinishBookSession(event: React.FormEvent) {
    event.preventDefault();
    if (!selectedBook) {
      setFinishError('Selecione um livro para registrar a sessão.');
      return;
    }
    setFinishError(null);

    const payload: CreateReadingSessionInput =
      finishInputMode === 'toPage'
        ? {
            bookId: selectedBook.id,
            kind: 'reading',
            source: 'timer',
            toPage: Number(toPageInput),
            durationMinutes,
            loggedDate: todayStr,
            note: noteInput.trim(),
            syncBookProgress: true,
          }
        : {
            bookId: selectedBook.id,
            kind: 'reading',
            source: 'timer',
            pagesDelta: Number(pagesDeltaInput),
            durationMinutes,
            loggedDate: todayStr,
            note: noteInput.trim(),
            syncBookProgress: true,
          };

    setSaving(true);
    try {
      const outcome = await onLogSession(payload);
      setNoteInput('');
      setShowFinishDrawer(false);
      setTimer((prev) => ({
        ...prev,
        status: 'idle',
        accumulatedMs: 0,
        startedAtMs: null,
      }));
      setLiveStatusAnnouncement('Sessão de foco registrada na estante.');
      onFeedback({
        tone: outcome.status === 'queued' ? 'warning' : 'success',
        message:
          outcome.status === 'queued'
            ? `Sessão de ${durationMinutes} min salva na fila offline.`
            : `Sessão de foco (${durationMinutes} min) registrada em ${selectedBook.title}.`,
      });
    } catch (err) {
      setFinishError(extractApiErrorMessage(err, 'Não foi possível registrar a sessão de foco.'));
    } finally {
      setSaving(false);
    }
  }

  async function handleFinishBibleReading() {
    if (!activePlan || !bibleGuidance) return;
    setFinishError(null);

    const batchItems =
      bibleGuidance.todayGroups.length > 0
        ? bibleGuidance.todayGroups.map((g) => ({
            bookCode: g.bookCode,
            chapters: [...g.chapters],
          }))
        : bibleGuidance.nextChapter
          ? [
              {
                bookCode: bibleGuidance.nextChapter.bookCode,
                chapters: [bibleGuidance.nextChapter.chapter],
              },
            ]
          : [];

    if (batchItems.length === 0) return;

    setSaving(true);
    try {
      const outcome = await onToggleBibleBatch(batchItems, true, activePlan.id);
      setShowFinishDrawer(false);
      setTimer((prev) => ({
        ...prev,
        status: 'idle',
        accumulatedMs: 0,
        startedAtMs: null,
      }));
      setLiveStatusAnnouncement('Leitura bíblica concluída e registrada.');
      onFeedback({
        tone: outcome.status === 'queued' ? 'warning' : 'success',
        message:
          outcome.status === 'queued'
            ? 'Capítulos bíblicos salvos na fila offline.'
            : `Leitura bíblica concluída após ${durationMinutes} min de foco.`,
      });
    } catch (err) {
      setFinishError(extractApiErrorMessage(err, 'Não foi possível marcar a leitura bíblica.'));
    } finally {
      setSaving(false);
    }
  }

  const hasTargets = books.length > 0 || activePlan !== null;

  return (
    <section
      aria-label="Cronômetro de sessão de foco ao vivo"
      className="flex flex-col justify-between gap-5 rounded-xl border border-border bg-card p-5 text-foreground sm:p-6"
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span
              className={cn(
                'h-2.5 w-2.5 rounded-full',
                timer.status === 'running' ? 'animate-pulse bg-success' : 'bg-muted-foreground/40',
              )}
              aria-hidden="true"
            />
            <h2 className="text-lg font-semibold text-foreground">Sessão de foco ao vivo</h2>
          </div>

          <Badge variant="secondary" className="max-w-full truncate font-metric text-xs">
            <BookOpen className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate">{targetBadgeLabel}</span>
          </Badge>
        </div>

        {/* Target selector */}
        <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
          <div className="space-y-1.5">
            <Label htmlFor="focus-target" className="text-xs font-medium text-muted-foreground">
              Leitura em foco
            </Label>
            <Select
              value={hasTargets ? timer.targetKey || undefined : undefined}
              disabled={!hasTargets}
              onValueChange={(value) => setTimer((prev) => ({ ...prev, targetKey: value }))}
            >
              <SelectTrigger id="focus-target">
                <SelectValue placeholder="Nenhum livro ou plano cadastrado" />
              </SelectTrigger>
              <SelectContent>
                {books.map((book) => (
                  <SelectItem key={book.id} value={`book:${book.id}`}>
                    {book.title} ({book.details.currentPage}/{book.details.totalPages} pág.)
                  </SelectItem>
                ))}
                {activePlan ? (
                  <SelectItem value="bible">Plano Bíblico: {activePlan.name}</SelectItem>
                ) : null}
              </SelectContent>
            </Select>
          </div>

          <ToggleGroup
            type="single"
            aria-label="Modo do cronômetro"
            value={timer.mode}
            onValueChange={(value) => {
              if (value === 'livre' || value === 'pomodoro') {
                setTimer((prev) => ({ ...prev, mode: value }));
              }
            }}
            className="inline-flex w-fit items-center gap-1 rounded-lg border border-border bg-surface-subtle p-1"
          >
            {(
              [
                { key: 'livre', label: 'Livre' },
                { key: 'pomodoro', label: 'Pomodoro 25m' },
              ] as const
            ).map((option) => (
              <ToggleGroupItem
                key={option.key}
                value={option.key}
                className="min-h-8 rounded-md px-3 font-metric text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground data-[state=on]:bg-primary data-[state=on]:text-primary-foreground data-[state=on]:shadow-none data-[state=on]:ring-0"
              >
                {option.label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </div>

        {/* Clock Readout */}
        <div className="flex flex-wrap items-end justify-between gap-4 py-1">
          <div className="space-y-1">
            <p className="text-xs font-medium text-muted-foreground">
              {timer.mode === 'pomodoro'
                ? pomodoroCompleted
                  ? 'Tempo extra após 25m'
                  : 'Tempo restante (Pomodoro)'
                : 'Tempo decorrido'}
            </p>
            <div
              className="font-metric text-5xl font-semibold leading-none tracking-tight text-foreground sm:text-[56px]"
              data-testid="focus-timer-clock"
            >
              {clockDisplay}
            </div>
          </div>

          {pomodoroCompleted ? (
            <Badge variant="success" className="gap-1.5">
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              25 min concluídos
            </Badge>
          ) : elapsedSeconds > 0 ? (
            <span className="font-metric text-xs text-muted-foreground">
              Duração estimada: {durationMinutes} min
            </span>
          ) : null}
        </div>
      </div>

      {/* Controls */}
      <div className="space-y-4 border-t border-border pt-4">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={handleStartOrToggle}
            disabled={!hasTargets}
          >
            {timer.status === 'running' ? (
              <>
                <Pause className="h-4 w-4" aria-hidden="true" />
                Pausar
              </>
            ) : (
              <>
                <Play className="h-4 w-4" aria-hidden="true" />
                {timer.status === 'paused' ? 'Retomar' : 'Iniciar'}
              </>
            )}
          </Button>

          {elapsedSeconds > 0 || timer.status !== 'idle' ? (
            <Button
              type="button"
              variant="ghost"
              onClick={handleReset}
              aria-label="Reiniciar cronômetro"
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              Reiniciar
            </Button>
          ) : null}

          <Button
            type="button"
            disabled={!hasTargets}
            onClick={handleOpenFinish}
            className="flex-1 sm:flex-none"
          >
            <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
            Finalizar e registrar
          </Button>
        </div>

        {/* Inline Completion Drawer */}
        {showFinishDrawer ? (
          <div className="rounded-xl border border-border bg-surface-subtle p-4 text-foreground">
            {timer.targetKey === 'bible' && activePlan && bibleGuidance ? (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="space-y-0.5">
                    <p className="text-sm font-semibold text-foreground">
                      Registrar leitura bíblica ({durationMinutes} min)
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {bibleGuidance.todaySummaryLabel
                        ? `Sugestão de hoje: ${bibleGuidance.todaySummaryLabel}`
                        : bibleGuidance.nextChapter
                          ? `Próximo capítulo: ${bibleGuidance.nextChapter.book.namePt} ${bibleGuidance.nextChapter.chapter}`
                          : 'Plano bíblico concluído!'}
                    </p>
                  </div>
                </div>

                {finishError ? <Alert tone="error">{finishError}</Alert> : null}

                <div className="flex flex-wrap items-center gap-2">
                  {bibleGuidance.todayGroups.length > 0 || bibleGuidance.nextChapter ? (
                    <Button
                      type="button"
                      size="sm"
                      disabled={saving}
                      onClick={() => void handleFinishBibleReading()}
                    >
                      <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                      {saving
                        ? 'Registrando...'
                        : bibleGuidance.todayGroups.length > 0
                          ? 'Marcar leitura de hoje concluída'
                          : 'Marcar próximo capítulo'}
                    </Button>
                  ) : (
                    <Button asChild size="sm">
                      <Link href="/bible">Abrir Bíblia</Link>
                    </Button>
                  )}
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setShowFinishDrawer(false)}
                  >
                    Cancelar
                  </Button>
                </div>
              </div>
            ) : selectedBook ? (
              <form onSubmit={handleFinishBookSession} className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-semibold text-foreground">
                    Salvar sessão em {selectedBook.title}
                  </p>
                  <span className="inline-flex items-center gap-1 font-metric text-xs text-muted-foreground">
                    <Timer className="h-3.5 w-3.5" aria-hidden="true" />
                    {durationMinutes} min registrados
                  </span>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1">
                    <Label htmlFor="focus-mode-field" className="text-xs text-muted-foreground">
                      Informar progresso por
                    </Label>
                    <Select
                      value={finishInputMode}
                      onValueChange={(value) => setFinishInputMode(value as 'delta' | 'toPage')}
                    >
                      <SelectTrigger id="focus-mode-field" className="h-9 text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="delta">Páginas lidas agora</SelectItem>
                        <SelectItem value="toPage">Página em que parei</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  {finishInputMode === 'delta' ? (
                    <div className="space-y-1">
                      <Label htmlFor="focus-pages-delta" className="text-xs text-muted-foreground">
                        Páginas lidas (atual: {selectedBook.details.currentPage})
                      </Label>
                      <Input
                        id="focus-pages-delta"
                        type="number"
                        min={1}
                        max={50000}
                        value={pagesDeltaInput}
                        onChange={(e) => setPagesDeltaInput(e.target.value)}
                        className="h-9 text-base sm:text-sm"
                      />
                    </div>
                  ) : (
                    <div className="space-y-1">
                      <Label htmlFor="focus-to-page" className="text-xs text-muted-foreground">
                        Página final (de {selectedBook.details.totalPages})
                      </Label>
                      <Input
                        id="focus-to-page"
                        type="number"
                        min={0}
                        max={selectedBook.details.totalPages}
                        value={toPageInput}
                        onChange={(e) => setToPageInput(e.target.value)}
                        className="h-9 text-base sm:text-sm"
                      />
                    </div>
                  )}
                </div>

                <div className="space-y-1">
                  <Label htmlFor="focus-note" className="text-xs text-muted-foreground">
                    Nota rápida (opcional)
                  </Label>
                  <Input
                    id="focus-note"
                    placeholder="Ex.: Capítulo 4, reflexões sobre o texto..."
                    value={noteInput}
                    onChange={(e) => setNoteInput(e.target.value)}
                    className="h-9 text-base sm:text-sm"
                  />
                </div>

                {finishError ? <Alert tone="error">{finishError}</Alert> : null}

                <div className="flex flex-wrap items-center justify-end gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setShowFinishDrawer(false)}
                  >
                    Cancelar
                  </Button>
                  <Button type="submit" size="sm" disabled={saving}>
                    {saving ? 'Salvando...' : 'Salvar sessão'}
                  </Button>
                </div>
              </form>
            ) : (
              <p className="text-xs text-muted-foreground">
                Cadastre um livro ou inicie um plano bíblico para registrar sessões de foco.
              </p>
            )}
          </div>
        ) : null}
      </div>

      <span className="sr-only" aria-live="polite">
        {liveStatusAnnouncement}
      </span>
    </section>
  );
}
