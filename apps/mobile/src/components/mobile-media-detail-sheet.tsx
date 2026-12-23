import {
  type CatalogMediaType,
  computeNextEpisodeUpdate,
  DESIGN_TOKENS,
  formatSeriesPosition,
  getStatusTone,
  type ItemSyncState,
  MEDIA_SEARCH_SOURCE_LABELS,
  type MediaSearchSuggestion,
  type MediaStatus,
  type UpdateMediaItemInput,
  updateMediaItemSchema,
} from '@bookself/shared';
import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { MediaItem } from '../lib/bookself-context';
import { useMobileTheme } from '../lib/theme-provider';
import { MobileCover } from './mobile-cover';
import { MobileItemCollections } from './mobile-item-collections';
import { MobileItemSyncBadge } from './sync-status-card';
import { AlertBanner, Badge, Button, FilterChip, InputField, ProgressBar, Sheet } from './ui';

const TYPE_LABELS: Record<CatalogMediaType, string> = {
  movie: 'Filme',
  series: 'Série',
};

const STATUS_LABELS: Record<MediaStatus, string> = {
  planned: 'Planejado',
  in_progress: 'Em andamento',
  completed: 'Concluído',
  paused: 'Pausado',
  dropped: 'Abandonado',
};

const STATUS_CHOICES: readonly MediaStatus[] = [
  'planned',
  'in_progress',
  'completed',
  'paused',
  'dropped',
];

export interface MobileMediaDetailSheetProps {
  open: boolean;
  onClose: () => void;
  savedItem: MediaItem | null;
  catalogItem: MediaSearchSuggestion | null;
  syncState?: ItemSyncState;
  advancing?: boolean;
  savingCatalog?: boolean;
  onQuickUpdate: (item: MediaItem, patch: UpdateMediaItemInput, label: string) => Promise<void>;
  onAdvanceEpisode: (item: MediaItem) => Promise<void>;
  onMarkCompleted: (item: MediaItem) => Promise<void>;
  onSaveFromCatalog: (item: MediaSearchSuggestion, status: MediaStatus) => Promise<void>;
  onRequestDelete: (item: MediaItem) => void;
  onBanner?: (banner: { tone: 'success' | 'warning' | 'destructive'; message: string }) => void;
}

export function MobileMediaDetailSheet({
  open,
  onClose,
  savedItem,
  catalogItem,
  syncState,
  advancing = false,
  savingCatalog = false,
  onQuickUpdate,
  onAdvanceEpisode,
  onMarkCompleted,
  onSaveFromCatalog,
  onRequestDelete,
  onBanner,
}: MobileMediaDetailSheetProps) {
  const { colors } = useMobileTheme();
  const [editing, setEditing] = useState(false);
  const [editingPos, setEditingPos] = useState(false);
  const [posSeason, setPosSeason] = useState('1');
  const [posEpisode, setPosEpisode] = useState('1');
  const [posError, setPosError] = useState<string | null>(null);

  const [editTitle, setEditTitle] = useState('');
  const [editTags, setEditTags] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [editRating, setEditRating] = useState<number | null>(null);
  const [editStatus, setEditStatus] = useState<MediaStatus>('planned');
  const [editError, setEditError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const key = savedItem ? `s:${savedItem.id}` : catalogItem ? `c:${catalogItem.id}` : '';
  useEffect(() => {
    setEditing(false);
    setEditingPos(false);
    setPosError(null);
    setEditError(null);
  }, [key, open]);

  if (!savedItem && !catalogItem) return null;

  // Catalog preview mode
  if (!savedItem && catalogItem) {
    const specItems: Array<{ label: string; value: string; tabular?: boolean }> = [
      { label: 'Tipo', value: TYPE_LABELS[catalogItem.type] },
      ...(catalogItem.creator ? [{ label: 'Direção / Rede', value: catalogItem.creator }] : []),
      ...(catalogItem.releaseYear
        ? [{ label: 'Lançamento', value: String(catalogItem.releaseYear), tabular: true }]
        : []),
      ...(catalogItem.runtimeMinutes
        ? [{ label: 'Duração', value: `${catalogItem.runtimeMinutes} min`, tabular: true }]
        : []),
      ...(catalogItem.totalEpisodes
        ? [{ label: 'Episódios', value: String(catalogItem.totalEpisodes), tabular: true }]
        : []),
      { label: 'Fonte', value: MEDIA_SEARCH_SOURCE_LABELS[catalogItem.source] },
    ];

    const subtitle = [
      catalogItem.creator,
      catalogItem.releaseYear ? String(catalogItem.releaseYear) : null,
      catalogItem.runtimeMinutes ? `${catalogItem.runtimeMinutes} min` : null,
    ]
      .filter(Boolean)
      .join(' · ');

    return (
      <Sheet open={open} onClose={onClose}>
        <View style={styles.root}>
          <View style={styles.handleRow}>
            <View style={[styles.handle, { backgroundColor: colors.border }]} />
          </View>

          <View style={[styles.topBar, { justifyContent: 'flex-end' }]}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Fechar detalhes"
              onPress={onClose}
              style={[
                styles.closeButton,
                { backgroundColor: colors.surfaceSubtle, borderColor: colors.border },
              ]}
            >
              <Ionicons name="close" size={18} color={colors.foreground} accessible={false} />
            </Pressable>
          </View>

          <ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.scrollContent}
          >
            <View style={styles.hero}>
              <MobileCover
                type={catalogItem.type}
                title={catalogItem.title}
                coverUrl={catalogItem.coverUrl}
                width={112}
                height={168}
                priority="high"
              />

              <View style={{ alignItems: 'center', gap: 6, paddingHorizontal: 8 }}>
                <View
                  style={{
                    flexDirection: 'row',
                    flexWrap: 'wrap',
                    justifyContent: 'center',
                    gap: 6,
                  }}
                >
                  <Badge label={TYPE_LABELS[catalogItem.type]} tone="secondary" />
                  <Badge label={MEDIA_SEARCH_SOURCE_LABELS[catalogItem.source]} tone="muted" />
                  {catalogItem.externalRating ? (
                    <Badge label={`★ ${catalogItem.externalRating.toFixed(1)}`} tone="warning" />
                  ) : null}
                </View>

                <Text
                  style={{
                    fontSize: 21,
                    lineHeight: 27,
                    fontWeight: '600',
                    color: colors.foreground,
                    textAlign: 'center',
                  }}
                >
                  {catalogItem.title}
                </Text>

                {subtitle ? (
                  <Text
                    style={{
                      fontSize: 14,
                      color: colors.mutedForeground,
                      textAlign: 'center',
                    }}
                  >
                    {subtitle}
                  </Text>
                ) : null}
              </View>
            </View>

            {catalogItem.genres.length > 0 ? (
              <View style={{ gap: 8 }}>
                <Text style={{ fontSize: 14, fontWeight: '600', color: colors.foreground }}>
                  Gêneros
                </Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                  {catalogItem.genres.map((genre) => (
                    <View
                      key={genre}
                      style={{
                        borderRadius: DESIGN_TOKENS.radius.sm,
                        backgroundColor: colors.surfaceSubtle,
                        paddingHorizontal: 10,
                        paddingVertical: 5,
                      }}
                    >
                      <Text style={{ fontSize: 12, fontWeight: '500', color: colors.foreground }}>
                        {genre}
                      </Text>
                    </View>
                  ))}
                </View>
              </View>
            ) : null}

            {catalogItem.description ? (
              <View style={{ gap: 6 }}>
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                  }}
                >
                  <Text style={{ fontSize: 14, fontWeight: '600', color: colors.foreground }}>
                    Sinopse
                  </Text>
                  {catalogItem.source !== 'tmdb' ? (
                    <Text style={{ fontSize: 11, color: colors.mutedForeground }}>
                      Idioma da fonte
                    </Text>
                  ) : null}
                </View>
                <Text style={{ fontSize: 14, lineHeight: 22, color: colors.foreground }}>
                  {catalogItem.description}
                </Text>
              </View>
            ) : null}

            <View style={{ gap: 8 }}>
              <Text style={{ fontSize: 14, fontWeight: '600', color: colors.foreground }}>
                Informações
              </Text>
              <View
                style={[
                  styles.specGrid,
                  { borderColor: colors.border, backgroundColor: colors.card },
                ]}
              >
                {specItems.map((spec, index) => (
                  <View
                    key={spec.label}
                    style={[
                      styles.specCell,
                      {
                        width:
                          specItems.length % 2 === 1 && index === specItems.length - 1
                            ? '100%'
                            : '50%',
                        borderColor: colors.border,
                        borderTopWidth: index >= 2 ? 1 : 0,
                        borderLeftWidth: index % 2 === 1 ? 1 : 0,
                      },
                    ]}
                  >
                    <Text style={{ fontSize: 11, color: colors.mutedForeground }}>
                      {spec.label}
                    </Text>
                    <Text
                      numberOfLines={1}
                      style={{
                        fontSize: 13,
                        fontWeight: '500',
                        color: colors.foreground,
                        marginTop: 2,
                        ...(spec.tabular ? { fontVariant: ['tabular-nums'] as const } : {}),
                      }}
                    >
                      {spec.value}
                    </Text>
                  </View>
                ))}
              </View>
            </View>
          </ScrollView>

          <View style={[styles.footer, { borderTopColor: colors.border }]}>
            <View style={{ flex: 1 }}>
              <Button
                label={savingCatalog ? 'Salvando...' : 'Salvar na lista'}
                icon="add"
                variant="primary"
                fullWidth
                disabled={savingCatalog}
                onPress={() => void onSaveFromCatalog(catalogItem, 'planned')}
              />
            </View>
            <Button
              label="Concluído"
              icon="checkmark-circle-outline"
              variant="outline"
              disabled={savingCatalog}
              onPress={() => void onSaveFromCatalog(catalogItem, 'completed')}
            />
          </View>
        </View>
      </Sheet>
    );
  }

  // Saved item mode
  const item = savedItem as MediaItem;
  const position = formatSeriesPosition(item.details);
  const nextEpisode = computeNextEpisodeUpdate(item);
  const tone = getStatusTone(item.status);
  const externalLabel = item.externalSource
    ? (MEDIA_SEARCH_SOURCE_LABELS[
        item.externalSource.provider as keyof typeof MEDIA_SEARCH_SOURCE_LABELS
      ] ?? item.externalSource.provider)
    : null;

  const specItems: Array<{ label: string; value: string; tabular?: boolean }> = [
    { label: 'Tipo', value: TYPE_LABELS[item.type] },
    ...(item.details.creator ? [{ label: 'Diretor / Criador', value: item.details.creator }] : []),
    ...(item.details.releaseYear
      ? [{ label: 'Ano', value: String(item.details.releaseYear), tabular: true }]
      : []),
    ...(item.details.runtimeMinutes
      ? [{ label: 'Duração', value: `${item.details.runtimeMinutes} min`, tabular: true }]
      : []),
    ...(item.type === 'series' && item.details.totalEpisodes
      ? [{ label: 'Episódios', value: String(item.details.totalEpisodes), tabular: true }]
      : []),
    ...(externalLabel ? [{ label: 'Fonte', value: externalLabel }] : []),
  ];

  const subtitle = [
    item.details.creator,
    item.details.releaseYear ? String(item.details.releaseYear) : null,
    item.type === 'movie' && item.details.runtimeMinutes
      ? `${item.details.runtimeMinutes} min`
      : null,
  ]
    .filter(Boolean)
    .join(' · ');

  function openEdit() {
    setEditTitle(item.title);
    setEditTags(item.tags.join(', '));
    setEditNotes(item.notes);
    setEditRating(item.rating ?? null);
    setEditStatus(item.status);
    setEditError(null);
    setEditing(true);
  }

  async function handleSaveEdit() {
    setEditError(null);
    const parsed = updateMediaItemSchema.safeParse({
      title: editTitle.trim(),
      tags: Array.from(
        new Set(
          editTags
            .split(',')
            .map((t) => t.trim())
            .filter(Boolean),
        ),
      ),
      notes: editNotes,
      rating: editRating,
      status: editStatus,
    });

    if (!parsed.success) {
      setEditError('Confira o título, as tags e a nota.');
      return;
    }

    setBusy(true);
    try {
      await onQuickUpdate(item, parsed.data, `Detalhes de "${editTitle.trim()}"`);
      setEditing(false);
    } finally {
      setBusy(false);
    }
  }

  async function handleSavePosition() {
    setPosError(null);
    if (posSeason.trim() === '' && posEpisode.trim() === '') {
      await onQuickUpdate(item, { seriesProgress: null }, 'Posição limpa');
      setEditingPos(false);
      return;
    }
    if (
      !/^\d+$/.test(posSeason.trim()) ||
      !/^\d+$/.test(posEpisode.trim()) ||
      Number(posSeason) > 5000 ||
      Number(posEpisode) < 1 ||
      Number(posEpisode) > 5000
    ) {
      setPosError('Informe temporada (0+) e episódio (1+) válidos.');
      return;
    }
    await onQuickUpdate(
      item,
      {
        seriesProgress: { season: Number(posSeason), episode: Number(posEpisode) },
        ...(item.status === 'planned' ? { status: 'in_progress' } : {}),
      },
      `Posição T${Number(posSeason)} · E${Number(posEpisode)}`,
    );
    setEditingPos(false);
  }

  return (
    <Sheet open={open} onClose={onClose}>
      <View style={styles.root}>
        <View style={styles.handleRow}>
          <View style={[styles.handle, { backgroundColor: colors.border }]} />
        </View>

        <View style={styles.topBar}>
          {editing ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Voltar aos detalhes"
              onPress={() => setEditing(false)}
              style={styles.backButton}
            >
              <Ionicons name="arrow-back" size={18} color={colors.foreground} accessible={false} />
              <Text style={{ fontSize: 13, fontWeight: '500', color: colors.foreground }}>
                Detalhes
              </Text>
            </Pressable>
          ) : (
            <View />
          )}

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Fechar detalhes"
            onPress={onClose}
            style={[
              styles.closeButton,
              { backgroundColor: colors.surfaceSubtle, borderColor: colors.border },
            ]}
          >
            <Ionicons name="close" size={18} color={colors.foreground} accessible={false} />
          </Pressable>
        </View>

        <ScrollView
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.scrollContent}
        >
          <View style={styles.hero}>
            <MobileCover
              type={item.type}
              title={item.title}
              coverUrl={item.coverUrl}
              width={112}
              height={168}
              priority="high"
            />

            <View style={{ alignItems: 'center', gap: 6, paddingHorizontal: 8 }}>
              <View
                style={{
                  flexDirection: 'row',
                  flexWrap: 'wrap',
                  justifyContent: 'center',
                  gap: 6,
                }}
              >
                <Badge label={STATUS_LABELS[item.status]} tone={tone} />
                <Badge label={TYPE_LABELS[item.type]} tone="muted" />
                {item.type === 'series' && position.badge ? (
                  <Badge label={position.badge} tone="secondary" />
                ) : null}
                {catalogItem?.externalRating ? (
                  <Badge label={`★ ${catalogItem.externalRating.toFixed(1)}`} tone="warning" />
                ) : null}
                {syncState ? <MobileItemSyncBadge state={syncState} /> : null}
              </View>

              <Text
                style={{
                  fontSize: 21,
                  lineHeight: 27,
                  fontWeight: '600',
                  color: colors.foreground,
                  textAlign: 'center',
                }}
              >
                {editing ? `Editar: ${item.title}` : item.title}
              </Text>

              {subtitle ? (
                <Text
                  style={{
                    fontSize: 14,
                    color: colors.mutedForeground,
                    textAlign: 'center',
                  }}
                >
                  {subtitle}
                </Text>
              ) : null}

              {!editing ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2, marginTop: 4 }}>
                  {[1, 2, 3, 4, 5].map((star) => {
                    const active = (item.rating ?? 0) >= star;
                    const selected = item.rating === star;
                    return (
                      <Pressable
                        key={star}
                        accessibilityRole="button"
                        accessibilityLabel={
                          selected
                            ? `Remover nota de ${star} estrelas`
                            : `Avaliar com ${star} estrelas`
                        }
                        accessibilityState={{ selected }}
                        onPress={() =>
                          void onQuickUpdate(
                            item,
                            { rating: selected ? null : star },
                            selected ? 'Remoção de avaliação' : 'Avaliação',
                          )
                        }
                        style={styles.starButton}
                      >
                        <Ionicons
                          name={active ? 'star' : 'star-outline'}
                          size={22}
                          color={active ? colors.warning : colors.mutedForeground}
                          accessible={false}
                        />
                      </Pressable>
                    );
                  })}
                </View>
              ) : null}
            </View>
          </View>

          {editing ? (
            <View style={{ gap: 14 }}>
              <InputField
                label="Título"
                value={editTitle}
                onChangeText={setEditTitle}
                maxLength={200}
              />

              <View style={{ gap: 6 }}>
                <Text style={{ fontSize: 13, fontWeight: '500', color: colors.foreground }}>
                  Status
                </Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  {STATUS_CHOICES.map((choice) => (
                    <FilterChip
                      key={choice}
                      label={STATUS_LABELS[choice]}
                      active={editStatus === choice}
                      onPress={() => setEditStatus(choice)}
                    />
                  ))}
                </View>
              </View>

              <InputField
                label="Tags (separadas por vírgula)"
                value={editTags}
                onChangeText={setEditTags}
              />

              <InputField
                label="Notas pessoais"
                value={editNotes}
                onChangeText={setEditNotes}
                multiline
                maxLength={5000}
              />

              {editError ? <AlertBanner tone="error" message={editError} /> : null}
            </View>
          ) : (
            <View style={{ gap: 20 }}>
              {item.type === 'series' ? (
                <View
                  style={[
                    styles.progressCard,
                    { backgroundColor: colors.surfaceSubtle, borderColor: colors.border },
                  ]}
                >
                  <View
                    style={{
                      flexDirection: 'row',
                      alignItems: 'flex-end',
                      justifyContent: 'space-between',
                      gap: 8,
                    }}
                  >
                    <View style={{ gap: 2, flex: 1 }}>
                      <Text style={{ fontSize: 12, color: colors.mutedForeground }}>
                        Progresso da série
                      </Text>
                      <Text
                        style={{
                          fontSize: 14,
                          fontWeight: '600',
                          color: colors.foreground,
                          fontVariant: ['tabular-nums'],
                        }}
                      >
                        {position.progressLabel ??
                          (position.badge ? position.badge : 'Nenhum episódio registrado')}
                      </Text>
                    </View>
                    {position.percentage !== null ? (
                      <Text
                        style={{
                          fontSize: 20,
                          fontWeight: '600',
                          color: item.status === 'completed' ? colors.success : colors.foreground,
                          fontVariant: ['tabular-nums'],
                        }}
                      >
                        {position.percentage}%
                      </Text>
                    ) : null}
                  </View>

                  {position.percentage !== null ? (
                    <ProgressBar
                      value={position.percentage}
                      label={`Progresso em ${item.title}`}
                      valueText={`${position.progressLabel ?? ''} (${position.percentage}%)`}
                      tone="success"
                      height={8}
                    />
                  ) : null}

                  <Button
                    label={
                      editingPos
                        ? 'Fechar posição'
                        : item.details.seriesProgress
                          ? `Temporada ${item.details.seriesProgress.season}, episódio ${item.details.seriesProgress.episode}`
                          : 'Atualizar temporada / episódio'
                    }
                    variant="outline"
                    icon="options-outline"
                    onPress={() => {
                      if (!editingPos) {
                        setPosSeason(String(item.details.seriesProgress?.season ?? 1));
                        setPosEpisode(
                          String(
                            item.details.seriesProgress?.episode ??
                              Math.max(1, item.details.currentEpisode ?? 1),
                          ),
                        );
                        setPosError(null);
                      }
                      setEditingPos((prev) => !prev);
                    }}
                  />

                  {editingPos ? (
                    <View style={{ gap: 10 }}>
                      <View style={{ flexDirection: 'row', gap: 10 }}>
                        <View style={{ flex: 1 }}>
                          <InputField
                            label="Temporada"
                            value={posSeason}
                            onChangeText={setPosSeason}
                            keyboardType="number-pad"
                          />
                        </View>
                        <View style={{ flex: 1 }}>
                          <InputField
                            label="Episódio"
                            value={posEpisode}
                            onChangeText={setPosEpisode}
                            keyboardType="number-pad"
                          />
                        </View>
                      </View>
                      {posError ? <AlertBanner tone="error" message={posError} /> : null}
                      <Button label="Salvar posição" onPress={() => void handleSavePosition()} />
                    </View>
                  ) : null}
                </View>
              ) : null}

              <View style={{ gap: 8 }}>
                <Text style={{ fontSize: 14, fontWeight: '600', color: colors.foreground }}>
                  Status
                </Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  {STATUS_CHOICES.map((st) => (
                    <FilterChip
                      key={st}
                      label={STATUS_LABELS[st]}
                      active={item.status === st}
                      onPress={() => {
                        if (item.status === st) return;
                        void onQuickUpdate(item, { status: st }, `Status "${STATUS_LABELS[st]}"`);
                      }}
                    />
                  ))}
                </View>
              </View>

              {catalogItem?.genres && catalogItem.genres.length > 0 ? (
                <View style={{ gap: 8 }}>
                  <Text style={{ fontSize: 14, fontWeight: '600', color: colors.foreground }}>
                    Gêneros
                  </Text>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                    {catalogItem.genres.map((genre) => (
                      <View
                        key={genre}
                        style={{
                          borderRadius: DESIGN_TOKENS.radius.sm,
                          backgroundColor: colors.surfaceSubtle,
                          paddingHorizontal: 10,
                          paddingVertical: 5,
                        }}
                      >
                        <Text style={{ fontSize: 12, fontWeight: '500', color: colors.foreground }}>
                          {genre}
                        </Text>
                      </View>
                    ))}
                  </View>
                </View>
              ) : null}

              {catalogItem?.description ? (
                <View style={{ gap: 6 }}>
                  <Text style={{ fontSize: 14, fontWeight: '600', color: colors.foreground }}>
                    Sinopse
                  </Text>
                  <Text style={{ fontSize: 14, lineHeight: 22, color: colors.foreground }}>
                    {catalogItem.description}
                  </Text>
                </View>
              ) : null}

              <View style={{ gap: 8 }}>
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                  }}
                >
                  <Text style={{ fontSize: 14, fontWeight: '600', color: colors.foreground }}>
                    Notas pessoais
                  </Text>
                  {item.notes.trim() ? (
                    <Button label="Editar notas" variant="ghost" onPress={openEdit} />
                  ) : null}
                </View>

                {item.notes.trim() ? (
                  <View
                    style={{
                      borderRadius: DESIGN_TOKENS.radius.lg,
                      borderWidth: 1,
                      borderColor: colors.border,
                      backgroundColor: colors.card,
                      padding: 14,
                    }}
                  >
                    <Text style={{ fontSize: 14, lineHeight: 22, color: colors.foreground }}>
                      {item.notes}
                    </Text>
                  </View>
                ) : (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Adicionar notas e impressões"
                    onPress={openEdit}
                    style={[
                      styles.emptyNotesPrompt,
                      { borderColor: colors.border, backgroundColor: colors.surfaceSubtle },
                    ]}
                  >
                    <Ionicons
                      name="create-outline"
                      size={18}
                      color={colors.mutedForeground}
                      accessible={false}
                    />
                    <Text style={{ fontSize: 13, color: colors.mutedForeground, flex: 1 }}>
                      Adicionar notas sobre {item.type === 'movie' ? 'este filme' : 'esta série'}
                    </Text>
                  </Pressable>
                )}
              </View>

              {item.tags.length > 0 ? (
                <View style={{ gap: 8 }}>
                  <Text style={{ fontSize: 14, fontWeight: '600', color: colors.foreground }}>
                    Tags
                  </Text>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                    {item.tags.map((tag) => (
                      <View
                        key={tag}
                        style={{
                          borderRadius: DESIGN_TOKENS.radius.sm,
                          backgroundColor: colors.surfaceSubtle,
                          paddingHorizontal: 10,
                          paddingVertical: 5,
                        }}
                      >
                        <Text
                          style={{
                            fontSize: 12,
                            fontWeight: '500',
                            color: colors.mutedForeground,
                          }}
                        >
                          {tag}
                        </Text>
                      </View>
                    ))}
                  </View>
                </View>
              ) : null}

              <View style={{ gap: 8 }}>
                <Text style={{ fontSize: 14, fontWeight: '600', color: colors.foreground }}>
                  Coleções
                </Text>
                <MobileItemCollections
                  itemId={item.id}
                  itemTitle={item.title}
                  itemType={item.type}
                  collectionIds={item.collectionIds}
                  closedLabel="+ Coleção"
                  openLabel="Fechar"
                  onBanner={onBanner}
                />
              </View>

              <View style={{ gap: 8 }}>
                <Text style={{ fontSize: 14, fontWeight: '600', color: colors.foreground }}>
                  Informações
                </Text>
                <View
                  style={[
                    styles.specGrid,
                    { borderColor: colors.border, backgroundColor: colors.card },
                  ]}
                >
                  {specItems.map((spec, index) => (
                    <View
                      key={spec.label}
                      style={[
                        styles.specCell,
                        {
                          width:
                            specItems.length % 2 === 1 && index === specItems.length - 1
                              ? '100%'
                              : '50%',
                          borderColor: colors.border,
                          borderTopWidth: index >= 2 ? 1 : 0,
                          borderLeftWidth: index % 2 === 1 ? 1 : 0,
                        },
                      ]}
                    >
                      <Text style={{ fontSize: 11, color: colors.mutedForeground }}>
                        {spec.label}
                      </Text>
                      <Text
                        numberOfLines={1}
                        style={{
                          fontSize: 13,
                          fontWeight: '500',
                          color: colors.foreground,
                          marginTop: 2,
                          ...(spec.tabular ? { fontVariant: ['tabular-nums'] as const } : {}),
                        }}
                      >
                        {spec.value}
                      </Text>
                    </View>
                  ))}
                </View>
              </View>

              <View style={{ borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 14 }}>
                <Button
                  label="Remover da lista"
                  icon="trash-outline"
                  variant="destructive"
                  onPress={() => onRequestDelete(item)}
                />
              </View>
            </View>
          )}
        </ScrollView>

        <View style={[styles.footer, { borderTopColor: colors.border }]}>
          {editing ? (
            <>
              <Button
                label="Cancelar"
                variant="outline"
                disabled={busy}
                onPress={() => setEditing(false)}
              />
              <View style={{ flex: 1 }}>
                <Button
                  label={busy ? 'Salvando...' : 'Salvar alterações'}
                  variant="primary"
                  fullWidth
                  disabled={busy}
                  onPress={() => void handleSaveEdit()}
                />
              </View>
            </>
          ) : (
            <>
              {item.type === 'series' && item.status !== 'completed' && nextEpisode ? (
                <View style={{ flex: 1 }}>
                  <Button
                    label={advancing ? 'Salvando...' : `+1 ep (${nextEpisode.displayLabel})`}
                    icon="play-skip-forward-outline"
                    variant="primary"
                    fullWidth
                    disabled={advancing}
                    onPress={() => void onAdvanceEpisode(item)}
                  />
                </View>
              ) : item.status !== 'completed' ? (
                <View style={{ flex: 1 }}>
                  <Button
                    label="Concluir"
                    icon="checkmark-circle-outline"
                    variant="primary"
                    fullWidth
                    onPress={() => void onMarkCompleted(item)}
                  />
                </View>
              ) : null}

              {item.type === 'series' && item.status !== 'completed' ? (
                <Button
                  label="Concluir"
                  icon="checkmark-circle-outline"
                  variant="outline"
                  onPress={() => void onMarkCompleted(item)}
                />
              ) : null}

              <Button label="Editar" icon="create-outline" variant="outline" onPress={openEdit} />
            </>
          )}
        </View>
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  root: { maxHeight: '100%' },
  handleRow: { alignItems: 'center', paddingBottom: 8 },
  handle: { width: 40, height: 4, borderRadius: 9999 },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  backButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: DESIGN_TOKENS.layout.minTouchTarget,
    paddingHorizontal: 4,
  },
  closeButton: {
    width: 40,
    height: 40,
    borderRadius: 9999,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrollContent: {
    paddingBottom: 20,
    gap: 20,
  },
  hero: {
    alignItems: 'center',
    gap: 14,
    paddingTop: 4,
  },
  starButton: {
    minWidth: 42,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  progressCard: {
    borderRadius: DESIGN_TOKENS.radius.lg,
    borderWidth: 1,
    padding: 14,
    gap: 10,
  },
  emptyNotesPrompt: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderRadius: DESIGN_TOKENS.radius.lg,
    paddingHorizontal: 14,
    paddingVertical: 14,
    minHeight: DESIGN_TOKENS.layout.minTouchTarget,
  },
  specGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    borderRadius: DESIGN_TOKENS.radius.lg,
    borderWidth: 1,
    overflow: 'hidden',
  },
  specCell: {
    width: '50%',
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderTopWidth: 1,
    paddingTop: 12,
  },
});
