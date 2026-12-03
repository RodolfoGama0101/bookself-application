'use client';

import {
  BIBLE_BOOKS,
  calculateBibleProgress,
  createBiblePlanSchema,
  type Testament,
  TOTAL_BIBLE_BOOKS,
  TOTAL_BIBLE_CHAPTERS,
} from '@bookself/shared';
import { BookOpen, CheckCheck, Plus, RotateCcw, Search, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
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

  const completedMap = useMemo(() => activePlan?.completedChapters ?? {}, [activePlan]);

  const summary = useMemo(() => calculateBibleProgress(completedMap), [completedMap]);

  const filteredBooks = useMemo(() => {
    const query = search.trim().toLowerCase();
    return BIBLE_BOOKS.filter((book) => {
      if (filter !== 'ALL' && book.testament !== filter) return false;
      if (
        query &&
        !book.namePt.toLowerCase().includes(query) &&
        !book.code.toLowerCase().includes(query)
      ) {
        return false;
      }
      return true;
    });
  }, [filter, search]);

  const selectedBook = useMemo(
    () => BIBLE_BOOKS.find((book) => book.code === selectedBookCode) ?? BIBLE_BOOKS[0],
    [selectedBookCode],
  );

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

  const selectedBookRead = selectedBook ? (completedMap[selectedBook.code] ?? []).length : 0;
  const selectedBookPct = selectedBook
    ? Math.round((selectedBookRead / selectedBook.chapters) * 100)
    : 0;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Leitura da Bíblia"
        description={`${summary.completedChapters} de ${TOTAL_BIBLE_CHAPTERS} capítulos lidos, ${summary.completedBooks} de ${TOTAL_BIBLE_BOOKS} livros concluídos`}
        badge={
          <Badge variant="secondary" className="tabular-nums">
            {summary.percentage}% completo
          </Badge>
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
            <CardTitle>Criar plano de leitura</CardTitle>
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
                  placeholder="Ex: Leitura 2026"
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
                  placeholder="Buscar livro (ex: Salmos, João)"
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

            {filteredBooks.length === 0 ? (
              <div className="p-4">
                <EmptyState
                  icon={BookOpen}
                  title="Nenhum livro encontrado"
                  description="Tente buscar por outro nome ou visualizar todos os testamentos."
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
              <div className="scrollbar-thin max-h-[340px] divide-y divide-border/60 overflow-y-auto lg:max-h-[540px]">
                {filteredBooks.map((book) => {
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
                        'relative flex w-full flex-col gap-1.5 px-4 py-3 text-left transition-colors',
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
                              isDone ? 'bg-success' : readCount > 0 ? 'bg-primary' : 'bg-border',
                            )}
                          />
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
            )}
          </div>

          {selectedBook ? (
            <div className="flex flex-col justify-between p-5 sm:p-7">
              <div className="space-y-6">
                <div className="flex flex-wrap items-start justify-between gap-4 border-b border-border/80 pb-5">
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <h2 className="text-2xl font-bold tracking-[-0.02em] text-foreground sm:text-3xl">
                        {selectedBook.namePt}
                      </h2>
                      <Badge variant={selectedBook.testament === 'OT' ? 'secondary' : 'info'}>
                        {selectedBook.testament === 'OT' ? 'Antigo Testamento' : 'Novo Testamento'}
                      </Badge>
                    </div>
                    <p className="text-xs tabular-nums text-muted-foreground">
                      {selectedBookRead} de {selectedBook.chapters} capítulos marcados (
                      {selectedBookPct}
                      %)
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-2">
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

                <div className="scrollbar-thin grid grid-cols-5 gap-2 pr-1 sm:grid-cols-8 md:grid-cols-10 lg:max-h-[460px] lg:overflow-y-auto">
                  {Array.from({ length: selectedBook.chapters }, (_, idx) => idx + 1).map(
                    (chapter) => {
                      const isRead = (completedMap[selectedBook.code] ?? []).includes(chapter);
                      return (
                        <button
                          key={chapter}
                          type="button"
                          aria-pressed={isRead}
                          onClick={() => void toggleChapters(selectedBook.code, [chapter], !isRead)}
                          className={cn(
                            'h-10 rounded-md text-sm font-medium tabular-nums transition-colors active:scale-95',
                            isRead
                              ? 'bg-primary text-primary-foreground shadow-sm hover:bg-primary/90'
                              : 'border border-border bg-surface-subtle/50 text-foreground hover:border-primary/40 hover:bg-secondary/70',
                          )}
                        >
                          {chapter}
                        </button>
                      );
                    },
                  )}
                </div>
              </div>
            </div>
          ) : null}
        </div>
      </section>
    </div>
  );
}
