'use client';

import { createBookQuoteSchema, extractApiErrorMessage, isPendingEntityId } from '@bookself/shared';
import { Plus, Quote, Trash2, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { type BookItem, type BookQuote, useBookself } from '@/lib/bookself-provider';

export interface BookQuotesPanelProps {
  book: BookItem;
  onClose: () => void;
  onFeedback?: (feedback: {
    tone: 'success' | 'warning' | 'error' | 'info';
    message: string;
  }) => void;
}

export function BookQuotesPanel({ book, onClose, onFeedback }: BookQuotesPanelProps) {
  const { listBookQuotes, createBookQuote, deleteBookQuote } = useBookself();

  const [quotes, setQuotes] = useState<BookQuote[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [showAddForm, setShowAddForm] = useState(false);
  const [quoteText, setQuoteText] = useState('');
  const [quotePage, setQuotePage] = useState('');
  const [quoteChapter, setQuoteChapter] = useState('');
  const [quoteNote, setQuoteNote] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const panelRef = useRef<HTMLElement | null>(null);
  const isOfflinePendingBook = isPendingEntityId(book.id);

  const loadInitial = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await listBookQuotes(book.id, { limit: 10 });
      setQuotes(res.items);
      setNextCursor(res.nextCursor);
    } catch (err) {
      setError(extractApiErrorMessage(err, 'Não foi possível carregar as citações deste livro.'));
    } finally {
      setLoading(false);
    }
  }, [book.id, listBookQuotes]);

  useEffect(() => {
    void loadInitial();
  }, [loadInitial]);

  useEffect(() => {
    panelRef.current?.scrollIntoView({ block: 'nearest' });
    const frame = window.requestAnimationFrame(() => {
      panelRef.current?.focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [book.id]);

  async function handleLoadMore() {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    setError(null);
    try {
      const res = await listBookQuotes(book.id, { limit: 10, cursor: nextCursor });
      setQuotes((prev) => {
        const seen = new Set(prev.map((q) => q.id));
        const merged = [...prev];
        for (const item of res.items) {
          if (!seen.has(item.id)) merged.push(item);
        }
        return merged;
      });
      setNextCursor(res.nextCursor);
    } catch (err) {
      setError(extractApiErrorMessage(err, 'Não foi possível carregar mais citações.'));
    } finally {
      setLoadingMore(false);
    }
  }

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
        setQuotes((prev) => [created, ...prev]);
        setQuoteText('');
        setQuotePage('');
        setQuoteChapter('');
        setQuoteNote('');
        setShowAddForm(false);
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
    setError(null);
    try {
      await deleteBookQuote(book.id, quote.id);
      setQuotes((prev) => prev.filter((item) => item.id !== quote.id));
      onFeedback?.({
        tone: 'success',
        message: `Citação removida de "${book.title}".`,
      });
    } catch (err) {
      setError(extractApiErrorMessage(err, 'Não foi possível remover a citação.'));
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <section
      ref={panelRef}
      tabIndex={-1}
      aria-labelledby="book-quotes-heading"
      className="scroll-mt-20 focus:outline-none"
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !saving) {
          event.stopPropagation();
          onClose();
        }
      }}
    >
      <Card className="border-border bg-card">
        <CardHeader className="flex-row flex-wrap items-start justify-between gap-4 border-b border-border/60 pb-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <Quote className="h-4 w-4 text-primary" aria-hidden="true" />
              <CardTitle id="book-quotes-heading" className="text-base font-semibold">
                Citações &amp; Notas Salvas
              </CardTitle>
              <Badge variant="secondary" className="font-metric text-[11px]">
                {book.quotesCount}
              </Badge>
            </div>
            <CardDescription>
              Destaques de <span className="font-medium text-foreground">{book.title}</span> (
              {book.details.author})
            </CardDescription>
          </div>

          <div className="flex items-center gap-2">
            {!isOfflinePendingBook ? (
              <Button
                type="button"
                size="sm"
                variant={showAddForm ? 'outline' : 'soft'}
                onClick={() => {
                  setShowAddForm((prev) => !prev);
                  setFormError(null);
                }}
              >
                <Plus className="h-3.5 w-3.5" />
                {showAddForm ? 'Cancelar' : 'Nova citação'}
              </Button>
            ) : null}
            <Button
              type="button"
              size="icon"
              variant="ghost"
              aria-label="Fechar painel de citações"
              onClick={onClose}
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
        </CardHeader>

        <CardContent className="space-y-4 pt-4">
          {isOfflinePendingBook ? (
            <Alert tone="info">
              Este livro ainda está aguardando sincronização. Assim que for enviado ao servidor,
              você poderá registrar e consultar citações vinculadas a ele.
            </Alert>
          ) : null}

          {showAddForm ? (
            <form
              onSubmit={handleCreateQuote}
              className="space-y-3 rounded-xl border border-border bg-surface-subtle/60 p-4"
            >
              <Field>
                <Label htmlFor="quote-text-input">Texto da citação</Label>
                <Textarea
                  id="quote-text-input"
                  placeholder="Digite o trecho marcante do livro..."
                  value={quoteText}
                  onChange={(e) => setQuoteText(e.target.value)}
                />
              </Field>

              <div className="grid gap-3 sm:grid-cols-2">
                <Field>
                  <Label htmlFor="quote-page-input">Página (opcional)</Label>
                  <Input
                    id="quote-page-input"
                    type="number"
                    min={1}
                    max={book.details.totalPages || 50000}
                    placeholder="Ex: 42"
                    value={quotePage}
                    onChange={(e) => setQuotePage(e.target.value)}
                  />
                </Field>
                <Field>
                  <Label htmlFor="quote-chapter-input">Capítulo ou seção (opcional)</Label>
                  <Input
                    id="quote-chapter-input"
                    placeholder="Ex: Capítulo 4 • O Vale da Humilhação"
                    value={quoteChapter}
                    onChange={(e) => setQuoteChapter(e.target.value)}
                  />
                </Field>
              </div>

              <Field>
                <Label htmlFor="quote-note-input">Anotação pessoal (opcional)</Label>
                <Input
                  id="quote-note-input"
                  placeholder="Reflexão ou contexto sobre este trecho..."
                  value={quoteNote}
                  onChange={(e) => setQuoteNote(e.target.value)}
                />
              </Field>

              {formError ? <Alert tone="error">{formError}</Alert> : null}

              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setShowAddForm(false);
                    setFormError(null);
                  }}
                >
                  Cancelar
                </Button>
                <Button type="submit" size="sm" disabled={saving}>
                  {saving ? 'Salvando...' : 'Salvar citação'}
                </Button>
              </div>
            </form>
          ) : null}

          {error ? (
            <Alert tone="error">
              <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                <span>{error}</span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="w-full shrink-0 sm:w-auto"
                  onClick={() => void loadInitial()}
                >
                  Tentar novamente
                </Button>
              </div>
            </Alert>
          ) : null}

          {loading ? (
            <div className="grid gap-3 md:grid-cols-2" aria-busy="true">
              <Skeleton className="h-24 w-full rounded-xl" />
              <Skeleton className="h-24 w-full rounded-xl" />
            </div>
          ) : quotes.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border bg-surface-subtle/50 p-6 text-center">
              <p className="text-sm font-medium text-foreground">
                Nenhuma citação salva para este livro ainda.
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                Guarde trechos inspiradores com página, capítulo e anotações pessoais.
              </p>
            </div>
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {quotes.map((quote) => (
                <article
                  key={quote.id}
                  className="flex flex-col justify-between gap-3 rounded-xl border border-border/80 bg-surface-subtle/40 p-4"
                >
                  <div className="space-y-2">
                    <blockquote className="text-sm italic leading-relaxed text-foreground">
                      “{quote.text}”
                    </blockquote>
                    {quote.note ? (
                      <p className="text-xs leading-relaxed text-muted-foreground">{quote.note}</p>
                    ) : null}
                  </div>

                  <div className="flex items-center justify-between gap-2 border-t border-border/50 pt-2.5 text-[11px] text-muted-foreground">
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      {quote.chapter ? <span className="truncate">{quote.chapter}</span> : null}
                      {quote.page ? (
                        <Badge variant="outline" className="font-metric px-1.5 py-0 text-[10px]">
                          pág. {quote.page}
                        </Badge>
                      ) : null}
                    </div>
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="h-7 w-7 shrink-0 text-muted-foreground hover:bg-destructive-subtle hover:text-destructive-foreground"
                      aria-label={`Remover citação "${quote.text.slice(0, 32)}"`}
                      disabled={deletingId === quote.id}
                      onClick={() => void handleDeleteQuote(quote)}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </article>
              ))}
            </div>
          )}

          {nextCursor ? (
            <div className="flex justify-center pt-1">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={loadingMore}
                onClick={() => void handleLoadMore()}
              >
                {loadingMore ? 'Carregando...' : 'Carregar mais citações'}
              </Button>
            </div>
          ) : null}
        </CardContent>
      </Card>
    </section>
  );
}
