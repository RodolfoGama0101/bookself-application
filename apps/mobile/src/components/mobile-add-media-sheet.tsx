import {
  buildCreateMediaInputFromSuggestion,
  type CatalogMediaType,
  createMediaItemSchema,
  DESIGN_TOKENS,
  extractApiErrorMessage,
  MEDIA_SEARCH_SOURCE_LABELS,
  type MediaSearchSuggestion,
  type MediaStatus,
  mergeMediaSuggestions,
} from '@bookself/shared';
import { Ionicons } from '@expo/vector-icons';
import { type ComponentProps, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native';
import { MobileCover } from './mobile-cover';
import { AlertBanner, Badge, Button, FilterChip, InputField, Sheet } from './ui';
import { useMobileTheme } from '../lib/theme-provider';

type AddMediaMode = 'search' | 'confirm' | 'manual';
type SearchTypeFilter = 'all' | CatalogMediaType;

const TYPE_LABELS: Record<CatalogMediaType, string> = {
  movie: 'Filme',
  series: 'Série',
};

const TYPE_ICON: Record<CatalogMediaType, ComponentProps<typeof Ionicons>['name']> = {
  movie: 'film-outline',
  series: 'tv-outline',
};

const STATUS_OPTIONS: ReadonlyArray<{ value: MediaStatus; label: string }> = [
  { value: 'planned', label: 'Planejado' },
  { value: 'in_progress', label: 'Em andamento' },
  { value: 'completed', label: 'Concluído' },
  { value: 'paused', label: 'Pausado' },
  { value: 'dropped', label: 'Abandonado' },
];

const SEARCH_TYPE_CHIPS: ReadonlyArray<{
  value: SearchTypeFilter;
  label: string;
  icon: ComponentProps<typeof Ionicons>['name'];
}> = [
  { value: 'all', label: 'Todos', icon: 'grid-outline' },
  { value: 'movie', label: 'Filmes', icon: 'film-outline' },
  { value: 'series', label: 'Séries', icon: 'tv-outline' },
];

export interface MobileAddMediaSheetProps {
  open: boolean;
  defaultType?: SearchTypeFilter;
  onClose: () => void;
  onSearchMedia: (
    type: CatalogMediaType,
    query: string,
    options?: { limit?: number; signal?: AbortSignal },
  ) => Promise<MediaSearchSuggestion[]>;
  onCreateMedia: (
    input: ReturnType<typeof createMediaItemSchema.parse>,
  ) => Promise<{ status: 'saved' | 'queued' }>;
  onBanner: (banner: { tone: 'success' | 'warning' | 'destructive'; message: string }) => void;
}

export function MobileAddMediaSheet({
  open,
  defaultType = 'all',
  onClose,
  onSearchMedia,
  onCreateMedia,
  onBanner,
}: MobileAddMediaSheetProps) {
  const { colors } = useMobileTheme();
  const [mode, setMode] = useState<AddMediaMode>('search');
  const [searchType, setSearchType] = useState<SearchTypeFilter>(defaultType);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [suggestions, setSuggestions] = useState<MediaSearchSuggestion[]>([]);
  const [hasSearched, setHasSearched] = useState(false);
  const [selectedItem, setSelectedItem] = useState<MediaSearchSuggestion | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const [manualTitle, setManualTitle] = useState('');
  const [manualOriginalTitle, setManualOriginalTitle] = useState('');
  const [manualType, setManualType] = useState<CatalogMediaType>('movie');
  const [manualCreator, setManualCreator] = useState('');
  const [manualYear, setManualYear] = useState('');
  const [manualTotalEpisodes, setManualTotalEpisodes] = useState('');
  const [status, setStatus] = useState<MediaStatus>('planned');
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const resetAll = () => {
    abortRef.current?.abort();
    setMode('search');
    setSearchType(defaultType);
    setQuery('');
    setLoading(false);
    setSearchError(null);
    setSuggestions([]);
    setHasSearched(false);
    setSelectedItem(null);
    setManualTitle('');
    setManualOriginalTitle('');
    setManualType(defaultType === 'series' ? 'series' : 'movie');
    setManualCreator('');
    setManualYear('');
    setManualTotalEpisodes('');
    setStatus('planned');
    setFormError(null);
  };

  useEffect(() => {
    if (!open) {
      resetAll();
    } else {
      setSearchType(defaultType);
      setManualType(defaultType === 'series' ? 'series' : 'movie');
    }
    return () => {
      abortRef.current?.abort();
    };
  }, [open, defaultType]);

  async function handleSearch(overrideType?: SearchTypeFilter) {
    setSearchError(null);
    const trimmed = query.trim();
    if ([...trimmed].length < 2) {
      setSearchError('Digite ao menos 2 caracteres para buscar.');
      return;
    }

    const activeType = overrideType ?? searchType;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setLoading(true);
    setHasSearched(true);
    try {
      let results: MediaSearchSuggestion[] = [];
      if (activeType === 'all') {
        const settled = await Promise.allSettled([
          onSearchMedia('movie', trimmed, { limit: 6, signal: controller.signal }),
          onSearchMedia('series', trimmed, { limit: 6, signal: controller.signal }),
        ]);
        const lists: MediaSearchSuggestion[][] = [];
        let succeeded = 0;
        for (const entry of settled) {
          if (entry.status === 'fulfilled') {
            succeeded += 1;
            lists.push(entry.value);
          }
        }
        if (controller.signal.aborted) return;
        if (succeeded === 0) {
          throw new Error('Não foi possível consultar o catálogo externo.');
        }
        results = mergeMediaSuggestions(lists, 10);
      } else {
        results = await onSearchMedia(activeType, trimmed, {
          limit: 8,
          signal: controller.signal,
        });
      }
      if (controller.signal.aborted) return;
      setSuggestions(results);
      if (results.length === 0) {
        setSearchError('Nenhum filme ou série encontrado para essa busca.');
      }
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return;
      setSearchError(err instanceof Error ? err.message : 'Erro ao buscar no catálogo externo.');
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false);
      }
    }
  }

  function handleSelectSuggestion(item: MediaSearchSuggestion) {
    setSelectedItem(item);
    setStatus('planned');
    setFormError(null);
    setMode('confirm');
  }

  function handleOpenManual() {
    setSelectedItem(null);
    setManualType(searchType === 'series' ? 'series' : 'movie');
    setManualTitle(query.trim());
    setManualOriginalTitle('');
    setManualCreator('');
    setManualYear('');
    setManualTotalEpisodes('');
    setStatus('planned');
    setFormError(null);
    setMode('manual');
  }

  async function handleSave() {
    setFormError(null);
    let parsed: ReturnType<typeof createMediaItemSchema.safeParse>;

    if (mode === 'confirm' && selectedItem) {
      parsed = buildCreateMediaInputFromSuggestion(selectedItem, status);
    } else {
      const yearNum = manualYear.trim() !== '' ? Number(manualYear.trim()) : null;
      const totalEp =
        manualType === 'series' && manualTotalEpisodes.trim() !== ''
          ? Number(manualTotalEpisodes.trim())
          : null;
      const origTrimmed = manualOriginalTitle.trim();
      parsed = createMediaItemSchema.safeParse({
        title: manualTitle,
        ...(origTrimmed && origTrimmed.toLowerCase() !== manualTitle.trim().toLowerCase()
          ? { originalTitle: origTrimmed }
          : {}),
        type: manualType,
        status,
        creator: manualCreator.trim() || null,
        releaseYear: yearNum,
        totalEpisodes: totalEp,
        currentEpisode: manualType === 'series' && totalEp ? 0 : null,
      });
    }

    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message ?? 'Confira os dados informados.');
      return;
    }

    setSaving(true);
    try {
      const outcome = await onCreateMedia(parsed.data);
      onBanner({
        tone: outcome.status === 'queued' ? 'warning' : 'success',
        message:
          outcome.status === 'queued'
            ? `"${parsed.data.title}" salvo na fila pendente (aguardando rede).`
            : `"${parsed.data.title}" adicionado à sua lista.`,
      });
      onClose();
    } catch (err) {
      setFormError(extractApiErrorMessage(err, 'Não foi possível adicionar a mídia.'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Sheet open={open} onClose={onClose}>
      <View style={{ gap: 12, flexShrink: 1, minHeight: 0, maxHeight: '100%' }}>
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            flexShrink: 0,
          }}
        >
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={{ fontSize: 18, fontWeight: '600', color: colors.foreground }}>
              Adicionar mídia
            </Text>
            <Text style={{ fontSize: 12, color: colors.mutedForeground }}>
              {mode === 'search'
                ? 'Busque no catálogo externo primeiro ou adicione manualmente.'
                : mode === 'confirm'
                  ? 'Confirme o status para salvar na sua lista.'
                  : 'Cadastre um filme ou série customizado.'}
            </Text>
          </View>
          <Button
            size="icon"
            variant="ghost"
            icon="close"
            accessibilityLabel="Fechar formulário de mídia"
            onPress={onClose}
          />
        </View>

        <ScrollView
          style={{ flexShrink: 1, minHeight: 0 }}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          {mode === 'search' ? (
            <View style={{ gap: 12, paddingBottom: 16 }}>
              <InputField
                label="Buscar filme ou série"
                icon="search-outline"
                placeholder="Ex: Vingadores, Interestelar..."
                value={query}
                onChangeText={setQuery}
                returnKeyType="search"
                onSubmitEditing={() => void handleSearch()}
              />

              <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                {SEARCH_TYPE_CHIPS.map((chip) => (
                  <FilterChip
                    key={chip.value}
                    label={chip.label}
                    icon={chip.icon}
                    active={searchType === chip.value}
                    onPress={() => {
                      setSearchType(chip.value);
                      if (hasSearched && [...query.trim()].length >= 2) {
                        void handleSearch(chip.value);
                      }
                    }}
                  />
                ))}
              </View>

              <Button
                label={loading ? 'Buscando...' : 'Buscar'}
                icon="search-outline"
                disabled={loading}
                onPress={() => void handleSearch()}
              />

              {searchError ? (
                <AlertBanner
                  tone="error"
                  message={searchError}
                  actionLabel="Adicionar manualmente"
                  onAction={handleOpenManual}
                />
              ) : null}

              {loading ? (
                <View style={{ alignItems: 'center', paddingVertical: 16 }}>
                  <ActivityIndicator color={colors.primary} />
                </View>
              ) : null}

              {!loading && suggestions.length > 0 ? (
                <View style={{ gap: 8 }}>
                  {suggestions.map((item) => {
                    const showOriginal =
                      Boolean(item.originalTitle) &&
                      item.originalTitle!.toLowerCase() !== item.title.toLowerCase();
                    return (
                      <Pressable
                        key={item.id}
                        accessibilityRole="button"
                        accessibilityLabel={`Selecionar ${item.title}`}
                        onPress={() => handleSelectSuggestion(item)}
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: 12,
                          padding: 10,
                          borderRadius: DESIGN_TOKENS.radius.lg,
                          borderWidth: 1,
                          borderColor: colors.border,
                          backgroundColor: colors.card,
                          minHeight: DESIGN_TOKENS.layout.minTouchTarget,
                        }}
                      >
                        <MobileCover
                          type={item.type}
                          title={item.title}
                          coverUrl={item.coverUrl}
                          width={40}
                          height={60}
                        />
                        <View style={{ flex: 1, gap: 2 }}>
                          <Text
                            numberOfLines={1}
                            style={{ fontSize: 14, fontWeight: '600', color: colors.foreground }}
                          >
                            {item.title}
                          </Text>
                          {showOriginal ? (
                            <Text
                              numberOfLines={1}
                              style={{ fontSize: 11, color: colors.mutedForeground }}
                            >
                              {item.originalTitle}
                            </Text>
                          ) : null}
                          <View
                            style={{
                              flexDirection: 'row',
                              flexWrap: 'wrap',
                              alignItems: 'center',
                              gap: 6,
                              marginTop: 2,
                            }}
                          >
                            <Badge label={TYPE_LABELS[item.type]} tone="muted" />
                            {item.releaseYear ? (
                              <Text
                                style={{
                                  fontSize: 11,
                                  color: colors.mutedForeground,
                                  fontVariant: ['tabular-nums'],
                                }}
                              >
                                {item.releaseYear}
                              </Text>
                            ) : null}
                            <Text style={{ fontSize: 11, color: colors.mutedForeground }}>
                              · {MEDIA_SEARCH_SOURCE_LABELS[item.source]}
                            </Text>
                          </View>
                        </View>
                      </Pressable>
                    );
                  })}
                </View>
              ) : null}

              <Button
                label="Não encontrou? Adicionar manualmente"
                variant="ghost"
                icon="create-outline"
                onPress={handleOpenManual}
              />
            </View>
          ) : (
            <View style={{ gap: 12, paddingBottom: 16 }}>
              {mode === 'confirm' && selectedItem ? (
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 12,
                    padding: 12,
                    borderRadius: DESIGN_TOKENS.radius.lg,
                    borderWidth: 1,
                    borderColor: colors.border,
                    backgroundColor: colors.surfaceSubtle,
                  }}
                >
                  <MobileCover
                    type={selectedItem.type}
                    title={selectedItem.title}
                    coverUrl={selectedItem.coverUrl}
                    width={48}
                    height={72}
                  />
                  <View style={{ flex: 1, gap: 3 }}>
                    <Text
                      numberOfLines={2}
                      style={{ fontSize: 15, fontWeight: '600', color: colors.foreground }}
                    >
                      {selectedItem.title}
                    </Text>
                    {selectedItem.originalTitle &&
                    selectedItem.originalTitle.toLowerCase() !==
                      selectedItem.title.toLowerCase() ? (
                      <Text
                        numberOfLines={1}
                        style={{ fontSize: 11, color: colors.mutedForeground }}
                      >
                        {selectedItem.originalTitle}
                      </Text>
                    ) : null}
                    <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
                      <Badge label={TYPE_LABELS[selectedItem.type]} tone="muted" />
                      {selectedItem.releaseYear ? (
                        <Text
                          style={{
                            fontSize: 11,
                            color: colors.mutedForeground,
                            fontVariant: ['tabular-nums'],
                          }}
                        >
                          {selectedItem.releaseYear}
                        </Text>
                      ) : null}
                    </View>
                  </View>
                </View>
              ) : (
                <>
                  <InputField
                    label="Título da mídia"
                    placeholder="Ex: Duna: Parte Dois"
                    value={manualTitle}
                    onChangeText={setManualTitle}
                    maxLength={200}
                  />

                  <InputField
                    label="Título original (opcional)"
                    placeholder="Ex: Dune: Part Two"
                    value={manualOriginalTitle}
                    onChangeText={setManualOriginalTitle}
                    maxLength={200}
                  />

                  <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                    {(['movie', 'series'] as const).map((type) => (
                      <FilterChip
                        key={type}
                        label={TYPE_LABELS[type]}
                        icon={TYPE_ICON[type]}
                        active={manualType === type}
                        onPress={() => setManualType(type)}
                      />
                    ))}
                  </View>

                  <InputField
                    label="Diretor / Criador"
                    placeholder="Ex: Denis Villeneuve"
                    value={manualCreator}
                    onChangeText={setManualCreator}
                    maxLength={200}
                  />

                  <InputField
                    label="Ano (opcional)"
                    placeholder="Ex: 2024"
                    value={manualYear}
                    onChangeText={setManualYear}
                    keyboardType="number-pad"
                  />

                  {manualType === 'series' ? (
                    <InputField
                      label="Total de episódios (opcional)"
                      placeholder="Ex: 12"
                      value={manualTotalEpisodes}
                      onChangeText={setManualTotalEpisodes}
                      keyboardType="number-pad"
                    />
                  ) : null}
                </>
              )}

              <View style={{ gap: 6 }}>
                <Text style={{ fontSize: 12, fontWeight: '600', color: colors.foreground }}>
                  Status
                </Text>
                <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                  {STATUS_OPTIONS.map((opt) => (
                    <FilterChip
                      key={opt.value}
                      label={opt.label}
                      active={status === opt.value}
                      onPress={() => setStatus(opt.value)}
                    />
                  ))}
                </View>
              </View>

              {formError ? <AlertBanner tone="error" message={formError} /> : null}

              <View style={{ flexDirection: 'row', gap: 8, paddingTop: 4 }}>
                <Button
                  label="Voltar"
                  variant="outline"
                  icon="arrow-back-outline"
                  disabled={saving}
                  onPress={() => {
                    setFormError(null);
                    setMode('search');
                  }}
                />
                <View style={{ flex: 1 }}>
                  <Button
                    label={saving ? 'Salvando...' : 'Adicionar mídia'}
                    disabled={saving || (mode === 'manual' && manualTitle.trim() === '')}
                    onPress={() => void handleSave()}
                  />
                </View>
              </View>
            </View>
          )}
        </ScrollView>
      </View>
    </Sheet>
  );
}
