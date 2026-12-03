'use client';

import {
  BIBLE_BOOKS,
  BIBLE_TRANSLATION,
  calculateBibleProgress,
  createBiblePlanSchema,
  groupBibleBooksByDivision,
  searchBibleBooks,
  type Testament,
  TOTAL_BIBLE_BOOKS,
  TOTAL_BIBLE_CHAPTERS,
} from '@bookself/shared';
import {
  ArrowRight,
  BookOpen,
  Check,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  Plus,
  RotateCcw,
  Search,
  Trash2,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PageHeader } from '@/components/ui/page-header';
import { Progress } from '@/components/ui/progress';
import { Select } from '@/components/ui/select';
import { useBookself } from '@/lib/bookself-provider';
import { cn } from '@/lib/utils';

type TestamentFilter = 'ALL' | Testament;

export default function BiblePage() {
  const { plans, activePlan, selectPlan, createPlan, deletePlan, toggleChapters, toggleWholeBook } =
    useBookself();

  const [filter, setFilter] = useState<TestamentFilter>('ALL');
  const [search, setSearch] = useState('');
  const [selectedBookCode, setSelectedBookCode] = useState('GEN');
  const [showPlanForm, setShowPlanForm] = useState(false);
  const [newPlanName, setNewPlanName] = useState('');
  const [newPlanType, setNewPlanType] = useState<'free' | 'sequential' | 'chronological'>(
    'sequential',
  );
  const [planError, setPlanError] = useState<string | null>(null);

  useEffect(() => {
    const param = new URLSearchParams(window.location.search).get('book')?.toUpperCase();
    if (param && BIBLE_BOOKS.some((b) => b.code === param)) {
      setSelectedBookCode(param);
    }
  }, []);

  const completedMap = useMemo(() => activePlan?.completedChapters ?? {}, [activePlan]);

  const summary = useMemo(() => calculateBibleProgress(completedMap), [completedMap]);

  const filteredBooks = useMemo(() => searchBibleBooks(search, filter), [filter, search]);

  const divisionGroups = useMemo(() => groupBibleBooksByDivision(filteredBooks), [filteredBooks]);

  const selectedBook = useMemo(
    () => BIBLE_BOOKS.find((book) => book.code === selectedBookCode) ?? BIBLE_BOOKS[0],
    [selectedBookCode],
  );

  const selectedIndex = useMemo(
    () => (selectedBook ? BIBLE_BOOKS.findIndex((b) => b.code === selectedBook.code) : -1),
    [selectedBook],
  );
  const previousBook = selectedIndex > 0 ? BIBLE_BOOKS[selectedIndex - 1] : undefined;
  const nextBook =
    selectedIndex >= 0 && selectedIndex < BIBLE_BOOKS.length - 1
      ? BIBLE_BOOKS[selectedIndex + 1]
      : undefined;

  async function handleCreatePlan(event: React.FormEvent) {
    event.preventDefault();
    setPlanError(null);

    const parsed = createBiblePlanSchema.safeParse({
      name: newPlanName,
      planType: newPlanType,
    });
    if (!parsed.success) {
      setPlanError(parsed.error.issues[0]?.message ?? 'Dados inválidos para o plano');
      return;
    }

    await createPlan(parsed.data);
    setNewPlanName('');
    setShowPlanForm(false);
  }

  const selectedBookReadList = useMemo(
    () => (selectedBook ? (completedMap[selectedBook.code] ?? []) : []),
    [completedMap, selectedBook],
  );
  const selectedBookRead = selectedBookReadList.length;
  const selectedBookPct = selectedBook
    ? Math.round((selectedBookRead / selectedBook.chapters) * 100)
    : 0;

  const nextUnreadChapter = useMemo(() => {
    if (!selectedBook) return null;
    const readSet = new Set(selectedBookReadList);
    for (let ch = 1; ch <= selectedBook.chapters; ch += 1) {
      if (!readSet.has(ch)) return ch;
    }
    return null;
  }, [selectedBook, selectedBookReadList]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Leitura da Bíblia"
        description={`${BIBLE_TRANSLATION.name} (${BIBLE_TRANSLATION.code}) — ${summary.completedChapters} de ${TOTAL_BIBLE_CHAPTERS} capítulos lidos, ${summary.completedBooks} de ${TOTAL_BIBLE_BOOKS} livros concluídos.`}
        badge={
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="outline" className="font-semibold text-foreground">
              {BIBLE_TRANSLATION.code}
            </Badge>
            <Badge variant="secondary" className="tabular-nums">
              {summary.percentage}% completo
            </Badge>
          </div>
        }
        actions={
          <Button
            size="sm"
            variant={showPlanForm ? 'outline' : 'default'}
            onClick={() => setShowPlanForm((prev) => !prev)}
          >
            <Plus className="h-4 w-4" />
            {showPlanForm ? 'Fechar' : 'Novo plano'}
          </Button>
        }
      />

      {showPlanForm ? (
        <Card>
          <CardHeader>
            <CardTitle className="font-serif">
              Criar plano de leitura ({BIBLE_TRANSLATION.code})
            </CardTitle>
            <CardDescription>
              Inicie um novo ciclo sequencial, cronológico ou livre mantendo seu histórico separado.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCreatePlan} className="grid gap-4 sm:grid-cols-[1fr_200px_auto]">
              <div className="space-y-1.5">
                <Label htmlFor="plan-name">Nome do plano</Label>
                <Input
                  id="plan-name"
                  placeholder="Ex: Leitura ARC 2026"
                  value={newPlanName}
                  onChange={(e) => setNewPlanName(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="plan-type">Estilo</Label>
                <Select
                  id="plan-type"
                  value={newPlanType}
                  onChange={(e) =>
                    setNewPlanType(e.target.value as 'free' | 'sequential' | 'chronological')
                  }
                >
                  <option value="sequential">Sequencial</option>
                  <option value="chronological">Cronológico</option>
                  <option value="free">Livre</option>
                </Select>
              </div>
              <div className="flex items-end gap-2">
                <Button type="submit">Criar plano</Button>
              </div>
            </form>
            {planError ? (
              <Alert tone="error" className="mt-4">
                {planError}
              </Alert>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {plans.map((plan) => {
            const isActive = activePlan?.id === plan.id;
            return (
              <div
                key={plan.id}
                className={cn(
                  'inline-flex items-center gap-1 rounded-xl border p-1 transition-colors',
                  isActive ? 'border-border bg-card shadow-sm' : 'border-border/70 bg-muted/40',
                )}
              >
                <button
                  type="button"
                  onClick={() => selectPlan(plan.id)}
                  className={cn(
                    'rounded-lg px-3 py-1.5 text-xs font-medium transition-colors',
                    isActive
                      ? 'bg-primary text-primary-foreground'
                      : 'text-foreground hover:bg-muted',
                  )}
                >
                  <span>{plan.name}</span>
                  <span
                    className={cn(
                      'ml-1.5 tabular-nums opacity-85',
                      isActive ? 'text-primary-foreground' : 'text-muted-foreground',
                    )}
                  >
                    {plan.completedCount}/{TOTAL_BIBLE_CHAPTERS}
                  </span>
                </button>
                {plans.length > 1 ? (
                  <Button
                    size="icon"
                    variant="ghost"
                    className="h-7 w-7 text-muted-foreground hover:text-destructive"
                    aria-label={`Remover plano ${plan.name}`}
                    onClick={() => void deletePlan(plan.id)}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                ) : null}
              </div>
            );
          })}
        </div>

        <div className="flex items-center gap-3 text-xs tabular-nums text-muted-foreground">
          <span>
            AT {summary.oldTestament.completed}/{summary.oldTestament.total}
          </span>
          <span>
            NT {summary.newTestament.completed}/{summary.newTestament.total}
          </span>
        </div>
      </div>

      <section className="overflow-hidden rounded-2xl border border-border bg-card shadow-card">
        <div className="grid lg:grid-cols-[340px_1fr] lg:divide-x lg:divide-border">
          <div className="flex flex-col border-b border-border lg:border-b-0">
            <div className="space-y-3 border-b border-border/80 bg-surface-subtle/40 p-4">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  placeholder="Buscar livro, sigla ou divisão (ex: Sl, Jonas)"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="bg-card pl-9"
                />
              </div>

              <div className="grid grid-cols-3 gap-1 rounded-xl border border-border bg-muted/60 p-1">
                {(
                  [
                    { key: 'ALL', label: 'Todos (66)' },
                    { key: 'OT', label: `Antigo (${summary.oldTestament.percentage}%)` },
                    { key: 'NT', label: `Novo (${summary.newTestament.percentage}%)` },
                  ] as const
                ).map((tab) => {
                  const active = filter === tab.key;
                  return (
                    <button
                      key={tab.key}
                      type="button"
                      onClick={() => setFilter(tab.key)}
                      className={cn(
                        'rounded-lg px-2 py-1.5 text-xs font-medium tabular-nums transition-colors',
                        active
                          ? 'bg-card text-foreground shadow-sm ring-1 ring-border'
                          : 'text-muted-foreground hover:text-foreground',
                      )}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>

              <Progress value={summary.percentage} size="sm" />
            </div>

            {divisionGroups.length === 0 ? (
              <div className="p-4">
                <EmptyState
                  icon={BookOpen}
                  title="Nenhum livro encontrado"
                  description="Tente buscar por outro nome, sigla ARC ou visualize todos os testamentos."
                  action={
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setSearch('');
                        setFilter('ALL');
                      }}
                    >
                      Limpar filtros
                    </Button>
                  }
                />
              </div>
            ) : (
              <div className="scrollbar-thin max-h-[360px] overflow-y-auto lg:max-h-[580px]">
                {divisionGroups.map((group) => (
                  <div key={`${group.testament}-${group.division}`}>
                    <div className="sticky top-0 z-10 flex items-center justify-between border-y border-border/70 bg-surface-subtle/95 px-4 py-1.5 backdrop-blur-sm">
                      <span className="text-[11px] font-semibold text-muted-foreground">
                        {group.division}
                      </span>
                      <span className="text-[10px] font-medium tabular-nums text-muted-foreground/80">
                        {group.books.length} {group.books.length === 1 ? 'livro' : 'livros'}
                      </span>
                    </div>

                    <div className="divide-y divide-border/50">
                      {group.books.map((book) => {
                        const readCount = (completedMap[book.code] ?? []).length;
                        const pct = Math.round((readCount / book.chapters) * 100);
                        const isSelected = selectedBook?.code === book.code;
                        const isDone = readCount === book.chapters;

                        return (
                          <button
                            key={book.code}
                            type="button"
                            onClick={() => setSelectedBookCode(book.code)}
                            className={cn(
                              'relative flex w-full flex-col gap-1.5 px-4 py-2.5 text-left transition-colors',
                              isSelected
                                ? 'bg-secondary text-secondary-foreground'
                                : 'hover:bg-surface-subtle/70',
                            )}
                          >
                            {isSelected ? (
                              <span
                                aria-hidden="true"
                                className="absolute inset-y-0 left-0 w-[3px] bg-primary"
                              />
                            ) : null}

                            <div className="flex items-center justify-between gap-3">
                              <div className="flex min-w-0 items-center gap-2.5">
                                <span
                                  className={cn(
                                    'h-2 w-2 shrink-0 rounded-full',
                                    isDone
                                      ? 'bg-success'
                                      : readCount > 0
                                        ? 'bg-primary'
                                        : 'bg-border',
                                  )}
                                />
                                <span className="inline-flex w-8 shrink-0 items-center justify-center rounded bg-muted px-1 py-0.5 text-[10px] font-semibold tabular-nums text-muted-foreground">
                                  {book.abbrPt}
                                </span>
                                <span
                                  className={cn(
                                    'truncate text-sm',
                                    isSelected
                                      ? 'font-semibold text-foreground'
                                      : 'font-medium text-foreground',
                                  )}
                                >
                                  {book.namePt}
                                </span>
                              </div>
                              <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                                {readCount}/{book.chapters}
                              </span>
                            </div>

                            {readCount > 0 ? (
                              <div className="h-0.5 w-full overflow-hidden rounded-full bg-muted">
                                <div
                                  className={cn(
                                    'h-full rounded-full transition-all',
                                    isDone ? 'bg-success' : 'bg-primary',
                                  )}
                                  style={{ width: `${pct}%` }}
                                />
                              </div>
                            ) : null}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {selectedBook ? (
            <div className="flex flex-col justify-between p-5 sm:p-7">
              <div className="space-y-6">
                <div className="flex flex-wrap items-start justify-between gap-4 border-b border-border/80 pb-5">
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <h2 className="font-serif text-2xl font-bold tracking-[-0.02em] text-foreground sm:text-3xl">
                        {selectedBook.namePt}
                      </h2>
                      <Badge variant="outline" className="font-semibold">
                        {selectedBook.abbrPt}
                      </Badge>
                      <Badge variant={selectedBook.testament === 'OT' ? 'secondary' : 'info'}>
                        {selectedBook.testament === 'OT' ? 'Antigo Testamento' : 'Novo Testamento'}
                      </Badge>
                      <Badge variant="muted">{selectedBook.division}</Badge>
                    </div>
                    <p className="text-xs tabular-nums text-muted-foreground">
                      Capítulos na edição {BIBLE_TRANSLATION.code}: {selectedBookRead} de{' '}
                      {selectedBook.chapters} marcados ({selectedBookPct}%)
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {nextUnreadChapter !== null ? (
                      <Button
                        size="sm"
                        variant="default"
                        onClick={() =>
                          void toggleChapters(selectedBook.code, [nextUnreadChapter], true)
                        }
                      >
                        <ArrowRight className="h-3.5 w-3.5" />
                        Marcar cap. {nextUnreadChapter}
                      </Button>
                    ) : null}
                    <Button
                      size="sm"
                      variant="soft"
                      onClick={() => void toggleWholeBook(selectedBook.code, true)}
                    >
                      <CheckCheck className="h-3.5 w-3.5" />
                      Marcar livro
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => void toggleWholeBook(selectedBook.code, false)}
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Limpar
                    </Button>
                  </div>
                </div>

                <Progress
                  value={selectedBookPct}
                  size="sm"
                  tone={selectedBookRead === selectedBook.chapters ? 'success' : 'primary'}
                />

                <div className="scrollbar-thin grid grid-cols-5 gap-2 pr-1 sm:grid-cols-8 md:grid-cols-10 lg:max-h-[430px] lg:overflow-y-auto">
                  {Array.from({ length: selectedBook.chapters }, (_, idx) => idx + 1).map(
                    (chapter) => {
                      const isRead = selectedBookReadList.includes(chapter);
                      return (
                        <button
                          key={chapter}
                          type="button"
                          aria-pressed={isRead}
                          aria-label={`${selectedBook.namePt} capítulo ${chapter}`}
                          onClick={() => void toggleChapters(selectedBook.code, [chapter], !isRead)}
                          className={cn(
                            'group relative flex h-11 items-center justify-center rounded-lg text-sm font-medium tabular-nums transition-colors active:scale-95',
                            isRead
                              ? 'bg-primary text-primary-foreground shadow-sm hover:bg-primary/90'
                              : 'border border-border bg-surface-subtle/50 text-foreground hover:border-primary/40 hover:bg-secondary/70',
                          )}
                        >
                          <span>{chapter}</span>
                          {isRead ? (
                            <Check
                              aria-hidden="true"
                              className="absolute right-1 top-1 h-2.5 w-2.5 opacity-80"
                            />
                          ) : null}
                        </button>
                      );
                    },
                  )}
                </div>
              </div>

              <div className="mt-6 flex items-center justify-between gap-3 border-t border-border/80 pt-4">
                {previousBook ? (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setSelectedBookCode(previousBook.code)}
                  >
                    <ChevronLeft className="h-4 w-4" />
                    <span className="truncate">{previousBook.namePt}</span>
                  </Button>
                ) : (
                  <span />
                )}

                <span className="hidden text-xs tabular-nums text-muted-foreground sm:inline">
                  Livro {selectedBook.order} de {TOTAL_BIBLE_BOOKS} ({BIBLE_TRANSLATION.code})
                </span>

                {nextBook ? (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setSelectedBookCode(nextBook.code)}
                  >
                    <span className="truncate">{nextBook.namePt}</span>
                    <ChevronRight className="h-4 w-4" />
                  </Button>
                ) : (
                  <span />
                )}
              </div>
            </div>
          ) : null}
        </div>
      </section>
    </div>
  );
}
