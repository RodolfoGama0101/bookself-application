'use client';

import {
  type CatalogMediaType,
  computeNextEpisodeUpdate,
  formatSeriesPosition,
  getStatusTone,
  type ItemSyncState,
  MEDIA_SEARCH_SOURCE_LABELS,
  type MediaSearchSuggestion,
  type MediaStatus,
  type StatusTone,
  type UpdateMediaItemInput,
  updateMediaItemSchema,
} from '@bookself/shared';
import {
  ArrowLeft,
  CheckCircle2,
  NotebookPen,
  Pencil,
  Plus,
  SlidersHorizontal,
  Star,
  StepForward,
  Trash2,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { ItemCollectionsPicker } from '@/components/item-collections-picker';
import { ItemSyncBadge } from '@/components/item-sync-badge';
import { MediaCover } from '@/components/media-cover';
import {
  DetailSection,
  DetailSheetFrame,
  DetailSpecGrid,
  type DetailSpecItem,
} from '@/components/media-detail-shell';
import { Alert } from '@/components/ui/alert';
import { Badge, type BadgeProps } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Progress } from '@/components/ui/progress';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { StarRating } from '@/components/ui/star-rating';
import { Textarea } from '@/components/ui/textarea';
import type { MediaItem } from '@/lib/bookself-provider';
import { cn } from '@/lib/utils';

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

const BADGE_VARIANT_BY_TONE: Record<StatusTone, BadgeProps['variant']> = {
  primary: 'secondary',
  muted: 'muted',
  success: 'success',
  warning: 'warning',
  destructive: 'destructive',
};

const STATUS_CHOICES: readonly MediaStatus[] = [
  'planned',
  'in_progress',
  'completed',
  'paused',
  'dropped',
];

export interface MediaDetailSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  savedItem: MediaItem | null;
  catalogItem: MediaSearchSuggestion | null;
  syncState?: ItemSyncState;
  advancing?: boolean;
  savingCatalog?: boolean;
  onQuickUpdate: (
    item: MediaItem,
    patch: UpdateMediaItemInput,
    successLabel: string,
  ) => Promise<void>;
  onAdvanceEpisode: (item: MediaItem) => Promise<void>;
  onSaveFromCatalog: (suggestion: MediaSearchSuggestion, status: MediaStatus) => Promise<void>;
  onRequestDelete: (item: MediaItem, triggerEl?: HTMLElement | null) => void;
  onFeedback?: (feedback: {
    tone: 'success' | 'warning' | 'error' | 'info';
    message: string;
  }) => void;
}

export function MediaDetailSheet({
  open,
  onOpenChange,
  savedItem,
  catalogItem,
  syncState,
  advancing = false,
  savingCatalog = false,
  onQuickUpdate,
  onAdvanceEpisode,
  onSaveFromCatalog,
  onRequestDelete,
  onFeedback,
}: MediaDetailSheetProps) {
  const [editing, setEditing] = useState(false);
  const [editingPosition, setEditingPosition] = useState(false);
  const [posSeason, setPosSeason] = useState('1');
  const [posEpisode, setPosEpisode] = useState('1');
  const [posError, setPosError] = useState<string | null>(null);

  const [editTitle, setEditTitle] = useState('');
  const [editStatus, setEditStatus] = useState<MediaStatus>('planned');
  const [editTags, setEditTags] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [editRating, setEditRating] = useState<number | null>(null);
  const [editSeason, setEditSeason] = useState('');
  const [editEpisode, setEditEpisode] = useState('');
  const [editError, setEditError] = useState<string | null>(null);
  const [editPending, setEditPending] = useState(false);

  const itemKey = savedItem ? `saved:${savedItem.id}` : catalogItem ? `cat:${catalogItem.id}` : '';

  useEffect(() => {
    setEditing(false);
    setEditingPosition(false);
    setPosError(null);
    setEditError(null);
  }, [itemKey, open]);

  function openEditMode(item: MediaItem) {
    setEditTitle(item.title);
    setEditStatus(item.status);
    setEditTags(item.tags.join(', '));
    setEditNotes(item.notes);
    setEditRating(item.rating ?? null);
    setEditSeason(
      item.details.seriesProgress?.season !== undefined
        ? String(item.details.seriesProgress.season)
        : '',
    );
    setEditEpisode(
      item.details.seriesProgress?.episode !== undefined
        ? String(item.details.seriesProgress.episode)
        : '',
    );
    setEditError(null);
    setEditing(true);
  }

  async function handleSaveEdit(event: React.FormEvent) {
    event.preventDefault();
    if (!savedItem || editPending) return;
    setEditError(null);

    const parsedSeason = editSeason.trim();
    const parsedEpisode = editEpisode.trim();
    const hasPartialPos =
      (parsedSeason === '' && parsedEpisode !== '') ||
      (parsedSeason !== '' && parsedEpisode === '');
    if (savedItem.type === 'series' && hasPartialPos) {
      setEditError('Informe temporada e episódio juntos ou deixe ambos em branco.');
      return;
    }

    const seriesProgressPayload =
      savedItem.type === 'series'
        ? parsedSeason === '' && parsedEpisode === ''
          ? null
          : { season: Number(parsedSeason), episode: Number(parsedEpisode) }
        : undefined;

    const parsed = updateMediaItemSchema.safeParse({
      title: editTitle.trim(),
      status: editStatus,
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
      ...(seriesProgressPayload !== undefined ? { seriesProgress: seriesProgressPayload } : {}),
    });

    if (!parsed.success) {
      setEditError(parsed.error.issues[0]?.message ?? 'Confira os dados informados.');
      return;
    }

    setEditPending(true);
    try {
      await onQuickUpdate(savedItem, parsed.data, 'Detalhes atualizados');
      setEditing(false);
    } finally {
      setEditPending(false);
    }
  }

  async function handleSavePosition(event: React.FormEvent) {
    event.preventDefault();
    if (!savedItem) return;
    setPosError(null);

    if (posSeason.trim() === '' && posEpisode.trim() === '') {
      await onQuickUpdate(savedItem, { seriesProgress: null }, 'Posição limpa');
      setEditingPosition(false);
      return;
    }

    const season = Number(posSeason);
    const episode = Number(posEpisode);
    if (
      !Number.isInteger(season) ||
      season < 0 ||
      season > 5000 ||
      !Number.isInteger(episode) ||
      episode < 1 ||
      episode > 5000
    ) {
      setPosError('Informe temporada (0+) e episódio (1+) válidos.');
      return;
    }

    await onQuickUpdate(
      savedItem,
      {
        seriesProgress: { season, episode },
        status: savedItem.status === 'planned' ? 'in_progress' : savedItem.status,
      },
      `Posição T${season} · E${episode}`,
    );
    setEditingPosition(false);
  }

  if (!savedItem && !catalogItem) {
    return null;
  }

  // Catalog preview mode (for items not yet saved, or opened from Explorar / Descobertas)
  if (!savedItem && catalogItem) {
    const specItems: DetailSpecItem[] = [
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

    return (
      <DetailSheetFrame
        open={open}
        onOpenChange={onOpenChange}
        backdropCoverUrl={catalogItem.coverUrl}
        hero={
          <div className="flex flex-col items-center gap-4 text-center sm:flex-row sm:items-end sm:gap-6 sm:text-left">
            <MediaCover
              type={catalogItem.type}
              title={catalogItem.title}
              creator={catalogItem.creator}
              coverUrl={catalogItem.coverUrl}
              size="xl"
              priority
              className="shrink-0 shadow-md"
            />

            <div className="min-w-0 flex-1 space-y-2.5">
              <div className="flex flex-wrap items-center justify-center gap-1.5 sm:justify-start">
                <Badge variant="secondary">{TYPE_LABELS[catalogItem.type]}</Badge>
                <Badge variant="outline">{MEDIA_SEARCH_SOURCE_LABELS[catalogItem.source]}</Badge>
                {catalogItem.externalRating ? (
                  <Badge variant="warning" className="font-metric gap-1">
                    <Star aria-hidden="true" className="h-3 w-3 fill-current" />
                    {catalogItem.externalRating.toFixed(1)}
                  </Badge>
                ) : null}
              </div>

              <div className="space-y-1">
                <DialogTitle className="break-words text-xl font-semibold leading-tight tracking-[-0.015em] text-foreground sm:text-2xl">
                  {catalogItem.title}
                </DialogTitle>
                {catalogItem.originalTitle &&
                catalogItem.originalTitle.toLowerCase() !== catalogItem.title.toLowerCase() ? (
                  <p className="text-xs text-muted-foreground">
                    Título original: {catalogItem.originalTitle}
                  </p>
                ) : null}
                <DialogDescription className="text-sm text-muted-foreground">
                  {[
                    catalogItem.creator,
                    catalogItem.releaseYear ? String(catalogItem.releaseYear) : null,
                    catalogItem.runtimeMinutes ? `${catalogItem.runtimeMinutes} min` : null,
                  ]
                    .filter(Boolean)
                    .join(' · ') || TYPE_LABELS[catalogItem.type]}
                </DialogDescription>
              </div>
            </div>
          </div>
        }
        footer={
          <div className="flex items-center gap-2">
            <Button
              type="button"
              className="min-h-11 flex-1 sm:min-h-10 sm:flex-none"
              disabled={savingCatalog}
              onClick={() => void onSaveFromCatalog(catalogItem, 'planned')}
            >
              <Plus aria-hidden="true" className="h-4 w-4" />
              {savingCatalog ? 'Salvando…' : 'Salvar na lista'}
            </Button>
            <Button
              type="button"
              variant="outline"
              className="min-h-11 sm:min-h-10"
              disabled={savingCatalog}
              onClick={() => void onSaveFromCatalog(catalogItem, 'completed')}
            >
              <CheckCircle2 aria-hidden="true" className="h-4 w-4" />
              Concluído
            </Button>
          </div>
        }
      >
        {catalogItem.genres.length > 0 ? (
          <DetailSection title="Gêneros">
            <div className="flex flex-wrap gap-1.5">
              {catalogItem.genres.map((genre) => (
                <span
                  key={genre}
                  className="rounded-md bg-surface-subtle px-2.5 py-1 text-xs font-medium text-foreground/85"
                >
                  {genre}
                </span>
              ))}
            </div>
          </DetailSection>
        ) : null}

        {catalogItem.description ? (
          <DetailSection
            title="Sinopse"
            action={
              catalogItem.source !== 'tmdb' ? (
                <span className="text-[11px] text-muted-foreground">Idioma da fonte</span>
              ) : null
            }
          >
            <p className="max-w-[65ch] text-sm leading-relaxed text-foreground/90">
              {catalogItem.description}
            </p>
          </DetailSection>
        ) : null}

        <DetailSection title="Informações">
          <DetailSpecGrid items={specItems} />
        </DetailSection>
      </DetailSheetFrame>
    );
  }

  // Saved item mode (with optional catalog enrichment like synopsis/genres if present!)
  const item = savedItem as MediaItem;
  const position = formatSeriesPosition(item.details);
  const nextEpisode = computeNextEpisodeUpdate(item);
  const tone = getStatusTone(item.status);
  const externalLabel = item.externalSource
    ? (MEDIA_SEARCH_SOURCE_LABELS[
        item.externalSource.provider as keyof typeof MEDIA_SEARCH_SOURCE_LABELS
      ] ?? item.externalSource.provider)
    : null;

  const specItems: DetailSpecItem[] = [
    { label: 'Tipo', value: TYPE_LABELS[item.type] },
    ...(item.details.originalTitle &&
    item.details.originalTitle.toLowerCase() !== item.title.toLowerCase()
      ? [{ label: 'Título original', value: item.details.originalTitle }]
      : []),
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

  const subtitleParts = [
    item.details.creator,
    item.details.releaseYear ? String(item.details.releaseYear) : null,
    item.type === 'movie' && item.details.runtimeMinutes
      ? `${item.details.runtimeMinutes} min`
      : null,
  ].filter(Boolean);

  return (
    <DetailSheetFrame
      open={open}
      onOpenChange={onOpenChange}
      closeDisabled={editPending}
      backdropCoverUrl={item.coverUrl}
      headerLeft={
        editing ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={editPending}
            onClick={() => setEditing(false)}
            className="-ml-2 h-9 gap-1.5 rounded-full bg-card/70 px-3 text-xs backdrop-blur-md hover:bg-card"
          >
            <ArrowLeft aria-hidden="true" className="h-3.5 w-3.5" />
            Voltar aos detalhes
          </Button>
        ) : null
      }
      hero={
        <div className="flex flex-col items-center gap-4 text-center sm:flex-row sm:items-end sm:gap-6 sm:text-left">
          <MediaCover
            type={item.type}
            title={item.title}
            creator={item.details.creator}
            coverUrl={item.coverUrl}
            size="xl"
            priority
            className="shrink-0 shadow-md"
          />

          <div className="min-w-0 flex-1 space-y-2.5">
            <div className="flex flex-wrap items-center justify-center gap-1.5 sm:justify-start">
              <Badge variant={BADGE_VARIANT_BY_TONE[tone]}>{STATUS_LABELS[item.status]}</Badge>
              <Badge variant="outline">{TYPE_LABELS[item.type]}</Badge>
              {item.type === 'series' && position.badge ? (
                <Badge variant="secondary" className="font-metric">
                  {position.badge}
                </Badge>
              ) : null}
              {catalogItem?.externalRating ? (
                <Badge variant="warning" className="font-metric gap-1">
                  <Star aria-hidden="true" className="h-3 w-3 fill-current" />
                  {catalogItem.externalRating.toFixed(1)}
                </Badge>
              ) : null}
              {syncState ? <ItemSyncBadge state={syncState} /> : null}
            </div>

            <div className="space-y-1">
              <DialogTitle className="break-words text-xl font-semibold leading-tight tracking-[-0.015em] text-foreground sm:text-2xl">
                {editing ? `Editar: ${item.title}` : item.title}
              </DialogTitle>
              {!editing &&
              item.details.originalTitle &&
              item.details.originalTitle.toLowerCase() !== item.title.toLowerCase() ? (
                <p className="text-xs text-muted-foreground">
                  Título original: {item.details.originalTitle}
                </p>
              ) : null}
              <DialogDescription className="text-sm text-muted-foreground">
                {subtitleParts.length > 0 ? subtitleParts.join(' · ') : TYPE_LABELS[item.type]}
              </DialogDescription>
            </div>

            {!editing ? (
              <div className="flex justify-center pt-0.5 sm:justify-start">
                <StarRating
                  value={item.rating ?? null}
                  onChange={(next) =>
                    void onQuickUpdate(
                      item,
                      { rating: next },
                      next === null ? 'Remoção de avaliação' : 'Avaliação',
                    )
                  }
                  label={`Avaliação de ${item.title}`}
                  clearStyle="text"
                />
              </div>
            ) : null}
          </div>
        </div>
      }
      footer={
        editing ? (
          <div className="flex items-center justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={editPending}
              className="min-h-11 sm:min-h-10"
              onClick={() => setEditing(false)}
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              form={`edit-media-form-${item.id}`}
              disabled={editPending}
              className="min-h-11 flex-1 sm:min-h-10 sm:flex-none"
            >
              {editPending ? 'Salvando…' : 'Salvar alterações'}
            </Button>
          </div>
        ) : (
          <div className="flex items-center gap-2">
            {item.type === 'series' && item.status !== 'completed' && nextEpisode ? (
              <Button
                type="button"
                className="min-h-11 flex-1 sm:min-h-10 sm:flex-none"
                disabled={advancing}
                onClick={() => void onAdvanceEpisode(item)}
              >
                <StepForward aria-hidden="true" className="h-4 w-4" />
                {advancing ? 'Salvando…' : `+1 ep (${nextEpisode.displayLabel})`}
              </Button>
            ) : item.status !== 'completed' ? (
              <Button
                type="button"
                className="min-h-11 flex-1 sm:min-h-10 sm:flex-none"
                onClick={() =>
                  void onQuickUpdate(
                    item,
                    {
                      status: 'completed',
                      ...(position.totalEpisodes > 0
                        ? { currentEpisode: position.totalEpisodes }
                        : {}),
                    },
                    'Conclusão',
                  )
                }
              >
                <CheckCircle2 aria-hidden="true" className="h-4 w-4" />
                Concluir
              </Button>
            ) : null}

            {item.type === 'series' && item.status !== 'completed' ? (
              <Button
                type="button"
                variant="outline"
                className="min-h-11 sm:min-h-10"
                onClick={() =>
                  void onQuickUpdate(
                    item,
                    {
                      status: 'completed',
                      ...(position.totalEpisodes > 0
                        ? { currentEpisode: position.totalEpisodes }
                        : {}),
                    },
                    'Conclusão',
                  )
                }
              >
                <CheckCircle2 aria-hidden="true" className="h-4 w-4" />
                Concluir
              </Button>
            ) : null}

            <Button
              type="button"
              variant="outline"
              className={cn(
                'min-h-11 sm:ml-auto sm:min-h-10',
                item.status === 'completed' && 'flex-1 sm:flex-none',
              )}
              onClick={() => openEditMode(item)}
            >
              <Pencil aria-hidden="true" className="h-4 w-4" />
              Editar
            </Button>
          </div>
        )
      }
    >
      {editing ? (
        <form id={`edit-media-form-${item.id}`} onSubmit={handleSaveEdit} className="space-y-4">
          <Field>
            <Label htmlFor={`media-edit-title-${item.id}`}>Título</Label>
            <Input
              id={`media-edit-title-${item.id}`}
              value={editTitle}
              onChange={(e) => setEditTitle(e.target.value)}
              required
              maxLength={200}
              className="text-base sm:text-sm"
            />
          </Field>

          <Field>
            <Label htmlFor={`media-edit-status-${item.id}`}>Status</Label>
            <Select value={editStatus} onValueChange={(v) => setEditStatus(v as MediaStatus)}>
              <SelectTrigger id={`media-edit-status-${item.id}`}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {STATUS_CHOICES.map((st) => (
                  <SelectItem key={st} value={st}>
                    {STATUS_LABELS[st]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>

          {item.type === 'series' ? (
            <div className="grid grid-cols-2 gap-3">
              <Field>
                <Label htmlFor={`media-edit-season-${item.id}`}>Temporada</Label>
                <Input
                  id={`media-edit-season-${item.id}`}
                  type="number"
                  min={0}
                  max={5000}
                  value={editSeason}
                  onChange={(e) => setEditSeason(e.target.value)}
                  className="text-base sm:text-sm"
                />
              </Field>
              <Field>
                <Label htmlFor={`media-edit-episode-${item.id}`}>Episódio</Label>
                <Input
                  id={`media-edit-episode-${item.id}`}
                  type="number"
                  min={1}
                  max={5000}
                  value={editEpisode}
                  onChange={(e) => setEditEpisode(e.target.value)}
                  className="text-base sm:text-sm"
                />
              </Field>
            </div>
          ) : null}

          <div className="space-y-1.5">
            <span className="text-sm font-medium leading-none">Avaliação</span>
            <StarRating
              value={editRating}
              onChange={setEditRating}
              label="Avaliação"
              clearStyle="text"
            />
          </div>

          <Field>
            <Label htmlFor={`media-edit-tags-${item.id}`}>Tags (separadas por vírgula)</Label>
            <Input
              id={`media-edit-tags-${item.id}`}
              value={editTags}
              onChange={(e) => setEditTags(e.target.value)}
              className="text-base sm:text-sm"
            />
          </Field>

          <Field>
            <Label htmlFor={`media-edit-notes-${item.id}`}>Notas</Label>
            <Textarea
              id={`media-edit-notes-${item.id}`}
              value={editNotes}
              onChange={(e) => setEditNotes(e.target.value)}
              maxLength={5000}
              className="min-h-[120px] text-base sm:text-sm"
            />
          </Field>

          {editError ? <Alert tone="error">{editError}</Alert> : null}
        </form>
      ) : (
        <>
          {item.type === 'series' ? (
            <div className="space-y-3 rounded-xl border border-border bg-surface-subtle/60 p-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div className="space-y-0.5">
                  <p className="text-xs text-muted-foreground">Progresso da série</p>
                  <p className="font-metric text-sm font-medium text-foreground">
                    {position.progressLabel ??
                      (position.badge ? position.badge : 'Nenhum episódio registrado ainda')}
                  </p>
                </div>
                {position.percentage !== null ? (
                  <span
                    className={cn(
                      'font-metric text-xl font-semibold',
                      item.status === 'completed' ? 'text-success' : 'text-foreground',
                    )}
                  >
                    {position.percentage}%
                  </span>
                ) : null}
              </div>

              {position.percentage !== null ? (
                <Progress
                  value={position.percentage}
                  label={`Progresso em ${item.title}`}
                  valueText={`${position.progressLabel ?? ''} (${position.percentage}%)`}
                  size="md"
                  tone="success"
                />
              ) : null}

              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                <Button
                  type="button"
                  size="sm"
                  variant={editingPosition ? 'secondary' : 'outline'}
                  aria-expanded={editingPosition}
                  className="min-h-9 bg-card"
                  onClick={() => {
                    if (editingPosition) {
                      setEditingPosition(false);
                    } else {
                      setPosSeason(String(item.details.seriesProgress?.season ?? 1));
                      setPosEpisode(
                        String(
                          item.details.seriesProgress?.episode ??
                            Math.max(1, item.details.currentEpisode ?? 1),
                        ),
                      );
                      setPosError(null);
                      setEditingPosition(true);
                    }
                  }}
                >
                  <SlidersHorizontal aria-hidden="true" className="h-3.5 w-3.5" />
                  Atualizar temporada / episódio
                </Button>
              </div>

              {editingPosition ? (
                <form onSubmit={handleSavePosition} className="space-y-2.5 pt-1">
                  <div className="grid grid-cols-2 gap-2.5">
                    <Field>
                      <Label htmlFor={`detail-season-${item.id}`}>Temporada</Label>
                      <Input
                        id={`detail-season-${item.id}`}
                        type="number"
                        min={0}
                        max={5000}
                        value={posSeason}
                        onChange={(e) => setPosSeason(e.target.value)}
                        className="h-10 bg-card text-base sm:h-9 sm:text-sm"
                      />
                    </Field>
                    <Field>
                      <Label htmlFor={`detail-episode-${item.id}`}>Episódio</Label>
                      <Input
                        id={`detail-episode-${item.id}`}
                        type="number"
                        min={1}
                        max={5000}
                        value={posEpisode}
                        onChange={(e) => setPosEpisode(e.target.value)}
                        className="h-10 bg-card text-base sm:h-9 sm:text-sm"
                      />
                    </Field>
                  </div>
                  {posError ? <Alert tone="error">{posError}</Alert> : null}
                  <div className="flex justify-end gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => setEditingPosition(false)}
                    >
                      Cancelar
                    </Button>
                    <Button type="submit" size="sm">
                      Salvar posição
                    </Button>
                  </div>
                </form>
              ) : null}
            </div>
          ) : null}

          <DetailSection title="Status">
            <div
              className="flex flex-wrap gap-1.5"
              role="group"
              aria-label={`Alterar status de ${item.title}`}
            >
              {STATUS_CHOICES.map((st) => {
                const active = item.status === st;
                return (
                  <Button
                    key={st}
                    type="button"
                    size="sm"
                    variant={active ? 'default' : 'outline'}
                    aria-pressed={active}
                    className="min-h-9"
                    onClick={() => {
                      if (active) return;
                      void onQuickUpdate(item, { status: st }, `Status "${STATUS_LABELS[st]}"`);
                    }}
                  >
                    {STATUS_LABELS[st]}
                  </Button>
                );
              })}
            </div>
          </DetailSection>

          {catalogItem?.genres && catalogItem.genres.length > 0 ? (
            <DetailSection title="Gêneros">
              <div className="flex flex-wrap gap-1.5">
                {catalogItem.genres.map((genre) => (
                  <span
                    key={genre}
                    className="rounded-md bg-surface-subtle px-2.5 py-1 text-xs font-medium text-foreground/85"
                  >
                    {genre}
                  </span>
                ))}
              </div>
            </DetailSection>
          ) : null}

          {catalogItem?.description ? (
            <DetailSection
              title="Sinopse"
              action={
                catalogItem.source !== 'tmdb' ? (
                  <span className="text-[11px] text-muted-foreground">Idioma da fonte</span>
                ) : null
              }
            >
              <p className="max-w-[65ch] text-sm leading-relaxed text-foreground/90">
                {catalogItem.description}
              </p>
            </DetailSection>
          ) : null}

          <DetailSection
            title="Notas pessoais"
            action={
              item.notes.trim() ? (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-8 px-2 text-xs"
                  onClick={() => openEditMode(item)}
                >
                  Editar notas
                </Button>
              ) : null
            }
          >
            {item.notes.trim() ? (
              <div className="rounded-xl border border-border bg-card p-4">
                <p className="max-w-[65ch] whitespace-pre-wrap text-sm leading-relaxed text-foreground/90">
                  {item.notes}
                </p>
              </div>
            ) : (
              <Button
                type="button"
                variant="outline"
                className="h-auto w-full justify-start gap-2.5 rounded-xl border-dashed bg-surface-subtle/30 px-4 py-3.5 text-left text-sm font-normal text-muted-foreground hover:text-foreground"
                onClick={() => openEditMode(item)}
              >
                <NotebookPen aria-hidden="true" className="h-4 w-4 shrink-0" />
                <span>
                  Adicionar notas e impressões sobre{' '}
                  {item.type === 'movie' ? 'este filme' : 'esta série'}
                </span>
              </Button>
            )}
          </DetailSection>

          {item.tags.length > 0 ? (
            <DetailSection title="Tags">
              <div className="flex flex-wrap gap-1.5">
                {item.tags.map((tag) => (
                  <span
                    key={tag}
                    className="rounded-md bg-surface-subtle px-2.5 py-1 text-xs font-medium text-muted-foreground"
                  >
                    {tag}
                  </span>
                ))}
              </div>
            </DetailSection>
          ) : null}

          <DetailSection title="Coleções">
            <ItemCollectionsPicker
              itemId={item.id}
              itemTitle={item.title}
              itemType={item.type}
              collectionIds={item.collectionIds}
              onFeedback={onFeedback}
            />
          </DetailSection>

          <DetailSection title="Informações">
            <DetailSpecGrid items={specItems} />
          </DetailSection>

          <div className="flex justify-end border-t border-border/60 pt-4">
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="min-h-10 text-destructive hover:bg-destructive-subtle hover:text-destructive-foreground"
              onClick={(event) => onRequestDelete(item, event.currentTarget)}
            >
              <Trash2 aria-hidden="true" className="h-4 w-4" />
              Remover da lista
            </Button>
          </div>
        </>
      )}
    </DetailSheetFrame>
  );
}
