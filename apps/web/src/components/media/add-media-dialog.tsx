'use client';

import {
  type CatalogMediaType,
  type CreateMediaItemInput,
  createMediaItemSchema,
  extractApiErrorMessage,
  MEDIA_SEARCH_SOURCE_LABELS,
  type MediaSearchSuggestion,
  type MediaStatus,
  mergeMediaSuggestions,
} from '@bookself/shared';
import { ArrowLeft, ChevronDown, Film, LayoutGrid, PenLine, Search, Star, Tv } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { MediaCover } from '@/components/media-cover';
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

type AddMediaMode = 'search' | 'confirm' | 'manual';
type SearchTypeFilter = 'all' | CatalogMediaType;

const TYPE_LABELS: Record<CatalogMediaType, string> = {
  movie: 'Filme',
  series: 'Série',
};

const TYPE_FILTER_CHIPS: ReadonlyArray<{
  value: SearchTypeFilter;
  label: string;
}> = [
  { value: 'all', label: 'Todos' },
  { value: 'movie', label: 'Filmes' },
  { value: 'series', label: 'Séries' },
];

export interface AddMediaDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  defaultType?: SearchTypeFilter;
  onSearchMedia: (
    type: CatalogMediaType,
    query: string,
    options?: { limit?: number; signal?: AbortSignal },
  ) => Promise<MediaSearchSuggestion[]>;
  onCreateMedia: (input: CreateMediaItemInput) => Promise<{ status: 'synced' | 'queued' | string }>;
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

function TypeChipIcon({ type }: { type: SearchTypeFilter }) {
  if (type === 'movie') return <Film aria-hidden="true" className="h-3.5 w-3.5" />;
  if (type === 'series') return <Tv aria-hidden="true" className="h-3.5 w-3.5" />;
  return <LayoutGrid aria-hidden="true" className="h-3.5 w-3.5" />;
}

export function AddMediaDialog({
  open,
  onOpenChange,
  defaultType = 'all',
  onSearchMedia,
  onCreateMedia,
  onCreated,
}: AddMediaDialogProps) {
  const [mode, setMode] = useState<AddMediaMode>('search');
  const [detailsOpen, setDetailsOpen] = useState(false);

  const [searchType, setSearchType] = useState<SearchTypeFilter>(defaultType);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [suggestions, setSuggestions] = useState<MediaSearchSuggestion[]>([]);
  const [hasSearched, setHasSearched] = useState(false);
  const [selectedItem, setSelectedItem] = useState<MediaSearchSuggestion | null>(null);
  const searchAbortRef = useRef<AbortController | null>(null);

  const [type, setType] = useState<CatalogMediaType>('movie');
  const [title, setTitle] = useState('');
  const [originalTitle, setOriginalTitle] = useState('');
  const [creator, setCreator] = useState('');
  const [releaseYear, setReleaseYear] = useState('');
  const [runtimeMinutes, setRuntimeMinutes] = useState('');
  const [totalEpisodes, setTotalEpisodes] = useState('');
  const [status, setStatus] = useState<MediaStatus>('planned');
  const [coverUrl, setCoverUrl] = useState('');
  const [tagsInput, setTagsInput] = useState('');
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const resetAll = () => {
    searchAbortRef.current?.abort();
    setMode('search');
    setDetailsOpen(false);
    setSearchType(defaultType);
    setQuery('');
    setLoading(false);
    setSearchError(null);
    setSuggestions([]);
    setHasSearched(false);
    setSelectedItem(null);
    setType(defaultType === 'series' ? 'series' : 'movie');
    setTitle('');
    setOriginalTitle('');
    setCreator('');
    setReleaseYear('');
    setRuntimeMinutes('');
    setTotalEpisodes('');
    setStatus('planned');
    setCoverUrl('');
    setTagsInput('');
    setNotes('');
    setFormError(null);
  };

  useEffect(() => {
    if (!open) {
      resetAll();
    } else {
      setSearchType(defaultType);
      setType(defaultType === 'series' ? 'series' : 'movie');
    }
    return () => {
      searchAbortRef.current?.abort();
    };
  }, [open, defaultType]);

  async function handleSearch(overrideType?: SearchTypeFilter) {
    setSearchError(null);
    const trimmed = query.trim();
    if ([...trimmed].length < 2) {
      setSearchError('Digite ao menos 2 caracteres para buscar.');
      return;
    }

    const activeType = overrideType ?? searchType;
    searchAbortRef.current?.abort();
    const controller = new AbortController();
    searchAbortRef.current = controller;

    setLoading(true);
    setHasSearched(true);
    try {
      let results: MediaSearchSuggestion[] = [];
      if (activeType === 'all') {
        const settled = await Promise.allSettled([
          onSearchMedia('movie', trimmed, { limit: 6, signal: controller.signal }),
          onSearchMedia('series', trimmed, { limit: 6, signal: controller.signal }),
        ]);
        const lists: MediaSearchSuggestion[][] = [];
        let succeeded = 0;
        for (const entry of settled) {
          if (entry.status === 'fulfilled') {
            succeeded += 1;
            lists.push(entry.value);
          }
        }
        if (controller.signal.aborted) return;
        if (succeeded === 0) {
          throw new Error('Não foi possível consultar o catálogo externo.');
        }
        results = mergeMediaSuggestions(lists, 10);
      } else {
        results = await onSearchMedia(activeType, trimmed, {
          limit: 8,
          signal: controller.signal,
        });
      }

      if (controller.signal.aborted) return;
      setSuggestions(results);
      if (results.length === 0) {
        setSearchError('Nenhum filme ou série encontrado para essa busca.');
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setSearchError(err instanceof Error ? err.message : 'Erro ao buscar no catálogo externo.');
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false);
      }
    }
  }

  function handleSelectSuggestion(item: MediaSearchSuggestion) {
    setSelectedItem(item);
    setType(item.type);
    setTitle(item.title);
    setOriginalTitle(
      item.originalTitle && item.originalTitle.toLowerCase() !== item.title.toLowerCase()
        ? item.originalTitle
        : '',
    );
    setCreator(item.creator ?? '');
    setReleaseYear(item.releaseYear ? String(item.releaseYear) : '');
    setRuntimeMinutes(item.runtimeMinutes ? String(item.runtimeMinutes) : '');
    setTotalEpisodes(item.totalEpisodes ? String(item.totalEpisodes) : '');
    setStatus('planned');
    setCoverUrl(item.coverUrl ?? '');
    setTagsInput(item.genres.length > 0 ? item.genres.join(', ') : '');
    setNotes(item.description ?? '');
    setFormError(null);
    setDetailsOpen(false);
    setMode('confirm');
  }

  function handleOpenManual() {
    const trimmed = query.trim();
    setSelectedItem(null);
    setType(searchType === 'series' ? 'series' : 'movie');
    setTitle(trimmed);
    setOriginalTitle('');
    setCreator('');
    setReleaseYear('');
    setRuntimeMinutes('');
    setTotalEpisodes('');
    setStatus('planned');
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

    const parsedYear = releaseYear.trim() ? Number(releaseYear.trim()) : null;
    const parsedRuntime =
      type === 'movie' && runtimeMinutes.trim() ? Number(runtimeMinutes.trim()) : null;
    const parsedEpisodes =
      type === 'series' && totalEpisodes.trim() ? Number(totalEpisodes.trim()) : null;
    const trimmedOriginal = originalTitle.trim();

    const basePayload =
      mode === 'confirm' && selectedItem
        ? {
            title,
            originalTitle:
              trimmedOriginal && trimmedOriginal.toLowerCase() !== title.trim().toLowerCase()
                ? trimmedOriginal
                : null,
            type: selectedItem.type,
            externalSource: { provider: selectedItem.source, id: selectedItem.id },
            status,
            creator: creator.trim() || null,
            releaseYear: parsedYear,
            runtimeMinutes: selectedItem.type === 'movie' ? parsedRuntime : null,
            totalEpisodes: selectedItem.type === 'series' ? parsedEpisodes : null,
            currentEpisode:
              selectedItem.type === 'series' && parsedEpisodes
                ? status === 'completed'
                  ? parsedEpisodes
                  : 0
                : null,
            coverUrl: coverUrl.trim() || null,
            tags: parseTagsInput(tagsInput),
            notes,
          }
        : {
            title,
            originalTitle:
              trimmedOriginal && trimmedOriginal.toLowerCase() !== title.trim().toLowerCase()
                ? trimmedOriginal
                : null,
            type,
            status,
            creator: creator.trim() || null,
            releaseYear: parsedYear,
            runtimeMinutes: parsedRuntime,
            totalEpisodes: parsedEpisodes,
            currentEpisode:
              type === 'series' && parsedEpisodes
                ? status === 'completed'
                  ? parsedEpisodes
                  : 0
                : null,
            coverUrl: coverUrl.trim() || null,
            tags: parseTagsInput(tagsInput),
            notes,
          };

    const parsed = createMediaItemSchema.safeParse(basePayload);
    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message ?? 'Dados inválidos.');
      if (mode === 'confirm') setDetailsOpen(true);
      return;
    }

    setPending(true);
    try {
      const outcome = await onCreateMedia(parsed.data);
      const savedTitle = parsed.data.title;
      onOpenChange(false);
      onCreated(
        outcome.status === 'queued'
          ? `"${savedTitle}" salvo na fila pendente e será sincronizado ao reconectar.`
          : `"${savedTitle}" adicionado à sua lista.`,
        outcome.status === 'queued' ? 'warning' : 'success',
      );
    } catch (err) {
      setFormError(extractApiErrorMessage(err, 'Não foi possível adicionar a mídia.'));
    } finally {
      setPending(false);
    }
  }

  const description =
    mode === 'search'
      ? 'Busque filmes e séries no catálogo externo para preencher os dados automaticamente.'
      : mode === 'confirm'
        ? 'Confirme o status para salvar na sua lista pessoal.'
        : 'Cadastre um filme ou série customizado manualmente.';

  const optionalFields = (
    <div className="grid gap-3 pt-3 sm:grid-cols-2">
      {mode === 'confirm' ? (
        <>
          <Field className="sm:col-span-2">
            <Label htmlFor="media-title">Título</Label>
            <Input
              id="media-title"
              placeholder="Ex: Vingadores: Ultimato"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </Field>

          <Field>
            <Label htmlFor="media-original-title">Título original (busca)</Label>
            <Input
              id="media-original-title"
              placeholder="Ex: Avengers: Endgame"
              value={originalTitle}
              onChange={(e) => setOriginalTitle(e.target.value)}
            />
          </Field>

          <Field>
            <Label htmlFor="media-creator">Diretor / Criador</Label>
            <Input
              id="media-creator"
              placeholder="Ex: Anthony Russo"
              value={creator}
              onChange={(e) => setCreator(e.target.value)}
            />
          </Field>

          <Field>
            <Label htmlFor="media-year">Ano</Label>
            <Input
              id="media-year"
              type="number"
              min={1000}
              max={2100}
              placeholder="2019"
              value={releaseYear}
              onChange={(e) => setReleaseYear(e.target.value)}
            />
          </Field>
        </>
      ) : (
        <Field>
          <Label htmlFor="media-original-title">Título original (opcional)</Label>
          <Input
            id="media-original-title"
            placeholder="Ex: Dune: Part Two"
            value={originalTitle}
            onChange={(e) => setOriginalTitle(e.target.value)}
          />
        </Field>
      )}

      {type === 'movie' ? (
        <Field>
          <Label htmlFor="media-runtime">Duração (min)</Label>
          <Input
            id="media-runtime"
            type="number"
            min={1}
            max={2000}
            placeholder="120"
            value={runtimeMinutes}
            onChange={(e) => setRuntimeMinutes(e.target.value)}
          />
        </Field>
      ) : (
        <Field>
          <Label htmlFor="media-episodes">Total de episódios</Label>
          <Input
            id="media-episodes"
            type="number"
            min={1}
            max={5000}
            placeholder="10"
            value={totalEpisodes}
            onChange={(e) => setTotalEpisodes(e.target.value)}
          />
        </Field>
      )}

      <Field className="sm:col-span-2">
        <Label htmlFor="media-cover-url">URL da capa</Label>
        <Input
          id="media-cover-url"
          type="url"
          placeholder="https://..."
          value={coverUrl}
          onChange={(e) => setCoverUrl(e.target.value)}
        />
      </Field>

      <Field className="sm:col-span-2">
        <Label htmlFor="media-tags">Tags / Gêneros (separados por vírgula)</Label>
        <Input
          id="media-tags"
          placeholder="Ex: Ação, Ficção científica"
          value={tagsInput}
          onChange={(e) => setTagsInput(e.target.value)}
        />
      </Field>

      <Field className="sm:col-span-2">
        <Label htmlFor="media-notes">Notas / Sinopse</Label>
        <Textarea
          id="media-notes"
          rows={2}
          placeholder="Observações sobre o filme ou série..."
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
        className="max-w-lg overflow-x-hidden"
        closeDisabled={pending}
        onInteractOutside={(event) => {
          if (pending) event.preventDefault();
        }}
        onEscapeKeyDown={(event) => {
          if (pending) event.preventDefault();
        }}
      >
        <DialogHeader>
          <DialogTitle>Adicionar mídia</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>

        {mode === 'search' ? (
          <div className="min-w-0 space-y-3.5">
            <div className="flex flex-col gap-2 sm:flex-row">
              <div className="relative min-w-0 flex-1">
                <Search
                  aria-hidden="true"
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                />
                <Input
                  id="external-media-search"
                  autoFocus
                  placeholder="Título em português ou original"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleSearch();
                    }
                  }}
                  className="pl-9"
                />
              </div>
              <Button type="button" disabled={loading} onClick={() => void handleSearch()}>
                {loading ? 'Buscando...' : 'Buscar'}
              </Button>
            </div>

            <div
              role="group"
              aria-label="Tipo de mídia na busca"
              className="flex flex-wrap items-center gap-1.5"
            >
              {TYPE_FILTER_CHIPS.map((chip) => {
                const active = searchType === chip.value;
                return (
                  <Button
                    key={chip.value}
                    type="button"
                    size="sm"
                    variant={active ? 'secondary' : 'ghost'}
                    aria-pressed={active}
                    onClick={() => {
                      setSearchType(chip.value);
                      if (hasSearched && [...query.trim()].length >= 2) {
                        void handleSearch(chip.value);
                      }
                    }}
                    className={cn(
                      'min-h-8 gap-1.5 px-2.5 text-xs',
                      active && 'font-medium text-foreground',
                    )}
                  >
                    <TypeChipIcon type={chip.value} />
                    <span>{chip.label}</span>
                  </Button>
                );
              })}
            </div>

            {searchError ? (
              <Alert tone="error">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span>{searchError}</span>
                  <Button type="button" size="sm" variant="outline" onClick={handleOpenManual}>
                    Adicionar manualmente
                  </Button>
                </div>
              </Alert>
            ) : null}

            {loading ? (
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

            {!loading && suggestions.length > 0 ? (
              <div className="scrollbar-thin max-h-[300px] min-w-0 space-y-2 overflow-x-hidden overflow-y-auto overscroll-contain pr-1">
                {suggestions.map((item) => (
                  <Button
                    variant="ghost"
                    size="bare"
                    key={item.id}
                    type="button"
                    onClick={() => handleSelectSuggestion(item)}
                    className="flex w-full min-w-0 max-w-full items-center justify-start gap-3 overflow-hidden rounded-xl border border-border bg-card p-2.5 text-left text-card-foreground transition-colors hover:border-foreground/30 hover:bg-surface-subtle"
                  >
                    <MediaCover
                      type={item.type}
                      title={item.title}
                      creator={item.creator}
                      coverUrl={item.coverUrl}
                      size="sm"
                    />
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <p className="truncate text-sm font-semibold text-foreground">{item.title}</p>
                      {item.originalTitle &&
                      item.originalTitle.toLowerCase() !== item.title.toLowerCase() ? (
                        <p className="truncate text-[11px] text-muted-foreground">
                          {item.originalTitle}
                        </p>
                      ) : null}
                      <div className="flex flex-wrap items-center gap-1.5 pt-0.5 text-[11px] tabular-nums text-muted-foreground">
                        <Badge variant="outline" className="px-1.5 py-0 text-[10px]">
                          {TYPE_LABELS[item.type]}
                        </Badge>
                        {item.releaseYear ? <span>{item.releaseYear}</span> : null}
                        {item.runtimeMinutes ? <span>· {item.runtimeMinutes} min</span> : null}
                        {item.externalRating ? (
                          <span className="inline-flex items-center gap-0.5 font-semibold text-warning">
                            <Star
                              aria-hidden="true"
                              className="h-2.5 w-2.5 fill-warning text-warning"
                            />
                            {item.externalRating.toFixed(1)}
                          </span>
                        ) : null}
                        <span>· {MEDIA_SEARCH_SOURCE_LABELS[item.source]}</span>
                      </div>
                    </div>
                  </Button>
                ))}
              </div>
            ) : null}

            {!loading && !hasSearched && suggestions.length === 0 ? (
              <div className="rounded-xl border border-dashed border-border bg-surface-subtle/60 px-4 py-5 text-center">
                <p className="text-sm text-muted-foreground">
                  Ex: <span className="font-medium text-foreground">Vingadores</span>,{' '}
                  <span className="font-medium text-foreground">Interestelar</span> ou{' '}
                  <span className="font-medium text-foreground">La Casa de Papel</span>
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
            {mode === 'confirm' && selectedItem ? (
              <div className="flex min-w-0 items-center gap-3.5 overflow-hidden rounded-xl border border-border bg-surface-subtle p-3">
                <MediaCover
                  type={selectedItem.type}
                  title={title || selectedItem.title}
                  creator={creator || selectedItem.creator}
                  coverUrl={coverUrl || null}
                  size="sm"
                />
                <div className="min-w-0 flex-1 space-y-0.5">
                  <p className="line-clamp-2 text-sm font-semibold leading-snug text-foreground">
                    {title || selectedItem.title}
                  </p>
                  {originalTitle && originalTitle.toLowerCase() !== title.trim().toLowerCase() ? (
                    <p className="truncate text-[11px] text-muted-foreground">{originalTitle}</p>
                  ) : null}
                  <div className="flex flex-wrap items-center gap-1.5 pt-1 text-[11px] tabular-nums text-muted-foreground">
                    <Badge variant="outline" className="px-1.5 py-0 text-[10px]">
                      {TYPE_LABELS[selectedItem.type]}
                    </Badge>
                    {releaseYear ? <span>{releaseYear}</span> : null}
                    {creator ? <span className="max-w-[160px] truncate">· {creator}</span> : null}
                  </div>
                </div>
              </div>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                <Field>
                  <Label htmlFor="media-title">Título</Label>
                  <Input
                    id="media-title"
                    autoFocus
                    placeholder="Ex: Duna: Parte Dois"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    required
                    maxLength={200}
                  />
                </Field>

                <Field>
                  <Label htmlFor="media-type">Tipo</Label>
                  <Select value={type} onValueChange={(v) => setType(v as CatalogMediaType)}>
                    <SelectTrigger id="media-type">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="movie">Filme</SelectItem>
                      <SelectItem value="series">Série</SelectItem>
                    </SelectContent>
                  </Select>
                </Field>

                <Field>
                  <Label htmlFor="media-creator">Diretor / Criador</Label>
                  <Input
                    id="media-creator"
                    placeholder="Ex: Denis Villeneuve"
                    value={creator}
                    onChange={(e) => setCreator(e.target.value)}
                    maxLength={200}
                  />
                </Field>

                <Field>
                  <Label htmlFor="media-year">Ano</Label>
                  <Input
                    id="media-year"
                    type="number"
                    min={1000}
                    max={2100}
                    placeholder="2024"
                    value={releaseYear}
                    onChange={(e) => setReleaseYear(e.target.value)}
                  />
                </Field>
              </div>
            )}

            <div className="grid gap-3 sm:grid-cols-2">
              <Field className={mode === 'confirm' ? 'sm:col-span-2' : undefined}>
                <Label htmlFor="media-status">Status</Label>
                <Select value={status} onValueChange={(v) => setStatus(v as MediaStatus)}>
                  <SelectTrigger id="media-status">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="planned">Planejado</SelectItem>
                    <SelectItem value="in_progress">Em andamento</SelectItem>
                    <SelectItem value="completed">Concluído</SelectItem>
                    <SelectItem value="paused">Pausado</SelectItem>
                    <SelectItem value="dropped">Abandonado</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
            </div>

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
              <CollapsibleContent>{optionalFields}</CollapsibleContent>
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
                  {pending ? 'Salvando...' : 'Adicionar mídia'}
                </Button>
              </div>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
