import {
  buildDeleteBookCopy,
  calculateBookProgress,
  createBookSchema,
  extractApiErrorMessage,
  getStatusTone,
  type GoogleBookSuggestion,
  type MediaStatus,
} from '@bookself/shared';
import { Ionicons } from '@expo/vector-icons';
import { useMemo, useRef, useState } from 'react';
import { Alert, FlatList, Image, Pressable, ScrollView, Text, View } from 'react-native';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  FilterChip,
  InputField,
  ProgressBar,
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

function MobileBookCover({
  title,
  coverUrl,
  width = 54,
  height = 80,
}: {
  title: string;
  coverUrl?: string | null;
  width?: number;
  height?: number;
}) {
  const { colors } = useMobileTheme();
  const [failed, setFailed] = useState(false);

  if (coverUrl && !failed) {
    return (
      <Image
        source={{ uri: coverUrl }}
        onError={() => setFailed(true)}
        style={{
          width,
          height,
          borderRadius: 8,
          borderWidth: 1,
          borderColor: colors.border,
          backgroundColor: colors.surfaceSubtle,
        }}
        resizeMode="cover"
      />
    );
  }

  return (
    <View
      style={{
        width,
        height,
        borderRadius: 8,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.secondary,
        padding: 6,
        justifyContent: 'space-between',
      }}
    >
      <Text
        numberOfLines={3}
        style={{
          fontSize: 10,
          fontWeight: '700',
          color: colors.secondaryForeground,
        }}
      >
        {title}
      </Text>
      <Ionicons name="book-outline" size={13} color={colors.primary} />
    </View>
  );
}

export default function BooksTabScreen() {
  const { books, addBook, advancePages, markCompleted, deleteBook, searchExternalBooks } =
    useBookselfMobile();
  const { colors } = useMobileTheme();

  const [statusFilter, setStatusFilter] = useState<'all' | MediaStatus>('all');
  const [search, setSearch] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [title, setTitle] = useState('');
  const [author, setAuthor] = useState('');
  const [totalPages, setTotalPages] = useState('250');
  const [publisher, setPublisher] = useState('');
  const [isbn, setIsbn] = useState('');
  const [coverUrl, setCoverUrl] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const [gbQuery, setGbQuery] = useState('');
  const [gbLoading, setGbLoading] = useState(false);
  const [gbError, setGbError] = useState<string | null>(null);
  const [gbResults, setGbResults] = useState<GoogleBookSuggestion[]>([]);
  const [deletingBookId, setDeletingBookId] = useState<string | null>(null);
  const deletingBookRef = useRef<string | null>(null);

  async function executeDeleteBook(bookId: string) {
    if (deletingBookRef.current === bookId) return;
    deletingBookRef.current = bookId;
    setDeletingBookId(bookId);
    try {
      await deleteBook(bookId);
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

  async function handleSearchGoogleBooks() {
    setGbError(null);
    if (gbQuery.trim().length < 2) {
      setGbError('Digite ao menos 2 caracteres para buscar no Google Books.');
      return;
    }

    setGbLoading(true);
    try {
      const results = await searchExternalBooks(gbQuery);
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

    await addBook(parsed.data);
    setTitle('');
    setAuthor('');
    setTotalPages('250');
    setPublisher('');
    setIsbn('');
    setCoverUrl('');
    setGbQuery('');
    setGbResults([]);
    setShowForm(false);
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
            <MobileBookCover title={item.title} coverUrl={item.coverUrl} />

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
          <Badge label={STATUS_LABELS[item.status]} tone={tone} />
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
            tone={item.status === 'completed' ? 'success' : 'primary'}
          />
        </View>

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
                variant="outline"
                onPress={() => void advancePages(item.id, 10)}
              />
              <Button
                label="Concluir"
                variant="secondary"
                icon="checkmark-circle-outline"
                onPress={() => void markCompleted(item.id)}
              />
            </>
          ) : null}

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
      <View style={{ paddingTop: 16, gap: 12, marginBottom: 12 }}>
        <View
          style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}
        >
          <View>
            <Text style={{ fontSize: 18, fontWeight: '700', color: colors.foreground }}>
              Estante ({books.length})
            </Text>
            <Text style={{ fontSize: 12, color: colors.mutedForeground }}>
              Busca via Google Books e capas
            </Text>
          </View>
          <Button
            label={showForm ? 'Fechar' : 'Novo Livro'}
            icon={showForm ? 'close' : 'add'}
            variant={showForm ? 'outline' : 'primary'}
            onPress={() => setShowForm((prev) => !prev)}
          />
        </View>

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
                        <MobileBookCover
                          title={item.title}
                          coverUrl={item.coverUrl}
                          width={38}
                          height={56}
                        />
                        <View style={{ flex: 1 }}>
                          <Text
                            numberOfLines={1}
                            style={{ fontSize: 13, fontWeight: '700', color: colors.foreground }}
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
              placeholder="Ex: O Peregrino"
              value={title}
              onChangeText={setTitle}
            />
            <InputField
              label="Autor"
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
            <Button label="Salvar Livro" size="md" fullWidth onPress={() => void handleAddBook()} />
          </Card>
        ) : null}

        <InputField
          icon="search-outline"
          placeholder="Buscar por título ou autor..."
          value={search}
          onChangeText={setSearch}
        />

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ gap: 8 }}
        >
          {(['all', 'in_progress', 'planned', 'completed'] as const).map((status) => (
            <FilterChip
              key={status}
              label={status === 'all' ? 'Todos' : STATUS_LABELS[status]}
              active={statusFilter === status}
              onPress={() => setStatusFilter(status)}
            />
          ))}
        </ScrollView>
      </View>

      <FlatList
        data={filteredBooks}
        keyExtractor={(item) => item.id}
        renderItem={renderBook}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 24 }}
        ListEmptyComponent={
          <EmptyState
            icon="library-outline"
            title="Nenhum livro encontrado"
            description="Ajuste os filtros ou adicione um novo livro usando o Google Books."
            actionLabel={books.length === 0 ? 'Adicionar livro' : 'Limpar filtros'}
            onAction={() => {
              if (books.length === 0) {
                setShowForm(true);
              } else {
                setSearch('');
                setStatusFilter('all');
              }
            }}
          />
        }
      />
    </View>
  );
}
