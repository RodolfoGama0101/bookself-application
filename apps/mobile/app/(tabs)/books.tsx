import {
  buildDeleteBookCopy,
  calculateBookProgress,
  createBookSchema,
  extractApiErrorMessage,
  getStatusTone,
  type GoogleBookSuggestion,
  type MediaStatus,
} from '@bookself/shared';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { type Href, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Alert, FlatList, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { MobileCover } from '../../src/components/mobile-cover';
import { MobileItemCollections } from '../../src/components/mobile-item-collections';
import { MobileItemSyncBadge, SyncStatusCard } from '../../src/components/sync-status-card';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  FilterChip,
  InputField,
  PageHeader,
  ProgressBar,
  SkeletonBox,
} from '../../src/components/ui';
import { type BookItem, useBookselfMobile } from '../../src/lib/bookself-context';
import { useMobileTheme } from '../../src/lib/theme-provider';

const STATUS_LABELS: Record<MediaStatus, string> = {
  planned: 'Planejado',
  in_progress: 'Lendo',
  completed: 'Concluído',
  paused: 'Pausado',
  dropped: 'Abandonado',
};

export default function BooksTabScreen() {
  const router = useRouter();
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
  const [showForm, setShowForm] = useState(false);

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
  const [totalPages, setTotalPages] = useState('250');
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
  const [deletingBookId, setDeletingBookId] = useState<string | null>(null);
  const deletingBookRef = useRef<string | null>(null);

  async function executeDeleteBook(bookId: string) {
    if (deletingBookRef.current === bookId) return;
    deletingBookRef.current = bookId;
    setDeletingBookId(bookId);
    try {
      const outcome = await deleteBook(bookId);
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
      setDeletingBookId((current) => (current === bookId ? null : current));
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
    Alert.alert(copy.title, `${copy.description}\n\n${copy.details.join('\n')}`, [
      { text: copy.cancelLabel, style: 'cancel' },
      {
        text: copy.confirmLabel,
        style: 'destructive',
        onPress: () => void executeDeleteBook(item.id),
      },
    ]);
  }

  const totalBooksCount = booksSummary?.total ?? books.length;
  const hasActiveFilter =
    booksFilter.status !== 'all' ||
    booksFilter.query.trim().length > 0 ||
    booksFilter.tag.trim().length > 0 ||
    booksFilter.collectionId.trim().length > 0;

  async function toggleScanner() {
    if (showScanner) {
      setShowScanner(false);
      return;
    }
    const granted = cameraPermission?.granted || (await requestCameraPermission()).granted;
    if (!granted) {
      setGbError('Sem acesso à câmera. Digite o ISBN no campo de busca.');
      return;
    }
    setGbError(null);
    scanLocked.current = false;
    setShowScanner(true);
  }
  async function handleSearchGoogleBooks(query = gbQuery) {
    setGbError(null);
    if (query.trim().length < 2) {
      setGbError('Digite ao menos 2 caracteres para buscar no Google Books.');
      return;
    }

    setGbLoading(true);
    try {
      const results = await searchExternalBooks(query);
      setGbResults(results);
      if (results.length === 0) {
        setGbError('Nenhum resultado encontrado no Google Books.');
      }
    } catch (err) {
      setGbError(err instanceof Error ? err.message : 'Erro ao buscar no Google Books');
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
      currentPage: 0,
      status: 'in_progress',
      format: 'physical',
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
      setTotalPages('250');
      setPublisher('');
      setIsbn('');
      setCoverUrl('');
      setGbQuery('');
      setGbResults([]);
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
    action: () => Promise<{ status: 'saved' | 'queued' | 'local' }>,
  ) {
    try {
      const outcome = await action();
      setActionBanner({
        tone: outcome.status === 'queued' ? 'warning' : 'success',
        message:
          outcome.status === 'queued'
            ? `${label} salvo na fila pendente (aguardando rede).`
            : `${label} confirmado.`,
      });
    } catch (err) {
      const msg = extractApiErrorMessage(err, `Não foi possível concluir: ${label}.`);
      setActionBanner({ tone: 'destructive', message: msg });
      Alert.alert('Erro ao salvar', msg, [
        { text: 'Fechar', style: 'cancel' },
        { text: 'Tentar novamente', onPress: () => void runBookAction(label, action) },
      ]);
    }
  }

  function renderBook({ item }: { item: BookItem }) {
    const progress = calculateBookProgress(item.details.currentPage, item.details.totalPages);
    const tone = getStatusTone(item.status);

    return (
      <Card style={{ marginBottom: 12, gap: 12 }}>
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'flex-start',
            justifyContent: 'space-between',
            gap: 12,
          }}
        >
          <View style={{ flexDirection: 'row', flex: 1, gap: 12 }}>
            <MobileCover type="book" title={item.title} coverUrl={item.coverUrl} />

            <View style={{ flex: 1 }}>
              <Text
                numberOfLines={2}
                style={{ fontSize: 16, fontWeight: '700', color: colors.foreground }}
              >
                {item.title}
              </Text>
              <Text
                numberOfLines={1}
                style={{ fontSize: 12, color: colors.mutedForeground, marginTop: 2 }}
              >
                {item.details.author}
              </Text>
              {item.details.publisher ? (
                <Text
                  numberOfLines={1}
                  style={{ fontSize: 11, color: colors.mutedForeground, marginTop: 2 }}
                >
                  {item.details.publisher}
                </Text>
              ) : null}
            </View>
          </View>
          <View style={{ alignItems: 'flex-end', gap: 4 }}>
            <Badge label={STATUS_LABELS[item.status]} tone={tone} />
            <MobileItemSyncBadge state={getItemSyncState('book', item.id)} />
          </View>
        </View>

        <View style={{ gap: 6 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <Text
              style={{
                fontSize: 12,
                color: colors.mutedForeground,
                fontVariant: ['tabular-nums'],
              }}
            >
              Pág. {progress.currentPage} de {progress.totalPages}
            </Text>
            <Text
              style={{
                fontSize: 12,
                fontWeight: '700',
                color: item.status === 'completed' ? colors.success : colors.primary,
                fontVariant: ['tabular-nums'],
              }}
            >
              {progress.percentage}%
            </Text>
          </View>
          <ProgressBar
            value={progress.percentage}
            label={`Progresso de ${item.title}`}
            valueText={`Página ${progress.currentPage} de ${progress.totalPages} (${progress.percentage}%)`}
            tone={item.status === 'completed' ? 'success' : 'primary'}
          />
        </View>

        <MobileItemCollections
          itemId={item.id}
          itemTitle={item.title}
          itemType="book"
          collectionIds={item.collectionIds}
          onBanner={setActionBanner}
        />

        <View
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            gap: 8,
            borderTopWidth: 1,
            borderTopColor: colors.border,
            paddingTop: 12,
          }}
        >
          {item.status !== 'completed' ? (
            <>
              <Button
                label="+10 pág."
                testID="book-advance-pages"
                variant="outline"
                onPress={() =>
                  void runBookAction('Avanço de páginas', () => advancePages(item.id, 10))
                }
              />
              <Button
                label="Concluir"
                variant="secondary"
                icon="checkmark-circle-outline"
                onPress={() =>
                  void runBookAction('Conclusão do livro', () => markCompleted(item.id))
                }
              />
            </>
          ) : null}

          <Button
            label="Sessão"
            variant="outline"
            icon="calendar-outline"
            onPress={() => router.push(`/reading?bookId=${item.id}` as unknown as Href)}
          />

          <Button
            label={deletingBookId === item.id ? 'Excluindo...' : 'Excluir'}
            variant="destructive"
            icon="trash-outline"
            disabled={deletingBookId === item.id}
            onPress={() => confirmDeleteBook(item)}
          />
        </View>
      </Card>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: colors.background, paddingHorizontal: 20 }}>
      <FlatList
        data={books}
        initialNumToRender={6}
        windowSize={5}
        keyExtractor={(item) => item.id}
        renderItem={renderBook}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 24 }}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
        ListHeaderComponent={
          <View style={{ paddingTop: 16, gap: 12, marginBottom: 12 }}>
            <PageHeader
              title="Estante de livros"
              description={
                totalBooksCount === 1
                  ? '1 livro na estante'
                  : totalBooksCount + ' livros na estante'
              }
              action={
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  <Button
                    label={showForm ? 'Fechar formulário' : 'Novo livro'}
                    testID="book-new"
                    icon={showForm ? 'close' : 'add'}
                    variant={showForm ? 'outline' : 'primary'}
                    onPress={() => setShowForm((prev) => !prev)}
                  />
                  <Button
                    label="Estantes"
                    icon="layers-outline"
                    variant="outline"
                    onPress={() => router.push('/collections' as unknown as Href)}
                  />
                  <Button
                    label="Sessões"
                    icon="calendar-outline"
                    variant="outline"
                    onPress={() => router.push('/reading' as unknown as Href)}
                  />
                </View>
              }
            />
            {actionBanner ? (
              <Card style={{ gap: 6 }}>
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                  }}
                >
                  <Text
                    style={{
                      flex: 1,
                      fontSize: 12,
                      color:
                        actionBanner.tone === 'destructive'
                          ? colors.destructive
                          : actionBanner.tone === 'warning'
                            ? colors.warningForeground
                            : colors.successForeground,
                    }}
                  >
                    {actionBanner.message}
                  </Text>
                  <Button label="Fechar" variant="ghost" onPress={() => setActionBanner(null)} />
                </View>
              </Card>
            ) : null}

            <SyncStatusCard compact />

            {showForm ? (
              <Card style={{ gap: 12 }}>
                <View style={{ gap: 8 }}>
                  <Text style={{ fontSize: 12, fontWeight: '700', color: colors.primary }}>
                    Buscar no Google Books
                  </Text>
                  <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-end' }}>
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
                    {Platform.OS !== 'web' ? (
                      <Button
                        label={showScanner ? 'Fechar câmera' : 'Ler ISBN pela câmera'}
                        icon="barcode-outline"
                        variant="outline"
                        disabled={gbLoading}
                        onPress={() => void toggleScanner()}
                      />
                    ) : null}
                    {showScanner ? (
                      <CameraView
                        accessibilityLabel="Aponte a câmera para o código de barras ISBN"
                        style={{ height: 230, overflow: 'hidden', borderRadius: 12 }}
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
                  </View>

                  {gbError ? (
                    <Text style={{ fontSize: 12, color: colors.destructive }}>{gbError}</Text>
                  ) : null}

                  {gbResults.length > 0 ? (
                    <ScrollView
                      style={{ maxHeight: 200 }}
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
                            style={{
                              flexDirection: 'row',
                              alignItems: 'center',
                              gap: 10,
                              borderRadius: 10,
                              borderWidth: 1,
                              borderColor: colors.border,
                              backgroundColor: colors.surfaceSubtle,
                              padding: 8,
                            }}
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
                                  fontWeight: '700',
                                  color: colors.foreground,
                                }}
                              >
                                {item.title}
                              </Text>
                              <Text
                                numberOfLines={1}
                                style={{ fontSize: 11, color: colors.mutedForeground }}
                              >
                                {item.author}
                              </Text>
                              {item.totalPages ? (
                                <Text style={{ fontSize: 10, color: colors.primary, marginTop: 2 }}>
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
                <InputField
                  label="Total de páginas"
                  placeholder="250"
                  keyboardType="numeric"
                  value={totalPages}
                  onChangeText={setTotalPages}
                />
                <InputField
                  label="URL da capa (opcional)"
                  placeholder="https://books.google.com/..."
                  helperText="Use um link de imagem do Google Livros ou do Open Library."
                  value={coverUrl}
                  onChangeText={setCoverUrl}
                />
                {formError ? (
                  <View
                    style={{
                      borderRadius: 10,
                      backgroundColor: colors.destructiveSubtle,
                      paddingHorizontal: 12,
                      paddingVertical: 8,
                    }}
                  >
                    <Text style={{ fontSize: 12, color: colors.destructiveForeground }}>
                      {formError}
                    </Text>
                  </View>
                ) : null}
                <Button
                  label={savingBook ? 'Salvando...' : 'Salvar Livro'}
                  testID="book-save"
                  size="md"
                  fullWidth
                  disabled={savingBook}
                  onPress={() => void handleAddBook()}
                />
              </Card>
            ) : null}

            <InputField
              icon="search-outline"
              placeholder="Buscar por título ou autor..."
              value={searchInput}
              onChangeText={setSearchInput}
            />

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: 8 }}
            >
              {(['all', 'in_progress', 'planned', 'completed', 'paused', 'dropped'] as const).map(
                (status) => (
                  <FilterChip
                    key={status}
                    label={status === 'all' ? 'Todos' : STATUS_LABELS[status]}
                    active={booksFilter.status === status}
                    onPress={() => setBooksFilter({ status })}
                  />
                ),
              )}
            </ScrollView>

            {collections.length > 0 ? (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={{ gap: 8 }}
              >
                <FilterChip
                  label="Todas as estantes"
                  icon="layers-outline"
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
              </ScrollView>
            ) : null}

            {booksError ? (
              <Card style={{ marginBottom: 12, gap: 10 }}>
                <Text style={{ fontSize: 13, color: colors.destructive }}>{booksError}</Text>
                <Button label="Tentar novamente" variant="outline" onPress={retryBooks} />
              </Card>
            ) : null}
          </View>
        }
        ListEmptyComponent={
          booksLoading ? (
            <View style={{ gap: 12, paddingVertical: 8 }}>
              <SkeletonBox height={116} borderRadius={16} />
              <SkeletonBox height={116} borderRadius={16} />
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
              description="Ajuste os filtros ou adicione um novo livro usando o Google Books."
              actionLabel={!hasActiveFilter ? 'Adicionar livro' : 'Limpar filtros'}
              onAction={() => {
                if (!hasActiveFilter) {
                  setShowForm(true);
                } else {
                  setSearchInput('');
                  setBooksFilter({ status: 'all', query: '', tag: '', collectionId: '' });
                }
              }}
            />
          )
        }
        ListFooterComponent={
          books.length > 0 ? (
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
                  Fim da estante • {books.length}{' '}
                  {books.length === 1 ? 'livro carregado' : 'livros carregados'}
                </Text>
              )}
            </View>
          ) : null
        }
      />
    </View>
  );
}
