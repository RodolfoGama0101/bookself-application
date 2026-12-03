'use client';

import {
  type CatalogMediaType,
  createMediaItemSchema,
  getStatusTone,
  type MediaStatus,
  type StatusTone,
} from '@bookself/shared';
import {
  CheckCircle2,
  Clapperboard,
  Film,
  Music,
  Plus,
  Search,
  Star,
  Trash2,
  Tv,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Badge, type BadgeProps } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PageHeader } from '@/components/ui/page-header';
import { Progress } from '@/components/ui/progress';
import { Select } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { useBookself } from '@/lib/bookself-provider';
import { cn } from '@/lib/utils';

const TYPE_LABELS: Record<CatalogMediaType, string> = {
  movie: 'Filme',
  series: 'Série',
  music: 'Música',
};

const TYPE_PLURAL_LABELS: Record<CatalogMediaType, string> = {
  movie: 'Filmes',
  series: 'Séries',
  music: 'Músicas',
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

const TYPE_ICON_BOX: Record<CatalogMediaType, string> = {
  movie: 'bg-secondary text-primary',
  series: 'bg-info-subtle text-info-foreground',
  music: 'bg-success-subtle text-success-foreground',
};

function MediaTypeBadgeIcon({ type }: { type: CatalogMediaType }) {
  const Icon = type === 'movie' ? Film : type === 'series' ? Tv : Music;
  return (
    <span
      className={cn(
        'flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-border/60',
        TYPE_ICON_BOX[type],
      )}
    >
      <Icon className="h-4 w-4" />
    </span>
  );
}

export default function MediaPage() {
  const { mediaItems, addMediaItem, updateMediaItem, deleteMediaItem } = useBookself();

  const [typeFilter, setTypeFilter] = useState<'all' | CatalogMediaType>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | MediaStatus>('all');
  const [search, setSearch] = useState('');
  const [showForm, setShowForm] = useState(false);

  const [title, setTitle] = useState('');
  const [type, setType] = useState<CatalogMediaType>('movie');
  const [status, setStatus] = useState<MediaStatus>('planned');
  const [creator, setCreator] = useState('');
  const [releaseYear, setReleaseYear] = useState('');
  const [runtimeMinutes, setRuntimeMinutes] = useState('');
  const [totalEpisodes, setTotalEpisodes] = useState('');
  const [currentEpisode, setCurrentEpisode] = useState('');
  const [album, setAlbum] = useState('');
  const [totalTracks, setTotalTracks] = useState('');
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const typeCounts = useMemo(() => {
    const counts: Record<'all' | CatalogMediaType, number> = {
      all: mediaItems.length,
      movie: 0,
      series: 0,
      music: 0,
    };
    for (const item of mediaItems) {
      counts[item.type] += 1;
    }
    return counts;
  }, [mediaItems]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return mediaItems.filter((item) => {
      if (typeFilter !== 'all' && item.type !== typeFilter) return false;
      if (statusFilter !== 'all' && item.status !== statusFilter) return false;
      if (
        q &&
        !item.title.toLowerCase().includes(q) &&
        !(item.details.creator ?? '').toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [mediaItems, search, statusFilter, typeFilter]);

  async function handleCreateMedia(event: React.FormEvent) {
    event.preventDefault();
    setFormError(null);

    const parsed = createMediaItemSchema.safeParse({
      title,
      type,
      status,
      creator: creator.trim() || null,
      releaseYear: releaseYear.trim() ? Number(releaseYear) : null,
      runtimeMinutes: type === 'movie' && runtimeMinutes.trim() ? Number(runtimeMinutes) : null,
      totalEpisodes: type === 'series' && totalEpisodes.trim() ? Number(totalEpisodes) : null,
      currentEpisode: type === 'series' && currentEpisode.trim() ? Number(currentEpisode) : null,
      album: type === 'music' && album.trim() ? album.trim() : null,
      totalTracks: type === 'music' && totalTracks.trim() ? Number(totalTracks) : null,
      notes,
    });

    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message ?? 'Dados inválidos');
      return;
    }

    await addMediaItem(parsed.data);
    setTitle('');
    setCreator('');
    setReleaseYear('');
    setRuntimeMinutes('');
    setTotalEpisodes('');
    setCurrentEpisode('');
    setAlbum('');
    setTotalTracks('');
    setNotes('');
    setShowForm(false);
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Catálogo de mídias"
        description="Organize filmes, séries e álbuns musicais com progresso de episódios, notas e avaliações."
        badge={
          <Badge variant="secondary" className="tabular-nums">
            {mediaItems.length} {mediaItems.length === 1 ? 'item' : 'itens'}
          </Badge>
        }
        actions={
          <Button
            size="sm"
            variant={showForm ? 'outline' : 'default'}
            onClick={() => setShowForm((prev) => !prev)}
          >
            <Plus className="h-4 w-4" />
            {showForm ? 'Fechar formulário' : 'Nova mídia'}
          </Button>
        }
      />

      {showForm ? (
        <Card>
          <CardHeader>
            <CardTitle>Adicionar filme, série ou música</CardTitle>
            <CardDescription>Campos adaptados automaticamente ao tipo selecionado.</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCreateMedia} className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="media-type">Tipo</Label>
                <Select
                  id="media-type"
                  value={type}
                  onChange={(e) => setType(e.target.value as CatalogMediaType)}
                >
                  <option value="movie">Filme</option>
                  <option value="series">Série</option>
                  <option value="music">Música / Álbum</option>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="media-status">Status</Label>
                <Select
                  id="media-status"
                  value={status}
                  onChange={(e) => setStatus(e.target.value as MediaStatus)}
                >
                  <option value="planned">Planejado</option>
                  <option value="in_progress">Em andamento</option>
                  <option value="completed">Concluído</option>
                  <option value="paused">Pausado</option>
                  <option value="dropped">Abandonado</option>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="media-title">Título</Label>
                <Input
                  id="media-title"
                  placeholder="Ex: The Chosen, Messiah"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="media-creator">
                  {type === 'music' ? 'Artista ou compositor' : 'Diretor ou criador'}
                </Label>
                <Input
                  id="media-creator"
                  placeholder="Opcional"
                  value={creator}
                  onChange={(e) => setCreator(e.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="media-year">Ano de lançamento</Label>
                <Input
                  id="media-year"
                  type="number"
                  placeholder="Ex: 2024"
                  value={releaseYear}
                  onChange={(e) => setReleaseYear(e.target.value)}
                />
              </div>

              {type === 'movie' ? (
                <div className="space-y-1.5">
                  <Label htmlFor="media-runtime">Duração (minutos)</Label>
                  <Input
                    id="media-runtime"
                    type="number"
                    min={1}
                    placeholder="Ex: 120"
                    value={runtimeMinutes}
                    onChange={(e) => setRuntimeMinutes(e.target.value)}
                  />
                </div>
              ) : null}

              {type === 'series' ? (
                <>
                  <div className="space-y-1.5">
                    <Label htmlFor="media-total-ep">Total de episódios</Label>
                    <Input
                      id="media-total-ep"
                      type="number"
                      min={1}
                      value={totalEpisodes}
                      onChange={(e) => setTotalEpisodes(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="media-curr-ep">Episódio atual</Label>
                    <Input
                      id="media-curr-ep"
                      type="number"
                      min={0}
                      value={currentEpisode}
                      onChange={(e) => setCurrentEpisode(e.target.value)}
                    />
                  </div>
                </>
              ) : null}

              {type === 'music' ? (
                <>
                  <div className="space-y-1.5">
                    <Label htmlFor="media-album">Álbum</Label>
                    <Input
                      id="media-album"
                      value={album}
                      onChange={(e) => setAlbum(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="media-tracks">Total de faixas</Label>
                    <Input
                      id="media-tracks"
                      type="number"
                      min={1}
                      value={totalTracks}
                      onChange={(e) => setTotalTracks(e.target.value)}
                    />
                  </div>
                </>
              ) : null}

              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="media-notes">Notas</Label>
                <Textarea
                  id="media-notes"
                  placeholder="Comentários, temporada ou impressões..."
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                />
              </div>

              {formError ? (
                <Alert tone="error" className="sm:col-span-2">
                  {formError}
                </Alert>
              ) : null}

              <div className="flex justify-end gap-2 sm:col-span-2">
                <Button type="button" variant="outline" onClick={() => setShowForm(false)}>
                  Cancelar
                </Button>
                <Button type="submit">Salvar mídia</Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}

      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              placeholder="Buscar por título ou criador"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-9"
            />
          </div>

          <div className="inline-flex flex-wrap rounded-xl border border-border bg-muted/50 p-1">
            {(['all', 'movie', 'series', 'music'] as const).map((t) => {
              const active = typeFilter === t;
              return (
                <button
                  key={t}
                  type="button"
                  onClick={() => setTypeFilter(t)}
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium tabular-nums transition-colors',
                    active
                      ? 'bg-card text-foreground shadow-sm ring-1 ring-border'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  <span>{t === 'all' ? 'Todos' : TYPE_PLURAL_LABELS[t]}</span>
                  <span className="text-[11px] text-muted-foreground">{typeCounts[t]}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {(['all', 'in_progress', 'planned', 'completed'] as const).map((st) => (
            <Button
              key={st}
              size="sm"
              variant={statusFilter === st ? 'secondary' : 'outline'}
              onClick={() => setStatusFilter(st)}
            >
              {st === 'all' ? 'Todos os status' : STATUS_LABELS[st]}
            </Button>
          ))}
        </div>
      </div>

      <section className="grid gap-4 md:grid-cols-2">
        {filteredItems.length === 0 ? (
          mediaItems.length === 0 ? (
            <EmptyState
              icon={Clapperboard}
              title="Seu catálogo de mídias está vazio"
              description="Cadastre um filme, série ou álbum para registrar seu progresso e notas."
              className="md:col-span-2"
              action={
                !showForm ? (
                  <Button size="sm" onClick={() => setShowForm(true)}>
                    <Plus className="h-4 w-4" />
                    Adicionar primeira mídia
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <EmptyState
              icon={Clapperboard}
              title="Nenhuma mídia combina com os filtros"
              description="Ajuste a busca, o tipo ou o filtro de status aplicado."
              className="md:col-span-2"
              action={
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setSearch('');
                    setTypeFilter('all');
                    setStatusFilter('all');
                  }}
                >
                  Limpar filtros
                </Button>
              }
            />
          )
        ) : (
          filteredItems.map((item) => {
            const totalEp = item.details.totalEpisodes ?? 0;
            const currEp = item.details.currentEpisode ?? 0;
            const seriesPct = totalEp > 0 ? Math.min(100, Math.round((currEp / totalEp) * 100)) : 0;
            const tone = getStatusTone(item.status);

            return (
              <Card key={item.id} interactive className="flex flex-col justify-between">
                <CardHeader className="pb-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-start gap-3">
                      <MediaTypeBadgeIcon type={item.type} />
                      <div className="min-w-0 space-y-1">
                        <CardTitle className="line-clamp-2">{item.title}</CardTitle>
                        <CardDescription className="truncate">
                          {item.details.creator ?? TYPE_LABELS[item.type]}
                        </CardDescription>
                        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                          <Badge variant="outline" className="text-[11px]">
                            {TYPE_LABELS[item.type]}
                          </Badge>
                          {item.details.releaseYear ? (
                            <span className="text-[11px] tabular-nums text-muted-foreground">
                              {item.details.releaseYear}
                            </span>
                          ) : null}
                        </div>
                      </div>
                    </div>

                    <Badge variant={BADGE_VARIANT_BY_TONE[tone]} className="shrink-0">
                      {STATUS_LABELS[item.status]}
                    </Badge>
                  </div>
                </CardHeader>

                <CardContent className="space-y-4">
                  {item.type === 'series' && totalEp > 0 ? (
                    <div className="space-y-1.5">
                      <div className="flex justify-between text-xs tabular-nums text-muted-foreground">
                        <span>
                          Episódio {currEp} de {totalEp}
                        </span>
                        <span className="font-semibold text-foreground">{seriesPct}%</span>
                      </div>
                      <Progress
                        value={seriesPct}
                        size="sm"
                        tone={item.status === 'completed' ? 'success' : 'info'}
                      />
                    </div>
                  ) : null}

                  {item.type === 'movie' && item.details.runtimeMinutes ? (
                    <p className="text-xs tabular-nums text-muted-foreground">
                      Duração: {item.details.runtimeMinutes} minutos
                    </p>
                  ) : null}

                  {item.type === 'music' && (item.details.album || item.details.totalTracks) ? (
                    <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                      {item.details.album ? <span>Álbum: {item.details.album}</span> : null}
                      {item.details.totalTracks ? (
                        <span className="tabular-nums">{item.details.totalTracks} faixas</span>
                      ) : null}
                    </div>
                  ) : null}

                  {item.notes ? (
                    <p className="line-clamp-2 text-xs leading-relaxed text-muted-foreground">
                      {item.notes}
                    </p>
                  ) : null}

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-3">
                    <div className="flex items-center gap-0.5">
                      {[1, 2, 3, 4, 5].map((star) => {
                        const active = (item.rating ?? 0) >= star;
                        return (
                          <button
                            key={star}
                            type="button"
                            aria-label={`Avaliar com ${star} estrelas`}
                            onClick={() => void updateMediaItem(item.id, { rating: star })}
                            className="rounded p-1 transition-transform hover:scale-110"
                          >
                            <Star
                              className={cn(
                                'h-4 w-4',
                                active
                                  ? 'fill-warning text-warning'
                                  : 'text-muted-foreground/50 hover:text-muted-foreground',
                              )}
                            />
                          </button>
                        );
                      })}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {item.type === 'series' && item.status !== 'completed' ? (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            const nextEp = totalEp > 0 ? Math.min(totalEp, currEp + 1) : currEp + 1;
                            void updateMediaItem(item.id, {
                              currentEpisode: nextEp,
                              status:
                                totalEp > 0 && nextEp >= totalEp ? 'completed' : 'in_progress',
                            });
                          }}
                        >
                          +1 episódio
                        </Button>
                      ) : null}

                      {item.status !== 'completed' ? (
                        <Button
                          size="sm"
                          variant="soft"
                          onClick={() =>
                            void updateMediaItem(item.id, {
                              status: 'completed',
                              ...(totalEp > 0 ? { currentEpisode: totalEp } : {}),
                            })
                          }
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Concluir
                        </Button>
                      ) : null}

                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-9 w-9 text-muted-foreground hover:bg-destructive-subtle hover:text-destructive-foreground"
                        aria-label={`Excluir ${item.title}`}
                        onClick={() => void deleteMediaItem(item.id)}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                </CardContent>
              </Card>
            );
          })
        )}
      </section>
    </div>
  );
}
