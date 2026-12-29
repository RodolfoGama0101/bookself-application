'use client';

import {
  ACHIEVEMENT_CATEGORY_LABELS,
  ACHIEVEMENT_TIER_LABELS,
  type AchievementCategory,
  type AchievementIcon,
  type AchievementItem,
  type AchievementTier,
  deriveAchievements,
  TOTAL_BIBLE_CHAPTERS,
} from '@bookself/shared';
import {
  Award,
  Bell,
  Bookmark,
  BookMarked,
  BookOpen,
  Clapperboard,
  Compass,
  Crown,
  Feather,
  FileText,
  Film,
  Flame,
  FolderHeart,
  Layers,
  Library,
  Lock,
  Mail,
  Music,
  Scroll,
  Shield,
  Sparkles,
  Sun,
  Trophy,
  Zap,
} from 'lucide-react';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { PageHeader } from '@/components/ui/page-header';
import { Progress } from '@/components/ui/progress';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { useBookself } from '@/lib/bookself-provider';
import { cn } from '@/lib/utils';

type CategoryFilter = 'all' | AchievementCategory;
type StatusFilter = 'all' | 'unlocked' | 'locked';

const CATEGORY_ORDER: readonly CategoryFilter[] = ['all', 'bible', 'pages', 'books', 'journey'];

function renderBadgeIcon(icon: AchievementIcon, className?: string) {
  const props = { className: cn('h-5 w-5', className), 'aria-hidden': true as const };
  switch (icon) {
    case 'book-open':
      return <BookOpen {...props} />;
    case 'scroll':
      return <Scroll {...props} />;
    case 'compass':
      return <Compass {...props} />;
    case 'shield':
      return <Shield {...props} />;
    case 'music':
      return <Music {...props} />;
    case 'sun':
      return <Sun {...props} />;
    case 'feather':
      return <Feather {...props} />;
    case 'mail':
      return <Mail {...props} />;
    case 'crown':
      return <Crown {...props} />;
    case 'sparkles':
      return <Sparkles {...props} />;
    case 'bookmark':
      return <Bookmark {...props} />;
    case 'file-text':
      return <FileText {...props} />;
    case 'layers':
      return <Layers {...props} />;
    case 'award':
      return <Award {...props} />;
    case 'library':
      return <Library {...props} />;
    case 'book-marked':
      return <BookMarked {...props} />;
    case 'trophy':
      return <Trophy {...props} />;
    case 'flame':
      return <Flame {...props} />;
    case 'zap':
      return <Zap {...props} />;
    case 'folder-heart':
      return <FolderHeart {...props} />;
    case 'clapperboard':
      return <Clapperboard {...props} />;
    case 'film':
      return <Film {...props} />;
  }
}

function tierMedallionClasses(tier: AchievementTier, unlocked: boolean): string {
  if (!unlocked) {
    return 'bg-muted text-muted-foreground border border-border/80';
  }
  switch (tier) {
    case 'platinum':
      return 'bg-primary text-primary-foreground border border-primary';
    case 'gold':
      return 'bg-warning-subtle text-warning-foreground border border-warning/40';
    case 'silver':
      return 'bg-secondary text-foreground border border-border';
    case 'bronze':
      return 'bg-success-subtle text-success-foreground border border-success/35';
  }
}

function tierBadgeVariant(
  tier: AchievementTier,
  unlocked: boolean,
): 'default' | 'secondary' | 'outline' | 'success' | 'warning' | 'muted' {
  if (!unlocked) return 'muted';
  switch (tier) {
    case 'platinum':
      return 'default';
    case 'gold':
      return 'warning';
    case 'silver':
      return 'secondary';
    case 'bronze':
      return 'success';
  }
}

function AchievementCard({ item }: { item: AchievementItem }) {
  return (
    <Card
      className={cn(
        'flex h-full flex-col justify-between transition-colors',
        item.unlocked ? 'border-border bg-card' : 'border-border/70 bg-surface-subtle/35',
      )}
    >
      <CardContent className="flex h-full flex-col justify-between gap-4 p-4">
        <div className="space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div
              className={cn(
                'flex h-11 w-11 shrink-0 items-center justify-center rounded-xl',
                tierMedallionClasses(item.tier, item.unlocked),
              )}
            >
              {renderBadgeIcon(item.icon)}
            </div>
            <div className="flex flex-wrap items-center justify-end gap-1.5">
              <Badge variant={tierBadgeVariant(item.tier, item.unlocked)}>
                {ACHIEVEMENT_TIER_LABELS[item.tier]}
              </Badge>
              {!item.unlocked ? (
                <Lock aria-hidden="true" className="h-3.5 w-3.5 text-muted-foreground" />
              ) : null}
            </div>
          </div>

          <div className="space-y-1">
            <h3 className="text-sm font-semibold leading-snug text-foreground">{item.title}</h3>
            <p className="text-xs leading-relaxed text-muted-foreground">{item.description}</p>
            {item.unlocked ? (
              <p className="pt-0.5 text-xs italic text-success-foreground">{item.flavorText}</p>
            ) : null}
          </div>
        </div>

        <div className="space-y-1.5 pt-1">
          <div className="flex items-center justify-between gap-2 text-[11px]">
            <span
              className={cn(
                'font-metric font-medium',
                item.unlocked ? 'text-success-foreground' : 'text-muted-foreground',
              )}
            >
              {item.progressLabel}
            </span>
            <span className="font-metric text-muted-foreground">+{item.points} pts</span>
          </div>
          <Progress
            value={item.percentage}
            size="sm"
            tone="success"
            label={`Progresso de ${item.title}`}
            valueText={item.progressLabel}
          />
        </div>
      </CardContent>
    </Card>
  );
}

export function AchievementsPageClient() {
  const {
    activePlan,
    bibleSummary,
    booksSummary,
    collections,
    mediaSummary,
    ensureDashboardLoaded,
    ensurePlansLoaded,
    ensureCollectionsLoaded,
  } = useBookself();

  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');

  useEffect(() => {
    void ensureDashboardLoaded();
    void ensureCollectionsLoaded();
  }, [ensureCollectionsLoaded, ensureDashboardLoaded]);

  useEffect(() => {
    if (bibleSummary?.activePlanId) {
      void ensurePlansLoaded();
    }
  }, [bibleSummary?.activePlanId, ensurePlansLoaded]);

  const overview = useMemo(
    () =>
      deriveAchievements({
        books: booksSummary,
        media: mediaSummary,
        bible: bibleSummary,
        activePlanCompletedChapters: activePlan?.completedChapters,
        collectionsCount: collections.length,
      }),
    [activePlan?.completedChapters, bibleSummary, booksSummary, collections.length, mediaSummary],
  );

  const visibleItems = useMemo(() => {
    return overview.items.filter((item) => {
      if (categoryFilter !== 'all' && item.category !== categoryFilter) return false;
      if (statusFilter === 'unlocked' && !item.unlocked) return false;
      if (statusFilter === 'locked' && item.unlocked) return false;
      return true;
    });
  }, [categoryFilter, overview.items, statusFilter]);

  const { rank, stats } = overview;

  return (
    <div className="space-y-6">
      <PageHeader
        className="border-0 pb-0"
        title="Conquistas"
        description="Acompanhe seus marcos da Bíblia, páginas lidas, livros concluídos e constância."
        badge={
          <Badge variant="secondary" className="font-metric">
            {overview.unlockedCount}/{overview.totalCount} desbloqueadas
          </Badge>
        }
        actions={
          <Button asChild size="sm" variant="outline">
            <Link href="/account?tab=lembretes">
              <Bell aria-hidden="true" className="h-4 w-4" />
              Alertas de leitura
            </Link>
          </Button>
        }
      />

      <Card className="overflow-hidden">
        <CardHeader className="space-y-3 pb-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-3">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-border bg-secondary text-foreground">
                <Trophy aria-hidden="true" className="h-6 w-6" />
              </div>
              <div className="min-w-0 space-y-0.5">
                <div className="flex flex-wrap items-center gap-2">
                  <CardTitle className="text-lg font-semibold">{rank.title}</CardTitle>
                  <Badge variant="outline" className="font-metric">
                    Nível {rank.level}
                  </Badge>
                </div>
                <CardDescription>
                  {rank.nextTitle && rank.nextLevelPoints !== null
                    ? `Faltam ${Math.max(0, rank.nextLevelPoints - rank.currentPoints)} pts para "${rank.nextTitle}".`
                    : 'Você alcançou o nível máximo da biblioteca.'}
                </CardDescription>
              </div>
            </div>

            <div className="text-left sm:text-right">
              <p className="font-metric text-2xl font-semibold text-foreground">
                {overview.totalPoints}{' '}
                <span className="text-sm font-normal text-muted-foreground">pts</span>
              </p>
              <p className="font-metric text-xs text-muted-foreground">
                de {overview.maxPoints} possíveis
              </p>
            </div>
          </div>

          <Progress
            value={rank.progressPercentage}
            size="md"
            tone="success"
            label="Progresso de nível do leitor"
            valueText={`${rank.progressPercentage}% para o próximo nível`}
          />
        </CardHeader>

        <div className="grid grid-cols-2 border-t border-border sm:grid-cols-4">
          <div className="space-y-1 p-4">
            <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <BookOpen aria-hidden="true" className="h-3.5 w-3.5 text-success" />
              Capítulos da Bíblia
            </span>
            <p className="font-metric text-xl font-semibold text-foreground">
              {stats.bibleChaptersRead.toLocaleString('pt-BR')}
            </p>
            <p className="font-metric text-xs text-muted-foreground">
              de {TOTAL_BIBLE_CHAPTERS.toLocaleString('pt-BR')} · {stats.bibleCompletedBooks} livros
            </p>
          </div>

          <div className="space-y-1 border-l border-border p-4">
            <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <FileText aria-hidden="true" className="h-3.5 w-3.5 text-primary" />
              Páginas lidas
            </span>
            <p className="font-metric text-xl font-semibold text-foreground">
              {stats.pagesReadTotal.toLocaleString('pt-BR')}
            </p>
            <p className="text-xs text-muted-foreground">somadas na estante</p>
          </div>

          <div className="space-y-1 border-t border-border p-4 sm:border-l sm:border-t-0">
            <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Library aria-hidden="true" className="h-3.5 w-3.5 text-info" />
              Livros concluídos
            </span>
            <p className="font-metric text-xl font-semibold text-foreground">
              {stats.booksCompleted}
            </p>
            <p className="font-metric text-xs text-muted-foreground">
              de {stats.booksTotal} {stats.booksTotal === 1 ? 'livro' : 'livros'}
            </p>
          </div>

          <div className="space-y-1 border-l border-t border-border p-4 sm:border-t-0">
            <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Flame aria-hidden="true" className="h-3.5 w-3.5 text-warning" />
              Sequência bíblica
            </span>
            <p className="font-metric text-xl font-semibold text-foreground">
              {stats.bibleCurrentStreakDays}{' '}
              <span className="text-sm font-normal text-muted-foreground">
                {stats.bibleCurrentStreakDays === 1 ? 'dia' : 'dias'}
              </span>
            </p>
            <p className="font-metric text-xs text-muted-foreground">
              recorde {stats.bibleLongestStreakDays}d
            </p>
          </div>
        </div>
      </Card>

      {overview.nextUp.length > 0 ? (
        <section aria-label="Próximas conquistas" className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-foreground">Quase lá</h2>
            <span className="text-xs text-muted-foreground">Mais próximas de desbloquear</span>
          </div>
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
            {overview.nextUp.map((item) => (
              <AchievementCard key={item.id} item={item} />
            ))}
          </div>
        </section>
      ) : null}

      <section aria-label="Galeria de conquistas" className="space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <ToggleGroup
            type="single"
            aria-label="Filtrar conquistas por categoria"
            value={categoryFilter}
            onValueChange={(value) => {
              if (value) setCategoryFilter(value as CategoryFilter);
            }}
            className="flex-wrap justify-start gap-1.5"
          >
            {CATEGORY_ORDER.map((cat) => {
              const label = cat === 'all' ? 'Todas' : ACHIEVEMENT_CATEGORY_LABELS[cat];
              const counts =
                cat === 'all'
                  ? { unlocked: overview.unlockedCount, total: overview.totalCount }
                  : overview.byCategory[cat];
              return (
                <ToggleGroupItem
                  key={cat}
                  value={cat}
                  className="min-h-9 rounded-lg border border-border bg-card px-3 text-xs font-medium text-muted-foreground hover:bg-secondary hover:text-foreground data-[state=on]:border-primary data-[state=on]:bg-primary data-[state=on]:text-primary-foreground data-[state=on]:ring-0"
                >
                  <span>{label}</span>
                  <span className="font-metric ml-1.5 opacity-80">
                    {counts.unlocked}/{counts.total}
                  </span>
                </ToggleGroupItem>
              );
            })}
          </ToggleGroup>

          <ToggleGroup
            type="single"
            aria-label="Filtrar conquistas por status"
            value={statusFilter}
            onValueChange={(value) => {
              if (value) setStatusFilter(value as StatusFilter);
            }}
            className="inline-flex shrink-0 self-start rounded-lg border border-border bg-surface-subtle p-0.5 sm:self-auto"
          >
            <ToggleGroupItem
              value="all"
              className="h-8 rounded-md px-2.5 text-xs data-[state=on]:bg-card data-[state=on]:text-foreground data-[state=on]:ring-0"
            >
              Todas
            </ToggleGroupItem>
            <ToggleGroupItem
              value="unlocked"
              className="h-8 rounded-md px-2.5 text-xs data-[state=on]:bg-card data-[state=on]:text-foreground data-[state=on]:ring-0"
            >
              Conquistadas
            </ToggleGroupItem>
            <ToggleGroupItem
              value="locked"
              className="h-8 rounded-md px-2.5 text-xs data-[state=on]:bg-card data-[state=on]:text-foreground data-[state=on]:ring-0"
            >
              Em aberto
            </ToggleGroupItem>
          </ToggleGroup>
        </div>

        {visibleItems.length === 0 ? (
          <Card>
            <CardContent className="py-10 text-center text-sm text-muted-foreground">
              Nenhuma conquista encontrada para este filtro.
            </CardContent>
          </Card>
        ) : (
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
            {visibleItems.map((item) => (
              <AchievementCard key={item.id} item={item} />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
