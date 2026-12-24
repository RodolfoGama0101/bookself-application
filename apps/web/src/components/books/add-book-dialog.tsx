'use client';

import {
  type BookFormat,
  type CreateBookInput,
  createBookSchema,
  extractApiErrorMessage,
  type GoogleBookSuggestion,
  type MediaStatus,
} from '@bookself/shared';
import { ArrowLeft, ChevronDown, PenLine, Search } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { BookCover } from '@/components/book-cover';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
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
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';

type AddBookMode = 'search' | 'confirm' | 'manual';

export interface AddBookDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSearchBooks: (
    query: string,
    options?: { limit?: number; signal?: AbortSignal },
  ) => Promise<GoogleBookSuggestion[]>;
  onCreateBook: (input: CreateBookInput) => Promise<{ status: 'synced' | 'queued' | string }>;
  onCreated: (message: string, tone: 'success' | 'warning') => void;
}

function parseTagsInput(raw: string): string[] {
  return Array.from(
    new Set(
      raw
        .split(',')
        .map((tag) => tag.trim())
        .filter(Boolean),
    ),
  );
}

function looksLikeIsbn(value: string): boolean {
  const cleaned = value.replace(/[\s-]/g, '').toUpperCase();
  return /^(\d{9}[\dX]|\d{13})$/.test(cleaned);
}

export function AddBookDialog({
  open,
  onOpenChange,
  onSearchBooks,
  onCreateBook,
  onCreated,
}: AddBookDialogProps) {
  const [mode, setMode] = useState<AddBookMode>('search');
  const [detailsOpen, setDetailsOpen] = useState(false);

  const [gbQuery, setGbQuery] = useState('');
  const [gbLoading, setGbLoading] = useState(false);
  const [gbError, setGbError] = useState<string | null>(null);
  const [gbSuggestions, setGbSuggestions] = useState<GoogleBookSuggestion[]>([]);
  const [hasSearched, setHasSearched] = useState(false);
  const [selectedBook, setSelectedBook] = useState<GoogleBookSuggestion | null>(null);
  const searchAbortRef = useRef<AbortController | null>(null);

  const [title, setTitle] = useState('');
  const [author, setAuthor] = useState('');
  const [totalPages, setTotalPages] = useState('250');
  const [currentPage, setCurrentPage] = useState('0');
  const [status, setStatus] = useState<MediaStatus>('in_progress');
  const [format, setFormat] = useState<BookFormat>('physical');
  const [isbn, setIsbn] = useState('');
  const [publisher, setPublisher] = useState('');
  const [coverUrl, setCoverUrl] = useState('');
  const [tagsInput, setTagsInput] = useState('');
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const resetAll = () => {
    searchAbortRef.current?.abort();
    setMode('search');
    setDetailsOpen(false);
    setGbQuery('');
    setGbLoading(false);
    setGbError(null);
    setGbSuggestions([]);
    setHasSearched(false);
    setSelectedBook(null);
    setTitle('');
    setAuthor('');
    setTotalPages('250');
    setCurrentPage('0');
    setStatus('in_progress');
    setFormat('physical');
    setIsbn('');
    setPublisher('');
    setCoverUrl('');
    setTagsInput('');
    setNotes('');
    setFormError(null);
  };

  useEffect(() => {
    if (!open) {
      resetAll();
    }
    return () => {
      searchAbortRef.current?.abort();
    };
  }, [open]);

  async function handleSearch() {
    setGbError(null);
    const trimmed = gbQuery.trim();
    if (trimmed.length < 2) {
      setGbError('Digite ao menos 2 caracteres para buscar.');
      return;
    }

    searchAbortRef.current?.abort();
    const controller = new AbortController();
    searchAbortRef.current = controller;

    setGbLoading(true);
    setHasSearched(true);
    try {
      const results = await onSearchBooks(trimmed, {
        limit: 8,
        signal: controller.signal,
      });
      setGbSuggestions(results);
      if (results.length === 0) {
        setGbError('Nenhum livro encontrado para essa busca.');
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setGbError(err instanceof Error ? err.message : 'Erro ao buscar no Google Livros.');
    } finally {
      if (!controller.signal.aborted) {
        setGbLoading(false);
      }
    }
  }

  function handleSelectSuggestion(item: GoogleBookSuggestion) {
    setSelectedBook(item);
    setTitle(item.title);
    setAuthor(item.author);
    setTotalPages(item.totalPages ? String(item.totalPages) : '250');
    setCurrentPage('0');
    setIsbn(item.isbn ?? '');
    setPublisher(item.publisher ?? '');
    setCoverUrl(item.coverUrl ?? '');
    setTagsInput(item.categories.length > 0 ? item.categories.join(', ') : '');
    setNotes(item.description ?? '');
    setFormError(null);
    setDetailsOpen(false);
    setMode('confirm');
  }

  function handleOpenManual() {
    const trimmed = gbQuery.trim();
    setSelectedBook(null);
    setTitle(trimmed && !looksLikeIsbn(trimmed) ? trimmed : '');
    setAuthor('');
    setTotalPages('250');
    setCurrentPage('0');
    setIsbn(trimmed && looksLikeIsbn(trimmed) ? trimmed.replace(/[\s-]/g, '') : '');
    setPublisher('');
    setCoverUrl('');
    setTagsInput('');
    setNotes('');
    setFormError(null);
    setDetailsOpen(false);
    setMode('manual');
  }

  function handleBackToSearch() {
    setFormError(null);
    setDetailsOpen(false);
    setMode('search');
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setFormError(null);

    const parsedPages = Number(totalPages);
    const resolvedCurrentPage =
      status === 'completed'
        ? parsedPages
        : status === 'planned'
          ? 0
          : Math.min(Number(currentPage) || 0, Number.isFinite(parsedPages) ? parsedPages : 0);

    const parsed = createBookSchema.safeParse({
      title,
      author,
      totalPages: parsedPages,
      currentPage: resolvedCurrentPage,
      status,
      format,
      isbn: isbn.trim() || null,
      publisher: publisher.trim() || null,
      coverUrl: coverUrl.trim() || null,
      tags: parseTagsInput(tagsInput),
      notes,
    });

    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message ?? 'Dados inválidos');
      if (mode === 'confirm') setDetailsOpen(true);
      return;
    }

    setPending(true);
    try {
      const outcome = await onCreateBook(parsed.data);
      const savedTitle = parsed.data.title;
      onOpenChange(false);
      onCreated(
        outcome.status === 'queued'
          ? `Livro "${savedTitle}" salvo na fila pendente e será sincronizado ao reconectar.`
          : `Livro "${savedTitle}" salvo na sua estante.`,
        outcome.status === 'queued' ? 'warning' : 'success',
      );
    } catch (err) {
      setFormError(extractApiErrorMessage(err, 'Não foi possível adicionar o livro.'));
    } finally {
      setPending(false);
    }
  }

  const description =
    mode === 'search'
      ? 'Busque pelo título, autor ou ISBN para preencher tudo automaticamente.'
      : mode === 'confirm'
        ? 'Confirme o status de leitura para salvar na sua estante.'
        : 'Preencha os dados básicos do livro.';

  const showOptionalFields = (
    <div className="grid gap-3 pt-3 sm:grid-cols-2">
      {mode === 'confirm' ? (
        <>
          <Field>
            <Label htmlFor="book-title">Título</Label>
            <Input
              id="book-title"
              placeholder="Ex: O Peregrino"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </Field>

          <Field>
            <Label htmlFor="book-author">Autor</Label>
            <Input
              id="book-author"
              placeholder="Ex: John Bunyan"
              value={author}
              onChange={(e) => setAuthor(e.target.value)}
            />
          </Field>

          <Field>
            <Label htmlFor="book-pages">Total de páginas</Label>
            <Input
              id="book-pages"
              type="number"
              min={1}
              value={totalPages}
              onChange={(e) => setTotalPages(e.target.value)}
            />
          </Field>
        </>
      ) : null}

      <Field>
        <Label htmlFor="book-publisher">Editora</Label>
        <Input
          id="book-publisher"
          placeholder="Ex: Thomas Nelson Brasil"
          value={publisher}
          onChange={(e) => setPublisher(e.target.value)}
        />
      </Field>

      <Field>
        <Label htmlFor="book-isbn">ISBN</Label>
        <Input
          id="book-isbn"
          placeholder="Ex: 9788578601843"
          value={isbn}
          onChange={(e) => setIsbn(e.target.value)}
        />
      </Field>

      <Field className="sm:col-span-2">
        <Label htmlFor="book-cover-url">URL da capa</Label>
        <Input
          id="book-cover-url"
          type="url"
          placeholder="https://books.google.com/..."
          value={coverUrl}
          onChange={(e) => setCoverUrl(e.target.value)}
        />
      </Field>

      <Field className="sm:col-span-2">
        <Label htmlFor="book-tags">Tags (separadas por vírgula)</Label>
        <Input
          id="book-tags"
          placeholder="Ex: teologia, clássicos, apologética"
          value={tagsInput}
          onChange={(e) => setTagsInput(e.target.value)}
        />
      </Field>

      <Field className="sm:col-span-2">
        <Label htmlFor="book-notes">Notas</Label>
        <Textarea
          id="book-notes"
          rows={2}
          placeholder="Impressões ou observações sobre o livro..."
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
        />
      </Field>
    </div>
  );

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (pending && !next) return;
        onOpenChange(next);
      }}
    >
      <DialogContent
        className="max-w-lg"
        closeDisabled={pending}
        onInteractOutside={(event) => {
          if (pending) event.preventDefault();
        }}
        onEscapeKeyDown={(event) => {
          if (pending) event.preventDefault();
        }}
      >
        <DialogHeader>
          <DialogTitle>Adicionar livro</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>

        {mode === 'search' ? (
          <div className="min-w-0 space-y-4">
            <div className="flex flex-col gap-2 sm:flex-row">
              <div className="relative min-w-0 flex-1">
                <Search
                  aria-hidden="true"
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                />
                <Input
                  id="google-books-search"
                  autoFocus
                  placeholder="Título, autor ou ISBN"
                  value={gbQuery}
                  onChange={(e) => setGbQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleSearch();
                    }
                  }}
                  className="pl-9"
                />
              </div>
              <Button type="button" disabled={gbLoading} onClick={() => void handleSearch()}>
                {gbLoading ? 'Buscando...' : 'Buscar'}
              </Button>
            </div>

            {gbError ? (
              <Alert tone="error">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span>{gbError}</span>
                  <Button type="button" size="sm" variant="outline" onClick={handleOpenManual}>
                    Adicionar manualmente
                  </Button>
                </div>
              </Alert>
            ) : null}

            {gbLoading ? (
              <div className="space-y-2" aria-busy="true">
                {[1, 2, 3].map((slot) => (
                  <div
                    key={slot}
                    aria-hidden="true"
                    className="flex items-center gap-3 rounded-xl border border-border bg-card p-2.5"
                  >
                    <Skeleton className="h-[60px] w-[40px] shrink-0 rounded-md" />
                    <div className="flex-1 space-y-2">
                      <Skeleton className="h-3.5 w-3/4 rounded" />
                      <Skeleton className="h-3 w-1/2 rounded" />
                    </div>
                  </div>
                ))}
              </div>
            ) : null}

            {!gbLoading && gbSuggestions.length > 0 ? (
              <div className="scrollbar-thin max-h-[300px] min-w-0 space-y-2 overflow-x-hidden overflow-y-auto overscroll-contain pr-1">
                {gbSuggestions.map((item) => (
                  <Button
                    variant="ghost"
                    size="bare"
                    key={item.id}
                    type="button"
                    onClick={() => handleSelectSuggestion(item)}
                    className="flex w-full min-w-0 max-w-full items-center justify-start gap-3 overflow-hidden rounded-xl border border-border bg-card p-2.5 text-left text-card-foreground transition-colors hover:border-foreground/30 hover:bg-surface-subtle"
                  >
                    <BookCover
                      title={item.title}
                      author={item.author}
                      coverUrl={item.coverUrl}
                      size="sm"
                    />
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <p className="truncate text-sm font-semibold text-foreground">{item.title}</p>
                      <p className="truncate text-xs text-muted-foreground">{item.author}</p>
                      <div className="flex flex-wrap items-center gap-1.5 pt-0.5 text-[11px] tabular-nums text-muted-foreground">
                        {item.publisher ? (
                          <span className="max-w-[160px] truncate">{item.publisher}</span>
                        ) : null}
                        {item.publishYear ? <span>· {item.publishYear}</span> : null}
                        {item.totalPages ? (
                          <Badge variant="outline" className="px-1.5 py-0 text-[10px]">
                            {item.totalPages} pág.
                          </Badge>
                        ) : null}
                      </div>
                    </div>
                  </Button>
                ))}
              </div>
            ) : null}

            {!gbLoading && !hasSearched && gbSuggestions.length === 0 ? (
              <div className="rounded-xl border border-dashed border-border bg-surface-subtle/60 px-4 py-5 text-center">
                <p className="text-sm text-muted-foreground">
                  Ex: <span className="font-medium text-foreground">O Peregrino</span>,{' '}
                  <span className="font-medium text-foreground">C. S. Lewis</span> ou{' '}
                  <span className="font-medium tabular-nums text-foreground">9788578601843</span>
                </p>
              </div>
            ) : null}

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={handleOpenManual}
                className="text-muted-foreground hover:text-foreground"
              >
                <PenLine aria-hidden="true" className="h-3.5 w-3.5" />
                Não encontrou? Adicionar manualmente
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => onOpenChange(false)}
                className="ml-auto"
              >
                Cancelar
              </Button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="min-w-0 space-y-4">
            {mode === 'confirm' && selectedBook ? (
              <div className="flex min-w-0 items-center gap-3.5 overflow-hidden rounded-xl border border-border bg-surface-subtle p-3">
                <BookCover
                  title={title || selectedBook.title}
                  author={author || selectedBook.author}
                  coverUrl={coverUrl || null}
                  size="sm"
                />
                <div className="min-w-0 flex-1 space-y-0.5">
                  <p className="line-clamp-2 text-sm font-semibold leading-snug text-foreground">
                    {title || selectedBook.title}
                  </p>
                  <p className="truncate text-xs text-muted-foreground">
                    {author || selectedBook.author}
                  </p>
                  <div className="flex flex-wrap items-center gap-1.5 pt-1 text-[11px] tabular-nums text-muted-foreground">
                    {publisher ? <span className="truncate">{publisher}</span> : null}
                    {selectedBook.publishYear ? <span>· {selectedBook.publishYear}</span> : null}
                    {totalPages ? (
                      <Badge variant="outline" className="px-1.5 py-0 text-[10px]">
                        {totalPages} pág.
                      </Badge>
                    ) : null}
                  </div>
                </div>
              </div>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                <Field>
                  <Label htmlFor="book-title">Título</Label>
                  <Input
                    id="book-title"
                    autoFocus
                    placeholder="Ex: O Peregrino"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                  />
                </Field>

                <Field>
                  <Label htmlFor="book-author">Autor</Label>
                  <Input
                    id="book-author"
                    placeholder="Ex: John Bunyan"
                    value={author}
                    onChange={(e) => setAuthor(e.target.value)}
                  />
                </Field>
              </div>
            )}

            <div
              className={cn('grid gap-3', mode === 'manual' ? 'sm:grid-cols-3' : 'sm:grid-cols-2')}
            >
              {mode === 'manual' ? (
                <Field>
                  <Label htmlFor="book-pages">Páginas</Label>
                  <Input
                    id="book-pages"
                    type="number"
                    min={1}
                    value={totalPages}
                    onChange={(e) => setTotalPages(e.target.value)}
                  />
                </Field>
              ) : null}

              <Field>
                <Label htmlFor="book-status">Status</Label>
                <Select value={status} onValueChange={(v) => setStatus(v as MediaStatus)}>
                  <SelectTrigger id="book-status">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="planned">Quero ler</SelectItem>
                    <SelectItem value="in_progress">Lendo</SelectItem>
                    <SelectItem value="completed">Concluído</SelectItem>
                    <SelectItem value="paused">Pausado</SelectItem>
                    <SelectItem value="dropped">Abandonado</SelectItem>
                  </SelectContent>
                </Select>
              </Field>

              <Field>
                <Label htmlFor="book-format">Formato</Label>
                <Select value={format} onValueChange={(v) => setFormat(v as BookFormat)}>
                  <SelectTrigger id="book-format">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="physical">Físico</SelectItem>
                    <SelectItem value="ebook">E-book</SelectItem>
                    <SelectItem value="audiobook">Audiobook</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
            </div>

            {status === 'in_progress' ? (
              <Field>
                <Label htmlFor="book-current">Página atual</Label>
                <div className="flex items-center gap-2">
                  <Input
                    id="book-current"
                    type="number"
                    min={0}
                    max={Number(totalPages) || undefined}
                    value={currentPage}
                    onChange={(e) => setCurrentPage(e.target.value)}
                    className="w-28 tabular-nums"
                  />
                  <span className="text-sm tabular-nums text-muted-foreground">
                    de {totalPages || '—'} páginas
                  </span>
                </div>
              </Field>
            ) : null}

            <Collapsible open={detailsOpen} onOpenChange={setDetailsOpen}>
              <CollapsibleTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-8 gap-1.5 px-2 text-xs text-muted-foreground hover:text-foreground"
                >
                  <ChevronDown
                    aria-hidden="true"
                    className={cn(
                      'h-3.5 w-3.5 transition-transform',
                      detailsOpen ? 'rotate-180' : '',
                    )}
                  />
                  {mode === 'confirm' ? 'Editar detalhes' : 'Mais detalhes (opcional)'}
                </Button>
              </CollapsibleTrigger>
              <CollapsibleContent>{showOptionalFields}</CollapsibleContent>
            </Collapsible>

            {formError ? <Alert tone="error">{formError}</Alert> : null}

            <DialogFooter className="flex-row flex-wrap items-center justify-between gap-2 pt-2 sm:justify-between">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={pending}
                onClick={handleBackToSearch}
                className="text-muted-foreground hover:text-foreground"
              >
                <ArrowLeft aria-hidden="true" className="h-3.5 w-3.5" />
                Voltar
              </Button>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  disabled={pending}
                  onClick={() => onOpenChange(false)}
                >
                  Cancelar
                </Button>
                <Button type="submit" disabled={pending}>
                  {pending ? 'Salvando...' : 'Adicionar livro'}
                </Button>
              </div>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
