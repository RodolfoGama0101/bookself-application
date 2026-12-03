import {
  BIBLE_TRANSLATION,
  type BibleBook,
  calculateBibleProgress,
  searchBibleBooks,
  type Testament,
} from '@bookself/shared';
import { Ionicons } from '@expo/vector-icons';
import { useMemo, useState } from 'react';
import { FlatList, Modal, Pressable, ScrollView, Text, View } from 'react-native';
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

  const completedMap = useMemo(() => activePlan?.completedChapters ?? {}, [activePlan]);
  const summary = useMemo(() => calculateBibleProgress(completedMap), [completedMap]);

  const books = useMemo(() => searchBibleBooks(search, filter), [filter, search]);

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
                  onPress={() => void toggleWholeBook(selectedBook.code, true)}
                />
                <Button
                  label="Limpar"
                  variant="outline"
                  icon="refresh-outline"
                  onPress={() => void toggleWholeBook(selectedBook.code, false)}
                />
              </View>

              <ScrollView showsVerticalScrollIndicator={false}>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingBottom: 12 }}>
                  {Array.from({ length: selectedBook.chapters }, (_, idx) => idx + 1).map(
                    (chapter) => {
                      const isRead = (completedMap[selectedBook.code] ?? []).includes(chapter);
                      return (
                        <Pressable
                          key={chapter}
                          onPress={() => void toggleChapters(selectedBook.code, [chapter], !isRead)}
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
