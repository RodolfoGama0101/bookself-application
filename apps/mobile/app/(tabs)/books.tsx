import type { MediaStatus } from '@bookself/shared';
import { Text, View } from 'react-native';

const PLANNED_FEATURES: ReadonlyArray<{ label: string; status: MediaStatus }> = [
  { label: 'Cadastro e busca de livros', status: 'planned' },
  { label: 'Progresso por página', status: 'in_progress' },
  { label: 'Estantes e avaliações', status: 'planned' },
];

export default function BooksTabScreen() {
  return (
    <View className="flex-1 bg-stone-50 px-5 py-6">
      <View className="mb-4 rounded-2xl border border-stone-200 bg-white p-5">
        <Text className="text-lg font-bold text-stone-900">Estante de Livros</Text>
        <Text className="mt-1 text-sm text-stone-600">
          Esta aba será conectada aos endpoints /v1/books da API Go utilizando @bookself/api-client
          e Firebase Authentication na Fase 3.
        </Text>
      </View>

      {PLANNED_FEATURES.map((item) => (
        <View
          key={item.label}
          className="mb-2.5 flex-row items-center justify-between rounded-xl border border-stone-200 bg-white px-4 py-3"
        >
          <Text className="text-sm font-medium text-stone-800">{item.label}</Text>
          <Text className="text-xs uppercase text-stone-500">{item.status}</Text>
        </View>
      ))}
    </View>
  );
}
