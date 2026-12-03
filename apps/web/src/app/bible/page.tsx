'use client';

import {
  BIBLE_BOOKS,
  calculateBibleProgress,
  createBiblePlanSchema,
  type Testament,
  TOTAL_BIBLE_BOOKS,
  TOTAL_BIBLE_CHAPTERS,
} from '@bookself/shared';
import { BookOpen, CheckCheck, CheckCircle2, Plus, RotateCcw, Search, Trash2 } from 'lucide-react';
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
        description={`${summary.completedChapters} de ${TOTAL_BIBLE_CHAPTERS} capítulos lidos (${summary.percentage}%) · ${summary.completedBooks} de ${TOTAL_BIBLE_BOOKS} livros concluídos`}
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
            {showPlanForm ? 'Fechar' : 'Novo Plano'}
          </Button>
        }
      />

      {showPlanForm ? (
        <Card>
          <CardHeader>
            <CardTitle>Criar Plano de Leitura</CardTitle>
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
                <Button type="submit">Criar Plano</Button>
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

      <div className="flex flex-wrap items-center gap-2">
        {plans.map((plan) => {
          const isActive = activePlan?.id === plan.id;
          return (
            <div
              key={plan.id}
              className={cn(
                'inline-flex items-center gap-1 rounded-xl border p-1 transition-colors',
                isActive ? 'border-primary/40 bg-secondary/70' : 'border-border bg-card',
              )}
            >
              <button
                type="button"
                onClick={() => selectPlan(plan.id)}
                className={cn(
                  'rounded-lg px-3 py-1.5 text-xs font-medium transition-colors',
                  isActive
                    ? 'bg-primary text-primary-foreground shadow-sm'
                    : 'text-foreground hover:bg-muted',
                )}
              >
                <span>{plan.name}</span>
                <span
                  className={cn(
                    'ml-1.5 tabular-nums opacity-80',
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

      <Card>
        <CardHeader className="space-y-4">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-1 flex-wrap items-center gap-2">
              <div className="relative w-full sm:max-w-xs">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  placeholder="Buscar livro (ex: Salmos, João...)"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="pl-9"
                />
              </div>

              <div className="inline-flex rounded-xl border border-border bg-muted/50 p-1">
                {(
                  [
                    { key: 'ALL', label: 'Todos (66)' },
                    { key: 'OT', label: `AT (${summary.oldTestament.percentage}%)` },
                    { key: 'NT', label: `NT (${summary.newTestament.percentage}%)` },
                  ] as const
                ).map((tab) => {
                  const active = filter === tab.key;
                  return (
                    <button
                      key={tab.key}
                      type="button"
                      onClick={() => setFilter(tab.key)}
                      className={cn(
                        'rounded-lg px-3 py-1.5 text-xs font-medium tabular-nums transition-all',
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
            </div>

            <Badge variant="outline" className="w-fit tabular-nums">
              AT {summary.oldTestament.completed}/{summary.oldTestament.total} · NT{' '}
              {summary.newTestament.completed}/{summary.newTestament.total}
            </Badge>
          </div>

          <Progress value={summary.percentage} size="sm" />
        </CardHeader>

        <CardContent>
          <div className="grid gap-6 lg:grid-cols-[1.15fr_1fr]">
            {filteredBooks.length === 0 ? (
              <EmptyState
                icon={BookOpen}
                title="Nenhum livro encontrado"
                description="Tente buscar por outro nome ou limpar o filtro de testamento."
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
            ) : (
              <div className="grid max-h-[480px] grid-cols-2 gap-2.5 overflow-y-auto pr-1 sm:grid-cols-3">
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
                        'flex flex-col justify-between gap-2 rounded-xl border p-3 text-left transition-all',
                        isSelected
                          ? 'border-primary bg-secondary/80 shadow-sm'
                          : 'border-border/80 bg-card hover:border-primary/30 hover:bg-surface-subtle/60',
                      )}
                    >
                      <div className="flex items-start justify-between gap-1.5">
                        <span className="truncate text-sm font-semibold text-foreground">
                          {book.namePt}
                        </span>
                        {isDone ? <CheckCircle2 className="h-4 w-4 shrink-0 text-success" /> : null}
                      </div>

                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-[11px] tabular-nums text-muted-foreground">
                          <span>
                            {readCount}/{book.chapters} cap.
                          </span>
                          <span>{pct}%</span>
                        </div>
                        <Progress value={pct} size="sm" tone={isDone ? 'success' : 'primary'} />
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            {selectedBook ? (
              <div className="rounded-2xl border border-border/80 bg-surface-subtle/60 p-4 sm:p-5">
                <div className="mb-4 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <CardTitle>{selectedBook.namePt}</CardTitle>
                        <Badge variant={selectedBook.testament === 'OT' ? 'secondary' : 'info'}>
                          {selectedBook.testament === 'OT' ? 'AT' : 'NT'}
                        </Badge>
                      </div>
                      <CardDescription className="mt-1 tabular-nums">
                        {selectedBookRead} de {selectedBook.chapters} capítulos marcados (
                        {selectedBookPct}%)
                      </CardDescription>
                    </div>

                    <div className="flex gap-1.5">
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
                </div>

                <div className="grid max-h-[360px] grid-cols-5 gap-2 overflow-y-auto pr-1 sm:grid-cols-7 lg:grid-cols-8">
                  {Array.from({ length: selectedBook.chapters }, (_, idx) => idx + 1).map(
                    (chapter) => {
                      const isRead = (completedMap[selectedBook.code] ?? []).includes(chapter);
                      return (
                        <button
                          key={chapter}
                          type="button"
                          onClick={() => void toggleChapters(selectedBook.code, [chapter], !isRead)}
                          className={cn(
                            'h-9 rounded-lg text-xs font-semibold tabular-nums transition-all active:scale-95',
                            isRead
                              ? 'bg-primary text-primary-foreground shadow-sm hover:bg-primary/90'
                              : 'border border-border bg-card text-foreground hover:border-primary/40 hover:bg-secondary/60',
                          )}
                        >
                          {chapter}
                        </button>
                      );
                    },
                  )}
                </div>
              </div>
            ) : null}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
