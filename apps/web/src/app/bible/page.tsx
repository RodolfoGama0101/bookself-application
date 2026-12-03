'use client';

import {
  BIBLE_BOOKS,
  calculateBibleProgress,
  createBiblePlanSchema,
  type Testament,
  TOTAL_BIBLE_BOOKS,
  TOTAL_BIBLE_CHAPTERS,
} from '@bookself/shared';
import { CheckCheck, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Progress } from '@/components/ui/progress';
import { Select } from '@/components/ui/select';
import { useBookself } from '@/lib/bookself-provider';

type TestamentFilter = 'ALL' | Testament;

export default function BiblePage() {
  const { plans, activePlan, selectPlan, createPlan, deletePlan, toggleChapters, toggleWholeBook } =
    useBookself();

  const [filter, setFilter] = useState<TestamentFilter>('ALL');
  const [search, setSearch] = useState('');
  const [selectedBookCode, setSelectedBookCode] = useState('GEN');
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
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Leitura da Bíblia</h1>
          <p className="text-sm text-muted-foreground">
            {summary.completedChapters} de {TOTAL_BIBLE_CHAPTERS} capítulos lidos (
            {summary.percentage}
            %) · {summary.completedBooks} de {TOTAL_BIBLE_BOOKS} livros concluídos
          </p>
        </div>

        <form onSubmit={handleCreatePlan} className="flex flex-wrap items-end gap-2">
          <div className="space-y-1">
            <Label htmlFor="plan-name" className="text-xs">
              Novo plano
            </Label>
            <Input
              id="plan-name"
              placeholder="Ex: Leitura 2026"
              value={newPlanName}
              onChange={(e) => setNewPlanName(e.target.value)}
              className="w-44"
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="plan-type" className="text-xs">
              Estilo
            </Label>
            <Select
              id="plan-type"
              value={newPlanType}
              onChange={(e) =>
                setNewPlanType(e.target.value as 'free' | 'sequential' | 'chronological')
              }
              className="w-36"
            >
              <option value="sequential">Sequencial</option>
              <option value="chronological">Cronológico</option>
              <option value="free">Livre</option>
            </Select>
          </div>
          <Button type="submit" size="sm" className="h-9">
            <Plus className="h-4 w-4" />
            Criar Plano
          </Button>
        </form>
      </div>

      {planError ? <p className="text-sm text-red-600">{planError}</p> : null}

      <div className="flex flex-wrap items-center gap-2">
        {plans.map((plan) => {
          const isActive = activePlan?.id === plan.id;
          return (
            <div key={plan.id} className="flex items-center gap-1">
              <Button
                size="sm"
                variant={isActive ? 'default' : 'outline'}
                onClick={() => selectPlan(plan.id)}
              >
                {plan.name} ({plan.completedCount}/{TOTAL_BIBLE_CHAPTERS})
              </Button>
              {plans.length > 1 ? (
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={`Remover plano ${plan.name}`}
                  onClick={() => void deletePlan(plan.id)}
                >
                  <Trash2 className="h-3.5 w-3.5 text-muted-foreground" />
                </Button>
              ) : null}
            </div>
          );
        })}
      </div>

      <Card>
        <CardHeader className="gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-1 flex-wrap items-center gap-2">
            <Input
              placeholder="Buscar livro (ex: Salmos, João...)"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="max-w-xs"
            />
            <Button
              size="sm"
              variant={filter === 'ALL' ? 'default' : 'outline'}
              onClick={() => setFilter('ALL')}
            >
              Todos (66)
            </Button>
            <Button
              size="sm"
              variant={filter === 'OT' ? 'default' : 'outline'}
              onClick={() => setFilter('OT')}
            >
              AT ({summary.oldTestament.percentage}%)
            </Button>
            <Button
              size="sm"
              variant={filter === 'NT' ? 'default' : 'outline'}
              onClick={() => setFilter('NT')}
            >
              NT ({summary.newTestament.percentage}%)
            </Button>
          </div>
          <Badge variant="secondary">
            AT {summary.oldTestament.completed}/{summary.oldTestament.total} · NT{' '}
            {summary.newTestament.completed}/{summary.newTestament.total}
          </Badge>
        </CardHeader>

        <CardContent className="space-y-6">
          <Progress value={summary.percentage} />

          <div className="grid gap-6 lg:grid-cols-[1.15fr_1fr]">
            <div className="grid max-h-[460px] grid-cols-2 gap-2 overflow-y-auto pr-1 sm:grid-cols-3">
              {filteredBooks.map((book) => {
                const readCount = (completedMap[book.code] ?? []).length;
                const isSelected = selectedBook?.code === book.code;
                const isDone = readCount === book.chapters;

                return (
                  <button
                    key={book.code}
                    type="button"
                    onClick={() => setSelectedBookCode(book.code)}
                    className={`flex flex-col rounded-lg border p-2.5 text-left transition-colors ${
                      isSelected
                        ? 'border-primary bg-secondary/80'
                        : 'border-border hover:bg-secondary/40'
                    }`}
                  >
                    <span className="truncate text-sm font-medium">{book.namePt}</span>
                    <span className="text-xs text-muted-foreground">
                      {readCount}/{book.chapters} cap. {isDone ? '✓' : ''}
                    </span>
                  </button>
                );
              })}
            </div>

            {selectedBook ? (
              <div className="rounded-xl border bg-muted/30 p-4">
                <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <CardTitle>{selectedBook.namePt}</CardTitle>
                      <Badge variant="outline">
                        {selectedBook.testament === 'OT' ? 'AT' : 'NT'}
                      </Badge>
                    </div>
                    <CardDescription className="mt-1">
                      {(completedMap[selectedBook.code] ?? []).length} de {selectedBook.chapters}{' '}
                      capítulos marcados
                    </CardDescription>
                  </div>

                  <div className="flex gap-1.5">
                    <Button
                      size="sm"
                      variant="secondary"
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

                <div className="grid max-h-[360px] grid-cols-6 gap-1.5 overflow-y-auto pr-1 sm:grid-cols-8">
                  {Array.from({ length: selectedBook.chapters }, (_, idx) => idx + 1).map(
                    (chapter) => {
                      const isRead = (completedMap[selectedBook.code] ?? []).includes(chapter);
                      return (
                        <button
                          key={chapter}
                          type="button"
                          onClick={() => void toggleChapters(selectedBook.code, [chapter], !isRead)}
                          className={`h-9 rounded-md text-xs font-medium transition-colors ${
                            isRead
                              ? 'bg-primary text-primary-foreground'
                              : 'border bg-background hover:bg-secondary'
                          }`}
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
