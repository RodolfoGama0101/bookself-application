'use client';

import {
  type BookFormat,
  calculateBookProgress,
  createBookSchema,
  type MediaStatus,
} from '@bookself/shared';
import { CheckCircle2, Plus, Search, Star, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Progress } from '@/components/ui/progress';
import { Select } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { useBookself } from '@/lib/bookself-provider';
import { type OpenLibrarySuggestion, searchOpenLibraryBooks } from '@/lib/open-library';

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
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Estante de Livros</h1>
          <p className="text-sm text-muted-foreground">
            {books.length} livros cadastrados · progresso por página, status e avaliações.
          </p>
        </div>

        <Button onClick={() => setShowForm((prev) => !prev)}>
          <Plus className="h-4 w-4" />
          {showForm ? 'Fechar formulário' : 'Novo Livro'}
        </Button>
      </div>

      {showForm ? (
        <Card>
          <CardHeader>
            <CardTitle>Adicionar Livro</CardTitle>
            <CardDescription>Validado com Zod compartilhado (@bookself/shared).</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2 rounded-lg border bg-muted/30 p-3">
              <Label htmlFor="ol-search" className="text-xs">
                Preenchimento automático (Open Library API gratuita)
              </Label>
              <div className="flex gap-2">
                <Input
                  id="ol-search"
                  placeholder="Buscar por título ou ISBN (ex: Mere Christianity)"
                  value={olQuery}
                  onChange={(e) => setOlQuery(e.target.value)}
                />
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={olLoading}
                  onClick={() => void handleSearchOpenLibrary()}
                >
                  <Search className="h-3.5 w-3.5" />
                  {olLoading ? 'Buscando...' : 'Buscar'}
                </Button>
              </div>
              {olError ? <p className="text-xs text-red-600">{olError}</p> : null}
              {olSuggestions.length > 0 ? (
                <div className="space-y-1.5 pt-1">
                  {olSuggestions.map((item) => (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => applySuggestion(item)}
                      className="flex w-full items-center justify-between rounded-md border bg-background px-3 py-2 text-left text-xs hover:bg-secondary"
                    >
                      <span className="font-medium">
                        {item.title} — <span className="text-muted-foreground">{item.author}</span>
                      </span>
                      <span className="text-muted-foreground">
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

              {formError ? <p className="text-sm text-red-600 sm:col-span-2">{formError}</p> : null}

              <div className="flex justify-end gap-2 sm:col-span-2">
                <Button type="button" variant="outline" onClick={() => setShowForm(false)}>
                  Cancelar
                </Button>
                <Button type="submit">Salvar Livro</Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <Input
          placeholder="Buscar por título ou autor..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="max-w-xs"
        />

        {(['all', 'in_progress', 'planned', 'completed', 'paused', 'dropped'] as const).map(
          (st) => (
            <Button
              key={st}
              size="sm"
              variant={statusFilter === st ? 'default' : 'outline'}
              onClick={() => setStatusFilter(st)}
            >
              {st === 'all' ? 'Todos' : STATUS_LABELS[st]}
            </Button>
          ),
        )}
      </div>

      <section className="grid gap-4 md:grid-cols-2">
        {filteredBooks.length === 0 ? (
          <Card className="md:col-span-2">
            <CardContent className="py-10 text-center text-sm text-muted-foreground">
              Nenhum livro encontrado com os filtros atuais.
            </CardContent>
          </Card>
        ) : (
          filteredBooks.map((book) => {
            const progress = calculateBookProgress(
              book.details.currentPage,
              book.details.totalPages,
            );

            return (
              <Card key={book.id}>
                <CardHeader className="pb-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="space-y-1">
                      <CardTitle>{book.title}</CardTitle>
                      <CardDescription>
                        {book.details.author} · {FORMAT_LABELS[book.details.format]}
                      </CardDescription>
                    </div>
                    <Badge variant={book.status === 'completed' ? 'accent' : 'secondary'}>
                      {STATUS_LABELS[book.status]}
                    </Badge>
                  </div>
                </CardHeader>

                <CardContent className="space-y-4">
                  <div className="space-y-1.5">
                    <div className="flex justify-between text-xs text-muted-foreground">
                      <span>
                        Página {progress.currentPage} de {progress.totalPages}
                      </span>
                      <span>{progress.percentage}%</span>
                    </div>
                    <Progress value={progress.percentage} />
                  </div>

                  {book.notes ? (
                    <p className="line-clamp-2 text-xs text-muted-foreground">{book.notes}</p>
                  ) : null}

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <div className="flex items-center gap-1">
                      {[1, 2, 3, 4, 5].map((star) => {
                        const active = (book.rating ?? 0) >= star;
                        return (
                          <button
                            key={star}
                            type="button"
                            aria-label={`Avaliar com ${star} estrelas`}
                            onClick={() => void updateBook(book.id, { rating: star })}
                            className="p-0.5"
                          >
                            <Star
                              className={`h-4 w-4 ${
                                active ? 'fill-amber-500 text-amber-500' : 'text-muted-foreground'
                              }`}
                            />
                          </button>
                        );
                      })}
                    </div>

                    <div className="flex flex-wrap gap-1.5">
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
                            +10 pág.
                          </Button>
                          <Button
                            size="sm"
                            variant="secondary"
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
                        size="sm"
                        variant="ghost"
                        aria-label={`Excluir ${book.title}`}
                        onClick={() => void deleteBook(book.id)}
                      >
                        <Trash2 className="h-4 w-4 text-muted-foreground" />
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
