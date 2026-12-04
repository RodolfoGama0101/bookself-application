import {
  BIBLE_TRANSLATION,
  type BibleBook,
  buildClearBibleBookCopy,
  calculateBibleProgress,
  computeUnreadChapters,
  extractApiErrorMessage,
  searchBibleBooks,
  shouldConfirmClearBibleBook,
  type Testament,
} from '@bookself/shared';
import { Ionicons } from '@expo/vector-icons';
import { useMemo, useRef, useState } from 'react';
import { Alert, FlatList, Modal, Pressable, ScrollView, Text, View } from 'react-native';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  FilterChip,
  InputField,
  ProgressBar,
} from '../../src/components/ui';
import { useBookselfMobile } from '../../src/lib/bookself-context';
import { useMobileTheme } from '../../src/lib/theme-provider';

type Filter = 'ALL' | Testament;

export default function BibleTabScreen() {
  const { activePlan, toggleChapters, toggleWholeBook } = useBookselfMobile();
  const { colors } = useMobileTheme();
  const [filter, setFilter] = useState<Filter>('ALL');
  const [search, setSearch] = useState('');
  const [selectedBook, setSelectedBook] = useState<BibleBook | null>(null);
  const [batchBusy, setBatchBusy] = useState(false);
  const [undoBar, setUndoBar] = useState<{
    bookCode: string;
    chapters: number[];
    completed: boolean;
    message: string;
  } | null>(null);
  const batchLockRef = useRef(false);

  const completedMap = useMemo(() => activePlan?.completedChapters ?? {}, [activePlan]);
  const summary = useMemo(() => calculateBibleProgress(completedMap), [completedMap]);

  const books = useMemo(() => searchBibleBooks(search, filter), [filter, search]);

  async function runMarkWholeBook(book: BibleBook) {
    if (batchLockRef.current) return;
    const currentRead = completedMap[book.code] ?? [];
    const unread = computeUnreadChapters(book.chapters, currentRead);
    if (unread.length === 0) return;

    batchLockRef.current = true;
    setBatchBusy(true);
    try {
      await toggleWholeBook(book.code, true);
      setUndoBar({
        bookCode: book.code,
        chapters: unread,
        completed: false,
        message: `${unread.length} ${unread.length === 1 ? 'capítulo marcado' : 'capítulos marcados'} em ${book.namePt}.`,
      });
    } catch (err) {
      Alert.alert('Erro', extractApiErrorMessage(err, `Não foi possível marcar ${book.namePt}.`));
    } finally {
      batchLockRef.current = false;
      setBatchBusy(false);
    }
  }

  async function executeClearBook(book: BibleBook, chaptersToClear: number[]) {
    if (batchLockRef.current || chaptersToClear.length === 0) return;

    batchLockRef.current = true;
    setBatchBusy(true);
    try {
      await toggleChapters(book.code, chaptersToClear, false);
      setUndoBar({
        bookCode: book.code,
        chapters: chaptersToClear,
        completed: true,
        message: `${chaptersToClear.length} ${chaptersToClear.length === 1 ? 'capítulo desmarcado' : 'capítulos desmarcados'} em ${book.namePt}.`,
      });
    } catch (err) {
      Alert.alert(
        'Erro',
        extractApiErrorMessage(err, `Não foi possível limpar os capítulos de ${book.namePt}.`),
      );
    } finally {
      batchLockRef.current = false;
      setBatchBusy(false);
    }
  }

  function handleClearBook(book: BibleBook) {
    if (batchLockRef.current) return;
    const chaptersToClear = [...(completedMap[book.code] ?? [])];
    if (chaptersToClear.length === 0) return;

    if (shouldConfirmClearBibleBook(chaptersToClear.length)) {
      const copy = buildClearBibleBookCopy({
        bookName: book.namePt,
        readCount: chaptersToClear.length,
        totalChapters: book.chapters,
        planName: activePlan?.name ?? null,
      });
      Alert.alert(copy.title, `${copy.description}\n\n${copy.details.join('\n')}`, [
        { text: copy.cancelLabel, style: 'cancel' },
        {
          text: copy.confirmLabel,
          style: 'destructive',
          onPress: () => void executeClearBook(book, chaptersToClear),
        },
      ]);
      return;
    }

    void executeClearBook(book, chaptersToClear);
  }

  async function handleUndoBatch() {
    if (!undoBar || batchLockRef.current) return;
    batchLockRef.current = true;
    setBatchBusy(true);
    try {
      await toggleChapters(undoBar.bookCode, undoBar.chapters, undoBar.completed);
      setUndoBar(null);
    } catch (err) {
      Alert.alert('Erro', extractApiErrorMessage(err, 'Não foi possível desfazer a alteração.'));
    } finally {
      batchLockRef.current = false;
      setBatchBusy(false);
    }
  }

  async function handleSingleChapterToggle(bookCode: string, chapter: number, completed: boolean) {
    if (batchLockRef.current) return;
    try {
      await toggleChapters(bookCode, [chapter], completed);
    } catch (err) {
      Alert.alert('Erro', extractApiErrorMessage(err, 'Não foi possível atualizar o capítulo.'));
    }
  }

  function renderBook({ item }: { item: BibleBook }) {
    const readCount = (completedMap[item.code] ?? []).length;
    const isDone = readCount === item.chapters;
    const pct = Math.round((readCount / item.chapters) * 100);
    const tone = isDone ? 'success' : readCount > 0 ? 'secondary' : 'muted';

    return (
      <Pressable
        onPress={() => setSelectedBook(item)}
        style={({ pressed }) => ({
          marginBottom: 10,
          borderRadius: 14,
          borderWidth: 1,
          borderColor: colors.border,
          backgroundColor: colors.card,
          padding: 14,
          gap: 10,
          opacity: pressed ? 0.85 : 1,
        })}
      >
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
          }}
        >
          <View style={{ flex: 1 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <View
                style={{
                  borderRadius: 6,
                  backgroundColor: colors.muted,
                  paddingHorizontal: 6,
                  paddingVertical: 2,
                }}
              >
                <Text
                  style={{
                    fontSize: 11,
                    fontWeight: '700',
                    color: colors.mutedForeground,
                  }}
                >
                  {item.abbrPt}
                </Text>
              </View>
              <Text style={{ fontSize: 15, fontWeight: '700', color: colors.foreground }}>
                {item.namePt}
              </Text>
            </View>
            <Text style={{ fontSize: 12, color: colors.mutedForeground, marginTop: 3 }}>
              {item.testament === 'OT' ? 'Antigo Testamento' : 'Novo Testamento'} ({item.division})
            </Text>
          </View>
          <Badge label={`${readCount}/${item.chapters} cap.`} tone={tone} />
        </View>

        <ProgressBar value={pct} tone={isDone ? 'success' : 'primary'} height={5} />
      </Pressable>
    );
  }

  const selectedReadCount = selectedBook ? (completedMap[selectedBook.code] ?? []).length : 0;
  const selectedPct = selectedBook
    ? Math.round((selectedReadCount / selectedBook.chapters) * 100)
    : 0;

  return (
    <View style={{ flex: 1, backgroundColor: colors.background, paddingHorizontal: 20 }}>
      <View style={{ paddingTop: 16, gap: 12, marginBottom: 12 }}>
        <Card style={{ gap: 10 }}>
          <View
            style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Text style={{ fontSize: 13, fontWeight: '700', color: colors.foreground }}>
                {activePlan?.name ?? 'Plano de Leitura'}
              </Text>
              <Badge label={BIBLE_TRANSLATION.code} tone="muted" />
            </View>
            <Text
              style={{
                fontSize: 12,
                fontWeight: '700',
                color: colors.primary,
                fontVariant: ['tabular-nums'],
              }}
            >
              {summary.percentage}% ({summary.completedChapters}/{summary.totalChapters} cap.)
            </Text>
          </View>
          <Text style={{ fontSize: 11, color: colors.mutedForeground }}>
            {BIBLE_TRANSLATION.name}
          </Text>
          <ProgressBar value={summary.percentage} tone="primary" />
        </Card>

        <InputField
          icon="search-outline"
          placeholder="Buscar livro (ex: Salmos, João...)"
          value={search}
          onChangeText={setSearch}
        />

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ gap: 8 }}
        >
          {(
            [
              { key: 'ALL', label: 'Todos (66)' },
              { key: 'OT', label: `AT (${summary.oldTestament.percentage}%)` },
              { key: 'NT', label: `NT (${summary.newTestament.percentage}%)` },
            ] as const
          ).map((tab) => (
            <FilterChip
              key={tab.key}
              label={tab.label}
              active={filter === tab.key}
              onPress={() => setFilter(tab.key)}
            />
          ))}
        </ScrollView>
      </View>

      <FlatList
        data={books}
        keyExtractor={(item) => item.code}
        renderItem={renderBook}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 24 }}
        ListEmptyComponent={
          <EmptyState
            icon="book-outline"
            title="Nenhum livro encontrado"
            description="Ajuste sua busca ou o filtro de testamento."
            actionLabel="Limpar filtros"
            onAction={() => {
              setSearch('');
              setFilter('ALL');
            }}
          />
        }
      />

      <Modal
        visible={selectedBook !== null}
        animationType="slide"
        transparent
        onRequestClose={() => setSelectedBook(null)}
      >
        <View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: colors.overlay }}>
          {selectedBook ? (
            <View
              style={{
                maxHeight: '82%',
                borderTopLeftRadius: 24,
                borderTopRightRadius: 24,
                backgroundColor: colors.card,
                borderTopWidth: 1,
                borderColor: colors.border,
                paddingHorizontal: 20,
                paddingBottom: 28,
                paddingTop: 12,
              }}
            >
              <View
                style={{
                  alignSelf: 'center',
                  height: 4,
                  width: 40,
                  borderRadius: 9999,
                  backgroundColor: colors.border,
                  marginBottom: 14,
                }}
              />

              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'flex-start',
                  justifyContent: 'space-between',
                  gap: 12,
                  marginBottom: 12,
                }}
              >
                <View style={{ flex: 1, gap: 4 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <Text style={{ fontSize: 20, fontWeight: '700', color: colors.foreground }}>
                      {selectedBook.namePt}
                    </Text>
                    <Badge label={selectedBook.abbrPt} tone="muted" />
                    <Badge
                      label={selectedBook.testament === 'OT' ? 'AT' : 'NT'}
                      tone={selectedBook.testament === 'OT' ? 'secondary' : 'info'}
                    />
                  </View>
                  <Text style={{ fontSize: 12, color: colors.mutedForeground }}>
                    {selectedBook.division} — {selectedReadCount} de {selectedBook.chapters}{' '}
                    capítulos ({selectedPct}%)
                  </Text>
                </View>

                <Pressable
                  onPress={() => setSelectedBook(null)}
                  accessibilityLabel="Fechar capítulos"
                  style={{
                    height: 36,
                    width: 36,
                    borderRadius: 10,
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: colors.muted,
                  }}
                >
                  <Ionicons name="close" size={18} color={colors.foreground} />
                </Pressable>
              </View>

              <ProgressBar
                value={selectedPct}
                tone={selectedReadCount === selectedBook.chapters ? 'success' : 'primary'}
                height={6}
              />

              <View style={{ flexDirection: 'row', gap: 8, marginTop: 14, marginBottom: 16 }}>
                <Button
                  label="Marcar livro inteiro"
                  icon="checkmark-done-outline"
                  disabled={batchBusy || selectedReadCount === selectedBook.chapters}
                  onPress={() => void runMarkWholeBook(selectedBook)}
                />
                <Button
                  label="Limpar"
                  variant="outline"
                  icon="refresh-outline"
                  disabled={batchBusy || selectedReadCount === 0}
                  onPress={() => handleClearBook(selectedBook)}
                />
              </View>

              {undoBar && undoBar.bookCode === selectedBook.code ? (
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                    marginBottom: 12,
                    borderRadius: 12,
                    borderWidth: 1,
                    borderColor: colors.border,
                    backgroundColor: colors.surfaceSubtle,
                    paddingHorizontal: 12,
                    paddingVertical: 8,
                  }}
                >
                  <Text style={{ flex: 1, fontSize: 12, color: colors.foreground }}>
                    {undoBar.message}
                  </Text>
                  <Button
                    label="Desfazer"
                    variant="secondary"
                    icon="arrow-undo-outline"
                    disabled={batchBusy}
                    onPress={() => void handleUndoBatch()}
                  />
                </View>
              ) : null}

              <ScrollView showsVerticalScrollIndicator={false}>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingBottom: 12 }}>
                  {Array.from({ length: selectedBook.chapters }, (_, idx) => idx + 1).map(
                    (chapter) => {
                      const isRead = (completedMap[selectedBook.code] ?? []).includes(chapter);
                      return (
                        <Pressable
                          key={chapter}
                          disabled={batchBusy}
                          onPress={() =>
                            void handleSingleChapterToggle(selectedBook.code, chapter, !isRead)
                          }
                          style={({ pressed }) => ({
                            height: 40,
                            width: '14.6%',
                            minWidth: 44,
                            alignItems: 'center',
                            justifyContent: 'center',
                            borderRadius: 10,
                            borderWidth: 1,
                            borderColor: isRead ? colors.primary : colors.border,
                            backgroundColor: isRead ? colors.primary : colors.surfaceSubtle,
                            opacity: pressed ? 0.8 : 1,
                          })}
                        >
                          <Text
                            style={{
                              fontSize: 12,
                              fontWeight: '700',
                              fontVariant: ['tabular-nums'],
                              color: isRead ? colors.primaryForeground : colors.foreground,
                            }}
                          >
                            {chapter}
                          </Text>
                        </Pressable>
                      );
                    },
                  )}
                </View>
              </ScrollView>
            </View>
          ) : null}
        </View>
      </Modal>
    </View>
  );
}
