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
import { Ionicons } from '@expo/vector-icons';
import * as Crypto from 'expo-crypto';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Share, Text, View } from 'react-native';
import { type BookItem, type MediaItem, useBookselfMobile } from '../lib/bookself-context';
import { pickTextFile } from '../lib/file-io';
import { useMobileTheme } from '../lib/theme-provider';
import { MobileCover } from './mobile-cover';
import {
  AlertBanner,
  Badge,
  Button,
  Card,
  Checkbox,
  FilterChip,
  InputField,
  ProgressBar,
  Sheet,
} from './ui';

type ImportRowStatus = 'idle' | 'searching' | 'found' | 'not_found' | 'error';

interface ImportRowState {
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
}

type ImportPhase = 'input' | 'review' | 'saving' | 'done';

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

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

function abortableDelay(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      const err = new Error('The operation was aborted.');
      err.name = 'AbortError';
      reject(err);
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      const err = new Error('The operation was aborted.');
      err.name = 'AbortError';
      reject(err);
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

async function retryOnRateLimit<T>(
  operation: () => Promise<T>,
  options: { maxRetries?: number; signal?: AbortSignal } = {},
): Promise<T> {
  const maxRetries = options.maxRetries ?? 2;
  let attempt = 0;
  for (;;) {
    try {
      return await operation();
    } catch (error) {
      if (isAbortError(error)) throw error;
      const isRateLimited =
        (error instanceof SyncMutationError && error.status === 429) ||
        (error instanceof Error && /\b429\b/.test(error.message));
      if (!isRateLimited || attempt >= maxRetries) {
        throw error;
      }
      const waitSeconds =
        error instanceof SyncMutationError ? Math.max(1, error.retryAfterSeconds ?? 2) : 2;
      attempt += 1;
      await abortableDelay(waitSeconds * 1000, options.signal);
    }
  }
}

async function sha256Hex(value: string): Promise<string> {
  return Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, value);
}

export interface MobileJsonImportSheetProps {
  open: boolean;
  onClose: () => void;
  defaultMode: ImportTargetMode;
  allowModeSwitch?: boolean;
  onImported?: (summaryMessage: string) => void;
}

export function MobileJsonImportSheet({
  open,
  onClose,
  defaultMode,
  allowModeSwitch = false,
  onImported,
}: MobileJsonImportSheetProps) {
  const { colors } = useMobileTheme();
  const {
    books,
    mediaItems,
    addBook,
    addMediaItem,
    readBooksForImport,
    readMediaForImport,
    searchExternalBooks,
    searchExternalMedia,
  } = useBookselfMobile();

  const [mode, setMode] = useState<ImportTargetMode>(defaultMode);
  const [defaultStatus, setDefaultStatus] = useState<MediaStatus>('planned');
  const [rawJson, setRawJson] = useState('');
  const [phase, setPhase] = useState<ImportPhase>('input');
  const [parseError, setParseError] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);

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
    if (!open) {
      abortRef.current?.abort();
      setMode(defaultMode);
      setDefaultStatus('planned');
      setRawJson('');
      setPhase('input');
      setParseError(null);
      setWarnings([]);
      setRows([]);
      setSearchingBatch(false);
      setExpandedRowId(null);
      setResearchingRowId(null);
      setSaveReport(null);
    }
  }, [defaultMode, open]);

  const modeOptions = MODE_OPTIONS_BY_DEFAULT[defaultMode];
  const showModeSwitch = allowModeSwitch && modeOptions.length > 1;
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
              .then((fullBooks) => {
                bookIdentitiesRef.current = buildBookIdentitySet(fullBooks);
              })
              .catch(() => {
                // Keep local snapshot if full list fails.
              })
          : Promise.resolve(),
        needsMedia
          ? readMediaForImport()
              .then((fullMedia) => {
                mediaIdentitiesRef.current = buildMediaIdentitySets(fullMedia);
              })
              .catch(() => {
                // Keep local snapshot if full list fails.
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
          error: 'Digite ao menos 2 caracteres.',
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
        throw new Error('Catálogo de mídias indisponível.');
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

  async function handleAnalyzeAndSearch() {
    setParseError(null);
    setWarnings([]);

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
            errors.push(candidate.title);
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
            errors.push(candidate.title);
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

    setSaveReport({ saved, pending, duplicates, skipped, errors });

    if (saved + pending > 0 && errors.length === 0) {
      onImported?.(summaryMessage);
      onClose();
      return;
    }

    setPhase('done');
    onImported?.(summaryMessage);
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

  const sheetTitle =
    defaultMode === 'book'
      ? 'Importar livros'
      : defaultMode === 'media' || defaultMode === 'movie' || defaultMode === 'series'
        ? 'Importar filmes e séries'
        : 'Importar lista (JSON)';

  return (
    <Sheet open={open} onClose={onClose}>
      <View style={{ gap: 12, flexShrink: 1, minHeight: 0, maxHeight: '100%' }}>
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            flexShrink: 0,
          }}
        >
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={{ fontSize: 18, fontWeight: '700', color: colors.foreground }}>
              {sheetTitle}
            </Text>
            <Text style={{ fontSize: 12, color: colors.mutedForeground }}>
              Cole uma lista JSON para buscar automaticamente no catálogo.
            </Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Fechar importação"
            onPress={onClose}
            style={{
              minWidth: 40,
              minHeight: 40,
              alignItems: 'center',
              justifyContent: 'center',
              borderRadius: 10,
            }}
          >
            <Ionicons name="close" size={22} color={colors.mutedForeground} />
          </Pressable>
        </View>

        <ScrollView
          style={{ flexShrink: 1, minHeight: 0 }}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ gap: 12, paddingBottom: 16 }}
        >
          {phase === 'input' ? (
            <>
              {showModeSwitch ? (
                <View style={{ gap: 6 }}>
                  <Text style={{ fontSize: 12, fontWeight: '600', color: colors.mutedForeground }}>
                    O que você vai importar
                  </Text>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                    {modeOptions.map((option) => (
                      <FilterChip
                        key={option.value}
                        label={option.label}
                        active={mode === option.value}
                        onPress={() => {
                          setMode(option.value);
                          setParseError(null);
                        }}
                      />
                    ))}
                  </View>
                </View>
              ) : null}

              <View style={{ gap: 6 }}>
                <Text style={{ fontSize: 12, fontWeight: '600', color: colors.mutedForeground }}>
                  Status padrão
                </Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                  {statusOptions.map((option) => (
                    <FilterChip
                      key={option.value}
                      label={option.label}
                      active={defaultStatus === option.value}
                      onPress={() => setDefaultStatus(option.value)}
                    />
                  ))}
                </View>
              </View>

              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                <Button
                  label="Exemplo"
                  variant="outline"
                  icon="sparkles-outline"
                  onPress={() => {
                    setRawJson(IMPORT_EXAMPLE_JSON_BY_MODE[mode]);
                    setParseError(null);
                  }}
                />
                <Button
                  label="Prompt IA"
                  variant="outline"
                  icon="share-outline"
                  onPress={() => {
                    void Share.share({ message: buildImportAiPrompt(mode) });
                  }}
                />
                {rawJson.trim() ? (
                  <Button
                    label="Limpar"
                    variant="ghost"
                    icon="trash-outline"
                    onPress={() => {
                      setRawJson('');
                      setParseError(null);
                    }}
                  />
                ) : null}
              </View>

              <InputField
                label="Lista em JSON"
                placeholder={
                  mode === 'book'
                    ? '["Dom Casmurro", {"titulo": "Duna", "autor": "Frank Herbert"}]'
                    : '[{"titulo": "Interestelar", "tipo": "filme", "ano": 2014}, "Dark"]'
                }
                value={rawJson}
                onChangeText={(text) => {
                  setRawJson(text);
                  if (parseError) setParseError(null);
                }}
                multiline
                autoCapitalize="none"
                autoCorrect={false}
                helperText="Segure no campo acima para colar. Aceita até 50 itens e blocos colados de IAs."
                style={{ minHeight: 140, fontFamily: undefined }}
              />

              {parseError ? <AlertBanner tone="error" message={parseError} /> : null}

              <Button
                label="Selecionar arquivo .json"
                icon="document-outline"
                variant="outline"
                fullWidth
                onPress={() => {
                  void pickTextFile(['application/json', 'text/plain'])
                    .then((picked) => {
                      if (!picked) return;
                      setRawJson(picked.content);
                      setParseError(null);
                    })
                    .catch((err) => {
                      setParseError(
                        err instanceof Error
                          ? err.message
                          : 'Não foi possível ler o arquivo JSON selecionado.',
                      );
                    });
                }}
              />

              <Button
                label="Buscar no catálogo"
                icon="search-outline"
                disabled={!rawJson.trim()}
                fullWidth
                onPress={() => void handleAnalyzeAndSearch()}
              />
            </>
          ) : phase === 'saving' ? (
            <Card style={{ gap: 12 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <ActivityIndicator size="small" color={colors.foreground} />
                <Text
                  style={{
                    fontSize: 14,
                    fontWeight: '600',
                    color: colors.foreground,
                    fontVariant: ['tabular-nums'],
                  }}
                >
                  Salvando {saveProgress.current} de {saveProgress.total}...
                </Text>
              </View>
              <ProgressBar
                value={
                  saveProgress.total > 0 ? (saveProgress.current / saveProgress.total) * 100 : 0
                }
                label="Progresso da importação"
              />
            </Card>
          ) : phase === 'done' && saveReport ? (
            <View style={{ gap: 12 }}>
              <AlertBanner
                tone="success"
                title="Importação concluída"
                message={
                  `${saveReport.saved} salvo(s)` +
                  (saveReport.pending > 0 ? ` · ${saveReport.pending} na fila offline` : '') +
                  (saveReport.duplicates > 0 ? ` · ${saveReport.duplicates} já na lista` : '') +
                  (saveReport.skipped > 0 ? ` · ${saveReport.skipped} ignorado(s)` : '') +
                  (saveReport.errors.length > 0
                    ? `. Falha em: ${saveReport.errors.join(', ')}.`
                    : '.')
                }
              />
              <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                <Button label="Importar outra lista" variant="outline" onPress={handleReset} />
                <Button label="Concluir" onPress={onClose} />
              </View>
            </View>
          ) : (
            <>
              <View style={{ gap: 8 }}>
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    flexWrap: 'wrap',
                    gap: 8,
                  }}
                >
                  {searchingBatch ? (
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                      <ActivityIndicator size="small" color={colors.foreground} />
                      <Text
                        style={{
                          fontSize: 13,
                          fontWeight: '600',
                          color: colors.foreground,
                          fontVariant: ['tabular-nums'],
                        }}
                      >
                        Buscando {searchProgress.current} de {searchProgress.total}...
                      </Text>
                    </View>
                  ) : (
                    <Text
                      style={{
                        fontSize: 13,
                        fontWeight: '600',
                        color: colors.foreground,
                        fontVariant: ['tabular-nums'],
                      }}
                    >
                      {stats.found} encontrados
                      {stats.duplicates > 0 ? ` · ${stats.duplicates} já na lista` : ''}
                      {stats.missing > 0 ? ` · ${stats.missing} sem resultado` : ''}
                    </Text>
                  )}

                  <View style={{ flexDirection: 'row', gap: 6 }}>
                    {searchingBatch ? (
                      <Button
                        label="Parar"
                        variant="outline"
                        icon="stop-outline"
                        onPress={() => abortRef.current?.abort()}
                      />
                    ) : stats.pending > 0 || rows.some((r) => r.status === 'error') ? (
                      <Button
                        label="Buscar pendentes"
                        variant="outline"
                        icon="refresh-outline"
                        onPress={() => void runBatchSearch(rows, true)}
                      />
                    ) : null}
                    <Button
                      label="Editar JSON"
                      variant="ghost"
                      disabled={searchingBatch}
                      onPress={handleReset}
                    />
                  </View>
                </View>

                {searchingBatch ? (
                  <ProgressBar
                    value={
                      searchProgress.total > 0
                        ? (searchProgress.current / searchProgress.total) * 100
                        : 0
                    }
                    label="Progresso da busca no catálogo"
                  />
                ) : null}

                {warnings.length > 0 ? (
                  <AlertBanner tone="warning" message={warnings.slice(0, 3).join(' ')} />
                ) : null}

                {stats.missingPages > 0 ? (
                  <AlertBanner
                    tone="warning"
                    message="Preencha o total de páginas dos livros selecionados antes de importar."
                  />
                ) : null}
              </View>

              <View style={{ gap: 10 }}>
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

                  return (
                    <Card key={row.draft.id} style={{ gap: 10, padding: 12 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10 }}>
                        <Checkbox
                          checked={row.selected}
                          disabled={!hasMatch || row.status === 'searching' || searchingBatch}
                          label={row.selected ? '✓' : ''}
                          accessibilityLabel={`Selecionar ${selectedBook?.title ?? selectedMedia?.title ?? row.draft.title}`}
                          onCheckedChange={(checked) => {
                            setRows((prev) =>
                              prev.map((entry, idx) =>
                                idx === rowIndex ? { ...entry, selected: checked } : entry,
                              ),
                            );
                          }}
                          style={{ minWidth: 36, minHeight: 36 }}
                        />

                        {selectedBook ? (
                          <MobileCover
                            type="book"
                            title={selectedBook.title}
                            coverUrl={selectedBook.coverUrl}
                            width={42}
                            height={62}
                          />
                        ) : selectedMedia ? (
                          <MobileCover
                            type={selectedMedia.type}
                            title={selectedMedia.title}
                            coverUrl={selectedMedia.coverUrl}
                            width={42}
                            height={62}
                          />
                        ) : (
                          <View
                            style={{
                              width: 42,
                              height: 62,
                              borderRadius: 8,
                              borderWidth: 1,
                              borderColor: colors.border,
                              backgroundColor: colors.surfaceSubtle,
                              alignItems: 'center',
                              justifyContent: 'center',
                            }}
                          >
                            {row.status === 'searching' ? (
                              <ActivityIndicator size="small" color={colors.mutedForeground} />
                            ) : (
                              <Ionicons
                                name={
                                  isBook
                                    ? 'book-outline'
                                    : row.draft.kind === 'series'
                                      ? 'tv-outline'
                                      : 'film-outline'
                                }
                                size={18}
                                color={colors.mutedForeground}
                              />
                            )}
                          </View>
                        )}

                        <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
                          <Text
                            numberOfLines={2}
                            style={{ fontSize: 14, fontWeight: '600', color: colors.foreground }}
                          >
                            {selectedBook?.title ?? selectedMedia?.title ?? row.draft.title}
                          </Text>
                          <Text
                            numberOfLines={1}
                            style={{ fontSize: 12, color: colors.mutedForeground }}
                          >
                            {selectedBook
                              ? [
                                  selectedBook.author,
                                  selectedBook.publishYear
                                    ? String(selectedBook.publishYear)
                                    : null,
                                  selectedBook.totalPages ? `${selectedBook.totalPages}p` : null,
                                ]
                                  .filter(Boolean)
                                  .join(' · ')
                              : selectedMedia
                                ? [
                                    selectedMedia.type === 'movie' ? 'Filme' : 'Série',
                                    selectedMedia.releaseYear
                                      ? String(selectedMedia.releaseYear)
                                      : null,
                                    MEDIA_SEARCH_SOURCE_LABELS[selectedMedia.source],
                                  ]
                                    .filter(Boolean)
                                    .join(' · ')
                                : row.searchQuery}
                          </Text>

                          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                            {row.status === 'searching' ? (
                              <Badge label="Buscando…" tone="primary" />
                            ) : row.status === 'error' ? (
                              <Badge label="Erro" tone="destructive" />
                            ) : row.status === 'not_found' ? (
                              <Badge label="Não encontrado" tone="warning" />
                            ) : row.duplicate ? (
                              <Badge label="Já na lista" tone="muted" />
                            ) : needsPages ? (
                              <Badge label="Faltam páginas" tone="warning" />
                            ) : row.status === 'found' ? (
                              <Badge label="Encontrado" tone="success" />
                            ) : (
                              <Badge label="Na fila" tone="muted" />
                            )}
                          </View>

                          {row.error ? (
                            <Text style={{ fontSize: 11, color: colors.destructive }}>
                              {row.error}
                            </Text>
                          ) : null}

                          {selectedBook && !selectedBook.totalPages ? (
                            <InputField
                              label="Páginas"
                              placeholder="Ex: 250"
                              keyboardType="number-pad"
                              value={row.customPages}
                              onChangeText={(nextVal) => {
                                setRows((prev) =>
                                  prev.map((entry, idx) =>
                                    idx === rowIndex ? { ...entry, customPages: nextVal } : entry,
                                  ),
                                );
                              }}
                            />
                          ) : null}

                          {row.status !== 'searching' && row.status !== 'idle' ? (
                            <Button
                              label={
                                isExpanded
                                  ? 'Ocultar opções'
                                  : hasMatch
                                    ? 'Trocar'
                                    : 'Buscar manualmente'
                              }
                              variant="ghost"
                              disabled={searchingBatch}
                              onPress={() =>
                                setExpandedRowId((current) =>
                                  current === row.draft.id ? null : row.draft.id,
                                )
                              }
                              style={{ alignSelf: 'flex-start' }}
                            />
                          ) : null}
                        </View>
                      </View>

                      {isExpanded ? (
                        <View
                          style={{
                            borderTopWidth: 1,
                            borderTopColor: colors.border,
                            paddingTop: 10,
                            gap: 8,
                          }}
                        >
                          <InputField
                            label="Refinar busca"
                            value={row.searchQuery}
                            onChangeText={(nextVal) => {
                              setRows((prev) =>
                                prev.map((entry, idx) =>
                                  idx === rowIndex ? { ...entry, searchQuery: nextVal } : entry,
                                ),
                              );
                            }}
                            placeholder={
                              isBook ? 'Título, autor ou ISBN' : 'Título do filme ou série'
                            }
                          />
                          <Button
                            label={
                              researchingRowId === row.draft.id ? 'Buscando...' : 'Buscar novamente'
                            }
                            variant="outline"
                            icon="search-outline"
                            disabled={researchingRowId === row.draft.id}
                            onPress={() => void handleResearchSingleRow(rowIndex)}
                          />

                          {isBook
                            ? row.bookCandidates.map((cand, candIdx) => {
                                const active = row.selectedBookIndex === candIdx;
                                const identity = buildBookImportIdentity(
                                  cand.title,
                                  cand.author,
                                  cand.isbn,
                                );
                                const duplicate = bookIdentitiesRef.current.has(identity);
                                return (
                                  <Pressable
                                    key={cand.id}
                                    accessibilityRole="button"
                                    accessibilityLabel={`Selecionar ${cand.title}`}
                                    onPress={() => {
                                      setRows((prev) =>
                                        prev.map((entry, idx) =>
                                          idx === rowIndex
                                            ? {
                                                ...entry,
                                                selectedBookIndex: candIdx,
                                                duplicate,
                                                selected: !duplicate,
                                                customPages: cand.totalPages
                                                  ? String(cand.totalPages)
                                                  : entry.customPages,
                                              }
                                            : entry,
                                        ),
                                      );
                                    }}
                                    style={{
                                      flexDirection: 'row',
                                      alignItems: 'center',
                                      gap: 8,
                                      padding: 8,
                                      borderRadius: 10,
                                      borderWidth: 1,
                                      borderColor: active ? colors.foreground : colors.border,
                                      backgroundColor: active ? colors.surfaceSubtle : colors.card,
                                    }}
                                  >
                                    <MobileCover
                                      type="book"
                                      title={cand.title}
                                      coverUrl={cand.coverUrl}
                                      width={34}
                                      height={50}
                                    />
                                    <View style={{ flex: 1, minWidth: 0 }}>
                                      <Text
                                        numberOfLines={1}
                                        style={{
                                          fontSize: 12,
                                          fontWeight: '600',
                                          color: colors.foreground,
                                        }}
                                      >
                                        {cand.title}
                                      </Text>
                                      <Text
                                        numberOfLines={1}
                                        style={{ fontSize: 11, color: colors.mutedForeground }}
                                      >
                                        {[
                                          cand.author,
                                          cand.publishYear ? String(cand.publishYear) : null,
                                          cand.totalPages ? `${cand.totalPages}p` : null,
                                        ]
                                          .filter(Boolean)
                                          .join(' · ')}
                                      </Text>
                                    </View>
                                  </Pressable>
                                );
                              })
                            : row.mediaCandidates.map((cand, candIdx) => {
                                const active = row.selectedMediaIndex === candIdx;
                                const duplicate = isMediaDuplicate(
                                  cand,
                                  mediaIdentitiesRef.current,
                                );
                                return (
                                  <Pressable
                                    key={`${cand.source}-${cand.id}`}
                                    accessibilityRole="button"
                                    accessibilityLabel={`Selecionar ${cand.title}`}
                                    onPress={() => {
                                      setRows((prev) =>
                                        prev.map((entry, idx) =>
                                          idx === rowIndex
                                            ? {
                                                ...entry,
                                                selectedMediaIndex: candIdx,
                                                duplicate,
                                                selected: !duplicate,
                                              }
                                            : entry,
                                        ),
                                      );
                                    }}
                                    style={{
                                      flexDirection: 'row',
                                      alignItems: 'center',
                                      gap: 8,
                                      padding: 8,
                                      borderRadius: 10,
                                      borderWidth: 1,
                                      borderColor: active ? colors.foreground : colors.border,
                                      backgroundColor: active ? colors.surfaceSubtle : colors.card,
                                    }}
                                  >
                                    <MobileCover
                                      type={cand.type}
                                      title={cand.title}
                                      coverUrl={cand.coverUrl}
                                      width={34}
                                      height={50}
                                    />
                                    <View style={{ flex: 1, minWidth: 0 }}>
                                      <Text
                                        numberOfLines={1}
                                        style={{
                                          fontSize: 12,
                                          fontWeight: '600',
                                          color: colors.foreground,
                                        }}
                                      >
                                        {cand.title}
                                      </Text>
                                      <Text
                                        numberOfLines={1}
                                        style={{ fontSize: 11, color: colors.mutedForeground }}
                                      >
                                        {[
                                          cand.type === 'movie' ? 'Filme' : 'Série',
                                          cand.releaseYear ? String(cand.releaseYear) : null,
                                          MEDIA_SEARCH_SOURCE_LABELS[cand.source],
                                        ]
                                          .filter(Boolean)
                                          .join(' · ')}
                                      </Text>
                                    </View>
                                  </Pressable>
                                );
                              })}
                        </View>
                      ) : null}
                    </Card>
                  );
                })}
              </View>

              <View style={{ flexDirection: 'row', gap: 8, paddingTop: 4 }}>
                <Button
                  label="Voltar"
                  variant="outline"
                  disabled={searchingBatch}
                  onPress={handleReset}
                />
                <View style={{ flex: 1 }}>
                  <Button
                    label={`Importar ${stats.selected} ${stats.selected === 1 ? 'item' : 'itens'}`}
                    disabled={searchingBatch || stats.selected === 0 || stats.missingPages > 0}
                    fullWidth
                    onPress={() => void handleConfirmImport()}
                  />
                </View>
              </View>
            </>
          )}
        </ScrollView>
      </View>
    </Sheet>
  );
}
