import {
  BIBLE_BOOKS,
  type BibleBook,
  calculateBibleProgress,
  type Testament,
} from '@bookself/shared';
import { useMemo, useState } from 'react';
import { FlatList, Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { useBookselfMobile } from '../../src/lib/bookself-context';

type Filter = 'ALL' | Testament;

export default function BibleTabScreen() {
  const { activePlan, toggleChapters, toggleWholeBook } = useBookselfMobile();
  const [filter, setFilter] = useState<Filter>('ALL');
  const [selectedBook, setSelectedBook] = useState<BibleBook | null>(null);

  const completedMap = useMemo(() => activePlan?.completedChapters ?? {}, [activePlan]);
  const summary = useMemo(() => calculateBibleProgress(completedMap), [completedMap]);

  const books = useMemo(() => {
    if (filter === 'ALL') return [...BIBLE_BOOKS];
    return BIBLE_BOOKS.filter((book) => book.testament === filter);
  }, [filter]);

  function renderBook({ item }: { item: BibleBook }) {
    const readCount = (completedMap[item.code] ?? []).length;
    const isDone = readCount === item.chapters;

    return (
      <Pressable
        onPress={() => setSelectedBook(item)}
        className="mb-2.5 flex-row items-center justify-between rounded-xl border border-stone-200 bg-white px-4 py-3"
      >
        <View>
          <Text className="text-base font-semibold text-stone-900">{item.namePt}</Text>
          <Text className="text-xs text-stone-500">
            {item.testament === 'OT' ? 'Antigo Testamento' : 'Novo Testamento'} · {item.code}
          </Text>
        </View>
        <View className={`rounded-full px-3 py-1 ${isDone ? 'bg-emerald-100' : 'bg-amber-100'}`}>
          <Text
            className={`text-xs font-semibold ${isDone ? 'text-emerald-900' : 'text-amber-900'}`}
          >
            {readCount}/{item.chapters} cap.
          </Text>
        </View>
      </Pressable>
    );
  }

  return (
    <View className="flex-1 bg-stone-50 px-5 pt-4">
      <View className="mb-3 rounded-xl border border-stone-200 bg-white p-3.5">
        <View className="flex-row justify-between">
          <Text className="text-xs font-semibold text-stone-700">
            Progresso Geral: {summary.percentage}%
          </Text>
          <Text className="text-xs text-stone-500">
            {summary.completedChapters}/{summary.totalChapters} cap.
          </Text>
        </View>
        <View className="mt-2 h-2 overflow-hidden rounded-full bg-stone-200">
          <View className="h-full bg-amber-800" style={{ width: `${summary.percentage}%` }} />
        </View>
      </View>

      <View className="mb-4 flex-row gap-2">
        {(
          [
            { key: 'ALL', label: 'Todos (66)' },
            { key: 'OT', label: `AT (${summary.oldTestament.percentage}%)` },
            { key: 'NT', label: `NT (${summary.newTestament.percentage}%)` },
          ] as const
        ).map((tab) => {
          const active = filter === tab.key;
          return (
            <Pressable
              key={tab.key}
              onPress={() => setFilter(tab.key)}
              className={`rounded-full px-3.5 py-1.5 ${
                active ? 'bg-amber-800' : 'border border-stone-300 bg-white'
              }`}
            >
              <Text className={`text-xs font-semibold ${active ? 'text-white' : 'text-stone-700'}`}>
                {tab.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <FlatList
        data={books}
        keyExtractor={(item) => item.code}
        renderItem={renderBook}
        showsVerticalScrollIndicator={false}
      />

      <Modal
        visible={selectedBook !== null}
        animationType="slide"
        transparent
        onRequestClose={() => setSelectedBook(null)}
      >
        <View className="flex-1 justify-end bg-black/40">
          {selectedBook ? (
            <View className="max-h-[78%] rounded-t-3xl bg-white px-5 pb-8 pt-5">
              <View className="mb-3 flex-row items-center justify-between">
                <View>
                  <Text className="text-xl font-bold text-stone-900">{selectedBook.namePt}</Text>
                  <Text className="text-xs text-stone-500">
                    {(completedMap[selectedBook.code] ?? []).length} de {selectedBook.chapters}{' '}
                    capítulos lidos
                  </Text>
                </View>

                <Pressable
                  onPress={() => setSelectedBook(null)}
                  className="rounded-lg bg-stone-100 px-3 py-1.5"
                >
                  <Text className="text-xs font-semibold text-stone-700">Fechar</Text>
                </Pressable>
              </View>

              <View className="mb-4 flex-row gap-2">
                <Pressable
                  onPress={() => void toggleWholeBook(selectedBook.code, true)}
                  className="rounded-lg bg-amber-800 px-3 py-2"
                >
                  <Text className="text-xs font-semibold text-white">Marcar livro inteiro</Text>
                </Pressable>
                <Pressable
                  onPress={() => void toggleWholeBook(selectedBook.code, false)}
                  className="rounded-lg border border-stone-300 px-3 py-2"
                >
                  <Text className="text-xs font-semibold text-stone-700">Limpar livro</Text>
                </Pressable>
              </View>

              <ScrollView>
                <View className="flex-row flex-wrap gap-2">
                  {Array.from({ length: selectedBook.chapters }, (_, idx) => idx + 1).map(
                    (chapter) => {
                      const isRead = (completedMap[selectedBook.code] ?? []).includes(chapter);
                      return (
                        <Pressable
                          key={chapter}
                          onPress={() => void toggleChapters(selectedBook.code, [chapter], !isRead)}
                          className={`h-10 w-12 items-center justify-center rounded-lg border ${
                            isRead
                              ? 'border-amber-800 bg-amber-800'
                              : 'border-stone-300 bg-stone-50'
                          }`}
                        >
                          <Text
                            className={`text-xs font-semibold ${
                              isRead ? 'text-white' : 'text-stone-800'
                            }`}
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
