import {
  calculateBookProgress,
  createBookSchema,
  getStatusTone,
  type MediaStatus,
} from '@bookself/shared';
import { useMemo, useState } from 'react';
import { FlatList, ScrollView, Text, View } from 'react-native';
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

export default function BooksTabScreen() {
  const { books, addBook, advancePages, markCompleted, deleteBook } = useBookselfMobile();
  const { colors } = useMobileTheme();

  const [statusFilter, setStatusFilter] = useState<'all' | MediaStatus>('all');
  const [search, setSearch] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [title, setTitle] = useState('');
  const [author, setAuthor] = useState('');
  const [totalPages, setTotalPages] = useState('250');
  const [formError, setFormError] = useState<string | null>(null);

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

  async function handleAddBook() {
    setFormError(null);
    const parsed = createBookSchema.safeParse({
      title,
      author,
      totalPages: Number(totalPages),
      currentPage: 0,
      status: 'in_progress',
      format: 'physical',
    });

    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message ?? 'Dados inválidos');
      return;
    }

    await addBook(parsed.data);
    setTitle('');
    setAuthor('');
    setTotalPages('250');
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
            gap: 10,
          }}
        >
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 16, fontWeight: '700', color: colors.foreground }}>
              {item.title}
            </Text>
            <Text style={{ fontSize: 12, color: colors.mutedForeground, marginTop: 2 }}>
              {item.details.author}
            </Text>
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
            label="Excluir"
            variant="destructive"
            icon="trash-outline"
            onPress={() => void deleteBook(item.id)}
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
              Progresso por páginas e status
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
            description="Ajuste os filtros ou adicione um novo livro à sua estante."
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
