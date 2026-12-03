import { useMemo } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { calculateBibleProgress, TOTAL_BIBLE_BOOKS, TOTAL_BIBLE_CHAPTERS } from '@bookself/shared';

const SAMPLE_PROGRESS: Record<string, number[]> = {
  GEN: [1, 2, 3],
  PSA: [1, 23],
};

export default function HomeScreen() {
  const summary = useMemo(() => calculateBibleProgress(SAMPLE_PROGRESS), []);

  return (
    <ScrollView className="flex-1 bg-paper px-5 pt-6">
      <Text className="text-2xl font-bold text-ink">Bookself</Text>
      <Text className="mt-1 text-sm text-ink/70">
        Livros, leitura bíblica e futuras coleções de mídia.
      </Text>

      <View className="mt-6 rounded-2xl border border-sand bg-white p-4">
        <Text className="text-xs font-semibold uppercase tracking-wide text-terracotta">
          Leitura Bíblica
        </Text>
        <Text className="mt-2 text-lg font-semibold text-ink">
          {summary.completedChapters} de {TOTAL_BIBLE_CHAPTERS} capítulos
        </Text>
        <Text className="mt-1 text-sm text-ink/70">
          {TOTAL_BIBLE_BOOKS} livros disponíveis · {summary.percentage}% concluído (demo)
        </Text>
      </View>

      <View className="mt-4 rounded-2xl border border-sand bg-white p-4">
        <Text className="text-xs font-semibold uppercase tracking-wide text-terracotta">
          Estante de Livros
        </Text>
        <Text className="mt-2 text-base font-medium text-ink">
          Sincronizada com a API Go via @bookself/api-client
        </Text>
        <Text className="mt-1 text-sm text-ink/70">
          Pronta para autenticação com Firebase Auth nas próximas etapas.
        </Text>
      </View>
    </ScrollView>
  );
}
