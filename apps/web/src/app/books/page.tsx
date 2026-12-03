'use client';

import {
  type BookFormat,
  calculateBookProgress,
  createBookSchema,
  getStatusTone,
  type MediaStatus,
  type StatusTone,
} from '@bookself/shared';
import { BookOpen, CheckCircle2, Library, Plus, Search, Star, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Badge, type BadgeProps } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PageHeader } from '@/components/ui/page-header';
import { Progress } from '@/components/ui/progress';
import { Select } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { useBookself } from '@/lib/bookself-provider';
import { type OpenLibrarySuggestion, searchOpenLibraryBooks } from '@/lib/open-library';
import { cn } from '@/lib/utils';

const STATUS_LABELS: Record<MediaStatus, string> = {
  planned: 'Planejado',
  in_progress: 'Lendo',
  completed: 'Concluído',
  paused: 'Pausado',
  dropped: 'Abandonado',
};

const FORMAT_LABELS: Record<BookFormat, string> = {
  physical: 'Físico',
  ebook: 'E-book',
  audiobook: 'Audiobook',
};

const BADGE_VARIANT_BY_TONE: Record<StatusTone, BadgeProps['variant']> = {
  primary: 'secondary',
  muted: 'muted',
  success: 'success',
  warning: 'warning',
  destructive: 'destructive',
};

export default function BooksPage() {
  const { books, addBook, updateBook, deleteBook } = useBookself();

  const [statusFilter, setStatusFilter] = useState<'all' | MediaStatus>('all');
  const [search, setSearch] = useState('');
  const [showForm, setShowForm] = useState(false);

  const [title, setTitle] = useState('');
  const [author, setAuthor] = useState('');
  const [totalPages, setTotalPages] = useState('250');
  const [currentPage, setCurrentPage] = useState('0');
  const [status, setStatus] = useState<MediaStatus>('in_progress');
  const [format, setFormat] = useState<BookFormat>('physical');
  const [isbn, setIsbn] = useState('');
  const [publisher, setPublisher] = useState('');
  const [coverUrl, setCoverUrl] = useState('');
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const [olQuery, setOlQuery] = useState('');
  const [olLoading, setOlLoading] = useState(false);
  const [olError, setOlError] = useState<string | null>(null);
  const [olSuggestions, setOlSuggestions] = useState<OpenLibrarySuggestion[]>([]);

  const statusCounts = useMemo(() => {
    const counts: Record<'all' | MediaStatus, number> = {
      all: books.length,
      in_progress: 0,
      planned: 0,
      completed: 0,
      paused: 0,
      dropped: 0,
    };
    for (const book of books) {
      counts[book.status] += 1;
    }
    return counts;
  }, [books]);

  const filteredBooks = useMemo(() => {
    const q = search.trim().toLowerCase();
    return books.filter((book) => {
      if (statusFilter !== 'all' && book.status !== statusFilter) return false;
      if (
        q &&
        !book.title.toLowerCase().includes(q) &&
        !book.details.author.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [books, search, statusFilter]);

  async function handleSearchOpenLibrary() {
    setOlError(null);
    if (olQuery.trim().length < 2) {
      setOlError('Digite ao menos 2 caracteres para buscar no Open Library.');
      return;
    }
    setOlLoading(true);
    try {
      const results = await searchOpenLibraryBooks(olQuery);
      setOlSuggestions(results);
      if (results.length === 0) {
        setOlError('Nenhum resultado encontrado no Open Library.');
      }
    } catch (err) {
      setOlError(err instanceof Error ? err.message : 'Erro ao buscar no Open Library');
    } finally {
      setOlLoading(false);
    }
  }

  function applySuggestion(item: OpenLibrarySuggestion) {
    setTitle(item.title);
    setAuthor(item.author);
    if (item.totalPages) setTotalPages(String(item.totalPages));
    setIsbn(item.isbn ?? '');
    setPublisher(item.publisher ?? '');
    setCoverUrl(item.coverUrl ?? '');
    setOlSuggestions([]);
  }

  async function handleCreateBook(event: React.FormEvent) {
    event.preventDefault();
    setFormError(null);

    const parsed = createBookSchema.safeParse({
      title,
      author,
      totalPages: Number(totalPages),
      currentPage: Number(currentPage),
      status,
      format,
      isbn: isbn.trim() || null,
      publisher: publisher.trim() || null,
      coverUrl: coverUrl.trim() || null,
      notes,
    });

    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message ?? 'Dados inválidos');
      return;
    }

    await addBook(parsed.data);
    setTitle('');
    setAuthor('');
    setTotalPages('250');
    setCurrentPage('0');
    setIsbn('');
    setPublisher('');
    setCoverUrl('');
    setNotes('');
    setOlQuery('');
    setOlSuggestions([]);
    setShowForm(false);
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Estante de livros"
        description="Gerencie progresso por página, formato, notas e avaliações da sua biblioteca pessoal."
        badge={
          <Badge variant="secondary" className="tabular-nums">
            {books.length} {books.length === 1 ? 'livro' : 'livros'}
          </Badge>
        }
        actions={
          <Button
            size="sm"
            variant={showForm ? 'outline' : 'default'}
            onClick={() => setShowForm((prev) => !prev)}
          >
            <Plus className="h-4 w-4" />
            {showForm ? 'Fechar formulário' : 'Novo livro'}
          </Button>
        }
      />

      {showForm ? (
        <Card>
          <CardHeader>
            <CardTitle>Adicionar livro</CardTitle>
            <CardDescription>
              Busque metadados no Open Library ou preencha os campos manualmente.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            <div className="space-y-2.5 rounded-xl border border-primary/20 bg-secondary/40 p-4">
              <Label htmlFor="ol-search">Preenchimento automático (Open Library)</Label>
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    id="ol-search"
                    placeholder="Buscar por título ou ISBN (ex: Mere Christianity)"
                    value={olQuery}
                    onChange={(e) => setOlQuery(e.target.value)}
                    className="pl-9"
                  />
                </div>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={olLoading}
                  onClick={() => void handleSearchOpenLibrary()}
                >
                  {olLoading ? 'Buscando...' : 'Buscar'}
                </Button>
              </div>
              {olError ? <Alert tone="error">{olError}</Alert> : null}
              {olSuggestions.length > 0 ? (
                <div className="space-y-1.5 pt-1">
                  {olSuggestions.map((item) => (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => applySuggestion(item)}
                      className="flex w-full items-center justify-between gap-3 rounded-lg border border-border bg-card px-3 py-2 text-left text-xs transition-colors hover:border-primary/40 hover:bg-secondary/50"
                    >
                      <span className="truncate font-medium text-foreground">
                        {item.title}{' '}
                        <span className="font-normal text-muted-foreground">({item.author})</span>
                      </span>
                      <span className="shrink-0 tabular-nums text-primary">
                        {item.totalPages ? `${item.totalPages} pág.` : 'Selecionar'}
                      </span>
                    </button>
                  ))}
                </div>
              ) : null}
            </div>

            <form onSubmit={handleCreateBook} className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="book-title">Título</Label>
                <Input
                  id="book-title"
                  placeholder="Ex: O Peregrino"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="book-author">Autor</Label>
                <Input
                  id="book-author"
                  placeholder="Ex: John Bunyan"
                  value={author}
                  onChange={(e) => setAuthor(e.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="book-pages">Total de páginas</Label>
                <Input
                  id="book-pages"
                  type="number"
                  min={1}
                  value={totalPages}
                  onChange={(e) => setTotalPages(e.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="book-current">Página atual</Label>
                <Input
                  id="book-current"
                  type="number"
                  min={0}
                  value={currentPage}
                  onChange={(e) => setCurrentPage(e.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="book-status">Status</Label>
                <Select
                  id="book-status"
                  value={status}
                  onChange={(e) => setStatus(e.target.value as MediaStatus)}
                >
                  <option value="planned">Planejado</option>
                  <option value="in_progress">Lendo</option>
                  <option value="completed">Concluído</option>
                  <option value="paused">Pausado</option>
                  <option value="dropped">Abandonado</option>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="book-format">Formato</Label>
                <Select
                  id="book-format"
                  value={format}
                  onChange={(e) => setFormat(e.target.value as BookFormat)}
                >
                  <option value="physical">Físico</option>
                  <option value="ebook">E-book</option>
                  <option value="audiobook">Audiobook</option>
                </Select>
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="book-notes">Notas</Label>
                <Textarea
                  id="book-notes"
                  placeholder="Impressões, citações ou observações..."
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                />
              </div>

              {formError ? (
                <Alert tone="error" className="sm:col-span-2">
                  {formError}
                </Alert>
              ) : null}

              <div className="flex justify-end gap-2 sm:col-span-2">
                <Button type="button" variant="outline" onClick={() => setShowForm(false)}>
                  Cancelar
                </Button>
                <Button type="submit">Adicionar livro</Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}

      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="relative w-full sm:max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Buscar por título ou autor"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9"
          />
        </div>

        <div className="flex flex-wrap gap-1.5">
          {(['all', 'in_progress', 'planned', 'completed', 'paused', 'dropped'] as const).map(
            (st) => {
              const active = statusFilter === st;
              return (
                <Button
                  key={st}
                  size="sm"
                  variant={active ? 'default' : 'outline'}
                  onClick={() => setStatusFilter(st)}
                  className="tabular-nums"
                >
                  <span>{st === 'all' ? 'Todos' : STATUS_LABELS[st]}</span>
                  <span
                    className={cn(
                      'text-[11px]',
                      active ? 'text-primary-foreground/85' : 'text-muted-foreground',
                    )}
                  >
                    {statusCounts[st]}
                  </span>
                </Button>
              );
            },
          )}
        </div>
      </div>

      <section className="grid gap-4 md:grid-cols-2">
        {filteredBooks.length === 0 ? (
          books.length === 0 ? (
            <EmptyState
              icon={Library}
              title="Sua estante está vazia"
              description="Adicione o livro que você está lendo ou busque metadados pelo Open Library."
              className="md:col-span-2"
              action={
                !showForm ? (
                  <Button size="sm" onClick={() => setShowForm(true)}>
                    <Plus className="h-4 w-4" />
                    Adicionar primeiro livro
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <EmptyState
              icon={Library}
              title="Nenhum livro combina com os filtros"
              description="Tente outro termo de busca ou visualize todos os status da estante."
              className="md:col-span-2"
              action={
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setSearch('');
                    setStatusFilter('all');
                  }}
                >
                  Limpar filtros
                </Button>
              }
            />
          )
        ) : (
          filteredBooks.map((book) => {
            const progress = calculateBookProgress(
              book.details.currentPage,
              book.details.totalPages,
            );
            const tone = getStatusTone(book.status);

            return (
              <Card key={book.id} interactive className="flex flex-col justify-between">
                <CardHeader className="pb-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-start gap-3.5">
                      <div
                        className={cn(
                          'flex h-[88px] w-[60px] shrink-0 items-center justify-center overflow-hidden rounded-lg border border-border bg-secondary text-primary',
                          !book.coverUrl && 'border-l-[3px] border-l-primary/50',
                        )}
                      >
                        {book.coverUrl ? (
                          <img
                            src={book.coverUrl}
                            alt={`Capa de ${book.title}`}
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <BookOpen className="h-5 w-5" />
                        )}
                      </div>

                      <div className="min-w-0 space-y-1.5">
                        <CardTitle className="line-clamp-2">{book.title}</CardTitle>
                        <CardDescription className="truncate">
                          {book.details.author}
                        </CardDescription>
                        <Badge variant="outline" className="text-[11px]">
                          {FORMAT_LABELS[book.details.format]}
                        </Badge>
                      </div>
                    </div>

                    <Badge variant={BADGE_VARIANT_BY_TONE[tone]} className="shrink-0">
                      {STATUS_LABELS[book.status]}
                    </Badge>
                  </div>
                </CardHeader>

                <CardContent className="space-y-4">
                  <div className="space-y-1.5">
                    <div className="flex justify-between text-xs tabular-nums text-muted-foreground">
                      <span>
                        Página {progress.currentPage} de {progress.totalPages}
                      </span>
                      <span className="font-semibold text-foreground">{progress.percentage}%</span>
                    </div>
                    <Progress
                      value={progress.percentage}
                      size="sm"
                      tone={book.status === 'completed' ? 'success' : 'primary'}
                    />
                  </div>

                  {book.notes ? (
                    <p className="line-clamp-2 text-xs leading-relaxed text-muted-foreground">
                      {book.notes}
                    </p>
                  ) : null}

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-3">
                    <div className="flex items-center gap-0.5">
                      {[1, 2, 3, 4, 5].map((star) => {
                        const active = (book.rating ?? 0) >= star;
                        return (
                          <button
                            key={star}
                            type="button"
                            aria-label={`Avaliar com ${star} estrelas`}
                            onClick={() => void updateBook(book.id, { rating: star })}
                            className="rounded p-1 transition-transform hover:scale-110"
                          >
                            <Star
                              className={cn(
                                'h-4 w-4',
                                active
                                  ? 'fill-warning text-warning'
                                  : 'text-muted-foreground/50 hover:text-muted-foreground',
                              )}
                            />
                          </button>
                        );
                      })}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {book.status !== 'completed' ? (
                        <>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              const nextPage = Math.min(
                                book.details.totalPages,
                                book.details.currentPage + 10,
                              );
                              void updateBook(book.id, {
                                currentPage: nextPage,
                                status:
                                  nextPage >= book.details.totalPages ? 'completed' : 'in_progress',
                              });
                            }}
                          >
                            +10 páginas
                          </Button>
                          <Button
                            size="sm"
                            variant="soft"
                            onClick={() =>
                              void updateBook(book.id, {
                                currentPage: book.details.totalPages,
                                status: 'completed',
                              })
                            }
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Concluir
                          </Button>
                        </>
                      ) : null}

                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-9 w-9 text-muted-foreground hover:bg-destructive-subtle hover:text-destructive-foreground"
                        aria-label={`Excluir ${book.title}`}
                        onClick={() => void deleteBook(book.id)}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                </CardContent>
              </Card>
            );
          })
        )}
      </section>
    </div>
  );
}
