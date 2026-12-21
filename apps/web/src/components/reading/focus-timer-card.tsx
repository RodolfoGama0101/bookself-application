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

const FOCUS_STORAGE_KEY = 'bookself.reading.focusTimer.v1';
const POMODORO_SECONDS = 25 * 60;

export interface FocusTimerCardProps {
  books: readonly BookItem[];
  activePlan: BiblePlan | null;
  todayStr: string;
  todayBibleReadCount: number;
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

function readPersistedTimer(): PersistedFocusTimerState | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(FOCUS_STORAGE_KEY);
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
  initialBookId,
  initialMode,
  autoStart = false,
  onLogSession,
  onToggleBibleBatch,
  onFeedback,
}: FocusTimerCardProps) {
  const defaultTarget = useMemo(
    () => resolveDefaultTargetKey(books, activePlan, initialBookId),
    [activePlan, books, initialBookId],
  );

  const [timer, setTimer] = useState<PersistedFocusTimerState>(() => {
    const saved = readPersistedTimer();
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
      window.sessionStorage.setItem(FOCUS_STORAGE_KEY, JSON.stringify(timer));
    } catch {
      // Ignore storage quota errors cleanly.
    }
  }, [timer]);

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
      className="reading-feature flex flex-col justify-between gap-5 rounded-2xl border border-feature-accent/20 bg-feature p-6 text-feature-foreground shadow-sm"
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span
              className={cn(
                'h-2.5 w-2.5 rounded-full',
                timer.status === 'running'
                  ? 'animate-pulse bg-feature-accent'
                  : 'bg-feature-accent/45',
              )}
              aria-hidden="true"
            />
            <h2 className="font-serif text-xl font-semibold text-feature-foreground">
              Sessão de Foco ao Vivo
            </h2>
          </div>

          <Badge className="max-w-full truncate border border-feature-accent/25 bg-white/10 font-metric text-xs text-feature-foreground">
            <BookOpen className="h-3.5 w-3.5 shrink-0 text-feature-accent" />
            <span className="truncate">{targetBadgeLabel}</span>
          </Badge>
        </div>

        {/* Target selector */}
        <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
          <div className="space-y-1.5">
            <Label htmlFor="focus-target" className="text-xs font-medium text-feature-muted">
              Leitura em foco
            </Label>
            <Select
              value={hasTargets ? timer.targetKey || undefined : undefined}
              disabled={!hasTargets}
              onValueChange={(value) => setTimer((prev) => ({ ...prev, targetKey: value }))}
            >
              <SelectTrigger
                id="focus-target"
                className="border-feature-accent/30 bg-white/10 text-feature-foreground focus-visible:ring-feature-accent data-[placeholder]:text-feature-muted [&>svg]:text-feature-muted"
              >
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
            className="inline-flex w-fit items-center gap-1 rounded-full border border-feature-accent/20 bg-black/20 p-1"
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
                className="min-h-9 rounded-full px-3 font-metric text-xs font-medium text-feature-muted hover:bg-white/10 hover:text-feature-foreground data-[state=on]:bg-primary data-[state=on]:text-primary-foreground data-[state=on]:shadow-none data-[state=on]:ring-0"
              >
                {option.label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </div>

        {/* Clock Readout */}
        <div className="flex flex-wrap items-end justify-between gap-4 py-1">
          <div className="space-y-1">
            <p className="font-metric text-[11px] uppercase tracking-wider text-feature-muted">
              {timer.mode === 'pomodoro'
                ? pomodoroCompleted
                  ? 'Tempo extra após 25m'
                  : 'Tempo restante (Pomodoro)'
                : 'Tempo decorrido'}
            </p>
            <div
              className="font-metric text-5xl font-bold leading-none tracking-tight text-white sm:text-[56px]"
              data-testid="focus-timer-clock"
            >
              {clockDisplay}
            </div>
          </div>

          {pomodoroCompleted ? (
            <Badge className="gap-1.5 border border-success/40 bg-success-subtle text-success-foreground">
              <Sparkles className="h-3.5 w-3.5" />
              25 min concluídos
            </Badge>
          ) : elapsedSeconds > 0 ? (
            <span className="font-metric text-xs text-feature-muted">
              Duração estimada: {durationMinutes} min
            </span>
          ) : null}
        </div>
      </div>

      {/* Controls */}
      <div className="space-y-4 border-t border-feature-accent/15 pt-4">
        <div className="flex flex-wrap items-center gap-2.5">
          <Button
            type="button"
            variant="ghost"
            onClick={handleStartOrToggle}
            disabled={!hasTargets}
            className="border border-feature-accent/30 bg-white/10 text-white hover:bg-white/20 hover:text-white"
          >
            {timer.status === 'running' ? (
              <>
                <Pause className="h-4 w-4" />
                Pausar
              </>
            ) : (
              <>
                <Play className="h-4 w-4" />
                {timer.status === 'paused' ? 'Retomar' : 'Iniciar'}
              </>
            )}
          </Button>

          {elapsedSeconds > 0 || timer.status !== 'idle' ? (
            <Button
              type="button"
              variant="ghost"
              onClick={handleReset}
              className="text-feature-muted hover:bg-white/10 hover:text-white"
              aria-label="Reiniciar cronômetro"
            >
              <RotateCcw className="h-4 w-4" />
              Reiniciar
            </Button>
          ) : null}

          <Button
            type="button"
            disabled={!hasTargets}
            onClick={handleOpenFinish}
            className="flex-1 bg-white font-semibold text-feature hover:bg-secondary sm:flex-none"
          >
            <CheckCircle2 className="h-4 w-4" />
            Finalizar e registrar
          </Button>
        </div>

        {/* Inline Completion Drawer */}
        {showFinishDrawer ? (
          <div className="rounded-xl border border-feature-accent/25 bg-black/25 p-4 text-feature-foreground">
            {timer.targetKey === 'bible' && activePlan && bibleGuidance ? (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="space-y-0.5">
                    <p className="text-sm font-semibold text-white">
                      Registrar leitura bíblica ({durationMinutes} min)
                    </p>
                    <p className="text-xs text-feature-muted">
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
                      className="bg-white text-feature hover:bg-secondary"
                    >
                      <CheckCircle2 className="h-4 w-4" />
                      {saving
                        ? 'Registrando...'
                        : bibleGuidance.todayGroups.length > 0
                          ? 'Marcar leitura de hoje concluída'
                          : 'Marcar próximo capítulo'}
                    </Button>
                  ) : (
                    <Button asChild size="sm" className="bg-white text-feature hover:bg-secondary">
                      <Link href="/bible">Abrir Bíblia</Link>
                    </Button>
                  )}
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="text-feature-muted hover:bg-white/10 hover:text-white"
                    onClick={() => setShowFinishDrawer(false)}
                  >
                    Cancelar
                  </Button>
                </div>
              </div>
            ) : selectedBook ? (
              <form onSubmit={handleFinishBookSession} className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-semibold text-white">
                    Salvar sessão em {selectedBook.title}
                  </p>
                  <span className="inline-flex items-center gap-1 font-metric text-xs text-feature-accent">
                    <Timer className="h-3.5 w-3.5" />
                    {durationMinutes} min registrados
                  </span>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1">
                    <Label htmlFor="focus-mode-field" className="text-xs text-feature-muted">
                      Informar progresso por
                    </Label>
                    <Select
                      value={finishInputMode}
                      onValueChange={(value) => setFinishInputMode(value as 'delta' | 'toPage')}
                    >
                      <SelectTrigger
                        id="focus-mode-field"
                        className="h-9 border-feature-accent/30 bg-white/10 text-xs text-white focus-visible:ring-feature-accent [&>svg]:text-feature-muted"
                      >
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
                      <Label htmlFor="focus-pages-delta" className="text-xs text-feature-muted">
                        Páginas lidas (atual: {selectedBook.details.currentPage})
                      </Label>
                      <Input
                        id="focus-pages-delta"
                        type="number"
                        min={1}
                        max={50000}
                        value={pagesDeltaInput}
                        onChange={(e) => setPagesDeltaInput(e.target.value)}
                        className="h-9 border-feature-accent/30 bg-white/10 text-white placeholder:text-feature-muted"
                      />
                    </div>
                  ) : (
                    <div className="space-y-1">
                      <Label htmlFor="focus-to-page" className="text-xs text-feature-muted">
                        Página final (de {selectedBook.details.totalPages})
                      </Label>
                      <Input
                        id="focus-to-page"
                        type="number"
                        min={0}
                        max={selectedBook.details.totalPages}
                        value={toPageInput}
                        onChange={(e) => setToPageInput(e.target.value)}
                        className="h-9 border-feature-accent/30 bg-white/10 text-white placeholder:text-feature-muted"
                      />
                    </div>
                  )}
                </div>

                <div className="space-y-1">
                  <Label htmlFor="focus-note" className="text-xs text-feature-muted">
                    Nota rápida (opcional)
                  </Label>
                  <Input
                    id="focus-note"
                    placeholder="Ex.: Capítulo 4, reflexões sobre o texto..."
                    value={noteInput}
                    onChange={(e) => setNoteInput(e.target.value)}
                    className="h-9 border-feature-accent/30 bg-white/10 text-white placeholder:text-feature-muted/70"
                  />
                </div>

                {finishError ? <Alert tone="error">{finishError}</Alert> : null}

                <div className="flex flex-wrap items-center justify-end gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="text-feature-muted hover:bg-white/10 hover:text-white"
                    onClick={() => setShowFinishDrawer(false)}
                  >
                    Cancelar
                  </Button>
                  <Button
                    type="submit"
                    size="sm"
                    disabled={saving}
                    className="bg-white font-semibold text-feature hover:bg-secondary"
                  >
                    {saving ? 'Salvando...' : 'Salvar sessão'}
                  </Button>
                </div>
              </form>
            ) : (
              <p className="text-xs text-feature-muted">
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
