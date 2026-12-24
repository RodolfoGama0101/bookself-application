'use client';

import { createBookQuoteSchema, extractApiErrorMessage, isPendingEntityId } from '@bookself/shared';
import { Plus, Quote, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { type BookItem, type BookQuote, useBookself } from '@/lib/bookself-provider';

export interface CachedBookQuotesState {
  loaded: boolean;
  loading: boolean;
  loadingMore: boolean;
  error: string | null;
  items: BookQuote[];
  nextCursor: string | null;
}

export interface BookQuotesTabProps {
  book: BookItem;
  state: CachedBookQuotesState;
  formOpen: boolean;
  onFormOpenChange: (open: boolean) => void;
  prefillPage: number | null;
  onClearPrefillPage: () => void;
  onRetry: () => void;
  onLoadMore: () => void;
  onQuoteCreated: (quote: BookQuote) => void;
  onQuoteDeleted: (quoteId: string) => void;
  onFeedback?: (feedback: {
    tone: 'success' | 'warning' | 'error' | 'info';
    message: string;
  }) => void;
}

export function BookQuotesTab({
  book,
  state,
  formOpen,
  onFormOpenChange,
  prefillPage,
  onClearPrefillPage,
  onRetry,
  onLoadMore,
  onQuoteCreated,
  onQuoteDeleted,
  onFeedback,
}: BookQuotesTabProps) {
  const { createBookQuote, deleteBookQuote } = useBookself();

  const [quoteText, setQuoteText] = useState('');
  const [quotePage, setQuotePage] = useState('');
  const [quoteChapter, setQuoteChapter] = useState('');
  const [quoteNote, setQuoteNote] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);

  const isOfflinePendingBook = isPendingEntityId(book.id);

  useEffect(() => {
    if (!formOpen) return;
    const defaultPage =
      prefillPage ?? (book.details.currentPage > 0 ? book.details.currentPage : null);
    if (defaultPage !== null && quotePage === '') {
      setQuotePage(String(defaultPage));
    }
    if (prefillPage !== null) {
      setQuotePage(String(prefillPage));
      onClearPrefillPage();
    }
  }, [book.details.currentPage, formOpen, onClearPrefillPage, prefillPage, quotePage]);

  async function handleCreateQuote(event: React.FormEvent) {
    event.preventDefault();
    setFormError(null);

    const parsedPage = quotePage.trim() === '' ? null : Number(quotePage);
    if (parsedPage !== null && !Number.isFinite(parsedPage)) {
      setFormError('Informe um número de página válido.');
      return;
    }

    const parsed = createBookQuoteSchema.safeParse({
      text: quoteText,
      page: parsedPage,
      chapter: quoteChapter.trim() || null,
      note: quoteNote.trim() || null,
    });

    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message ?? 'Dados inválidos');
      return;
    }

    setSaving(true);
    try {
      const created = await createBookQuote(book.id, parsed.data);
      if (created) {
        onQuoteCreated(created);
        setQuoteText('');
        setQuotePage('');
        setQuoteChapter('');
        setQuoteNote('');
        onFormOpenChange(false);
        onFeedback?.({
          tone: 'success',
          message: `Citação salva em "${book.title}".`,
        });
      }
    } catch (err) {
      setFormError(extractApiErrorMessage(err, 'Não foi possível salvar a citação.'));
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteQuote(quote: BookQuote) {
    setDeletingId(quote.id);
    setLocalError(null);
    try {
      await deleteBookQuote(book.id, quote.id);
      onQuoteDeleted(quote.id);
      onFeedback?.({
        tone: 'success',
        message: `Citação removida de "${book.title}".`,
      });
    } catch (err) {
      setLocalError(extractApiErrorMessage(err, 'Não foi possível remover a citação.'));
    } finally {
      setDeletingId(null);
    }
  }

  const displayedError = localError ?? state.error;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="space-y-0.5">
          <h3 className="text-sm font-semibold text-foreground">Citações e trechos</h3>
          <p className="text-xs text-muted-foreground">
            Guarde passagens marcantes sem sair deste livro.
          </p>
        </div>

        {!isOfflinePendingBook && !formOpen ? (
          <Button
            type="button"
            size="sm"
            onClick={() => {
              setFormError(null);
              const defaultPage =
                book.details.currentPage > 0 ? String(book.details.currentPage) : '';
              setQuotePage((current) => current || defaultPage);
              onFormOpenChange(true);
            }}
            className="min-h-10 sm:min-h-9"
          >
            <Plus aria-hidden="true" className="h-4 w-4" />
            Nova citação
          </Button>
        ) : null}
      </div>

      {isOfflinePendingBook ? (
        <Alert tone="info">
          Este livro ainda está aguardando sincronização. Assim que for enviado ao servidor, você
          poderá registrar e consultar citações vinculadas a ele.
        </Alert>
      ) : null}

      {formOpen && !isOfflinePendingBook ? (
        <form
          onSubmit={handleCreateQuote}
          className="space-y-3 rounded-xl border border-border bg-surface-subtle/60 p-4"
        >
          <Field>
            <Label htmlFor={`sheet-quote-text-${book.id}`}>Texto da citação</Label>
            <Textarea
              id={`sheet-quote-text-${book.id}`}
              placeholder="Digite o trecho marcante do livro..."
              value={quoteText}
              onChange={(e) => setQuoteText(e.target.value)}
              className="min-h-24 bg-card text-base sm:text-sm"
            />
          </Field>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field>
              <Label htmlFor={`sheet-quote-page-${book.id}`}>Página (opcional)</Label>
              <Input
                id={`sheet-quote-page-${book.id}`}
                type="number"
                min={1}
                max={book.details.totalPages || 50000}
                placeholder={
                  book.details.currentPage > 0 ? `Ex: ${book.details.currentPage}` : 'Ex: 42'
                }
                value={quotePage}
                onChange={(e) => setQuotePage(e.target.value)}
                className="h-10 bg-card text-base sm:h-9 sm:text-sm"
              />
            </Field>
            <Field>
              <Label htmlFor={`sheet-quote-chapter-${book.id}`}>Capítulo ou seção (opcional)</Label>
              <Input
                id={`sheet-quote-chapter-${book.id}`}
                placeholder="Ex: Cap. 4"
                value={quoteChapter}
                onChange={(e) => setQuoteChapter(e.target.value)}
                className="h-10 bg-card text-base sm:h-9 sm:text-sm"
              />
            </Field>
          </div>

          <Field>
            <Label htmlFor={`sheet-quote-note-${book.id}`}>Anotação pessoal (opcional)</Label>
            <Input
              id={`sheet-quote-note-${book.id}`}
              placeholder="Reflexão ou contexto sobre este trecho..."
              value={quoteNote}
              onChange={(e) => setQuoteNote(e.target.value)}
              className="h-10 bg-card text-base sm:text-sm"
            />
          </Field>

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
              {saving ? 'Salvando...' : 'Salvar citação'}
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
        <div className="space-y-3" aria-busy="true">
          <Skeleton className="h-24 w-full rounded-xl" />
          <Skeleton className="h-24 w-full rounded-xl" />
        </div>
      ) : state.items.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-border bg-surface-subtle/40 px-5 py-8 text-center">
          <Quote aria-hidden="true" className="h-5 w-5 text-muted-foreground" />
          <p className="text-sm font-medium text-foreground">Nenhuma citação salva ainda</p>
          <p className="max-w-xs text-xs text-muted-foreground">
            Salve trechos com a página e uma anotação pessoal para consultar quando quiser.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {state.items.map((quote) => (
            <article
              key={quote.id}
              className="space-y-2.5 rounded-xl border border-border bg-card p-4"
            >
              <blockquote className="text-sm leading-relaxed text-foreground">
                “{quote.text}”
              </blockquote>

              {quote.note ? (
                <p className="text-xs leading-relaxed text-muted-foreground">{quote.note}</p>
              ) : null}

              <div className="flex items-center justify-between gap-2 border-t border-border/60 pt-2.5">
                <div className="flex min-w-0 flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                  {quote.page ? (
                    <Badge variant="outline" className="font-metric px-2 py-0 text-[11px]">
                      pág. {quote.page}
                    </Badge>
                  ) : null}
                  {quote.chapter ? <span className="truncate">{quote.chapter}</span> : null}
                </div>

                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="h-9 w-9 shrink-0 text-muted-foreground hover:bg-destructive-subtle hover:text-destructive-foreground sm:h-8 sm:w-8"
                  aria-label={`Remover citação "${quote.text.slice(0, 32)}"`}
                  disabled={deletingId === quote.id}
                  onClick={() => void handleDeleteQuote(quote)}
                >
                  <Trash2 aria-hidden="true" className="h-3.5 w-3.5" />
                </Button>
              </div>
            </article>
          ))}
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
            {state.loadingMore ? 'Carregando...' : 'Carregar mais citações'}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
