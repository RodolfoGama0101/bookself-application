'use client';

import {
  createReadingSessionSchema,
  extractApiErrorMessage,
  READING_SESSION_KIND_LABELS,
  READING_SESSION_SOURCE_LABELS,
  type ReadingSessionKind,
} from '@bookself/shared';
import { CalendarRange, Clock, Plus, Timer, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { ItemSyncBadge } from '@/components/item-sync-badge';
import { Alert } from '@/components/ui/alert';
import { Badge, type BadgeProps } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { DatePicker } from '@/components/ui/date-picker';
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
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { type BookItem, type ReadingSession, useBookself } from '@/lib/bookself-provider';
import { formatCivilDateNumericPt } from '@/lib/civil-date';
import { cn } from '@/lib/utils';

const KIND_BADGE_VARIANT: Record<ReadingSessionKind, BadgeProps['variant']> = {
  reading: 'secondary',
  reread: 'secondary',
  correction: 'warning',
  edition_change: 'outline',
};

function todayCivilIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function formatTotalDuration(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest > 0 ? `${hours}h ${rest}min` : `${hours}h`;
}

export interface CachedBookSessionsState {
  loaded: boolean;
  loading: boolean;
  loadingMore: boolean;
  error: string | null;
  items: ReadingSession[];
  nextCursor: string | null;
}

export interface BookSessionsTabProps {
  book: BookItem;
  state: CachedBookSessionsState;
  formOpen: boolean;
  onFormOpenChange: (open: boolean) => void;
  initialKind?: ReadingSessionKind;
  onClearInitialKind: () => void;
  onRetry: () => void;
  onLoadMore: () => void;
  onSessionCreated: (session: ReadingSession) => void;
  onSessionDeleted: (sessionId: string) => void;
  onFeedback?: (feedback: {
    tone: 'success' | 'warning' | 'error' | 'info';
    message: string;
  }) => void;
}

export function BookSessionsTab({
  book,
  state,
  formOpen,
  onFormOpenChange,
  initialKind,
  onClearInitialKind,
  onRetry,
  onLoadMore,
  onSessionCreated,
  onSessionDeleted,
  onFeedback,
}: BookSessionsTabProps) {
  const { logReadingSession, deleteReadingSession, getItemSyncState } = useBookself();

  const [sessionKind, setSessionKind] = useState<ReadingSessionKind>(
    book.status === 'completed' ? 'reread' : 'reading',
  );
  const [inputMode, setInputMode] = useState<'delta' | 'toPage'>('delta');
  const [pagesDeltaInput, setPagesDeltaInput] = useState('15');
  const [toPageInput, setToPageInput] = useState(
    String(Math.min(book.details.totalPages, book.details.currentPage + 15)),
  );
  const [toTotalPagesInput, setToTotalPagesInput] = useState(String(book.details.totalPages));
  const [durationInput, setDurationInput] = useState('');
  const [loggedDateInput, setLoggedDateInput] = useState(() => todayCivilIso());
  const [noteInput, setNoteInput] = useState('');
  const [syncBookProgress, setSyncBookProgress] = useState(true);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [revertOnDelete, setRevertOnDelete] = useState(true);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    if (initialKind) {
      setSessionKind(initialKind);
      onClearInitialKind();
    }
  }, [initialKind, onClearInitialKind]);

  useEffect(() => {
    if (sessionKind === 'edition_change') {
      setToTotalPagesInput(String(book.details.totalPages));
      setToPageInput(String(book.details.currentPage));
      setSyncBookProgress(true);
    } else if (sessionKind === 'correction') {
      setInputMode('toPage');
      setToPageInput(String(book.details.currentPage));
    } else if (sessionKind === 'reread') {
      const startPage = book.status === 'completed' ? 0 : book.details.currentPage;
      setToPageInput(String(Math.min(book.details.totalPages, startPage + 15)));
    } else {
      setToPageInput(String(Math.min(book.details.totalPages, book.details.currentPage + 15)));
    }
  }, [book.details.currentPage, book.details.totalPages, book.status, sessionKind]);

  const previewText = useMemo(() => {
    const fromPage =
      sessionKind === 'reread' && book.status === 'completed' ? 0 : book.details.currentPage;
    if (sessionKind === 'edition_change') {
      const newTotal = Number(toTotalPagesInput) || book.details.totalPages;
      const nextPage = toPageInput.trim() ? Number(toPageInput) : fromPage;
      return `Total: ${book.details.totalPages} → ${newTotal} págs · Pág. ${fromPage} → ${nextPage}`;
    }
    const useToPage = sessionKind === 'correction' || inputMode === 'toPage';
    const nextPage = useToPage
      ? Number(toPageInput || fromPage)
      : fromPage + Number(pagesDeltaInput || 0);
    if (!Number.isFinite(nextPage)) return null;
    const delta = nextPage - fromPage;
    const sign = delta > 0 ? '+' : '';
    return `Pág. ${fromPage} → ${nextPage} (${sign}${delta} págs)`;
  }, [
    book.details.currentPage,
    book.details.totalPages,
    book.status,
    inputMode,
    pagesDeltaInput,
    sessionKind,
    toPageInput,
    toTotalPagesInput,
  ]);

  const stats = useMemo(() => {
    let sessionsCount = 0;
    let pagesRead = 0;
    let totalMinutes = 0;
    for (const item of state.items) {
      if (item.kind === 'reading' || item.kind === 'reread') {
        sessionsCount += 1;
      }
      pagesRead += item.amount;
      if (item.durationMinutes) {
        totalMinutes += item.durationMinutes;
      }
    }
    return { sessionsCount, pagesRead, totalMinutes };
  }, [state.items]);

  async function handleSaveSession(event: React.FormEvent) {
    event.preventDefault();
    setFormError(null);

    const useToPage =
      sessionKind === 'correction' || sessionKind === 'edition_change' || inputMode === 'toPage';

    const parsed = createReadingSessionSchema.safeParse({
      bookId: book.id,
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
      loggedDate: loggedDateInput || null,
      note: noteInput.trim(),
    });

    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message ?? 'Dados da sessão inválidos.');
      return;
    }

    setSaving(true);
    try {
      const outcome = await logReadingSession(parsed.data);
      if (outcome.data?.session) {
        onSessionCreated(outcome.data.session);
      }
      setDurationInput('');
      setNoteInput('');
      setPagesDeltaInput('15');
      onFormOpenChange(false);
      onFeedback?.({
        tone: outcome.status === 'queued' ? 'warning' : 'success',
        message:
          outcome.status === 'queued'
            ? `Sessão em "${book.title}" salva na fila offline.`
            : `Sessão registrada em "${book.title}".`,
      });
    } catch (err) {
      setFormError(extractApiErrorMessage(err, 'Não foi possível registrar a sessão.'));
    } finally {
      setSaving(false);
    }
  }

  async function handleConfirmDeleteSession(session: ReadingSession) {
    setDeletingId(session.id);
    setLocalError(null);
    try {
      await deleteReadingSession(session.id, revertOnDelete);
      onSessionDeleted(session.id);
      setConfirmDeleteId(null);
      onFeedback?.({
        tone: 'success',
        message: revertOnDelete
          ? `Sessão removida e progresso de "${book.title}" revertido.`
          : `Sessão removida do histórico de "${book.title}".`,
      });
    } catch (err) {
      setLocalError(extractApiErrorMessage(err, 'Não foi possível remover a sessão.'));
    } finally {
      setDeletingId(null);
    }
  }

  const displayedError = localError ?? state.error;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="space-y-0.5">
          <h3 className="text-sm font-semibold text-foreground">Sessões de leitura</h3>
          <p className="text-xs text-muted-foreground">
            Histórico e registro completo para este livro.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <Button asChild size="sm" variant="ghost" className="min-h-10 sm:min-h-9">
            <Link href={`/reading?book=${encodeURIComponent(book.id)}&focus=1`}>
              <Timer aria-hidden="true" className="h-4 w-4" />
              Cronômetro
            </Link>
          </Button>

          {!formOpen ? (
            <Button
              type="button"
              size="sm"
              onClick={() => {
                setFormError(null);
                onFormOpenChange(true);
              }}
              className="min-h-10 sm:min-h-9"
            >
              <Plus aria-hidden="true" className="h-4 w-4" />
              Nova sessão
            </Button>
          ) : null}
        </div>
      </div>

      {state.items.length > 0 ? (
        <dl className="grid grid-cols-3 gap-px overflow-hidden rounded-xl border border-border bg-border">
          <div className="bg-surface-subtle/60 px-3 py-2.5">
            <dt className="text-[11px] text-muted-foreground">Sessões</dt>
            <dd className="font-metric mt-0.5 text-sm font-semibold text-foreground">
              {stats.sessionsCount}
              {state.nextCursor ? '+' : ''}
            </dd>
          </div>
          <div className="bg-surface-subtle/60 px-3 py-2.5">
            <dt className="text-[11px] text-muted-foreground">Páginas</dt>
            <dd className="font-metric mt-0.5 text-sm font-semibold text-foreground">
              {stats.pagesRead}
            </dd>
          </div>
          <div className="bg-surface-subtle/60 px-3 py-2.5">
            <dt className="text-[11px] text-muted-foreground">Tempo</dt>
            <dd className="font-metric mt-0.5 text-sm font-semibold text-foreground">
              {stats.totalMinutes > 0 ? formatTotalDuration(stats.totalMinutes) : '—'}
            </dd>
          </div>
        </dl>
      ) : null}

      {formOpen ? (
        <form
          onSubmit={handleSaveSession}
          className="space-y-3.5 rounded-xl border border-border bg-surface-subtle/60 p-4"
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <Field>
              <Label htmlFor={`sheet-session-kind-${book.id}`}>Tipo de registro</Label>
              <Select
                value={sessionKind}
                onValueChange={(value) => setSessionKind(value as ReadingSessionKind)}
              >
                <SelectTrigger
                  id={`sheet-session-kind-${book.id}`}
                  className="h-10 bg-card text-base sm:h-9 sm:text-sm"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(Object.keys(READING_SESSION_KIND_LABELS) as ReadingSessionKind[]).map(
                    (kind) => (
                      <SelectItem key={kind} value={kind}>
                        {READING_SESSION_KIND_LABELS[kind]}
                      </SelectItem>
                    ),
                  )}
                </SelectContent>
              </Select>
            </Field>

            <Field>
              <Label htmlFor={`sheet-session-date-${book.id}`}>Data</Label>
              <DatePicker
                id={`sheet-session-date-${book.id}`}
                value={loggedDateInput}
                onChange={setLoggedDateInput}
                format="numeric"
                className="h-10 bg-card shadow-none sm:h-9"
              />
            </Field>
          </div>

          {sessionKind === 'edition_change' ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <Field>
                <Label htmlFor={`sheet-session-total-${book.id}`}>Novo total de páginas</Label>
                <Input
                  id={`sheet-session-total-${book.id}`}
                  type="number"
                  min={1}
                  max={50000}
                  value={toTotalPagesInput}
                  onChange={(e) => setToTotalPagesInput(e.target.value)}
                  className="h-10 bg-card text-base sm:h-9 sm:text-sm"
                />
              </Field>
              <Field>
                <Label htmlFor={`sheet-session-page-${book.id}`}>Página equivalente</Label>
                <Input
                  id={`sheet-session-page-${book.id}`}
                  type="number"
                  min={0}
                  max={Number(toTotalPagesInput) || 50000}
                  value={toPageInput}
                  onChange={(e) => setToPageInput(e.target.value)}
                  className="h-10 bg-card text-base sm:h-9 sm:text-sm"
                />
              </Field>
            </div>
          ) : (
            <div className="space-y-2.5">
              {sessionKind !== 'correction' ? (
                <ToggleGroup
                  type="single"
                  aria-label="Modo de informar páginas da sessão"
                  value={inputMode}
                  onValueChange={(value) => {
                    if (value === 'delta' || value === 'toPage') setInputMode(value);
                  }}
                  className="inline-flex rounded-lg border border-border bg-card p-0.5"
                >
                  <ToggleGroupItem
                    value="delta"
                    className="h-8 rounded-md px-3 text-xs data-[state=on]:bg-primary data-[state=on]:text-primary-foreground data-[state=on]:ring-0"
                  >
                    Avançar (+N)
                  </ToggleGroupItem>
                  <ToggleGroupItem
                    value="toPage"
                    className="h-8 rounded-md px-3 text-xs data-[state=on]:bg-primary data-[state=on]:text-primary-foreground data-[state=on]:ring-0"
                  >
                    Ir para página
                  </ToggleGroupItem>
                </ToggleGroup>
              ) : null}

              <div className="grid gap-3 sm:grid-cols-2">
                {sessionKind !== 'correction' && inputMode === 'delta' ? (
                  <Field>
                    <Label htmlFor={`sheet-session-delta-${book.id}`}>Páginas lidas</Label>
                    <Input
                      id={`sheet-session-delta-${book.id}`}
                      type="number"
                      min={1}
                      max={book.details.totalPages}
                      value={pagesDeltaInput}
                      onChange={(e) => setPagesDeltaInput(e.target.value)}
                      className="font-metric h-10 bg-card text-base sm:h-9 sm:text-sm"
                    />
                  </Field>
                ) : (
                  <Field>
                    <Label htmlFor={`sheet-session-target-${book.id}`}>
                      Página final (de {book.details.totalPages})
                    </Label>
                    <Input
                      id={`sheet-session-target-${book.id}`}
                      type="number"
                      min={0}
                      max={book.details.totalPages}
                      value={toPageInput}
                      onChange={(e) => setToPageInput(e.target.value)}
                      className="font-metric h-10 bg-card text-base sm:h-9 sm:text-sm"
                    />
                  </Field>
                )}

                <Field>
                  <Label htmlFor={`sheet-session-duration-${book.id}`}>Duração em min (opc.)</Label>
                  <Input
                    id={`sheet-session-duration-${book.id}`}
                    type="number"
                    min={1}
                    max={1440}
                    placeholder="Ex: 25"
                    value={durationInput}
                    onChange={(e) => setDurationInput(e.target.value)}
                    className="font-metric h-10 bg-card text-base sm:h-9 sm:text-sm"
                  />
                </Field>
              </div>
            </div>
          )}

          {previewText ? (
            <p className="font-metric text-xs text-muted-foreground">{previewText}</p>
          ) : null}

          <Field>
            <Label htmlFor={`sheet-session-note-${book.id}`}>Nota da sessão (opcional)</Label>
            <Textarea
              id={`sheet-session-note-${book.id}`}
              placeholder="Resumo rápido do que leu ou pensamentos do momento..."
              value={noteInput}
              onChange={(e) => setNoteInput(e.target.value)}
              className="min-h-20 bg-card text-base sm:text-sm"
            />
          </Field>

          {sessionKind !== 'edition_change' ? (
            <div className="flex items-center gap-2">
              <Checkbox
                id={`sheet-session-sync-${book.id}`}
                checked={syncBookProgress}
                onCheckedChange={(checked) => setSyncBookProgress(checked === true)}
              />
              <Label
                htmlFor={`sheet-session-sync-${book.id}`}
                className="cursor-pointer text-xs font-normal text-foreground"
              >
                Atualizar a página atual do livro automaticamente
              </Label>
            </div>
          ) : null}

          {formError ? <Alert tone="error">{formError}</Alert> : null}

          <div className="flex flex-wrap justify-end gap-2 pt-1">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={saving}
              onClick={() => {
                onFormOpenChange(false);
                setFormError(null);
              }}
              className="min-h-10 sm:min-h-9"
            >
              Cancelar
            </Button>
            <Button type="submit" size="sm" disabled={saving} className="min-h-10 sm:min-h-9">
              {saving ? 'Registrando...' : 'Salvar sessão'}
            </Button>
          </div>
        </form>
      ) : null}

      {displayedError ? (
        <Alert tone="error">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <span>{displayedError}</span>
            {state.error ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="w-full shrink-0 sm:w-auto"
                onClick={onRetry}
              >
                Tentar novamente
              </Button>
            ) : null}
          </div>
        </Alert>
      ) : null}

      {state.loading && !state.loaded ? (
        <div className="space-y-2.5" aria-busy="true">
          <Skeleton className="h-20 w-full rounded-xl" />
          <Skeleton className="h-20 w-full rounded-xl" />
        </div>
      ) : state.items.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-border bg-surface-subtle/40 px-5 py-8 text-center">
          <CalendarRange aria-hidden="true" className="h-5 w-5 text-muted-foreground" />
          <p className="text-sm font-medium text-foreground">Nenhuma sessão registrada ainda</p>
          <p className="max-w-xs text-xs text-muted-foreground">
            Cada avanço de página ou registro manual aparece aqui com data e ritmo.
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {state.items.map((session) => {
            const confirming = confirmDeleteId === session.id;
            const amountLabel =
              session.kind === 'edition_change'
                ? `${session.fromTotalPages ?? '?'} → ${session.toTotalPages ?? '?'} págs`
                : `${session.amount > 0 ? '+' : ''}${session.amount} ${session.unit}`;

            return (
              <article
                key={session.id}
                className="space-y-2 rounded-xl border border-border bg-card p-3.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge variant={KIND_BADGE_VARIANT[session.kind]}>
                        {READING_SESSION_KIND_LABELS[session.kind]}
                      </Badge>
                      <span className="font-metric text-xs font-semibold text-foreground">
                        {amountLabel}
                      </span>
                      <span className="font-metric text-xs text-muted-foreground">
                        {formatCivilDateNumericPt(session.loggedDate)}
                      </span>
                      <ItemSyncBadge state={getItemSyncState('reading_session', session.id)} />
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                      <span className="font-metric">
                        Pág. {session.fromPage} → {session.toPage}
                      </span>
                      {session.durationMinutes ? (
                        <span className="font-metric inline-flex items-center gap-1">
                          <Clock aria-hidden="true" className="h-3 w-3" />
                          {session.durationMinutes} min
                        </span>
                      ) : null}
                      <span>{READING_SESSION_SOURCE_LABELS[session.source]}</span>
                    </div>

                    {session.note ? (
                      <p className="whitespace-pre-wrap text-xs leading-relaxed text-foreground/85">
                        {session.note}
                      </p>
                    ) : null}
                  </div>

                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    className={cn(
                      'h-9 w-9 shrink-0 text-muted-foreground hover:bg-destructive-subtle hover:text-destructive-foreground sm:h-8 sm:w-8',
                      confirming && 'bg-destructive-subtle text-destructive-foreground',
                    )}
                    aria-label={`Remover sessão de ${formatCivilDateNumericPt(session.loggedDate)}`}
                    disabled={deletingId === session.id}
                    onClick={() => {
                      if (confirming) {
                        setConfirmDeleteId(null);
                      } else {
                        setRevertOnDelete(true);
                        setConfirmDeleteId(session.id);
                      }
                    }}
                  >
                    <Trash2 aria-hidden="true" className="h-3.5 w-3.5" />
                  </Button>
                </div>

                {confirming ? (
                  <div className="space-y-2.5 rounded-lg border border-destructive/30 bg-destructive-subtle/40 p-3">
                    <p className="text-xs font-medium text-foreground">
                      Excluir esta sessão de leitura?
                    </p>
                    <div className="flex items-center gap-2">
                      <Checkbox
                        id={`sheet-session-revert-${session.id}`}
                        checked={revertOnDelete}
                        onCheckedChange={(checked) => setRevertOnDelete(checked === true)}
                      />
                      <Label
                        htmlFor={`sheet-session-revert-${session.id}`}
                        className="cursor-pointer text-xs font-normal text-foreground"
                      >
                        Reverter o progresso do livro
                      </Label>
                    </div>
                    <div className="flex flex-wrap justify-end gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={deletingId === session.id}
                        onClick={() => setConfirmDeleteId(null)}
                      >
                        Cancelar
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="destructive"
                        disabled={deletingId === session.id}
                        onClick={() => void handleConfirmDeleteSession(session)}
                      >
                        {deletingId === session.id ? 'Excluindo...' : 'Excluir sessão'}
                      </Button>
                    </div>
                  </div>
                ) : null}
              </article>
            );
          })}
        </div>
      )}

      {state.nextCursor ? (
        <div className="flex justify-center pt-1">
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={state.loadingMore}
            onClick={onLoadMore}
          >
            {state.loadingMore ? 'Carregando...' : 'Carregar mais sessões'}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
