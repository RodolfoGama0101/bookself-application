import { type CatalogMediaType, createMediaItemSchema, type MediaStatus } from '@bookself/shared';
import { useMemo, useState } from 'react';
import { FlatList, Pressable, Text, TextInput, View } from 'react-native';
import { type MediaItem, useBookselfMobile } from '../../src/lib/bookself-context';

const TYPE_LABELS: Record<CatalogMediaType, string> = {
  movie: 'Filme',
  series: 'Série',
  music: 'Música',
};

const STATUS_LABELS: Record<MediaStatus, string> = {
  planned: 'Planejado',
  in_progress: 'Em andamento',
  completed: 'Concluído',
  paused: 'Pausado',
  dropped: 'Abandonado',
};

export default function MediaTabScreen() {
  const { mediaItems, addMediaItem, advanceEpisode, markMediaCompleted, deleteMediaItem } =
    useBookselfMobile();

  const [typeFilter, setTypeFilter] = useState<'all' | CatalogMediaType>('all');
  const [showForm, setShowForm] = useState(false);
  const [title, setTitle] = useState('');
  const [type, setType] = useState<CatalogMediaType>('movie');
  const [creator, setCreator] = useState('');
  const [totalEpisodes, setTotalEpisodes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const filteredItems = useMemo(() => {
    if (typeFilter === 'all') return mediaItems;
    return mediaItems.filter((item) => item.type === typeFilter);
  }, [mediaItems, typeFilter]);

  async function handleAddMedia() {
    setFormError(null);
    const parsed = createMediaItemSchema.safeParse({
      title,
      type,
      status: 'planned',
      creator: creator.trim() || null,
      totalEpisodes: type === 'series' && totalEpisodes.trim() ? Number(totalEpisodes) : null,
      currentEpisode: type === 'series' ? 0 : null,
    });

    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message ?? 'Dados inválidos');
      return;
    }

    await addMediaItem(parsed.data);
    setTitle('');
    setCreator('');
    setTotalEpisodes('');
    setShowForm(false);
  }

  function renderMedia({ item }: { item: MediaItem }) {
    const totalEp = item.details.totalEpisodes ?? 0;
    const currEp = item.details.currentEpisode ?? 0;

    return (
      <View className="mb-3 rounded-2xl border border-stone-200 bg-white p-4">
        <View className="flex-row items-start justify-between">
          <View className="flex-1 pr-2">
            <Text className="text-base font-bold text-stone-900">{item.title}</Text>
            <Text className="text-xs text-stone-500">
              {TYPE_LABELS[item.type]}
              {item.details.creator ? ` · ${item.details.creator}` : ''}
            </Text>
          </View>
          <View className="rounded-full bg-stone-100 px-2.5 py-1">
            <Text className="text-xs font-medium text-stone-700">{STATUS_LABELS[item.status]}</Text>
          </View>
        </View>

        {item.type === 'series' && totalEp > 0 ? (
          <Text className="mt-2 text-xs text-stone-600">
            Episódio {currEp} de {totalEp}
          </Text>
        ) : null}

        <View className="mt-3 flex-row gap-2">
          {item.type === 'series' && item.status !== 'completed' ? (
            <Pressable
              onPress={() => void advanceEpisode(item.id)}
              className="rounded-lg border border-stone-300 px-3 py-1.5"
            >
              <Text className="text-xs font-semibold text-stone-700">+1 ep.</Text>
            </Pressable>
          ) : null}

          {item.status !== 'completed' ? (
            <Pressable
              onPress={() => void markMediaCompleted(item.id)}
              className="rounded-lg bg-amber-800 px-3 py-1.5"
            >
              <Text className="text-xs font-semibold text-white">Concluir</Text>
            </Pressable>
          ) : null}

          <Pressable
            onPress={() => void deleteMediaItem(item.id)}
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
        <Text className="text-lg font-bold text-stone-900">Mídias ({mediaItems.length})</Text>
        <Pressable
          onPress={() => setShowForm((prev) => !prev)}
          className="rounded-lg bg-amber-800 px-3.5 py-2"
        >
          <Text className="text-xs font-semibold text-white">
            {showForm ? 'Fechar' : '+ Nova Mídia'}
          </Text>
        </Pressable>
      </View>

      {showForm ? (
        <View className="mb-4 rounded-2xl border border-stone-200 bg-white p-4">
          <View className="mb-2 flex-row gap-1.5">
            {(['movie', 'series', 'music'] as const).map((t) => {
              const active = type === t;
              return (
                <Pressable
                  key={t}
                  onPress={() => setType(t)}
                  className={`rounded-full px-3 py-1 ${
                    active ? 'bg-amber-800' : 'border border-stone-300'
                  }`}
                >
                  <Text
                    className={`text-xs font-semibold ${active ? 'text-white' : 'text-stone-700'}`}
                  >
                    {TYPE_LABELS[t]}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          <TextInput
            placeholder="Título"
            value={title}
            onChangeText={setTitle}
            className="mb-2 rounded-lg border border-stone-300 px-3 py-2 text-sm"
          />
          <TextInput
            placeholder={type === 'music' ? 'Artista / Compositor' : 'Diretor / Criador'}
            value={creator}
            onChangeText={setCreator}
            className="mb-2 rounded-lg border border-stone-300 px-3 py-2 text-sm"
          />
          {type === 'series' ? (
            <TextInput
              placeholder="Total de episódios"
              keyboardType="numeric"
              value={totalEpisodes}
              onChangeText={setTotalEpisodes}
              className="mb-2 rounded-lg border border-stone-300 px-3 py-2 text-sm"
            />
          ) : null}
          {formError ? <Text className="mb-2 text-xs text-red-600">{formError}</Text> : null}
          <Pressable
            onPress={() => void handleAddMedia()}
            className="items-center rounded-lg bg-amber-800 py-2.5"
          >
            <Text className="text-xs font-semibold text-white">Salvar Mídia</Text>
          </Pressable>
        </View>
      ) : null}

      <View className="mb-3 flex-row gap-1.5">
        {(['all', 'movie', 'series', 'music'] as const).map((t) => {
          const active = typeFilter === t;
          return (
            <Pressable
              key={t}
              onPress={() => setTypeFilter(t)}
              className={`rounded-full px-3 py-1 ${
                active ? 'bg-amber-800' : 'border border-stone-300 bg-white'
              }`}
            >
              <Text className={`text-xs font-medium ${active ? 'text-white' : 'text-stone-700'}`}>
                {t === 'all' ? 'Todos' : TYPE_LABELS[t]}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <FlatList
        data={filteredItems}
        keyExtractor={(item) => item.id}
        renderItem={renderMedia}
        showsVerticalScrollIndicator={false}
      />
    </View>
  );
}
