import {
  calculateBibleProgress,
  calculateReadingStreak,
  TOTAL_BIBLE_BOOKS,
  TOTAL_BIBLE_CHAPTERS,
} from '@bookself/shared';
import { useMemo } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { useBookselfMobile } from '../../src/lib/bookself-context';

export default function HomeTabScreen() {
  const { apiOnline, authMode, authEmail, activePlan, activityDays, books } = useBookselfMobile();

  const bibleProgress = useMemo(
    () => calculateBibleProgress(activePlan?.completedChapters ?? {}),
    [activePlan],
  );

  const streak = useMemo(() => {
    const dates = Object.entries(activityDays)
      .filter(([, count]) => count > 0)
      .map(([date]) => date);
    return calculateReadingStreak(dates, new Date().toISOString().slice(0, 10));
  }, [activityDays]);

  const booksStats = useMemo(() => {
    let reading = 0;
    let completed = 0;
    let pagesRead = 0;

    for (const book of books) {
      pagesRead += book.details.currentPage;
      if (book.status === 'in_progress') reading += 1;
      if (book.status === 'completed') completed += 1;
    }

    return { total: books.length, reading, completed, pagesRead };
  }, [books]);

  return (
    <ScrollView className="flex-1 bg-stone-50 px-5 py-6">
      <View className="mb-4 rounded-2xl border border-stone-200 bg-white p-5">
        <Text className="text-xs font-semibold uppercase tracking-wider text-amber-800">
          Bookself Mobile
        </Text>
        <Text className="mt-1 text-2xl font-bold text-stone-900">Sua biblioteca pessoal</Text>
        <Text className="mt-2 text-xs text-stone-600">
          Status da API Go:{' '}
          {apiOnline === true
            ? 'Online'
            : apiOnline === false
              ? 'Modo Local (Offline)'
              : 'Verificando...'}
        </Text>
        <Text className="mt-1 text-xs text-stone-500">
          Sessão: {authMode === 'firebase' ? (authEmail ?? 'Firebase Auth') : 'dev:demo-user'}
        </Text>
      </View>

      <View className="mb-4 rounded-2xl border border-stone-200 bg-white p-5">
        <Text className="text-base font-semibold text-stone-900">Leitura Bíblica</Text>
        <Text className="mt-1 text-xs text-stone-500">
          {activePlan?.name ?? 'Plano padrão'} · {TOTAL_BIBLE_BOOKS} livros · {TOTAL_BIBLE_CHAPTERS}{' '}
          capítulos
        </Text>
        <Text className="mt-3 text-2xl font-bold text-amber-800">
          {bibleProgress.completedChapters}/{bibleProgress.totalChapters} (
          {bibleProgress.percentage}
          %)
        </Text>
        <Text className="mt-1 text-xs text-stone-600">
          AT: {bibleProgress.oldTestament.percentage}% · NT: {bibleProgress.newTestament.percentage}
          %
        </Text>
      </View>

      <View className="mb-4 rounded-2xl border border-stone-200 bg-white p-5">
        <Text className="text-base font-semibold text-stone-900">Streak de Leitura</Text>
        <Text className="mt-2 text-2xl font-bold text-stone-900">
          {streak.currentStreakDays} dias seguidos
        </Text>
        <Text className="mt-1 text-xs text-stone-500">
          Recorde histórico: {streak.longestStreakDays} dias
        </Text>
      </View>

      <View className="rounded-2xl border border-stone-200 bg-white p-5">
        <Text className="text-base font-semibold text-stone-900">Estante de Livros</Text>
        <Text className="mt-2 text-xl font-bold text-stone-900">
          {booksStats.total} livros · {booksStats.pagesRead} páginas lidas
        </Text>
        <Text className="mt-1 text-xs text-stone-500">
          {booksStats.reading} em andamento · {booksStats.completed} concluídos
        </Text>
      </View>
    </ScrollView>
  );
}
