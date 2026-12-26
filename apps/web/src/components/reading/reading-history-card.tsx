'use client';

import {
  type ItemSyncState,
  READING_SESSION_KIND_LABELS,
  READING_SESSION_SOURCE_LABELS,
  type ReadingSessionKind,
} from '@bookself/shared';
import { Award, BookOpen, CheckCircle2, Plus, Timer, Trash2 } from 'lucide-react';
import { ItemSyncBadge } from '@/components/item-sync-badge';
import { Badge, type BadgeProps } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { EmptyState } from '@/components/ui/empty-state';
import { Label } from '@/components/ui/label';
import { ReadingSessionsSkeleton } from '@/components/ui/page-skeleton';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import type { ReadingSession } from '@/lib/bookself-provider';
import { cn } from '@/lib/utils';

const KIND_BADGE_VARIANT: Record<ReadingSessionKind, BadgeProps['variant']> = {
  reading: 'secondary',
  reread: 'secondary',
  correction: 'warning',
  edition_change: 'outline',
};

interface ReadingHistoryCardProps {
  periodMetrics:
    | {
        pagesRead: number;
        sessionsCount: number;
        booksCompleted: number;
        durationMinutes: number;
      }
    | undefined;
  filterKind: 'all' | ReadingSessionKind;
  onChangeKind: (kind: 'all' | ReadingSessionKind) => void;
  revertOnDelete: boolean;
  onChangeRevertOnDelete: (checked: boolean) => void;
  readingSessions: ReadingSession[];
  loading: boolean;
  loadingMore: boolean;
  hasMore: boolean;
  onLoadMore: () => void;
  onOpenNewSession: () => void;
  getItemSyncState: (entityType: 'reading_session', entityId: string) => ItemSyncState;
  deletePendingId: string | null;
  onRequestDelete: (session: ReadingSession, trigger: HTMLElement) => void;
}

export function ReadingHistoryCard({
  periodMetrics,
  filterKind,
  onChangeKind,
  revertOnDelete,
  onChangeRevertOnDelete,
  readingSessions,
  loading,
  loadingMore,
  hasMore,
  onLoadMore,
  onOpenNewSession,
  getItemSyncState,
  deletePendingId,
  onRequestDelete,
}: ReadingHistoryCardProps) {
  return (
    <section aria-label="Histórico de sessões de leitura">
      <Card>
        <CardHeader className="space-y-3 pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="space-y-1">
              <CardTitle className="text-base font-semibold">Histórico de sessões</CardTitle>
              <p className="font-metric text-xs text-muted-foreground">
                {periodMetrics?.pagesRead ?? 0} págs · {periodMetrics?.sessionsCount ?? 0} sessões ·{' '}
                {periodMetrics?.booksCompleted ?? 0} concluídos ·{' '}
                {periodMetrics?.durationMinutes ?? 0} min
              </p>
            </div>

            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <Checkbox
                id="revert-on-delete"
                checked={revertOnDelete}
                onCheckedChange={(checked) => onChangeRevertOnDelete(checked === true)}
              />
              <Label htmlFor="revert-on-delete" className="cursor-pointer text-inherit">
                Reverter página ao excluir
              </Label>
            </div>
          </div>

          <ToggleGroup
            type="single"
            aria-label="Tipo de sessão"
            value={filterKind}
            onValueChange={(value) => {
              if (value) {
                onChangeKind(value as 'all' | ReadingSessionKind);
              }
            }}
            className="gap-1.5"
          >
            {(['all', 'reading', 'reread', 'correction', 'edition_change'] as const).map((kind) => {
              const label = kind === 'all' ? 'Todos os tipos' : READING_SESSION_KIND_LABELS[kind];
              return (
                <ToggleGroupItem
                  key={kind}
                  value={kind}
                  className="min-h-9 rounded-lg border border-border bg-card px-3 text-xs font-medium text-muted-foreground hover:bg-secondary hover:text-foreground data-[state=on]:border-primary data-[state=on]:bg-primary data-[state=on]:text-primary-foreground data-[state=on]:shadow-none data-[state=on]:ring-0"
                >
                  {label}
                </ToggleGroupItem>
              );
            })}
          </ToggleGroup>
        </CardHeader>

        <CardContent className="space-y-3">
          {loading && readingSessions.length === 0 ? (
            <div aria-busy="true">
              <p role="status" aria-live="polite" className="sr-only">
                Carregando sessões de leitura…
              </p>
              <ReadingSessionsSkeleton count={3} />
            </div>
          ) : readingSessions.length === 0 ? (
            <EmptyState
              icon={Award}
              title="Nenhuma sessão registrada neste filtro"
              description="Use o cronômetro de foco acima ou registre uma sessão manual para construir seu histórico."
              action={
                <Button type="button" size="sm" onClick={onOpenNewSession}>
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  Registrar sessão
                </Button>
              }
            />
          ) : (
            <div className="divide-y divide-border/70">
              {readingSessions.map((item) => {
                const deltaDisplay =
                  item.kind === 'edition_change'
                    ? `Edição ${item.fromTotalPages ?? '?'} → ${item.toTotalPages ?? '?'} pág.`
                    : `${item.amount > 0 ? `+${item.amount}` : item.amount} pág.`;

                return (
                  <div
                    key={item.id}
                    className="flex flex-wrap items-start justify-between gap-3 py-3.5 first:pt-0 last:pb-0"
                  >
                    <div className="flex min-w-0 flex-1 items-start gap-3">
                      <div
                        className={cn(
                          'mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl',
                          item.source === 'timer'
                            ? 'bg-secondary text-foreground'
                            : 'bg-surface-subtle text-muted-foreground',
                        )}
                        aria-hidden="true"
                      >
                        {item.source === 'timer' ? (
                          <Timer className="h-4 w-4" />
                        ) : (
                          <BookOpen className="h-4 w-4" />
                        )}
                      </div>

                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold text-foreground">
                            {item.bookTitle}
                          </span>
                          <Badge variant={KIND_BADGE_VARIANT[item.kind]}>
                            {READING_SESSION_KIND_LABELS[item.kind]}
                          </Badge>
                          <Badge
                            variant={item.source === 'timer' ? 'secondary' : 'outline'}
                            className="text-[11px]"
                          >
                            {READING_SESSION_SOURCE_LABELS[item.source]}
                          </Badge>
                          {item.completedBook ? (
                            <Badge variant="success" className="gap-1">
                              <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                              Concluído
                            </Badge>
                          ) : null}
                          <ItemSyncBadge state={getItemSyncState('reading_session', item.id)} />
                        </div>

                        <p className="text-xs text-muted-foreground">
                          {item.bookAuthor} · <span className="font-metric">{item.loggedDate}</span>{' '}
                          ·{' '}
                          <span className="font-metric font-medium text-foreground">
                            Pág. {item.fromPage} → {item.toPage}
                          </span>{' '}
                          ({deltaDisplay})
                          {item.durationMinutes ? ` · ${item.durationMinutes} min` : ''}
                        </p>

                        {item.note ? (
                          <p className="text-xs leading-relaxed text-muted-foreground">
                            {item.note}
                          </p>
                        ) : null}
                      </div>
                    </div>

                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="h-9 w-9 shrink-0 text-muted-foreground hover:bg-destructive-subtle hover:text-destructive-foreground"
                      aria-label={`Remover registro de ${item.bookTitle}`}
                      disabled={deletePendingId === item.id}
                      onClick={(event) => onRequestDelete(item, event.currentTarget)}
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </Button>
                  </div>
                );
              })}
            </div>
          )}

          {hasMore ? (
            <div className="flex justify-center pt-3">
              <Button type="button" variant="outline" disabled={loadingMore} onClick={onLoadMore}>
                {loadingMore ? 'Carregando...' : 'Carregar mais sessões'}
              </Button>
            </div>
          ) : null}
        </CardContent>
      </Card>
    </section>
  );
}
