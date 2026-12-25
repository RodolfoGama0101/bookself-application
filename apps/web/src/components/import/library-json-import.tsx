'use client';

import {
  buildBookImportIdentity,
  buildCreateBookInputFromImport,
  buildCreateMediaInputFromImport,
  buildImportAiPrompt,
  buildMediaImportIdentity,
  type CatalogMediaType,
  extractApiErrorMessage,
  formatImportIdempotencyKey,
  getExternalMediaKey,
  type GoogleBookSuggestion,
  IMPORT_EXAMPLE_JSON_BY_MODE,
  IMPORT_SEARCH_DELAY_MS,
  IMPORT_SEARCH_RESULT_LIMIT,
  type ImportDraftItem,
  type ImportTargetMode,
  MEDIA_SEARCH_SOURCE_LABELS,
  type MediaSearchSuggestion,
  type MediaStatus,
  mergeMediaSuggestions,
  parseImportJson,
  rankBookImportCandidates,
  rankMediaImportCandidates,
  SyncMutationError,
} from '@bookself/shared';
import {
  Check,
  CheckCircle2,
  ClipboardPaste,
  Copy,
  Film,
  Loader2,
  RefreshCw,
  Search,
  Sparkles,
  Square,
  Trash2,
  Tv,
  BookOpen,
} from 'lucide-react';
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { BookCover } from '@/components/book-cover';
import { MediaCover } from '@/components/media-cover';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Progress } from '@/components/ui/progress';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { type BookItem, type MediaItem, useBookself } from '@/lib/bookself-provider';
import { abortableDelay, isAbortError, retryOnRateLimit, sha256Hex } from '@/lib/import-runner';
import { cn } from '@/lib/utils';

type ImportRowStatus = 'idle' | 'searching' | 'found' | 'not_found' | 'error';

type ImportRowState = {
  draft: ImportDraftItem;
  searchQuery: string;
  status: ImportRowStatus;
  error?: string;
  bookCandidates: GoogleBookSuggestion[];
  mediaCandidates: MediaSearchSuggestion[];
  selectedBookIndex: number | null;
  selectedMediaIndex: number | null;
  selected: boolean;
  duplicate: boolean;
  customPages: string;
};

type ImportPhase = 'input' | 'review' | 'saving' | 'done';

export interface LibraryJsonImportProps {
  defaultMode: ImportTargetMode;
  allowModeSwitch?: boolean;
  onFinished?: () => void;
  onImported?: (message: string, tone: 'success' | 'warning' | 'error') => void;
  onClose?: () => void;
}

const MODE_OPTIONS_BY_DEFAULT: Record<
  ImportTargetMode,
  ReadonlyArray<{ value: ImportTargetMode; label: string }>
> = {
  book: [{ value: 'book', label: 'Livros' }],
  movie: [
    { value: 'media', label: 'Ambos' },
    { value: 'movie', label: 'Filmes' },
    { value: 'series', label: 'Séries' },
  ],
  series: [
    { value: 'media', label: 'Ambos' },
    { value: 'movie', label: 'Filmes' },
    { value: 'series', label: 'Séries' },
  ],
  media: [
    { value: 'media', label: 'Ambos' },
    { value: 'movie', label: 'Filmes' },
    { value: 'series', label: 'Séries' },
  ],
  auto: [
    { value: 'auto', label: 'Auto' },
    { value: 'book', label: 'Livros' },
    { value: 'movie', label: 'Filmes' },
    { value: 'series', label: 'Séries' },
  ],
};

function getStatusOptions(mode: ImportTargetMode): ReadonlyArray<{
  value: MediaStatus;
  label: string;
}> {
  if (mode === 'book') {
    return [
      { value: 'planned', label: 'Quero ler' },
      { value: 'in_progress', label: 'Lendo' },
      { value: 'completed', label: 'Concluído' },
    ];
  }
  return [
    { value: 'planned', label: 'Planejado' },
    { value: 'in_progress', label: 'Em andamento' },
    { value: 'completed', label: 'Concluído' },
  ];
}

function getPlaceholderForMode(mode: ImportTargetMode): string {
  if (mode === 'book') {
    return '[\n  "Dom Casmurro",\n  { "titulo": "Duna", "autor": "Frank Herbert" }\n]';
  }
  if (mode === 'movie') {
    return '[\n  "Interestelar",\n  { "titulo": "Cidade de Deus", "ano": 2002 }\n]';
  }
  if (mode === 'series') {
    return '[\n  "Breaking Bad",\n  { "titulo": "Dark", "ano": 2017 }\n]';
  }
  if (mode === 'media') {
    return '[\n  { "titulo": "Interestelar", "tipo": "filme", "ano": 2014 },\n  { "titulo": "Dark", "tipo": "serie" }\n]';
  }
  return '{\n  "livros": ["Dom Casmurro"],\n  "filmes": ["Interestelar"],\n  "series": ["Dark"]\n}';
}

function buildBookIdentitySet(books: readonly BookItem[]): Set<string> {
  return new Set(
    books.map((book) =>
      buildBookImportIdentity(book.title, book.details.author, book.details.isbn),
    ),
  );
}

function buildMediaIdentitySets(items: readonly MediaItem[]): {
  externalKeys: Set<string>;
  titleKeys: Set<string>;
} {
  const externalKeys = new Set<string>();
  const titleKeys = new Set<string>();
  for (const item of items) {
    if (item.externalSource?.provider && item.externalSource?.id) {
      externalKeys.add(
        getExternalMediaKey(item.type, item.externalSource.provider, item.externalSource.id),
      );
    }
    titleKeys.add(buildMediaImportIdentity(item.type, item.title, item.details.releaseYear));
    titleKeys.add(buildMediaImportIdentity(item.type, item.title, null));
  }
  return { externalKeys, titleKeys };
}

function isMediaDuplicate(
  suggestion: MediaSearchSuggestion,
  sets: { externalKeys: Set<string>; titleKeys: Set<string> },
): boolean {
  if (
    sets.externalKeys.has(getExternalMediaKey(suggestion.type, suggestion.source, suggestion.id))
  ) {
    return true;
  }
  if (
    sets.titleKeys.has(
      buildMediaImportIdentity(suggestion.type, suggestion.title, suggestion.releaseYear),
    )
  ) {
    return true;
  }
  if (suggestion.releaseYear === null) {
    return sets.titleKeys.has(buildMediaImportIdentity(suggestion.type, suggestion.title, null));
  }
  return false;
}

export function LibraryJsonImport({
  defaultMode,
  allowModeSwitch = false,
  onFinished,
  onImported,
  onClose,
}: LibraryJsonImportProps) {
  const {
    addBook,
    addMediaItem,
    books,
    mediaItems,
    readBooksForImport,
    readMediaForImport,
    searchExternalBooks,
    searchExternalMedia,
  } = useBookself();

  const fieldId = useId();
  const [mode, setMode] = useState<ImportTargetMode>(defaultMode);
  const [defaultStatus, setDefaultStatus] = useState<MediaStatus>('planned');
  const [rawJson, setRawJson] = useState('');
  const [phase, setPhase] = useState<ImportPhase>('input');
  const [parseError, setParseError] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [clipboardNotice, setClipboardNotice] = useState<string | null>(null);
  const [copiedPrompt, setCopiedPrompt] = useState(false);

  const [rows, setRows] = useState<ImportRowState[]>([]);
  const [searchingBatch, setSearchingBatch] = useState(false);
  const [searchProgress, setSearchProgress] = useState({ current: 0, total: 0 });
  const [expandedRowId, setExpandedRowId] = useState<string | null>(null);
  const [researchingRowId, setResearchingRowId] = useState<string | null>(null);

  const [saveProgress, setSaveProgress] = useState({ current: 0, total: 0 });
  const [saveReport, setSaveReport] = useState<{
    saved: number;
    pending: number;
    duplicates: number;
    skipped: number;
    errors: string[];
  } | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const bookIdentitiesRef = useRef<Set<string>>(new Set());
  const mediaIdentitiesRef = useRef<{ externalKeys: Set<string>; titleKeys: Set<string> }>({
    externalKeys: new Set(),
    titleKeys: new Set(),
  });

  useEffect(() => {
    setMode(defaultMode);
  }, [defaultMode]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const modeOptions = MODE_OPTIONS_BY_DEFAULT[defaultMode];
  const showModeToggle = allowModeSwitch && modeOptions.length > 1;
  const statusOptions = getStatusOptions(mode);

  const seedExistingIdentities = useCallback(
    async (items: readonly ImportDraftItem[]) => {
      const needsBooks = items.some((item) => item.kind === 'book');
      const needsMedia = items.some((item) => item.kind !== 'book');

      bookIdentitiesRef.current = buildBookIdentitySet(books);
      mediaIdentitiesRef.current = buildMediaIdentitySets(mediaItems);

      await Promise.all([
        needsBooks
          ? readBooksForImport()
              .then((session) => {
                if (session?.books) {
                  bookIdentitiesRef.current = buildBookIdentitySet(session.books);
                }
              })
              .catch(() => {
                // Fallback silently to locally loaded books.
              })
          : Promise.resolve(),
        needsMedia
          ? readMediaForImport()
              .then((session) => {
                if (session?.items) {
                  mediaIdentitiesRef.current = buildMediaIdentitySets(session.items);
                }
              })
              .catch(() => {
                // Fallback silently to locally loaded media.
              })
          : Promise.resolve(),
      ]);
    },
    [books, mediaItems, readBooksForImport, readMediaForImport],
  );

  const performRowSearch = useCallback(
    async (
      draft: ImportDraftItem,
      queryOverride: string,
      signal: AbortSignal,
    ): Promise<Partial<ImportRowState>> => {
      const trimmedQuery = queryOverride.trim();
      if (trimmedQuery.length < 2) {
        return {
          status: 'error',
          error: 'Digite ao menos 2 caracteres para buscar.',
          bookCandidates: [],
          mediaCandidates: [],
          selectedBookIndex: null,
          selectedMediaIndex: null,
          selected: false,
          duplicate: false,
        };
      }

      if (draft.kind === 'book') {
        const rawCandidates = await retryOnRateLimit(
          () => searchExternalBooks(trimmedQuery, { limit: IMPORT_SEARCH_RESULT_LIMIT, signal }),
          { signal },
        );
        const candidates = rankBookImportCandidates(draft, rawCandidates).slice(
          0,
          IMPORT_SEARCH_RESULT_LIMIT,
        );
        const best = candidates[0];
        if (!best) {
          return {
            status: 'not_found',
            error: undefined,
            bookCandidates: [],
            mediaCandidates: [],
            selectedBookIndex: null,
            selectedMediaIndex: null,
            selected: false,
            duplicate: false,
          };
        }
        const identity = buildBookImportIdentity(best.title, best.author, best.isbn);
        const duplicate = bookIdentitiesRef.current.has(identity);
        return {
          status: 'found',
          error: undefined,
          bookCandidates: candidates,
          mediaCandidates: [],
          selectedBookIndex: 0,
          selectedMediaIndex: null,
          selected: !duplicate,
          duplicate,
          customPages: best.totalPages
            ? String(best.totalPages)
            : draft.totalPages
              ? String(draft.totalPages)
              : '',
        };
      }

      const typesToSearch: CatalogMediaType[] =
        draft.kind === 'movie'
          ? ['movie']
          : draft.kind === 'series'
            ? ['series']
            : ['movie', 'series'];

      const settled = await Promise.all(
        typesToSearch.map(async (type) => {
          try {
            return await retryOnRateLimit(
              () =>
                searchExternalMedia(type, trimmedQuery, {
                  limit: IMPORT_SEARCH_RESULT_LIMIT,
                  signal,
                }),
              { signal },
            );
          } catch (error) {
            if (isAbortError(error)) throw error;
            return null;
          }
        }),
      );

      if (settled.every((res) => res === null)) {
        throw new Error('Catálogo de mídias indisponível no momento.');
      }

      const nonNullLists = settled.filter((list): list is MediaSearchSuggestion[] => list !== null);
      const merged = mergeMediaSuggestions(nonNullLists, IMPORT_SEARCH_RESULT_LIMIT * 2);
      const candidates = rankMediaImportCandidates(draft, merged).slice(
        0,
        IMPORT_SEARCH_RESULT_LIMIT,
      );
      const best = candidates[0];
      if (!best) {
        return {
          status: 'not_found',
          error: undefined,
          bookCandidates: [],
          mediaCandidates: [],
          selectedBookIndex: null,
          selectedMediaIndex: null,
          selected: false,
          duplicate: false,
        };
      }

      const duplicate = isMediaDuplicate(best, mediaIdentitiesRef.current);
      return {
        status: 'found',
        error: undefined,
        bookCandidates: [],
        mediaCandidates: candidates,
        selectedBookIndex: null,
        selectedMediaIndex: 0,
        selected: !duplicate,
        duplicate,
      };
    },
    [searchExternalBooks, searchExternalMedia],
  );

  const runBatchSearch = useCallback(
    async (initialRows: ImportRowState[], onlyPending: boolean) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      const indices = initialRows
        .map((row, idx) => ({ row, idx }))
        .filter(({ row }) => (onlyPending ? row.status === 'idle' || row.status === 'error' : true))
        .map(({ idx }) => idx);

      if (indices.length === 0) return;

      setSearchingBatch(true);
      setSearchProgress({ current: 0, total: indices.length });

      try {
        for (let step = 0; step < indices.length; step += 1) {
          const rowIdx = indices[step];
          const targetRow = rowIdx !== undefined ? initialRows[rowIdx] : undefined;
          if (rowIdx === undefined || !targetRow) continue;
          if (controller.signal.aborted) break;

          setRows((prev) =>
            prev.map((entry, idx) =>
              idx === rowIdx ? { ...entry, status: 'searching', error: undefined } : entry,
            ),
          );
          setSearchProgress({ current: step + 1, total: indices.length });

          try {
            const patch = await performRowSearch(
              targetRow.draft,
              targetRow.searchQuery,
              controller.signal,
            );
            setRows((prev) =>
              prev.map((entry, idx) => (idx === rowIdx ? { ...entry, ...patch } : entry)),
            );
          } catch (error) {
            if (isAbortError(error)) {
              setRows((prev) =>
                prev.map((entry, idx) =>
                  idx === rowIdx && entry.status === 'searching'
                    ? { ...entry, status: 'idle' }
                    : entry,
                ),
              );
              break;
            }
            const message = extractApiErrorMessage(error, 'Falha ao buscar no catálogo.');
            setRows((prev) =>
              prev.map((entry, idx) =>
                idx === rowIdx
                  ? { ...entry, status: 'error', error: message, selected: false }
                  : entry,
              ),
            );
          }

          if (step < indices.length - 1 && !controller.signal.aborted) {
            try {
              await abortableDelay(IMPORT_SEARCH_DELAY_MS, controller.signal);
            } catch {
              break;
            }
          }
        }
      } finally {
        setSearchingBatch(false);
      }
    },
    [performRowSearch],
  );

  async function handlePasteClipboard() {
    setClipboardNotice(null);
    setParseError(null);
    try {
      if (!navigator.clipboard?.readText) {
        throw new Error('Clipboard unavailable');
      }
      const text = await navigator.clipboard.readText();
      if (!text.trim()) {
        setClipboardNotice('A área de transferência está vazia.');
        return;
      }
      setRawJson(text);
      setClipboardNotice('Texto colado.');
    } catch {
      setClipboardNotice('Toque e segure no campo abaixo para colar manualmente.');
    }
  }

  async function handleCopyPrompt() {
    const prompt = buildImportAiPrompt(mode);
    try {
      await navigator.clipboard.writeText(prompt);
      setCopiedPrompt(true);
      globalThis.setTimeout(() => setCopiedPrompt(false), 2500);
    } catch {
      setClipboardNotice('Não foi possível copiar o prompt neste navegador.');
    }
  }

  async function handleAnalyzeAndSearch() {
    setParseError(null);
    setWarnings([]);
    setClipboardNotice(null);

    const parsed = parseImportJson(rawJson, { defaultKind: mode });
    if (!parsed.ok) {
      setParseError(parsed.error);
      return;
    }

    const nextRows: ImportRowState[] = parsed.items.map((draft) => ({
      draft,
      searchQuery: draft.rawQuery,
      status: 'idle',
      bookCandidates: [],
      mediaCandidates: [],
      selectedBookIndex: null,
      selectedMediaIndex: null,
      selected: false,
      duplicate: false,
      customPages: draft.totalPages ? String(draft.totalPages) : '',
    }));

    setWarnings(parsed.warnings);
    setRows(nextRows);
    setExpandedRowId(null);
    setSaveReport(null);
    setPhase('review');

    await seedExistingIdentities(parsed.items);
    await runBatchSearch(nextRows, false);
  }

  async function handleResearchSingleRow(rowIndex: number) {
    const target = rows[rowIndex];
    if (!target) return;

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setResearchingRowId(target.draft.id);
    setRows((prev) =>
      prev.map((entry, idx) =>
        idx === rowIndex ? { ...entry, status: 'searching', error: undefined } : entry,
      ),
    );

    try {
      const patch = await performRowSearch(target.draft, target.searchQuery, controller.signal);
      setRows((prev) =>
        prev.map((entry, idx) => (idx === rowIndex ? { ...entry, ...patch } : entry)),
      );
    } catch (error) {
      if (!isAbortError(error)) {
        const message = extractApiErrorMessage(error, 'Falha ao buscar este item.');
        setRows((prev) =>
          prev.map((entry, idx) =>
            idx === rowIndex ? { ...entry, status: 'error', error: message } : entry,
          ),
        );
      }
    } finally {
      setResearchingRowId(null);
    }
  }

  function handleSelectBookCandidate(rowIndex: number, candidateIndex: number) {
    setRows((prev) =>
      prev.map((entry, idx) => {
        if (idx !== rowIndex) return entry;
        const candidate = entry.bookCandidates[candidateIndex];
        if (!candidate) return entry;
        const identity = buildBookImportIdentity(candidate.title, candidate.author, candidate.isbn);
        const duplicate = bookIdentitiesRef.current.has(identity);
        return {
          ...entry,
          selectedBookIndex: candidateIndex,
          duplicate,
          selected: !duplicate,
          customPages: candidate.totalPages
            ? String(candidate.totalPages)
            : entry.customPages || (entry.draft.totalPages ? String(entry.draft.totalPages) : ''),
        };
      }),
    );
  }

  function handleSelectMediaCandidate(rowIndex: number, candidateIndex: number) {
    setRows((prev) =>
      prev.map((entry, idx) => {
        if (idx !== rowIndex) return entry;
        const candidate = entry.mediaCandidates[candidateIndex];
        if (!candidate) return entry;
        const duplicate = isMediaDuplicate(candidate, mediaIdentitiesRef.current);
        return {
          ...entry,
          selectedMediaIndex: candidateIndex,
          duplicate,
          selected: !duplicate,
        };
      }),
    );
  }

  const stats = useMemo(() => {
    let found = 0;
    let duplicates = 0;
    let missing = 0;
    let pending = 0;
    let selected = 0;
    let missingPages = 0;

    for (const row of rows) {
      if (row.status === 'idle' || row.status === 'searching') {
        pending += 1;
      } else if (row.status === 'not_found' || row.status === 'error') {
        missing += 1;
      } else if (row.duplicate) {
        duplicates += 1;
      } else {
        found += 1;
      }

      if (row.selected) {
        selected += 1;
        if (row.draft.kind === 'book' && row.selectedBookIndex !== null) {
          const candidate = row.bookCandidates[row.selectedBookIndex];
          const pagesNum = Number(row.customPages);
          if (candidate && !candidate.totalPages && (!Number.isFinite(pagesNum) || pagesNum < 1)) {
            missingPages += 1;
          }
        }
      }
    }

    return { found, duplicates, missing, pending, selected, missingPages };
  }, [rows]);

  async function handleConfirmImport() {
    const selectedEntries = rows.filter((row) => row.selected);
    if (selectedEntries.length === 0) return;

    setPhase('saving');
    setSaveProgress({ current: 0, total: selectedEntries.length });

    let saved = 0;
    let pending = 0;
    let duplicates = 0;
    let skipped = 0;
    const errors: string[] = [];

    for (let i = 0; i < selectedEntries.length; i += 1) {
      const row = selectedEntries[i];
      if (!row) continue;
      setSaveProgress({ current: i + 1, total: selectedEntries.length });

      try {
        if (row.draft.kind === 'book') {
          const candidate =
            row.selectedBookIndex !== null ? row.bookCandidates[row.selectedBookIndex] : undefined;
          if (!candidate) {
            skipped += 1;
            continue;
          }
          const pagesOverride = Number(row.customPages);
          const built = buildCreateBookInputFromImport(
            candidate,
            row.draft,
            defaultStatus,
            Number.isFinite(pagesOverride) && pagesOverride >= 1 ? pagesOverride : undefined,
          );
          if (!built.ok) {
            errors.push(`${candidate.title} (${built.error})`);
            continue;
          }
          const identity = buildBookImportIdentity(
            built.data.title,
            built.data.author,
            built.data.isbn,
          );
          if (bookIdentitiesRef.current.has(identity)) {
            duplicates += 1;
            continue;
          }
          const key = formatImportIdempotencyKey('import', await sha256Hex(`book:${identity}`));
          const outcome = await retryOnRateLimit(() => addBook(built.data, key), {
            maxRetries: 1,
          });
          if (outcome.status === 'queued') pending += 1;
          else saved += 1;
          bookIdentitiesRef.current.add(identity);
        } else {
          const candidate =
            row.selectedMediaIndex !== null
              ? row.mediaCandidates[row.selectedMediaIndex]
              : undefined;
          if (!candidate) {
            skipped += 1;
            continue;
          }
          if (isMediaDuplicate(candidate, mediaIdentitiesRef.current)) {
            duplicates += 1;
            continue;
          }
          const built = buildCreateMediaInputFromImport(candidate, row.draft, defaultStatus);
          if (!built.ok) {
            errors.push(`${candidate.title} (${built.error})`);
            continue;
          }
          const identity = buildMediaImportIdentity(
            built.data.type,
            built.data.title,
            built.data.releaseYear,
            built.data.externalSource ?? null,
          );
          const key = formatImportIdempotencyKey('import', await sha256Hex(identity));
          const outcome = await retryOnRateLimit(() => addMediaItem(built.data, key), {
            maxRetries: 1,
          });
          if (outcome.status === 'queued') pending += 1;
          else saved += 1;
          if (built.data.externalSource) {
            mediaIdentitiesRef.current.externalKeys.add(
              getExternalMediaKey(
                built.data.type,
                built.data.externalSource.provider,
                built.data.externalSource.id,
              ),
            );
          }
          mediaIdentitiesRef.current.titleKeys.add(
            buildMediaImportIdentity(built.data.type, built.data.title, built.data.releaseYear),
          );
        }
      } catch (error) {
        if (error instanceof SyncMutationError && error.status === 409) {
          duplicates += 1;
        } else {
          errors.push(row.draft.title);
        }
      }
    }

    const summaryParts = [
      `${saved} salvo(s)`,
      pending > 0 ? `${pending} na fila offline` : null,
      duplicates > 0 ? `${duplicates} já na lista` : null,
      skipped > 0 ? `${skipped} ignorado(s)` : null,
    ].filter(Boolean);
    const summaryMessage =
      summaryParts.join(' · ') + (errors.length > 0 ? `. Falha em: ${errors.join(', ')}.` : '.');
    const summaryTone: 'success' | 'warning' | 'error' =
      errors.length > 0 && saved + pending === 0
        ? 'error'
        : errors.length > 0 || pending > 0
          ? 'warning'
          : 'success';

    setSaveReport({ saved, pending, duplicates, skipped, errors });
    onFinished?.();

    if (onImported && saved + pending > 0 && errors.length === 0) {
      onImported(`Importação concluída: ${summaryMessage}`, summaryTone);
      return;
    }

    setPhase('done');
  }

  function handleReset() {
    abortRef.current?.abort();
    setPhase('input');
    setRows([]);
    setWarnings([]);
    setSaveReport(null);
    setExpandedRowId(null);
    setParseError(null);
  }

  if (phase === 'input') {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {showModeToggle ? (
            <Field>
              <Label id={`${fieldId}-mode-label`}>O que você vai importar</Label>
              <ToggleGroup
                type="single"
                value={mode}
                aria-labelledby={`${fieldId}-mode-label`}
                onValueChange={(value) => {
                  if (value) {
                    setMode(value as ImportTargetMode);
                    setParseError(null);
                  }
                }}
                className="inline-flex w-fit flex-wrap justify-start gap-1 rounded-lg border border-border bg-surface-subtle p-1"
              >
                {modeOptions.map((option) => (
                  <ToggleGroupItem
                    key={option.value}
                    value={option.value}
                    className="min-h-9 px-3 text-xs"
                  >
                    {option.label}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            </Field>
          ) : null}

          <Field className={cn(!showModeToggle && 'sm:col-span-2 sm:max-w-xs')}>
            <Label htmlFor={`${fieldId}-status`}>Status padrão</Label>
            <Select
              value={defaultStatus}
              onValueChange={(value) => setDefaultStatus(value as MediaStatus)}
            >
              <SelectTrigger id={`${fieldId}-status`}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {statusOptions.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        </div>

        <Field>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Label htmlFor={`${fieldId}-json`}>Lista em JSON</Label>
            <div className="flex flex-wrap items-center gap-1.5">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="min-h-9 gap-1.5 text-xs"
                onClick={() => void handlePasteClipboard()}
              >
                <ClipboardPaste aria-hidden="true" className="h-3.5 w-3.5" />
                Colar
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="min-h-9 gap-1.5 text-xs"
                onClick={() => {
                  setRawJson(IMPORT_EXAMPLE_JSON_BY_MODE[mode]);
                  setParseError(null);
                  setClipboardNotice(null);
                }}
              >
                <Sparkles aria-hidden="true" className="h-3.5 w-3.5" />
                Exemplo
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="min-h-9 gap-1.5 text-xs"
                onClick={() => void handleCopyPrompt()}
              >
                {copiedPrompt ? (
                  <Check aria-hidden="true" className="h-3.5 w-3.5 text-success" />
                ) : (
                  <Copy aria-hidden="true" className="h-3.5 w-3.5" />
                )}
                {copiedPrompt ? 'Copiado' : 'Prompt IA'}
              </Button>
              {rawJson.trim() ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="min-h-9 gap-1.5 text-xs text-muted-foreground"
                  onClick={() => {
                    setRawJson('');
                    setParseError(null);
                    setClipboardNotice(null);
                  }}
                >
                  <Trash2 aria-hidden="true" className="h-3.5 w-3.5" />
                  Limpar
                </Button>
              ) : null}
            </div>
          </div>

          <Textarea
            id={`${fieldId}-json`}
            value={rawJson}
            onChange={(event) => {
              setRawJson(event.target.value);
              if (parseError) setParseError(null);
            }}
            placeholder={getPlaceholderForMode(mode)}
            spellCheck={false}
            autoCapitalize="none"
            autoCorrect="off"
            className="min-h-[172px] font-mono text-base leading-relaxed sm:text-sm"
          />
          <p className="text-xs text-muted-foreground">
            Cada nome será pesquisado automaticamente no{' '}
            {mode === 'book'
              ? 'Google Books'
              : mode === 'auto'
                ? 'Google Books e catálogo de filmes e séries'
                : 'catálogo de filmes e séries'}
            . Aceita até 50 itens (incluindo blocos colados de IAs).
          </p>
        </Field>

        {clipboardNotice ? (
          <p className="text-xs text-muted-foreground" role="status">
            {clipboardNotice}
          </p>
        ) : null}

        {parseError ? <Alert tone="error">{parseError}</Alert> : null}

        <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
          {onClose ? (
            <Button type="button" variant="outline" onClick={onClose}>
              Cancelar
            </Button>
          ) : null}
          <Button
            type="button"
            disabled={!rawJson.trim()}
            onClick={() => void handleAnalyzeAndSearch()}
            className="min-h-10 gap-2"
          >
            <Search aria-hidden="true" className="h-4 w-4" />
            Buscar no catálogo
          </Button>
        </div>
      </div>
    );
  }

  if (phase === 'saving') {
    const percent =
      saveProgress.total > 0 ? Math.round((saveProgress.current / saveProgress.total) * 100) : 0;
    return (
      <div className="space-y-4 py-4">
        <div className="flex items-center gap-2.5 text-sm font-medium text-foreground">
          <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin text-muted-foreground" />
          <span className="font-metric">
            Salvando {saveProgress.current} de {saveProgress.total}...
          </span>
        </div>
        <Progress value={percent} label="Progresso da importação" />
        <p className="text-xs text-muted-foreground">
          Aguarde enquanto os itens selecionados são adicionados à sua biblioteca.
        </p>
      </div>
    );
  }

  if (phase === 'done' && saveReport) {
    return (
      <div className="space-y-4 py-2">
        <div className="space-y-1.5 rounded-xl border border-border bg-surface-subtle/50 p-4">
          <p className="flex items-center gap-2 text-sm font-semibold text-foreground">
            <CheckCircle2 aria-hidden="true" className="h-4 w-4 text-success" />
            Importação concluída
          </p>
          <p className="font-metric text-sm text-muted-foreground">
            {saveReport.saved} salvo(s)
            {saveReport.pending > 0 ? ` · ${saveReport.pending} na fila offline` : ''}
            {saveReport.duplicates > 0 ? ` · ${saveReport.duplicates} já estavam na lista` : ''}
            {saveReport.skipped > 0 ? ` · ${saveReport.skipped} ignorado(s)` : ''}
          </p>
          {saveReport.errors.length > 0 ? (
            <p className="pt-1 text-xs text-destructive">
              Não foi possível salvar: {saveReport.errors.join(', ')}.
            </p>
          ) : null}
        </div>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="outline" onClick={handleReset}>
            Importar outra lista
          </Button>
          {onClose ? (
            <Button type="button" onClick={onClose}>
              Concluir
            </Button>
          ) : null}
        </div>
      </div>
    );
  }

  const searchPercent =
    searchProgress.total > 0
      ? Math.round((searchProgress.current / searchProgress.total) * 100)
      : 0;

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="space-y-0.5">
            {searchingBatch ? (
              <p className="flex items-center gap-2 text-sm font-medium text-foreground">
                <Loader2
                  aria-hidden="true"
                  className="h-4 w-4 animate-spin text-muted-foreground"
                />
                <span className="font-metric">
                  Buscando {searchProgress.current} de {searchProgress.total}...
                </span>
              </p>
            ) : (
              <p className="font-metric text-sm font-medium text-foreground">
                {stats.found} encontrados
                {stats.duplicates > 0 ? ` · ${stats.duplicates} já na lista` : ''}
                {stats.missing > 0 ? ` · ${stats.missing} sem resultado` : ''}
                {stats.pending > 0 ? ` · ${stats.pending} pendentes` : ''}
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {searchingBatch ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="min-h-9 gap-1.5 text-xs"
                onClick={() => abortRef.current?.abort()}
              >
                <Square aria-hidden="true" className="h-3.5 w-3.5" />
                Parar
              </Button>
            ) : stats.pending > 0 || rows.some((row) => row.status === 'error') ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="min-h-9 gap-1.5 text-xs"
                onClick={() => void runBatchSearch(rows, true)}
              >
                <RefreshCw aria-hidden="true" className="h-3.5 w-3.5" />
                Buscar pendentes
              </Button>
            ) : null}
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="min-h-9 text-xs"
              disabled={searchingBatch}
              onClick={handleReset}
            >
              Editar JSON
            </Button>
          </div>
        </div>

        {searchingBatch ? (
          <Progress value={searchPercent} label="Progresso da busca no catálogo" />
        ) : null}

        {warnings.length > 0 ? (
          <Alert tone="warning">{warnings.slice(0, 3).join(' ')}</Alert>
        ) : null}

        {stats.missingPages > 0 ? (
          <Alert tone="warning">
            {stats.missingPages}{' '}
            {stats.missingPages === 1
              ? 'livro selecionado está sem número de páginas.'
              : 'livros selecionados estão sem número de páginas.'}{' '}
            Preencha antes de importar.
          </Alert>
        ) : null}
      </div>

      <ul className="scrollbar-thin max-h-[38dvh] space-y-2.5 overflow-y-auto overscroll-contain pr-0.5 sm:max-h-[46dvh]">
        {rows.map((row, rowIndex) => {
          const isBook = row.draft.kind === 'book';
          const selectedBook =
            isBook && row.selectedBookIndex !== null
              ? row.bookCandidates[row.selectedBookIndex]
              : undefined;
          const selectedMedia =
            !isBook && row.selectedMediaIndex !== null
              ? row.mediaCandidates[row.selectedMediaIndex]
              : undefined;
          const hasMatch = Boolean(selectedBook || selectedMedia);
          const isExpanded = expandedRowId === row.draft.id;
          const needsPages =
            isBook &&
            Boolean(selectedBook) &&
            !selectedBook?.totalPages &&
            (!Number.isFinite(Number(row.customPages)) || Number(row.customPages) < 1);
          const rowCheckboxId = `${fieldId}-row-${row.draft.id}`;
          const rowQueryId = `${fieldId}-query-${row.draft.id}`;
          const rowPagesId = `${fieldId}-pages-${row.draft.id}`;

          return (
            <li
              key={row.draft.id}
              className="rounded-xl border border-border bg-card p-3 transition-colors"
            >
              <div className="flex items-start gap-3">
                <Checkbox
                  id={rowCheckboxId}
                  checked={row.selected}
                  disabled={!hasMatch || row.status === 'searching' || searchingBatch}
                  onCheckedChange={(checked) => {
                    const nextSelected = checked === true;
                    setRows((prev) =>
                      prev.map((entry, idx) =>
                        idx === rowIndex ? { ...entry, selected: nextSelected } : entry,
                      ),
                    );
                  }}
                  className="mt-1"
                />

                {selectedBook ? (
                  <BookCover
                    title={selectedBook.title}
                    author={selectedBook.author}
                    coverUrl={selectedBook.coverUrl}
                    size="xs"
                  />
                ) : selectedMedia ? (
                  <MediaCover
                    type={selectedMedia.type}
                    title={selectedMedia.title}
                    creator={selectedMedia.creator}
                    coverUrl={selectedMedia.coverUrl}
                    size="xs"
                  />
                ) : (
                  <div className="flex h-16 w-11 shrink-0 items-center justify-center rounded-md border border-border bg-surface-subtle text-muted-foreground">
                    {row.status === 'searching' ? (
                      <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
                    ) : isBook ? (
                      <BookOpen aria-hidden="true" className="h-4 w-4" />
                    ) : row.draft.kind === 'series' ? (
                      <Tv aria-hidden="true" className="h-4 w-4" />
                    ) : (
                      <Film aria-hidden="true" className="h-4 w-4" />
                    )}
                  </div>
                )}

                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <Label
                        htmlFor={rowCheckboxId}
                        className="block cursor-pointer break-words text-sm font-semibold leading-snug text-foreground"
                      >
                        {selectedBook?.title ?? selectedMedia?.title ?? row.draft.title}
                      </Label>
                      <p className="truncate text-xs text-muted-foreground">
                        {selectedBook
                          ? [
                              selectedBook.author,
                              selectedBook.publishYear ? String(selectedBook.publishYear) : null,
                              selectedBook.totalPages ? `${selectedBook.totalPages} p.` : null,
                            ]
                              .filter(Boolean)
                              .join(' · ')
                          : selectedMedia
                            ? [
                                selectedMedia.type === 'movie' ? 'Filme' : 'Série',
                                selectedMedia.releaseYear
                                  ? String(selectedMedia.releaseYear)
                                  : null,
                                selectedMedia.creator,
                                MEDIA_SEARCH_SOURCE_LABELS[selectedMedia.source],
                              ]
                                .filter(Boolean)
                                .join(' · ')
                            : row.draft.author ||
                              (row.draft.releaseYear
                                ? String(row.draft.releaseYear)
                                : row.searchQuery)}
                      </p>
                    </div>

                    <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                      {row.status === 'searching' ? (
                        <Badge variant="secondary">Buscando…</Badge>
                      ) : row.status === 'error' ? (
                        <Badge variant="destructive">Erro</Badge>
                      ) : row.status === 'not_found' ? (
                        <Badge variant="warning">Não encontrado</Badge>
                      ) : row.duplicate ? (
                        <Badge variant="muted">Já na lista</Badge>
                      ) : needsPages ? (
                        <Badge variant="warning">Faltam páginas</Badge>
                      ) : row.status === 'found' ? (
                        <Badge variant="success">Encontrado</Badge>
                      ) : (
                        <Badge variant="muted">Na fila</Badge>
                      )}
                    </div>
                  </div>

                  {row.error ? <p className="text-xs text-destructive">{row.error}</p> : null}

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {selectedBook && !selectedBook.totalPages ? (
                      <div className="flex items-center gap-1.5">
                        <Label htmlFor={rowPagesId} className="text-xs text-muted-foreground">
                          Páginas:
                        </Label>
                        <Input
                          id={rowPagesId}
                          type="number"
                          min={1}
                          max={50000}
                          inputMode="numeric"
                          placeholder="Ex: 250"
                          value={row.customPages}
                          onChange={(event) => {
                            const nextVal = event.target.value;
                            setRows((prev) =>
                              prev.map((entry, idx) =>
                                idx === rowIndex ? { ...entry, customPages: nextVal } : entry,
                              ),
                            );
                          }}
                          className="h-9 w-24 text-base sm:text-xs"
                        />
                      </div>
                    ) : null}

                    {row.status !== 'searching' && row.status !== 'idle' ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="min-h-9 px-2.5 text-xs"
                        disabled={searchingBatch}
                        onClick={() =>
                          setExpandedRowId((current) =>
                            current === row.draft.id ? null : row.draft.id,
                          )
                        }
                      >
                        {isExpanded ? 'Ocultar opções' : hasMatch ? 'Trocar' : 'Buscar manualmente'}
                      </Button>
                    ) : null}
                  </div>
                </div>
              </div>

              {isExpanded ? (
                <div className="mt-3 space-y-2.5 border-t border-border pt-3">
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <Input
                      id={rowQueryId}
                      aria-label={`Pesquisar ${row.draft.title}`}
                      value={row.searchQuery}
                      onChange={(event) => {
                        const nextVal = event.target.value;
                        setRows((prev) =>
                          prev.map((entry, idx) =>
                            idx === rowIndex ? { ...entry, searchQuery: nextVal } : entry,
                          ),
                        );
                      }}
                      placeholder={
                        isBook ? 'Refinar título, autor ou ISBN' : 'Refinar título ou ano'
                      }
                      className="text-base sm:text-sm"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={researchingRowId === row.draft.id}
                      onClick={() => void handleResearchSingleRow(rowIndex)}
                      className="min-h-10 shrink-0 gap-1.5"
                    >
                      {researchingRowId === row.draft.id ? (
                        <Loader2 aria-hidden="true" className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Search aria-hidden="true" className="h-3.5 w-3.5" />
                      )}
                      Buscar
                    </Button>
                  </div>

                  {isBook && row.bookCandidates.length > 0 ? (
                    <div className="space-y-1.5">
                      {row.bookCandidates.map((cand, candIdx) => {
                        const active = row.selectedBookIndex === candIdx;
                        return (
                          <Button
                            key={cand.id}
                            type="button"
                            variant="outline"
                            size="bare"
                            onClick={() => handleSelectBookCandidate(rowIndex, candIdx)}
                            className={cn(
                              'w-full justify-start gap-2.5 rounded-lg p-2 text-left',
                              active && 'border-foreground bg-surface-subtle',
                            )}
                          >
                            <BookCover
                              title={cand.title}
                              author={cand.author}
                              coverUrl={cand.coverUrl}
                              size="xs"
                            />
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-xs font-semibold text-foreground">
                                {cand.title}
                              </p>
                              <p className="truncate text-[11px] text-muted-foreground">
                                {[
                                  cand.author,
                                  cand.publishYear ? String(cand.publishYear) : null,
                                  cand.totalPages ? `${cand.totalPages} p.` : null,
                                  cand.language?.toUpperCase(),
                                ]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </p>
                            </div>
                          </Button>
                        );
                      })}
                    </div>
                  ) : null}

                  {!isBook && row.mediaCandidates.length > 0 ? (
                    <div className="space-y-1.5">
                      {row.mediaCandidates.map((cand, candIdx) => {
                        const active = row.selectedMediaIndex === candIdx;
                        return (
                          <Button
                            key={`${cand.source}-${cand.id}`}
                            type="button"
                            variant="outline"
                            size="bare"
                            onClick={() => handleSelectMediaCandidate(rowIndex, candIdx)}
                            className={cn(
                              'w-full justify-start gap-2.5 rounded-lg p-2 text-left',
                              active && 'border-foreground bg-surface-subtle',
                            )}
                          >
                            <MediaCover
                              type={cand.type}
                              title={cand.title}
                              creator={cand.creator}
                              coverUrl={cand.coverUrl}
                              size="xs"
                            />
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-xs font-semibold text-foreground">
                                {cand.title}
                              </p>
                              <p className="truncate text-[11px] text-muted-foreground">
                                {[
                                  cand.type === 'movie' ? 'Filme' : 'Série',
                                  cand.releaseYear ? String(cand.releaseYear) : null,
                                  cand.creator,
                                  MEDIA_SEARCH_SOURCE_LABELS[cand.source],
                                ]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </p>
                            </div>
                          </Button>
                        );
                      })}
                    </div>
                  ) : null}
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>

      <div className="flex shrink-0 flex-col-reverse gap-2 border-t border-border pb-1 pt-3 sm:flex-row sm:items-center sm:justify-between">
        <Button type="button" variant="outline" disabled={searchingBatch} onClick={handleReset}>
          Voltar
        </Button>
        <Button
          type="button"
          disabled={searchingBatch || stats.selected === 0 || stats.missingPages > 0}
          onClick={() => void handleConfirmImport()}
          className="min-h-10 gap-2"
        >
          Importar {stats.selected} {stats.selected === 1 ? 'item' : 'itens'}
        </Button>
      </div>
    </div>
  );
}
