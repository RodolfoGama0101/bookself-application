import {
  type CatalogMediaType,
  createMediaItemSchema,
  getStatusTone,
  type MediaStatus,
} from '@bookself/shared';
import { Ionicons } from '@expo/vector-icons';
import { type ComponentProps, useMemo, useState } from 'react';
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
import { type MediaItem, useBookselfMobile } from '../../src/lib/bookself-context';
import { useMobileTheme } from '../../src/lib/theme-provider';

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

const TYPE_ICON: Record<CatalogMediaType, ComponentProps<typeof Ionicons>['name']> = {
  movie: 'film-outline',
  series: 'tv-outline',
  music: 'musical-notes-outline',
};

export default function MediaTabScreen() {
  const { mediaItems, addMediaItem, advanceEpisode, markMediaCompleted, deleteMediaItem } =
    useBookselfMobile();
  const { colors } = useMobileTheme();

  const [typeFilter, setTypeFilter] = useState<'all' | CatalogMediaType>('all');
  const [search, setSearch] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [title, setTitle] = useState('');
  const [type, setType] = useState<CatalogMediaType>('movie');
  const [creator, setCreator] = useState('');
  const [totalEpisodes, setTotalEpisodes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return mediaItems.filter((item) => {
      if (typeFilter !== 'all' && item.type !== typeFilter) return false;
      if (
        q &&
        !item.title.toLowerCase().includes(q) &&
        !(item.details.creator ?? '').toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [mediaItems, search, typeFilter]);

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
    const seriesPct = totalEp > 0 ? Math.min(100, Math.round((currEp / totalEp) * 100)) : 0;
    const tone = getStatusTone(item.status);

    const iconPalette = {
      movie: { bg: colors.secondary, fg: colors.primary },
      series: { bg: colors.infoSubtle, fg: colors.info },
      music: { bg: colors.successSubtle, fg: colors.success },
    }[item.type];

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
          <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10, flex: 1 }}>
            <View
              style={{
                height: 36,
                width: 36,
                borderRadius: 10,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: iconPalette.bg,
              }}
            >
              <Ionicons name={TYPE_ICON[item.type]} size={18} color={iconPalette.fg} />
            </View>

            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 16, fontWeight: '700', color: colors.foreground }}>
                {item.title}
              </Text>
              <Text style={{ fontSize: 12, color: colors.mutedForeground, marginTop: 2 }}>
                {TYPE_LABELS[item.type]}
                {item.details.creator ? ` · ${item.details.creator}` : ''}
              </Text>
            </View>
          </View>

          <Badge label={STATUS_LABELS[item.status]} tone={tone} />
        </View>

        {item.type === 'series' && totalEp > 0 ? (
          <View style={{ gap: 6 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Text
                style={{
                  fontSize: 12,
                  color: colors.mutedForeground,
                  fontVariant: ['tabular-nums'],
                }}
              >
                Episódio {currEp} de {totalEp}
              </Text>
              <Text
                style={{
                  fontSize: 12,
                  fontWeight: '700',
                  color: item.status === 'completed' ? colors.success : colors.info,
                  fontVariant: ['tabular-nums'],
                }}
              >
                {seriesPct}%
              </Text>
            </View>
            <ProgressBar
              value={seriesPct}
              tone={item.status === 'completed' ? 'success' : 'info'}
            />
          </View>
        ) : null}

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
          {item.type === 'series' && item.status !== 'completed' ? (
            <Button label="+1 ep." variant="outline" onPress={() => void advanceEpisode(item.id)} />
          ) : null}

          {item.status !== 'completed' ? (
            <Button
              label="Concluir"
              variant="secondary"
              icon="checkmark-circle-outline"
              onPress={() => void markMediaCompleted(item.id)}
            />
          ) : null}

          <Button
            label="Excluir"
            variant="destructive"
            icon="trash-outline"
            onPress={() => void deleteMediaItem(item.id)}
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
              Mídias ({mediaItems.length})
            </Text>
            <Text style={{ fontSize: 12, color: colors.mutedForeground }}>
              Filmes, séries e músicas
            </Text>
          </View>
          <Button
            label={showForm ? 'Fechar' : 'Nova Mídia'}
            icon={showForm ? 'close' : 'add'}
            variant={showForm ? 'outline' : 'primary'}
            onPress={() => setShowForm((prev) => !prev)}
          />
        </View>

        {showForm ? (
          <Card style={{ gap: 12 }}>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {(['movie', 'series', 'music'] as const).map((t) => (
                <FilterChip
                  key={t}
                  label={TYPE_LABELS[t]}
                  icon={TYPE_ICON[t]}
                  active={type === t}
                  onPress={() => setType(t)}
                />
              ))}
            </View>

            <InputField
              label="Título"
              placeholder="Ex: The Chosen"
              value={title}
              onChangeText={setTitle}
            />
            <InputField
              label={type === 'music' ? 'Artista / Compositor' : 'Diretor / Criador'}
              placeholder="Opcional"
              value={creator}
              onChangeText={setCreator}
            />
            {type === 'series' ? (
              <InputField
                label="Total de episódios"
                placeholder="Ex: 32"
                keyboardType="numeric"
                value={totalEpisodes}
                onChangeText={setTotalEpisodes}
              />
            ) : null}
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
            <Button
              label="Salvar Mídia"
              size="md"
              fullWidth
              onPress={() => void handleAddMedia()}
            />
          </Card>
        ) : null}

        <InputField
          icon="search-outline"
          placeholder="Buscar por título ou criador..."
          value={search}
          onChangeText={setSearch}
        />

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ gap: 8 }}
        >
          {(['all', 'movie', 'series', 'music'] as const).map((t) => (
            <FilterChip
              key={t}
              label={t === 'all' ? 'Todos' : TYPE_LABELS[t]}
              icon={t === 'all' ? undefined : TYPE_ICON[t]}
              active={typeFilter === t}
              onPress={() => setTypeFilter(t)}
            />
          ))}
        </ScrollView>
      </View>

      <FlatList
        data={filteredItems}
        keyExtractor={(item) => item.id}
        renderItem={renderMedia}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 24 }}
        ListEmptyComponent={
          <EmptyState
            icon="film-outline"
            title="Nenhuma mídia encontrada"
            description="Ajuste os filtros ou adicione um novo filme, série ou álbum."
            actionLabel={mediaItems.length === 0 ? 'Adicionar mídia' : 'Limpar filtros'}
            onAction={() => {
              if (mediaItems.length === 0) {
                setShowForm(true);
              } else {
                setSearch('');
                setTypeFilter('all');
              }
            }}
          />
        }
      />
    </View>
  );
}
