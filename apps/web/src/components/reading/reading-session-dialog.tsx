'use client';

import {
  type CreateReadingSessionInput,
  createReadingSessionSchema,
  extractApiErrorMessage,
  type MutationOutcome,
  READING_SESSION_KIND_LABELS,
  type ReadingSessionKind,
} from '@bookself/shared';
import { BookOpen } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { DatePicker } from '@/components/ui/date-picker';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { EmptyState } from '@/components/ui/empty-state';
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
import { Textarea } from '@/components/ui/textarea';
import type { BookItem, CreateReadingSessionResult } from '@/lib/bookself-provider';

interface ReadingSessionDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  books: BookItem[];
  initialBookId: string;
  todayStr: string;
  onLogSession: (
    input: CreateReadingSessionInput,
  ) => Promise<MutationOutcome<CreateReadingSessionResult>>;
  onFeedback: (feedback: {
    tone: 'success' | 'warning' | 'error' | 'info';
    message: string;
  }) => void;
}

export function ReadingSessionDialog({
  open,
  onOpenChange,
  books,
  initialBookId,
  todayStr,
  onLogSession,
  onFeedback,
}: ReadingSessionDialogProps) {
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

  useEffect(() => {
    if (!selectedBookId && books.length > 0) {
      const preferred = books.find((b) => b.status === 'in_progress') ?? books[0];
      if (preferred) {
        setSelectedBookId(preferred.id);
      }
    }
  }, [books, selectedBookId]);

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
      const outcome = await onLogSession(parsed.data);
      setNoteInput('');
      setDurationInput('');
      onOpenChange(false);
      onFeedback({
        tone: outcome.status === 'queued' ? 'warning' : 'success',
        message:
          outcome.status === 'queued'
            ? 'Registro salvo na fila pendente para envio ao reconectar.'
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

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!sessionPending) {
          onOpenChange(nextOpen);
          if (!nextOpen) setSessionFormError(null);
        }
      }}
    >
      <DialogContent className="max-h-[calc(100dvh-2rem)] sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Registrar sessão de leitura</DialogTitle>
          <DialogDescription>
            Sessões manuais e avanços sincronizam a página atual do livro na mesma transação.
          </DialogDescription>
        </DialogHeader>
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
              <Select value={selectedBookId} onValueChange={setSelectedBookId}>
                <SelectTrigger id="session-book">
                  <SelectValue placeholder="Selecione um livro" />
                </SelectTrigger>
                <SelectContent>
                  {books.map((book) => (
                    <SelectItem key={book.id} value={book.id}>
                      {book.title} ({book.details.currentPage}/{book.details.totalPages} pág.)
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>

            <Field>
              <Label htmlFor="session-kind">Tipo de registro</Label>
              <Select
                value={sessionKind}
                onValueChange={(value) => setSessionKind(value as ReadingSessionKind)}
              >
                <SelectTrigger id="session-kind">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(['reading', 'reread', 'correction', 'edition_change'] as const).map((k) => (
                    <SelectItem key={k} value={k}>
                      {READING_SESSION_KIND_LABELS[k]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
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
                  Página corrigida (atual: {selectedBook ? selectedBook.details.currentPage : 0})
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
                  <Select
                    value={inputMode}
                    onValueChange={(value) => setInputMode(value as 'delta' | 'toPage')}
                  >
                    <SelectTrigger id="session-input-mode">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="delta">Quantidade de páginas lidas</SelectItem>
                      <SelectItem value="toPage">Página em que parei</SelectItem>
                    </SelectContent>
                  </Select>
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
              <DatePicker id="session-date" value={loggedDateInput} onChange={setLoggedDateInput} />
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

            <div className="flex items-center gap-2 text-xs font-medium text-foreground sm:col-span-2">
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

            {sessionFormError ? (
              <Alert tone="error" className="sm:col-span-2">
                {sessionFormError}
              </Alert>
            ) : null}

            <DialogFooter className="gap-2 sm:col-span-2 sm:gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => onOpenChange(false)}
                disabled={sessionPending}
              >
                Cancelar
              </Button>
              <Button type="submit" disabled={sessionPending}>
                {sessionPending ? 'Salvando...' : 'Salvar registro'}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
