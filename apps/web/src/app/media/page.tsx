'use client';

import { type CatalogMediaType, createMediaItemSchema, type MediaStatus } from '@bookself/shared';
import { CheckCircle2, Clapperboard, Film, Music, Plus, Star, Trash2, Tv } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Progress } from '@/components/ui/progress';
import { Select } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { useBookself } from '@/lib/bookself-provider';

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

function MediaTypeIcon({ type }: { type: CatalogMediaType }) {
  if (type === 'movie') return <Film className="h-4 w-4 text-primary" />;
  if (type === 'series') return <Tv className="h-4 w-4 text-primary" />;
  return <Music className="h-4 w-4 text-primary" />;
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
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <Clapperboard className="h-6 w-6 text-primary" />
            <h1 className="text-3xl font-bold tracking-tight">Catálogo Multi-mídia</h1>
          </div>
          <p className="text-sm text-muted-foreground">
            {mediaItems.length} itens entre filmes, séries e músicas no domínio extensível.
          </p>
        </div>

        <Button onClick={() => setShowForm((prev) => !prev)}>
          <Plus className="h-4 w-4" />
          {showForm ? 'Fechar formulário' : 'Nova Mídia'}
        </Button>
      </div>

      {showForm ? (
        <Card>
          <CardHeader>
            <CardTitle>Adicionar Filme, Série ou Música</CardTitle>
            <CardDescription>Validado com Zod compartilhado (@bookself/shared).</CardDescription>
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
                  placeholder="Ex: The Chosen, Messiah..."
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="media-creator">
                  {type === 'music' ? 'Artista / Compositor' : 'Diretor / Criador'}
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

              {formError ? <p className="text-sm text-red-600 sm:col-span-2">{formError}</p> : null}

              <div className="flex justify-end gap-2 sm:col-span-2">
                <Button type="button" variant="outline" onClick={() => setShowForm(false)}>
                  Cancelar
                </Button>
                <Button type="submit">Salvar Mídia</Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <Input
          placeholder="Buscar por título ou criador..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="max-w-xs"
        />

        {(['all', 'movie', 'series', 'music'] as const).map((t) => (
          <Button
            key={t}
            size="sm"
            variant={typeFilter === t ? 'default' : 'outline'}
            onClick={() => setTypeFilter(t)}
          >
            {t === 'all' ? 'Todos' : TYPE_LABELS[t]}
          </Button>
        ))}

        {(['all', 'in_progress', 'planned', 'completed'] as const).map((st) => (
          <Button
            key={st}
            size="sm"
            variant={statusFilter === st ? 'secondary' : 'ghost'}
            onClick={() => setStatusFilter(st)}
          >
            {st === 'all' ? 'Qualquer status' : STATUS_LABELS[st]}
          </Button>
        ))}
      </div>

      <section className="grid gap-4 md:grid-cols-2">
        {filteredItems.length === 0 ? (
          <Card className="md:col-span-2">
            <CardContent className="py-10 text-center text-sm text-muted-foreground">
              Nenhuma mídia encontrada com os filtros selecionados.
            </CardContent>
          </Card>
        ) : (
          filteredItems.map((item) => {
            const totalEp = item.details.totalEpisodes ?? 0;
            const currEp = item.details.currentEpisode ?? 0;
            const seriesPct = totalEp > 0 ? Math.min(100, Math.round((currEp / totalEp) * 100)) : 0;

            return (
              <Card key={item.id}>
                <CardHeader className="pb-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <MediaTypeIcon type={item.type} />
                        <CardTitle>{item.title}</CardTitle>
                      </div>
                      <CardDescription>
                        {TYPE_LABELS[item.type]}
                        {item.details.creator ? ` · ${item.details.creator}` : ''}
                        {item.details.releaseYear ? ` (${item.details.releaseYear})` : ''}
                      </CardDescription>
                    </div>
                    <Badge variant={item.status === 'completed' ? 'accent' : 'secondary'}>
                      {STATUS_LABELS[item.status]}
                    </Badge>
                  </div>
                </CardHeader>

                <CardContent className="space-y-4">
                  {item.type === 'series' && totalEp > 0 ? (
                    <div className="space-y-1.5">
                      <div className="flex justify-between text-xs text-muted-foreground">
                        <span>
                          Episódio {currEp} de {totalEp}
                        </span>
                        <span>{seriesPct}%</span>
                      </div>
                      <Progress value={seriesPct} />
                    </div>
                  ) : null}

                  {item.type === 'movie' && item.details.runtimeMinutes ? (
                    <p className="text-xs text-muted-foreground">
                      Duração: {item.details.runtimeMinutes} min
                    </p>
                  ) : null}

                  {item.type === 'music' && (item.details.album || item.details.totalTracks) ? (
                    <p className="text-xs text-muted-foreground">
                      {item.details.album ? `Álbum: ${item.details.album}` : ''}
                      {item.details.album && item.details.totalTracks ? ' · ' : ''}
                      {item.details.totalTracks ? `${item.details.totalTracks} faixas` : ''}
                    </p>
                  ) : null}

                  {item.notes ? (
                    <p className="line-clamp-2 text-xs text-muted-foreground">{item.notes}</p>
                  ) : null}

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <div className="flex items-center gap-1">
                      {[1, 2, 3, 4, 5].map((star) => {
                        const active = (item.rating ?? 0) >= star;
                        return (
                          <button
                            key={star}
                            type="button"
                            aria-label={`Avaliar com ${star} estrelas`}
                            onClick={() => void updateMediaItem(item.id, { rating: star })}
                            className="p-0.5"
                          >
                            <Star
                              className={`h-4 w-4 ${
                                active ? 'fill-amber-500 text-amber-500' : 'text-muted-foreground'
                              }`}
                            />
                          </button>
                        );
                      })}
                    </div>

                    <div className="flex flex-wrap gap-1.5">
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
                          +1 ep.
                        </Button>
                      ) : null}

                      {item.status !== 'completed' ? (
                        <Button
                          size="sm"
                          variant="secondary"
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
                        size="sm"
                        variant="ghost"
                        aria-label={`Excluir ${item.title}`}
                        onClick={() => void deleteMediaItem(item.id)}
                      >
                        <Trash2 className="h-4 w-4 text-muted-foreground" />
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
