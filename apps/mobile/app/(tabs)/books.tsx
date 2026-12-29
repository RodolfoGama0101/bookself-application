import { Ionicons } from '@expo/vector-icons';
import {
  BOOK_FORMAT_LABELS,
  BOOK_SHELF_SORT_LABELS,
  BOOK_STATUS_LABELS as STATUS_LABELS,
  type BookFormat,
  type BookShelfSort,
  buildDeleteBookCopy,
  calculateBookProgress,
  createBookSchema,
  extractApiErrorMessage,
  getStatusTone,
  type GoogleBookSuggestion,
  type MediaStatus,
  sortBooks,
} from '@bookself/shared';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { type Href, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { MobileBookDetailSheet } from '../../src/components/mobile-book-detail-sheet';
import { MobileBookQuotesModal } from '../../src/components/mobile-book-quotes-modal';
import { MobileCover } from '../../src/components/mobile-cover';
import { MobileJsonImportSheet } from '../../src/components/mobile-json-import-sheet';
import { MobileRankingView } from '../../src/components/mobile-ranking-view';
import { MobileItemSyncBadge, SyncStatusCard } from '../../src/components/sync-status-card';
import {
  AlertBanner,
  Badge,
  Button,
  EmptyState,
  FilterChip,
  FilterList,
  InputField,
  PageHeader,
  ProgressBar,
  Screen,
  ScreenList,
  SegmentedControl,
  Sheet,
  showAlertDialog,
  SkeletonBox,
} from '../../src/components/ui';
import { type BookItem, useBookselfMobile } from '../../src/lib/bookself-context';
import { useMobileTheme } from '../../src/lib/theme-provider';

const FILTER_STATUS_LABELS: Record<'all' | MediaStatus, string> = {
  all: 'Todos',
  in_progress: 'Lendo',
  planned: 'Quero ler',
  completed: 'Concluídos',
  paused: 'Pausados',
  dropped: 'Abandonados',
};

export default function BooksTabScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{
    book?: string | string[];
    bookId?: string | string[];
    new?: string | string[];
  }>();
  const rawBookParam = params.book ?? params.bookId;
  const targetBookId = Array.isArray(rawBookParam) ? rawBookParam[0] : rawBookParam;
  const openNewParam = Array.isArray(params.new) ? params.new[0] : params.new;
  const {
    books,
    booksSummary,
    booksFilter,
    booksHasMore,
    booksLoading,
    booksLoadingMore,
    booksError,
    collections,
    ensureBooksLoaded,
    ensureCollectionsLoaded,
    setBooksFilter,
    loadMoreBooks,
    retryBooks,
    addBook,
    updateBookPatch,
    advancePages,
    markCompleted,
    deleteBook,
    getItemSyncState,
    searchExternalBooks,
  } = useBookselfMobile();

  useEffect(() => {
    void ensureBooksLoaded();
    void ensureCollectionsLoaded();
  }, [ensureBooksLoaded, ensureCollectionsLoaded]);

  const { colors } = useMobileTheme();

  const [searchInput, setSearchInput] = useState(booksFilter.query);
  const [viewMode, setViewMode] = useState<'shelf' | 'rankings'>('shelf');
  const [sortBy, setSortBy] = useState<BookShelfSort>('updated_desc');
  const [showFiltersSheet, setShowFiltersSheet] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [showImportSheet, setShowImportSheet] = useState(false);
  const [detailBookId, setDetailBookId] = useState<string | null>(null);
  const [quotesBookId, setQuotesBookId] = useState<string | null>(null);
  const openedParamRef = useRef<string | null>(null);

  useEffect(() => {
    if (!targetBookId || openedParamRef.current === targetBookId) return;
    if (books.some((item) => item.id === targetBookId)) {
      openedParamRef.current = targetBookId;
      setDetailBookId(targetBookId);
    }
  }, [books, targetBookId]);

  useEffect(() => {
    if (openNewParam === '1') {
      setShowForm(true);
    }
  }, [openNewParam]);

  useEffect(() => {
    setSearchInput(booksFilter.query);
  }, [booksFilter.query]);

  useEffect(() => {
    if (searchInput === booksFilter.query) return;
    const timer = setTimeout(() => {
      setBooksFilter({ query: searchInput });
    }, 300);
    return () => clearTimeout(timer);
  }, [booksFilter.query, searchInput, setBooksFilter]);

  const [title, setTitle] = useState('');
  const [author, setAuthor] = useState('');
  const [currentPage, setCurrentPage] = useState('0');
  const [totalPages, setTotalPages] = useState('250');
  const [status, setStatus] = useState<MediaStatus>('in_progress');
  const [format, setFormat] = useState<BookFormat>('physical');
  const [publisher, setPublisher] = useState('');
  const [isbn, setIsbn] = useState('');
  const [coverUrl, setCoverUrl] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const [gbQuery, setGbQuery] = useState('');
  const [showScanner, setShowScanner] = useState(false);
  const [cameraPermission, requestCameraPermission] = useCameraPermissions();
  const scanLocked = useRef(false);
  const [gbLoading, setGbLoading] = useState(false);
  const [gbError, setGbError] = useState<string | null>(null);
  const [gbResults, setGbResults] = useState<GoogleBookSuggestion[]>([]);
  const [savingBook, setSavingBook] = useState(false);
  const [actionBanner, setActionBanner] = useState<{
    tone: 'success' | 'warning' | 'destructive';
    message: string;
  } | null>(null);
  const deletingBookRef = useRef<string | null>(null);

  const detailBook = useMemo(
    () => (detailBookId ? (books.find((item) => item.id === detailBookId) ?? null) : null),
    [books, detailBookId],
  );

  const quotesBook = useMemo(
    () => (quotesBookId ? (books.find((item) => item.id === quotesBookId) ?? null) : null),
    [books, quotesBookId],
  );

  async function executeDeleteBook(bookId: string) {
    if (deletingBookRef.current === bookId) return;
    deletingBookRef.current = bookId;
    try {
      const outcome = await deleteBook(bookId);
      if (detailBookId === bookId) {
        setDetailBookId(null);
      }
      if (quotesBookId === bookId) {
        setQuotesBookId(null);
      }
      setActionBanner({
        tone: outcome.status === 'queued' ? 'warning' : 'success',
        message:
          outcome.status === 'queued'
            ? 'Exclusão salva na fila pendente para envio ao reconectar.'
            : 'Livro excluído da sua estante.',
      });
    } catch (err) {
      Alert.alert('Erro', extractApiErrorMessage(err, 'Não foi possível excluir o livro.'));
    } finally {
      if (deletingBookRef.current === bookId) {
        deletingBookRef.current = null;
      }
    }
  }

  function confirmDeleteBook(item: BookItem) {
    if (deletingBookRef.current === item.id) return;
    const copy = buildDeleteBookCopy({
      title: item.title,
      author: item.details.author,
      currentPage: item.details.currentPage,
      totalPages: item.details.totalPages,
      rating: item.rating ?? null,
      hasNotes: item.notes.trim().length > 0,
    });
    showAlertDialog(copy, () => void executeDeleteBook(item.id));
  }

  const totalBooksCount = booksSummary?.total ?? books.length;
  const readingBooksCount =
    booksSummary?.inProgress ?? books.filter((book) => book.status === 'in_progress').length;
  const completedBooksCount =
    booksSummary?.completed ?? books.filter((book) => book.status === 'completed').length;
  const plannedBooksCount =
    booksSummary?.planned ?? books.filter((book) => book.status === 'planned').length;

  const statusCounts = useMemo<Record<'all' | MediaStatus, number | null>>(() => {
    const allLoadedUnfiltered =
      !booksHasMore &&
      booksFilter.status === 'all' &&
      booksFilter.query.trim() === '' &&
      booksFilter.tag.trim() === '' &&
      booksFilter.collectionId.trim() === '';

    if (allLoadedUnfiltered) {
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
    }

    if (booksSummary) {
      return {
        all: booksSummary.total,
        in_progress: readingBooksCount,
        planned: plannedBooksCount,
        completed: completedBooksCount,
        paused: null,
        dropped: null,
      };
    }

    return {
      all: null,
      in_progress: null,
      planned: null,
      completed: null,
      paused: null,
      dropped: null,
    };
  }, [
    books,
    booksFilter.collectionId,
    booksFilter.query,
    booksFilter.status,
    booksFilter.tag,
    booksHasMore,
    booksSummary,
    completedBooksCount,
    plannedBooksCount,
    readingBooksCount,
  ]);

  const hasActiveFilter =
    booksFilter.status !== 'all' ||
    booksFilter.query.trim().length > 0 ||
    booksFilter.tag.trim().length > 0 ||
    booksFilter.collectionId.trim().length > 0;

  const hasExtraSheetFilter = sortBy !== 'updated_desc' || booksFilter.collectionId !== '';

  async function openScannerFromSearchOrForm() {
    if (showScanner) {
      setShowScanner(false);
      return;
    }
    const granted = cameraPermission?.granted || (await requestCameraPermission()).granted;
    if (!granted) {
      setShowForm(true);
      setGbError('Sem acesso à câmera. Digite o ISBN no campo de busca.');
      return;
    }
    setGbError(null);
    scanLocked.current = false;
    setShowForm(true);
    setShowScanner(true);
  }

  async function handleSearchGoogleBooks(query = gbQuery) {
    setGbError(null);
    if (query.trim().length < 2) {
      setGbError('Digite ao menos 2 caracteres para buscar livros ou ISBN.');
      return;
    }

    setGbLoading(true);
    try {
      const results = await searchExternalBooks(query);
      setGbResults(results);
      if (results.length === 0) {
        setGbError('Nenhum resultado encontrado no catálogo.');
      }
    } catch (err) {
      setGbError(err instanceof Error ? err.message : 'Erro ao buscar no catálogo de livros');
    } finally {
      setGbLoading(false);
    }
  }

  function applySuggestion(item: GoogleBookSuggestion) {
    setTitle(item.title);
    setAuthor(item.author);
    if (item.totalPages) setTotalPages(String(item.totalPages));
    setPublisher(item.publisher ?? '');
    setIsbn(item.isbn ?? '');
    setCoverUrl(item.coverUrl ?? '');
    setGbResults([]);
    setGbError(null);
  }

  async function handleAddBook() {
    setFormError(null);
    const parsed = createBookSchema.safeParse({
      title,
      author,
      totalPages: Number(totalPages),
      currentPage: Math.max(0, Math.min(Number(totalPages) || 0, Number(currentPage) || 0)),
      status,
      format,
      publisher: publisher.trim() || null,
      isbn: isbn.trim() || null,
      coverUrl: coverUrl.trim() || null,
    });

    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message ?? 'Dados inválidos');
      return;
    }

    setSavingBook(true);
    try {
      const outcome = await addBook(parsed.data);
      const savedTitle = parsed.data.title;
      setTitle('');
      setAuthor('');
      setCurrentPage('0');
      setTotalPages('250');
      setStatus('in_progress');
      setFormat('physical');
      setPublisher('');
      setIsbn('');
      setCoverUrl('');
      setGbQuery('');
      setGbResults([]);
      setShowScanner(false);
      setShowForm(false);
      setActionBanner({
        tone: outcome.status === 'queued' ? 'warning' : 'success',
        message:
          outcome.status === 'queued'
            ? `Livro "${savedTitle}" salvo como pendente (será sincronizado ao reconectar).`
            : `Livro "${savedTitle}" salvo na estante.`,
      });
    } catch (err) {
      setFormError(extractApiErrorMessage(err, 'Não foi possível salvar o livro.'));
    } finally {
      setSavingBook(false);
    }
  }

  async function runBookAction(
    label: string,
    action: () => Promise<{ status: 'saved' | 'queued' }>,
  ): Promise<boolean> {
    try {
      const outcome = await action();
      setActionBanner({
        tone: outcome.status === 'queued' ? 'warning' : 'success',
        message:
          outcome.status === 'queued'
            ? `${label} salvo na fila pendente (aguardando rede).`
            : `${label} confirmado.`,
      });
      return true;
    } catch (err) {
      const msg = extractApiErrorMessage(err, `Não foi possível concluir: ${label}.`);
      setActionBanner({ tone: 'destructive', message: msg });
      Alert.alert('Erro ao salvar', msg, [
        { text: 'Fechar', style: 'cancel' },
        { text: 'Tentar novamente', onPress: () => void runBookAction(label, action) },
      ]);
      return false;
    }
  }

  function renderBook({ item }: { item: BookItem }) {
    const progress = calculateBookProgress(item.details.currentPage, item.details.totalPages);
    const tone = getStatusTone(item.status);
    const syncState = getItemSyncState('book', item.id);

    return (
      <View
        style={{
          marginBottom: 12,
          borderRadius: 16,
          borderWidth: StyleSheet.hairlineWidth,
          borderColor: colors.border,
          backgroundColor: colors.card,
          padding: 14,
          gap: 12,
        }}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Ver detalhes de ${item.title}`}
          onPress={() => setDetailBookId(item.id)}
          style={({ pressed }) => ({
            flexDirection: 'row',
            alignItems: 'center',
            gap: 12,
            minWidth: 0,
            opacity: pressed ? 0.78 : 1,
          })}
        >
          <MobileCover
            type="book"
            title={item.title}
            coverUrl={item.coverUrl}
            width={56}
            height={84}
          />

          <View style={{ flex: 1, minWidth: 0, gap: 5 }}>
            <Text
              numberOfLines={2}
              style={{
                fontSize: 15,
                lineHeight: 20,
                fontWeight: '600',
                color: colors.foreground,
              }}
            >
              {item.title}
            </Text>

            <Text numberOfLines={1} style={{ fontSize: 13, color: colors.mutedForeground }}>
              {item.details.author}
            </Text>

            <View
              style={{
                flexDirection: 'row',
                flexWrap: 'wrap',
                alignItems: 'center',
                gap: 6,
              }}
            >
              <Badge label={STATUS_LABELS[item.status]} tone={tone} />
              {item.rating ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}>
                  <Ionicons name="star" size={12} color={colors.warning} accessible={false} />
                  <Text
                    style={{
                      fontSize: 12,
                      fontWeight: '600',
                      color: colors.foreground,
                      fontVariant: ['tabular-nums'],
                    }}
                  >
                    {item.rating}
                  </Text>
                </View>
              ) : null}
              <MobileItemSyncBadge state={syncState} />
            </View>

            <View style={{ gap: 4, marginTop: 2 }}>
              <ProgressBar
                value={progress.percentage}
                label={`Progresso de ${item.title}`}
                valueText={`Página ${progress.currentPage} de ${progress.totalPages} (${progress.percentage}%)`}
                tone="success"
                height={5}
              />
              {item.status === 'completed' ? (
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
                  <Text
                    style={{
                      fontSize: 11,
                      color: colors.mutedForeground,
                      fontVariant: ['tabular-nums'],
                    }}
                  >
                    {progress.currentPage} / {progress.totalPages} págs
                  </Text>
                  <Text
                    style={{
                      fontSize: 11,
                      fontWeight: '600',
                      color: colors.success,
                      fontVariant: ['tabular-nums'],
                    }}
                  >
                    {progress.percentage}%
                  </Text>
                </View>
              ) : null}
            </View>
          </View>
        </Pressable>

        {item.status !== 'completed' ? (
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              borderTopWidth: StyleSheet.hairlineWidth,
              borderTopColor: colors.border,
              paddingTop: 10,
            }}
          >
            <Text
              numberOfLines={1}
              style={{
                flex: 1,
                fontSize: 12,
                color: colors.mutedForeground,
                fontVariant: ['tabular-nums'],
              }}
            >
              <Text style={{ fontWeight: '500', color: colors.foreground }}>
                {progress.currentPage} / {progress.totalPages} págs
              </Text>
              {' · '}
              {progress.percentage}%
            </Text>
            <Button
              label="+10 págs"
              testID="book-advance-pages"
              accessibilityLabel={`Avançar 10 páginas em ${item.title}`}
              variant="secondary"
              size="sm"
              style={{ flexShrink: 0, paddingHorizontal: 12 }}
              onPress={() =>
                void runBookAction('Avanço de páginas', () => advancePages(item.id, 10))
              }
            />
          </View>
        ) : null}
      </View>
    );
  }

  const displayedBooks = useMemo(() => sortBooks(books, sortBy), [books, sortBy]);
  const rankingCandidates = useMemo(
    () =>
      books
        .filter((b) => b.status === 'completed')
        .map((b) => ({
          id: b.id,
          title: b.title,
          subtitle: b.details.author,
          coverUrl: b.coverUrl ?? null,
        })),
    [books],
  );

  return (
    <Screen>
      <View style={{ flex: 1 }}>
        <ScreenList
          data={viewMode === 'rankings' ? [] : displayedBooks}
          initialNumToRender={8}
          windowSize={5}
          refreshing={booksLoading && books.length > 0}
          onRefresh={() => {
            void retryBooks();
          }}
          keyExtractor={(item) => item.id}
          renderItem={renderBook}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          automaticallyAdjustKeyboardInsets
          ListHeaderComponent={
            <View style={{ gap: 12, marginBottom: 14 }}>
              <PageHeader
                title="Livros"
                description={`${totalBooksCount} ${totalBooksCount === 1 ? 'livro' : 'livros'} · ${readingBooksCount} lendo`}
                action={
                  <>
                    <Button
                      accessibilityLabel="Programar alertas de leitura"
                      icon="notifications-outline"
                      size="icon"
                      variant="outline"
                      onPress={() =>
                        router.navigate('/(tabs)/account?sheet=reminders' as unknown as Href)
                      }
                    />
                    <Button
                      accessibilityLabel="Importar livros"
                      testID="book-import"
                      icon="cloud-upload-outline"
                      size="icon"
                      variant="outline"
                      onPress={() => setShowImportSheet(true)}
                    />
                    <Button
                      label="Novo"
                      testID="book-new"
                      accessibilityLabel="Novo livro"
                      icon="add"
                      size="sm"
                      variant="primary"
                      onPress={() => setShowForm(true)}
                    />
                  </>
                }
              />

              <SegmentedControl
                role="tab"
                label="Modo de visualização"
                value={viewMode}
                onValueChange={setViewMode}
                options={[
                  { value: 'shelf', label: 'Estante', icon: 'library-outline' },
                  { value: 'rankings', label: 'Ranking', icon: 'trophy-outline' },
                ]}
              />

              {viewMode === 'rankings' ? (
                <MobileRankingView
                  mediaType="book"
                  candidates={rankingCandidates}
                  onOpenItem={(itemId) => setDetailBookId(itemId)}
                />
              ) : null}

              {viewMode === 'shelf' ? (
                <>
                  {actionBanner ? (
                    <AlertBanner
                      tone={actionBanner.tone === 'destructive' ? 'error' : actionBanner.tone}
                      message={actionBanner.message}
                      onDismiss={() => setActionBanner(null)}
                    />
                  ) : null}

                  <SyncStatusCard compact />

                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <View style={{ flex: 1 }}>
                      <InputField
                        icon="search-outline"
                        placeholder="Buscar por título ou autor..."
                        value={searchInput}
                        onChangeText={setSearchInput}
                        rightAdornment={
                          Platform.OS !== 'web' ? (
                            <Pressable
                              accessibilityRole="button"
                              accessibilityLabel="Escanear código de barras ISBN"
                              onPress={() => void openScannerFromSearchOrForm()}
                              style={{
                                width: 38,
                                height: 38,
                                alignItems: 'center',
                                justifyContent: 'center',
                                borderRadius: 10,
                              }}
                            >
                              <Ionicons
                                name="barcode-outline"
                                size={20}
                                color={colors.mutedForeground}
                                accessible={false}
                              />
                            </Pressable>
                          ) : null
                        }
                      />
                    </View>

                    <View>
                      <Button
                        accessibilityLabel="Ordenar e filtrar por coleção"
                        icon="options-outline"
                        size="icon"
                        variant={hasExtraSheetFilter ? 'primary' : 'outline'}
                        onPress={() => setShowFiltersSheet(true)}
                      />
                      {hasExtraSheetFilter ? (
                        <View
                          pointerEvents="none"
                          style={{
                            position: 'absolute',
                            top: 4,
                            right: 4,
                            width: 8,
                            height: 8,
                            borderRadius: 4,
                            backgroundColor: colors.success,
                          }}
                        />
                      ) : null}
                    </View>
                  </View>

                  <FilterList bleed>
                    {(
                      ['all', 'in_progress', 'planned', 'completed', 'paused', 'dropped'] as const
                    ).map((s) => {
                      const count = statusCounts[s];
                      const baseLabel = FILTER_STATUS_LABELS[s];
                      const chipLabel = count !== null ? `${baseLabel} (${count})` : baseLabel;
                      return (
                        <FilterChip
                          key={s}
                          label={chipLabel}
                          active={booksFilter.status === s}
                          onPress={() => setBooksFilter({ status: s })}
                        />
                      );
                    })}
                  </FilterList>

                  {booksError && books.length > 0 ? (
                    <AlertBanner
                      tone="error"
                      message={booksError}
                      actionLabel="Tentar novamente"
                      onAction={retryBooks}
                    />
                  ) : null}
                </>
              ) : null}
            </View>
          }
          ListEmptyComponent={
            viewMode === 'rankings' ? null : booksLoading ? (
              <View style={{ gap: 10, paddingVertical: 8 }}>
                <SkeletonBox height={108} borderRadius={16} />
                <SkeletonBox height={108} borderRadius={16} />
                <SkeletonBox height={108} borderRadius={16} />
              </View>
            ) : booksError ? (
              <EmptyState
                icon="library-outline"
                title="Não foi possível carregar sua estante"
                description={booksError}
                actionLabel="Tentar novamente"
                onAction={retryBooks}
              />
            ) : booksHasMore ? (
              <EmptyState
                icon="library-outline"
                title="Nenhum livro nesta fatia"
                description="Continue a busca para verificar os próximos registros da estante."
                actionLabel={booksLoadingMore ? 'Buscando...' : 'Continuar busca'}
                onAction={() => void loadMoreBooks()}
              />
            ) : (
              <EmptyState
                icon="library-outline"
                title="Nenhum livro encontrado"
                description={
                  hasActiveFilter
                    ? 'Ajuste sua busca ou os filtros para ver mais livros.'
                    : 'Adicione um livro pelo botão Novo usando o Google Books ou código ISBN.'
                }
                {...(hasActiveFilter
                  ? {
                      actionLabel: 'Limpar filtros',
                      onAction: () => {
                        setSearchInput('');
                        setBooksFilter({ status: 'all', query: '', tag: '', collectionId: '' });
                      },
                    }
                  : {})}
              />
            )
          }
          ListFooterComponent={
            viewMode === 'shelf' && books.length > 0 ? (
              <View style={{ paddingTop: 8, alignItems: 'center', gap: 8 }}>
                {booksHasMore ? (
                  <Button
                    label={booksLoadingMore ? 'Carregando...' : 'Carregar mais livros'}
                    variant="outline"
                    disabled={booksLoadingMore}
                    onPress={() => void loadMoreBooks()}
                  />
                ) : (
                  <Text
                    style={{
                      fontSize: 12,
                      color: colors.mutedForeground,
                      fontVariant: ['tabular-nums'],
                    }}
                  >
                    {books.length} {books.length === 1 ? 'livro exibido' : 'livros exibidos'}
                  </Text>
                )}
              </View>
            ) : undefined
          }
        />
      </View>

      {/* Sort & Collection Filter Sheet */}
      <Sheet open={showFiltersSheet} onClose={() => setShowFiltersSheet(false)}>
        <ScrollView
          style={{ flexShrink: 1, minHeight: 0 }}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ gap: 16, paddingBottom: 16 }}
        >
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
            }}
          >
            <Text style={{ fontSize: 18, fontWeight: '700', color: colors.foreground }}>
              Ordenar e filtrar
            </Text>
            <Button
              size="icon"
              variant="ghost"
              icon="close"
              accessibilityLabel="Fechar filtros"
              onPress={() => setShowFiltersSheet(false)}
            />
          </View>

          <View style={{ gap: 8 }}>
            <Text style={{ fontSize: 13, fontWeight: '600', color: colors.foreground }}>
              Ordenação
            </Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {(Object.keys(BOOK_SHELF_SORT_LABELS) as BookShelfSort[]).map((option) => (
                <FilterChip
                  key={option}
                  label={BOOK_SHELF_SORT_LABELS[option]}
                  active={sortBy === option}
                  onPress={() => setSortBy(option)}
                />
              ))}
            </View>
          </View>

          {collections.length > 0 ? (
            <View style={{ gap: 8 }}>
              <Text style={{ fontSize: 13, fontWeight: '600', color: colors.foreground }}>
                Coleção
              </Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                <FilterChip
                  label="Todas"
                  active={booksFilter.collectionId === ''}
                  onPress={() => setBooksFilter({ collectionId: '' })}
                />
                {collections
                  .filter(
                    (col) => col.allowedTypes.length === 0 || col.allowedTypes.includes('book'),
                  )
                  .map((col) => (
                    <FilterChip
                      key={col.id}
                      label={`${col.name} (${col.itemCount})`}
                      active={booksFilter.collectionId === col.id}
                      onPress={() => setBooksFilter({ collectionId: col.id })}
                    />
                  ))}
              </View>
            </View>
          ) : null}

          <View style={{ flexDirection: 'row', gap: 8 }}>
            {hasExtraSheetFilter ? (
              <Button
                label="Limpar"
                variant="outline"
                style={{ flex: 1 }}
                onPress={() => {
                  setSortBy('updated_desc');
                  setBooksFilter({ collectionId: '' });
                }}
              />
            ) : null}
            <Button
              label="Aplicar"
              style={{ flex: 1 }}
              onPress={() => setShowFiltersSheet(false)}
            />
          </View>
        </ScrollView>
      </Sheet>

      <MobileBookDetailSheet
        book={detailBook}
        open={detailBook !== null}
        onClose={() => setDetailBookId(null)}
        syncState={detailBook ? getItemSyncState('book', detailBook.id) : undefined}
        onQuickUpdate={async (book, patch, label) => {
          return runBookAction(label, () => updateBookPatch(book.id, patch));
        }}
        onAdvancePages={async (book, delta) => {
          await runBookAction(`+${delta} págs`, () => advancePages(book.id, delta));
        }}
        onMarkCompleted={async (book) => {
          await runBookAction('Conclusão do livro', () => markCompleted(book.id));
        }}
        onOpenQuotes={(book) => setQuotesBookId(book.id)}
        onRequestDelete={(book) => {
          setDetailBookId(null);
          confirmDeleteBook(book);
        }}
        onBanner={setActionBanner}
      />

      <Sheet
        open={showForm}
        onClose={() => {
          setShowScanner(false);
          setShowForm(false);
        }}
      >
        <View style={{ gap: 12, flexShrink: 1, minHeight: 0, maxHeight: '100%' }}>
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
              flexShrink: 0,
            }}
          >
            <Text style={{ fontSize: 18, fontWeight: '700', color: colors.foreground }}>
              Adicionar livro
            </Text>
            <Button
              size="icon"
              variant="ghost"
              icon="close"
              accessibilityLabel="Fechar formulário de livro"
              onPress={() => {
                setShowScanner(false);
                setShowForm(false);
              }}
            />
          </View>

          <ScrollView
            style={{ flexShrink: 1, minHeight: 0 }}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
          >
            <View style={{ gap: 12, paddingBottom: 16 }}>
              <View
                style={{
                  gap: 8,
                  borderRadius: 14,
                  borderWidth: StyleSheet.hairlineWidth,
                  borderColor: colors.border,
                  backgroundColor: colors.surfaceSubtle,
                  padding: 12,
                }}
              >
                <Text style={{ fontSize: 13, fontWeight: '600', color: colors.foreground }}>
                  Buscar no Google Books ou ISBN
                </Text>

                <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
                  <View style={{ flex: 1 }}>
                    <InputField
                      icon="search-outline"
                      placeholder="Título, autor ou ISBN..."
                      value={gbQuery}
                      onChangeText={setGbQuery}
                    />
                  </View>
                  <Button
                    label={gbLoading ? '...' : 'Buscar'}
                    variant="secondary"
                    disabled={gbLoading}
                    onPress={() => void handleSearchGoogleBooks()}
                  />
                </View>

                {Platform.OS !== 'web' ? (
                  <Button
                    label={showScanner ? 'Fechar câmera' : 'Ler ISBN pela câmera'}
                    icon="barcode-outline"
                    variant="outline"
                    disabled={gbLoading}
                    onPress={() => void openScannerFromSearchOrForm()}
                  />
                ) : null}

                {showScanner ? (
                  <CameraView
                    accessibilityLabel="Aponte a câmera para o código de barras ISBN"
                    style={{ height: 220, overflow: 'hidden', borderRadius: 12 }}
                    barcodeScannerSettings={{ barcodeTypes: ['ean13'] }}
                    onBarcodeScanned={({ data }) => {
                      if (scanLocked.current || !/^(978|979)\d{10}$/.test(data)) return;
                      scanLocked.current = true;
                      setShowScanner(false);
                      setGbQuery(data);
                      void handleSearchGoogleBooks('isbn:' + data);
                    }}
                  />
                ) : null}

                {gbError ? (
                  <Text style={{ fontSize: 12, color: colors.destructive }}>{gbError}</Text>
                ) : null}

                {gbResults.length > 0 ? (
                  <ScrollView
                    style={{ maxHeight: 190 }}
                    nestedScrollEnabled
                    showsVerticalScrollIndicator={false}
                  >
                    <View style={{ gap: 8 }}>
                      {gbResults.map((item) => (
                        <Pressable
                          key={item.id}
                          accessibilityRole="button"
                          accessibilityLabel={`${item.title}, ${item.author}`}
                          accessibilityHint="Preenche o formulário com este livro"
                          onPress={() => applySuggestion(item)}
                          style={({ pressed }) => ({
                            flexDirection: 'row',
                            alignItems: 'center',
                            gap: 10,
                            borderRadius: 12,
                            borderWidth: StyleSheet.hairlineWidth,
                            borderColor: colors.border,
                            backgroundColor: colors.card,
                            padding: 8,
                            opacity: pressed ? 0.78 : 1,
                          })}
                        >
                          <MobileCover
                            type="book"
                            title={item.title}
                            coverUrl={item.coverUrl}
                            width={38}
                            height={56}
                          />
                          <View style={{ flex: 1 }}>
                            <Text
                              numberOfLines={1}
                              style={{
                                fontSize: 13,
                                fontWeight: '600',
                                color: colors.foreground,
                              }}
                            >
                              {item.title}
                            </Text>
                            <Text
                              numberOfLines={1}
                              style={{ fontSize: 12, color: colors.mutedForeground }}
                            >
                              {item.author}
                            </Text>
                            {item.totalPages ? (
                              <Text
                                style={{
                                  fontSize: 11,
                                  color: colors.mutedForeground,
                                  marginTop: 2,
                                  fontVariant: ['tabular-nums'],
                                }}
                              >
                                {item.totalPages} páginas
                              </Text>
                            ) : null}
                          </View>
                        </Pressable>
                      ))}
                    </View>
                  </ScrollView>
                ) : null}
              </View>

              <InputField
                label="Título"
                testID="book-title"
                placeholder="Ex: O Peregrino"
                value={title}
                onChangeText={setTitle}
              />
              <InputField
                label="Autor"
                testID="book-author"
                placeholder="Ex: John Bunyan"
                value={author}
                onChangeText={setAuthor}
              />
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <View style={{ flex: 1 }}>
                  <InputField
                    label="Página atual"
                    placeholder="0"
                    keyboardType="numeric"
                    value={currentPage}
                    onChangeText={setCurrentPage}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <InputField
                    label="Total de páginas"
                    placeholder="250"
                    keyboardType="numeric"
                    value={totalPages}
                    onChangeText={setTotalPages}
                  />
                </View>
              </View>
              <View style={{ gap: 6 }}>
                <Text style={{ fontSize: 13, fontWeight: '600', color: colors.foreground }}>
                  Status
                </Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  {(['in_progress', 'planned', 'completed', 'paused', 'dropped'] as const).map(
                    (item) => (
                      <FilterChip
                        key={item}
                        label={STATUS_LABELS[item]}
                        active={status === item}
                        onPress={() => setStatus(item)}
                      />
                    ),
                  )}
                </View>
              </View>
              <View style={{ gap: 6 }}>
                <Text style={{ fontSize: 13, fontWeight: '600', color: colors.foreground }}>
                  Formato
                </Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  {(['physical', 'ebook', 'audiobook'] as const).map((item) => (
                    <FilterChip
                      key={item}
                      label={BOOK_FORMAT_LABELS[item]}
                      active={format === item}
                      onPress={() => setFormat(item)}
                    />
                  ))}
                </View>
              </View>
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <View style={{ flex: 1 }}>
                  <InputField
                    label="Editora (opcional)"
                    placeholder="Ex: Thomas Nelson"
                    value={publisher}
                    onChangeText={setPublisher}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <InputField
                    label="ISBN (opcional)"
                    placeholder="978..."
                    keyboardType="number-pad"
                    value={isbn}
                    onChangeText={setIsbn}
                  />
                </View>
              </View>
              <InputField
                label="URL da capa (opcional)"
                placeholder="https://books.google.com/..."
                helperText="Use um link de imagem do Google Livros ou do Open Library."
                value={coverUrl}
                onChangeText={setCoverUrl}
              />
              {formError ? <AlertBanner tone="error" message={formError} /> : null}
              <Button
                label={savingBook ? 'Salvando...' : 'Salvar livro'}
                testID="book-save"
                size="md"
                fullWidth
                disabled={savingBook}
                onPress={() => void handleAddBook()}
              />
            </View>
          </ScrollView>
        </View>
      </Sheet>

      <MobileBookQuotesModal
        book={quotesBook}
        open={quotesBook !== null}
        onClose={() => setQuotesBookId(null)}
        onBanner={setActionBanner}
      />

      <MobileJsonImportSheet
        open={showImportSheet}
        onClose={() => setShowImportSheet(false)}
        defaultMode="book"
        onImported={(summary) =>
          setActionBanner({ tone: 'success', message: `Importação concluída: ${summary}` })
        }
      />
    </Screen>
  );
}
