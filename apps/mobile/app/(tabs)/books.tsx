import { calculateBookProgress, createBookSchema, type MediaStatus } from '@bookself/shared';
import { useMemo, useState } from 'react';
import { FlatList, Pressable, Text, TextInput, View } from 'react-native';
import { type BookItem, useBookselfMobile } from '../../src/lib/bookself-context';

const STATUS_LABELS: Record<MediaStatus, string> = {
  planned: 'Planejado',
  in_progress: 'Lendo',
  completed: 'Concluído',
  paused: 'Pausado',
  dropped: 'Abandonado',
};

export default function BooksTabScreen() {
  const { books, addBook, advancePages, markCompleted, deleteBook } = useBookselfMobile();

  const [statusFilter, setStatusFilter] = useState<'all' | MediaStatus>('all');
  const [showForm, setShowForm] = useState(false);
  const [title, setTitle] = useState('');
  const [author, setAuthor] = useState('');
  const [totalPages, setTotalPages] = useState('250');
  const [formError, setFormError] = useState<string | null>(null);

  const filteredBooks = useMemo(() => {
    if (statusFilter === 'all') return books;
    return books.filter((book) => book.status === statusFilter);
  }, [books, statusFilter]);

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

    return (
      <View className="mb-3 rounded-2xl border border-stone-200 bg-white p-4">
        <View className="flex-row items-start justify-between">
          <View className="flex-1 pr-2">
            <Text className="text-base font-bold text-stone-900">{item.title}</Text>
            <Text className="text-xs text-stone-500">{item.details.author}</Text>
          </View>
          <View className="rounded-full bg-stone-100 px-2.5 py-1">
            <Text className="text-xs font-medium text-stone-700">{STATUS_LABELS[item.status]}</Text>
          </View>
        </View>

        <View className="mt-3">
          <View className="flex-row justify-between">
            <Text className="text-xs text-stone-600">
              Pág. {progress.currentPage}/{progress.totalPages}
            </Text>
            <Text className="text-xs font-semibold text-amber-800">{progress.percentage}%</Text>
          </View>
          <View className="mt-1.5 h-2 overflow-hidden rounded-full bg-stone-200">
            <View className="h-full bg-amber-800" style={{ width: `${progress.percentage}%` }} />
          </View>
        </View>

        <View className="mt-3 flex-row gap-2">
          {item.status !== 'completed' ? (
            <>
              <Pressable
                onPress={() => void advancePages(item.id, 10)}
                className="rounded-lg border border-stone-300 px-3 py-1.5"
              >
                <Text className="text-xs font-semibold text-stone-700">+10 pág.</Text>
              </Pressable>
              <Pressable
                onPress={() => void markCompleted(item.id)}
                className="rounded-lg bg-amber-800 px-3 py-1.5"
              >
                <Text className="text-xs font-semibold text-white">Concluir</Text>
              </Pressable>
            </>
          ) : null}

          <Pressable
            onPress={() => void deleteBook(item.id)}
            className="rounded-lg bg-stone-100 px-3 py-1.5"
          >
            <Text className="text-xs font-medium text-stone-600">Excluir</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  return (
    <View className="flex-1 bg-stone-50 px-5 pt-4">
      <View className="mb-3 flex-row items-center justify-between">
        <Text className="text-lg font-bold text-stone-900">Estante ({books.length})</Text>
        <Pressable
          onPress={() => setShowForm((prev) => !prev)}
          className="rounded-lg bg-amber-800 px-3.5 py-2"
        >
          <Text className="text-xs font-semibold text-white">
            {showForm ? 'Fechar' : '+ Novo Livro'}
          </Text>
        </Pressable>
      </View>

      {showForm ? (
        <View className="mb-4 rounded-2xl border border-stone-200 bg-white p-4">
          <TextInput
            placeholder="Título do livro"
            value={title}
            onChangeText={setTitle}
            className="mb-2 rounded-lg border border-stone-300 px-3 py-2 text-sm"
          />
          <TextInput
            placeholder="Autor"
            value={author}
            onChangeText={setAuthor}
            className="mb-2 rounded-lg border border-stone-300 px-3 py-2 text-sm"
          />
          <TextInput
            placeholder="Total de páginas"
            keyboardType="numeric"
            value={totalPages}
            onChangeText={setTotalPages}
            className="mb-2 rounded-lg border border-stone-300 px-3 py-2 text-sm"
          />
          {formError ? <Text className="mb-2 text-xs text-red-600">{formError}</Text> : null}
          <Pressable
            onPress={() => void handleAddBook()}
            className="items-center rounded-lg bg-amber-800 py-2.5"
          >
            <Text className="text-xs font-semibold text-white">Salvar Livro</Text>
          </Pressable>
        </View>
      ) : null}

      <View className="mb-3 flex-row flex-wrap gap-1.5">
        {(['all', 'in_progress', 'planned', 'completed'] as const).map((status) => {
          const active = statusFilter === status;
          return (
            <Pressable
              key={status}
              onPress={() => setStatusFilter(status)}
              className={`rounded-full px-3 py-1 ${
                active ? 'bg-amber-800' : 'border border-stone-300 bg-white'
              }`}
            >
              <Text className={`text-xs font-medium ${active ? 'text-white' : 'text-stone-700'}`}>
                {status === 'all' ? 'Todos' : STATUS_LABELS[status]}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <FlatList
        data={filteredBooks}
        keyExtractor={(item) => item.id}
        renderItem={renderBook}
        showsVerticalScrollIndicator={false}
      />
    </View>
  );
}
