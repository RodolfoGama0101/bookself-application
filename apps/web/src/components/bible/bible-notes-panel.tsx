'use client';

import {
  type BibleBook,
  type CreateBibleNoteInput,
  createBibleNoteSchema,
  extractApiErrorMessage,
} from '@bookself/shared';
import { Loader2, NotebookPen, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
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
import type { BibleNote } from '@/lib/bookself-provider';

export function formatBibleNoteReference(
  bookName: string,
  chapter: number,
  verse: string | null,
): string {
  return verse ? `${bookName} ${chapter}:${verse}` : `${bookName} ${chapter}`;
}

function formatNoteDatePt(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '';
  return dt.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' });
}

interface BibleNotesPanelProps {
  book: BibleBook;
  notes: BibleNote[];
  notesNextCursor: string | null;
  notesLoading: boolean;
  notesLoadingMore: boolean;
  notesError: string | null;
  chapterFilter: number;
  defaultChapter: number;
  showListDialog: boolean;
  onShowListDialogChange: (open: boolean) => void;
  showCreateDialog: boolean;
  onShowCreateDialogChange: (open: boolean) => void;
  onChangeChapterFilter: (chapter: number) => void;
  onRetryNotes: () => void;
  onLoadMore: () => void;
  onCreateNote: (input: CreateBibleNoteInput) => Promise<BibleNote | null>;
  onNoteCreated: (created: BibleNote) => void;
  onRequestDeleteNote: (note: BibleNote, referenceLabel: string, trigger: HTMLElement) => void;
}

export function BibleNotesPanel({
  book,
  notes,
  notesNextCursor,
  notesLoading,
  notesLoadingMore,
  notesError,
  chapterFilter,
  defaultChapter,
  showListDialog,
  onShowListDialogChange,
  showCreateDialog,
  onShowCreateDialogChange,
  onChangeChapterFilter,
  onRetryNotes,
  onLoadMore,
  onCreateNote,
  onNoteCreated,
  onRequestDeleteNote,
}: BibleNotesPanelProps) {
  const [noteChapterInput, setNoteChapterInput] = useState<number>(defaultChapter);
  const [noteVerseInput, setNoteVerseInput] = useState('');
  const [noteVerseTextInput, setNoteVerseTextInput] = useState('');
  const [noteTextInput, setNoteTextInput] = useState('');
  const [noteFormError, setNoteFormError] = useState<string | null>(null);
  const [noteSaving, setNoteSaving] = useState(false);

  function openCreateDialog() {
    setNoteFormError(null);
    setNoteChapterInput(chapterFilter > 0 ? chapterFilter : defaultChapter);
    onShowCreateDialogChange(true);
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setNoteFormError(null);

    const parsed = createBibleNoteSchema.safeParse({
      bookCode: book.code,
      chapter: Number(noteChapterInput),
      verse: noteVerseInput.trim() ? noteVerseInput.trim() : null,
      verseText: noteVerseTextInput.trim() ? noteVerseTextInput.trim() : null,
      note: noteTextInput,
    });
    if (!parsed.success) {
      setNoteFormError(parsed.error.issues[0]?.message ?? 'Dados inválidos para a anotação.');
      return;
    }

    setNoteSaving(true);
    try {
      const created = await onCreateNote(parsed.data);
      if (created) {
        setNoteVerseInput('');
        setNoteVerseTextInput('');
        setNoteTextInput('');
        onShowCreateDialogChange(false);
        onNoteCreated(created);
      }
    } catch (err) {
      setNoteFormError(extractApiErrorMessage(err, 'Não foi possível salvar a anotação.'));
    } finally {
      setNoteSaving(false);
    }
  }

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-4">
        <div className="flex items-center gap-2">
          <NotebookPen aria-hidden="true" className="h-4 w-4 text-muted-foreground" />
          <h3 className="text-sm font-semibold text-foreground">Anotações de {book.namePt}</h3>
          <span className="font-metric rounded-full bg-surface-subtle px-2 py-0.5 text-xs text-muted-foreground tabular-nums">
            {notes.length}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" size="sm" variant="outline" onClick={openCreateDialog}>
            <Plus aria-hidden="true" className="h-3.5 w-3.5" />
            Nova anotação
          </Button>

          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => onShowListDialogChange(true)}
          >
            Ver anotações
          </Button>
        </div>
      </div>

      <Dialog open={showListDialog} onOpenChange={onShowListDialogChange}>
        <DialogContent className="flex max-h-[calc(100dvh-2rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl">
          <DialogHeader className="shrink-0 border-b border-border/70 px-5 pb-4 pt-5 pr-12 sm:px-6 sm:pt-6">
            <div className="flex flex-wrap items-center gap-2">
              <span
                aria-hidden="true"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-secondary text-foreground"
              >
                <NotebookPen className="h-4 w-4" />
              </span>
              <DialogTitle>Anotações de {book.namePt}</DialogTitle>
              <Badge variant="secondary" className="font-metric tabular-nums">
                {notes.length}
              </Badge>
            </div>
            <DialogDescription>
              Consulte, filtre por capítulo ou adicione novas reflexões e versículos em destaque.
            </DialogDescription>
          </DialogHeader>

          <div className="scrollbar-thin flex-1 space-y-4 overflow-y-auto overscroll-contain px-5 py-4 sm:px-6 sm:py-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Select
                value={String(chapterFilter)}
                onValueChange={(value) => onChangeChapterFilter(Number(value) || 0)}
              >
                <SelectTrigger
                  id="bible-notes-chapter-filter"
                  aria-label="Filtrar anotações por capítulo"
                  className="h-9 w-full bg-card text-xs sm:w-auto sm:min-w-[180px]"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent align="start">
                  <SelectItem value="0">Todos os capítulos</SelectItem>
                  {Array.from({ length: book.chapters }, (_, i) => i + 1).map((ch) => (
                    <SelectItem key={ch} value={String(ch)}>
                      Capítulo {ch}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {notesLoading ? (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2" aria-busy="true">
                <Skeleton className="h-24 w-full rounded-xl" />
                <Skeleton className="h-24 w-full rounded-xl" />
              </div>
            ) : notesError ? (
              <Alert tone="error">
                <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                  <span>{notesError}</span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="w-full shrink-0 sm:w-auto"
                    onClick={onRetryNotes}
                  >
                    Tentar novamente
                  </Button>
                </div>
              </Alert>
            ) : notes.length === 0 ? (
              <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-border bg-surface-subtle/30 px-4 py-10 text-center">
                <p className="text-xs text-muted-foreground">
                  Nenhuma anotação salva para {book.namePt}
                  {chapterFilter > 0 ? ` (capítulo ${chapterFilter})` : ''}.
                </p>
                <Button type="button" size="sm" variant="outline" onClick={openCreateDialog}>
                  <Plus aria-hidden="true" className="h-3.5 w-3.5" />
                  Adicionar primeira anotação
                </Button>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {notes.map((item) => {
                    const refLabel = formatBibleNoteReference(
                      book.namePt,
                      item.chapter,
                      item.verse ?? null,
                    );
                    return (
                      <article
                        key={item.id}
                        className="flex flex-col justify-between gap-2.5 rounded-xl border border-border/70 bg-surface-subtle/50 p-4"
                      >
                        <div className="space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-metric text-xs font-semibold text-foreground">
                              {refLabel}
                            </span>
                            <div className="flex items-center gap-1.5">
                              <span className="font-metric text-xs text-muted-foreground">
                                {formatNoteDatePt(item.createdAt)}
                              </span>
                              <Button
                                type="button"
                                size="icon"
                                variant="ghost"
                                aria-label={`Excluir anotação de ${refLabel}`}
                                className="h-7 w-7 text-muted-foreground hover:text-destructive"
                                onClick={(event) =>
                                  onRequestDeleteNote(item, refLabel, event.currentTarget)
                                }
                              >
                                <Trash2 aria-hidden="true" className="h-3.5 w-3.5" />
                              </Button>
                            </div>
                          </div>

                          {item.verseText ? (
                            <blockquote className="border-l-2 border-border bg-surface-subtle px-3 py-1.5 text-xs italic leading-relaxed text-foreground">
                              “{item.verseText}”
                            </blockquote>
                          ) : null}

                          <p className="whitespace-pre-line text-sm leading-relaxed text-foreground">
                            {item.note}
                          </p>
                        </div>
                      </article>
                    );
                  })}
                </div>

                {notesNextCursor ? (
                  <div className="flex justify-center">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={notesLoadingMore}
                      onClick={onLoadMore}
                    >
                      {notesLoadingMore ? (
                        <>
                          <Loader2 aria-hidden="true" className="h-3.5 w-3.5 animate-spin" />
                          <span>Carregando...</span>
                        </>
                      ) : (
                        'Carregar mais anotações'
                      )}
                    </Button>
                  </div>
                ) : null}
              </div>
            )}
          </div>

          <DialogFooter className="shrink-0 flex-row items-center justify-end gap-2 border-t border-border/70 bg-card px-5 py-3.5 pb-[max(0.875rem,env(safe-area-inset-bottom))] sm:px-6 sm:py-4">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => onShowListDialogChange(false)}
            >
              Fechar
            </Button>
            <Button type="button" size="sm" onClick={openCreateDialog}>
              <Plus aria-hidden="true" className="h-3.5 w-3.5" />
              Nova anotação
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={showCreateDialog}
        onOpenChange={(open) => {
          if (!noteSaving) {
            onShowCreateDialogChange(open);
            if (!open) setNoteFormError(null);
          }
        }}
      >
        <DialogContent className="flex max-h-[calc(100dvh-2rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-lg">
          <DialogHeader className="shrink-0 border-b border-border/70 px-5 pb-4 pt-5 pr-12 sm:px-6 sm:pt-6">
            <div className="flex items-center gap-2">
              <span
                aria-hidden="true"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-secondary text-foreground"
              >
                <NotebookPen className="h-4 w-4" />
              </span>
              <DialogTitle>Nova anotação</DialogTitle>
            </div>
            <DialogDescription>
              Registre uma reflexão, contexto histórico ou versículo em destaque em {book.namePt}.
            </DialogDescription>
          </DialogHeader>

          <form
            id="bible-note-form"
            onSubmit={handleSubmit}
            className="scrollbar-thin flex-1 space-y-4 overflow-y-auto overscroll-contain px-5 py-4 sm:px-6 sm:py-5"
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <Field>
                <Label htmlFor="bible-note-chapter">Capítulo</Label>
                <Select
                  value={String(noteChapterInput)}
                  disabled={noteSaving}
                  onValueChange={(value) => setNoteChapterInput(Number(value) || 1)}
                >
                  <SelectTrigger id="bible-note-chapter" className="bg-background">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {Array.from({ length: book.chapters }, (_, i) => i + 1).map((ch) => (
                      <SelectItem key={ch} value={String(ch)}>
                        {book.namePt} {ch}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>

              <Field>
                <Label htmlFor="bible-note-verse">Versículo (opcional)</Label>
                <Input
                  id="bible-note-verse"
                  maxLength={24}
                  disabled={noteSaving}
                  placeholder="Ex: 1 ou 1-3"
                  value={noteVerseInput}
                  onChange={(event) => setNoteVerseInput(event.target.value)}
                />
              </Field>
            </div>

            <Field>
              <div className="flex items-center justify-between gap-2">
                <Label htmlFor="bible-note-verse-text">Versículo em destaque (opcional)</Label>
                <span className="font-metric text-[11px] tabular-nums text-muted-foreground">
                  {noteVerseTextInput.length}/600
                </span>
              </div>
              <Textarea
                id="bible-note-verse-text"
                rows={2}
                maxLength={600}
                disabled={noteSaving}
                placeholder="Trecho ou versículo para destacar..."
                value={noteVerseTextInput}
                onChange={(event) => setNoteVerseTextInput(event.target.value)}
              />
            </Field>

            <Field>
              <div className="flex items-center justify-between gap-2">
                <Label htmlFor="bible-note-body">Anotação de estudo</Label>
                <span className="font-metric text-[11px] tabular-nums text-muted-foreground">
                  {noteTextInput.length}/1000
                </span>
              </div>
              <Textarea
                id="bible-note-body"
                rows={4}
                maxLength={1000}
                disabled={noteSaving}
                placeholder="Reflexão, contexto histórico ou aplicação prática..."
                value={noteTextInput}
                onChange={(event) => setNoteTextInput(event.target.value)}
              />
            </Field>

            {noteFormError ? <Alert tone="error">{noteFormError}</Alert> : null}
          </form>

          <DialogFooter className="shrink-0 flex-row items-center justify-end gap-2 border-t border-border/70 bg-card px-5 py-3.5 pb-[max(0.875rem,env(safe-area-inset-bottom))] sm:px-6 sm:py-4">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={noteSaving}
              onClick={() => onShowCreateDialogChange(false)}
            >
              Cancelar
            </Button>
            <Button type="submit" form="bible-note-form" size="sm" disabled={noteSaving}>
              {noteSaving ? (
                <>
                  <Loader2 aria-hidden="true" className="h-3.5 w-3.5 animate-spin" />
                  <span>Salvando...</span>
                </>
              ) : (
                'Salvar anotação'
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
