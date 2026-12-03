import { BIBLE_BOOKS, type BibleBook, type Testament } from '@bookself/shared';
import { useMemo, useState } from 'react';
import { FlatList, Pressable, Text, View } from 'react-native';

type Filter = 'ALL' | Testament;

export default function BibleTabScreen() {
  const [filter, setFilter] = useState<Filter>('ALL');

  const books = useMemo(() => {
    if (filter === 'ALL') return [...BIBLE_BOOKS];
    return BIBLE_BOOKS.filter((book) => book.testament === filter);
  }, [filter]);

  function renderBook({ item }: { item: BibleBook }) {
    return (
      <View className="mb-2.5 flex-row items-center justify-between rounded-xl border border-stone-200 bg-white px-4 py-3">
        <View>
          <Text className="text-base font-semibold text-stone-900">{item.namePt}</Text>
          <Text className="text-xs text-stone-500">
            {item.testament === 'OT' ? 'Antigo Testamento' : 'Novo Testamento'} · {item.code}
          </Text>
        </View>
        <View className="rounded-full bg-amber-100 px-3 py-1">
          <Text className="text-xs font-semibold text-amber-900">{item.chapters} cap.</Text>
        </View>
      </View>
    );
  }

  return (
    <View className="flex-1 bg-stone-50 px-5 pt-4">
      <View className="mb-4 flex-row gap-2">
        {(
          [
            { key: 'ALL', label: 'Todos (66)' },
            { key: 'OT', label: 'Antigo (39)' },
            { key: 'NT', label: 'Novo (27)' },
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
    </View>
  );
}
