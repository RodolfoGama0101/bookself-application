'use client';

import {
  BIBLE_BOOKS,
  BIBLE_TRANSLATION,
  buildArchiveBiblePlanCopy,
  buildClearBibleBookCopy,
  buildDeleteBiblePlanCopy,
  calculateBibleProgress,
  computeUnreadChapters,
  createBiblePlanSchema,
  extractApiErrorMessage,
  getChapterButtonLabel,
  groupBibleBooksByDivision,
  resolveViewingBiblePlanId,
  searchBibleBooks,
  selectFallbackActiveBiblePlan,
  shouldConfirmClearBibleBook,
  SyncMutationError,
  type Testament,
  TOTAL_BIBLE_BOOKS,
  TOTAL_BIBLE_CHAPTERS,
} from '@bookself/shared';
import {
  Archive,
  ArchiveRestore,
  ArrowRight,
  BookOpen,
  Check,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  Plus,
  RotateCcw,
  Search,
  Star,
  Trash2,
} from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { ItemSyncBadge } from '@/components/item-sync-badge';
import { ActionFeedbackBanner } from '@/components/ui/action-feedback-banner';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ConfirmDialog, useConfirmDialog } from '@/components/ui/confirm-dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PageHeader } from '@/components/ui/page-header';
import { Progress } from '@/components/ui/progress';
import { Select } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { type BiblePlan, useBookself } from '@/lib/bookself-provider';
import { createPendingKeyLock } from '@/lib/confirm-action';
import { cn } from '@/lib/utils';

type TestamentFilter = 'ALL' | Testament;

type BibleConfirmTarget =
  | { kind: 'delete-plan'; plan: BiblePlan; isActive: boolean }
  | { kind: 'archive-plan'; plan: BiblePlan; isActive: boolean }
  | {
      kind: 'clear-book';
      bookCode: string;
      bookName: string;
      chapters: number[];
      totalChapters: number;
      planName: string | null;
    };

interface BibleFeedbackState {
  tone: 'success' | 'warning' | 'error' | 'info';
  message: string;
  undo?: {
    planId: string;
    bookCode: string;
    chapters: number[];
    completed: boolean;
  };
  retry?: () => Promise<void>;
}

export default function BiblePage() {
  return (
    <Suspense fallback={<p role="status">Carregando leitura bíblica…</p>}>
      <BibleRoute />
    </Suspense>
  );
}

function BibleRoute() {
  const params = useSearchParams();
  const book = BIBLE_BOOKS.find((entry) => entry.code === params.get('book')?.toUpperCase());
  const chapter = Number(params.get('chapter'));
  const target =
    book && Number.isInteger(chapter) && chapter > 0 && chapter <= book.chapters ? chapter : null;
  const planId = params.get('plan');
  const create = params.has('new');
  return (
    <BibleReader
      key={JSON.stringify([book?.code, target, planId, create])}
      bookCode={book?.code ?? 'GEN'}
      chapter={target}
      planId={planId}
      create={create}
    />
  );
}

function BibleReader({
  bookCode,
  chapter: resumeChapter,
  planId,
  create,
}: {
  bookCode: string;
  chapter: number | null;
  planId: string | null;
  create: boolean;
}) {
  const {
    syncMode,
    plans,
    activePlanId,
    activity,
    queries,
    ensurePlansLoaded,
    ensureActivityLoaded,
    retryPlans,
    getItemSyncState,
    setActivePlan,
    createPlan,
    archivePlan,
    unarchivePlan,
    deletePlan,
    toggleChapters,
    toggleWholeBook,
  } = useBookself();

  useEffect(() => {
    void ensurePlansLoaded();
  }, [ensurePlansLoaded]);

  const [showMonthlyHistory, setShowMonthlyHistory] = useState(false);

  const [filter, setFilter] = useState<TestamentFilter>('ALL');
  const [search, setSearch] = useState('');
  const [selectedBookCode, setSelectedBookCode] = useState(bookCode);
  const [viewingPlanId, setViewingPlanId] = useState<string | null>(planId);
  const [showPlanForm, setShowPlanForm] = useState(create);
  const [newPlanName, setNewPlanName] = useState('');
  const [newPlanType, setNewPlanType] = useState<'free' | 'sequential' | 'chronological'>(
    'sequential',
  );
  const [planError, setPlanError] = useState<string | null>(null);
  const [planActionPending, setPlanActionPending] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<BibleFeedbackState | null>(null);
  const [batchPending, setBatchPending] = useState(false);
  const [undoPending, setUndoPending] = useState(false);
  const [retryPending, setRetryPending] = useState(false);
  const [pendingChapter, setPendingChapter] = useState<number | null>(null);

  const pageFallbackFocusRef = useRef<HTMLDivElement | null>(null);
  const targetChapterRef = useRef<HTMLButtonElement | null>(null);
  const focusedResumeRef = useRef(false);
  const actionLockRef = useRef(createPendingKeyLock());
  const confirmDialog = useConfirmDialog<BibleConfirmTarget>();

  const effectiveViewingPlanId = useMemo(
    () => resolveViewingBiblePlanId(plans, viewingPlanId, activePlanId),
    [activePlanId, plans, viewingPlanId],
  );

  const viewingPlan = useMemo(
    () => plans.find((plan) => plan.id === effectiveViewingPlanId) ?? null,
    [effectiveViewingPlanId, plans],
  );

  useEffect(() => {
    const button = targetChapterRef.current;
    if (!button || focusedResumeRef.current) return;
    focusedResumeRef.current = true;
    button.scrollIntoView({ block: 'center' });
    button.focus({ preventScroll: true });
  }, [selectedBookCode, viewingPlan?.id]);

  const completedMap = useMemo(() => viewingPlan?.completedChapters ?? {}, [viewingPlan]);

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

    setPlanActionPending('create');
    try {
      const created = await createPlan(parsed.data);
      if (created) {
        setViewingPlanId(created.id);
      }
      setNewPlanName('');
      setShowPlanForm(false);
      setFeedback({
        tone: 'success',
        message: `Plano "${parsed.data.name}" criado e definido como ativo.`,
      });
    } catch (err) {
      setPlanError(extractApiErrorMessage(err, 'Não foi possível criar o plano de leitura.'));
    } finally {
      setPlanActionPending((cur) => (cur === 'create' ? null : cur));
    }
  }

  async function handleActivateViewingPlan(plan: BiblePlan) {
    if (plan.status === 'archived') return;
    const key = `activate:${plan.id}`;
    if (!actionLockRef.current.acquire(key)) return;
    setPlanActionPending(key);
    try {
      await setActivePlan(plan.id);
      setFeedback({
        tone: 'success',
        message: `Plano "${plan.name}" agora é o plano ativo no painel e nos seus dispositivos.`,
      });
    } catch (err) {
      setFeedback({
        tone: 'error',
        message: extractApiErrorMessage(err, 'Não foi possível definir o plano ativo.'),
      });
    } finally {
      actionLockRef.current.release(key);
      setPlanActionPending((cur) => (cur === key ? null : cur));
    }
  }

  async function handleRestoreViewingPlan(plan: BiblePlan) {
    const key = `restore:${plan.id}`;
    if (!actionLockRef.current.acquire(key)) return;
    setPlanActionPending(key);
    const willBePromoted = activePlanId === null;
    try {
      await unarchivePlan(plan.id);
      setFeedback({
        tone: 'success',
        message: willBePromoted
          ? `Plano "${plan.name}" restaurado e definido como plano ativo.`
          : `Plano "${plan.name}" restaurado. O plano ativo atual foi mantido.`,
      });
    } catch (err) {
      setFeedback({
        tone: 'error',
        message: extractApiErrorMessage(err, 'Não foi possível restaurar o plano.'),
      });
    } finally {
      actionLockRef.current.release(key);
      setPlanActionPending((cur) => (cur === key ? null : cur));
    }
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

  const confirmCopy = useMemo(() => {
    const target = confirmDialog.target;
    if (!target) return null;
    if (target.kind === 'delete-plan') {
      const planSummary = calculateBibleProgress(target.plan.completedChapters);
      const fallback = target.isActive
        ? selectFallbackActiveBiblePlan(plans, target.plan.id)
        : null;
      return buildDeleteBiblePlanCopy({
        name: target.plan.name,
        completedCount: target.plan.completedCount,
        completedBooks: planSummary.completedBooks,
        isActive: target.isActive,
        remainingActiveFallbackName: fallback?.name ?? null,
      });
    }
    if (target.kind === 'archive-plan') {
      const fallback = target.isActive
        ? selectFallbackActiveBiblePlan(plans, target.plan.id)
        : null;
      return buildArchiveBiblePlanCopy({
        name: target.plan.name,
        completedCount: target.plan.completedCount,
        isActive: target.isActive,
        remainingActiveFallbackName: fallback?.name ?? null,
      });
    }
    return buildClearBibleBookCopy({
      bookName: target.bookName,
      readCount: target.chapters.length,
      totalChapters: target.totalChapters,
      planName: target.planName,
    });
  }, [confirmDialog.target, plans]);

  async function runSingleChapterToggle(chapter: number, completed: boolean) {
    if (!selectedBook || !viewingPlan) return;
    const key = `chapter:${viewingPlan.id}:${selectedBook.code}:${chapter}`;
    if (!actionLockRef.current.acquire(key)) return;
    setPendingChapter(chapter);
    try {
      const outcome = await toggleChapters(selectedBook.code, [chapter], completed, viewingPlan.id);
      if (outcome.status === 'queued') {
        setFeedback({
          tone: 'warning',
          message: `Capítulo ${chapter} de ${selectedBook.namePt} salvo na fila pendente para envio ao reconectar.`,
        });
      }
    } catch (err) {
      const recoverable = err instanceof SyncMutationError ? err.recoverable : true;
      setFeedback({
        tone: 'error',
        message: extractApiErrorMessage(err, 'Não foi possível atualizar o capítulo selecionado.'),
        ...(recoverable && !(err instanceof SyncMutationError && err.kind === 'auth')
          ? { retry: () => runSingleChapterToggle(chapter, completed) }
          : {}),
      });
    } finally {
      actionLockRef.current.release(key);
      setPendingChapter((current) => (current === chapter ? null : current));
    }
  }

  async function handleMarkWholeBook() {
    if (!selectedBook || !viewingPlan) return;
    const unreadChapters = computeUnreadChapters(selectedBook.chapters, selectedBookReadList);
    if (unreadChapters.length === 0) return;

    const lockKey = `batch:${viewingPlan.id}:${selectedBook.code}`;
    if (!actionLockRef.current.acquire(lockKey)) return;

    setBatchPending(true);
    try {
      const outcome = await toggleWholeBook(selectedBook.code, true, viewingPlan.id);
      const countLabel = `${unreadChapters.length} ${unreadChapters.length === 1 ? 'capítulo marcado' : 'capítulos marcados'} em ${selectedBook.namePt}`;
      setFeedback({
        tone: outcome.status === 'queued' ? 'warning' : 'success',
        message:
          outcome.status === 'queued'
            ? `${countLabel} (salvo na fila pendente).`
            : `${countLabel}.`,
        undo: {
          planId: viewingPlan.id,
          bookCode: selectedBook.code,
          chapters: unreadChapters,
          completed: false,
        },
      });
    } catch (err) {
      const recoverable = err instanceof SyncMutationError ? err.recoverable : true;
      setFeedback({
        tone: 'error',
        message: extractApiErrorMessage(err, `Não foi possível marcar ${selectedBook.namePt}.`),
        ...(recoverable && !(err instanceof SyncMutationError && err.kind === 'auth')
          ? { retry: () => handleMarkWholeBook() }
          : {}),
      });
    } finally {
      actionLockRef.current.release(lockKey);
      setBatchPending(false);
    }
  }

  async function executeClearBook(
    planId: string,
    bookCode: string,
    bookName: string,
    chapters: number[],
  ) {
    if (chapters.length === 0) return;
    const lockKey = `batch:${planId}:${bookCode}`;
    if (!actionLockRef.current.acquire(lockKey)) return;

    setBatchPending(true);
    try {
      const outcome = await toggleChapters(bookCode, chapters, false, planId);
      const countLabel = `${chapters.length} ${chapters.length === 1 ? 'capítulo desmarcado' : 'capítulos desmarcados'} em ${bookName}`;
      setFeedback({
        tone: outcome.status === 'queued' ? 'warning' : 'success',
        message:
          outcome.status === 'queued'
            ? `${countLabel} (salvo na fila pendente).`
            : `${countLabel}.`,
        undo: {
          planId,
          bookCode,
          chapters,
          completed: true,
        },
      });
    } finally {
      actionLockRef.current.release(lockKey);
      setBatchPending(false);
    }
  }

  async function handleClearBookClick(triggerEl: HTMLButtonElement) {
    if (!selectedBook || !viewingPlan || selectedBookReadList.length === 0 || batchPending) return;
    const chaptersToClear = [...selectedBookReadList];

    if (shouldConfirmClearBibleBook(chaptersToClear.length)) {
      confirmDialog.open(
        {
          kind: 'clear-book',
          bookCode: selectedBook.code,
          bookName: selectedBook.namePt,
          chapters: chaptersToClear,
          totalChapters: selectedBook.chapters,
          planName: viewingPlan.name,
        },
        triggerEl,
      );
      return;
    }

    try {
      await executeClearBook(
        viewingPlan.id,
        selectedBook.code,
        selectedBook.namePt,
        chaptersToClear,
      );
    } catch (err) {
      setFeedback({
        tone: 'error',
        message: extractApiErrorMessage(
          err,
          `Não foi possível limpar o progresso de ${selectedBook.namePt}.`,
        ),
      });
    }
  }

  async function handleConfirmDialog() {
    await confirmDialog.confirm(
      async (target) => {
        if (target.kind === 'delete-plan') {
          await deletePlan(target.plan.id);
          setFeedback({
            tone: 'success',
            message: `Plano "${target.plan.name}" e seu histórico foram excluídos permanentemente.`,
          });
          return;
        }
        if (target.kind === 'archive-plan') {
          await archivePlan(target.plan.id);
          setFeedback({
            tone: 'info',
            message: `Plano "${target.plan.name}" arquivado. Seu progresso e histórico foram preservados.`,
          });
          return;
        }
        if (!viewingPlan) return;
        await executeClearBook(viewingPlan.id, target.bookCode, target.bookName, target.chapters);
      },
      confirmDialog.target?.kind === 'delete-plan'
        ? 'Não foi possível excluir o plano de leitura.'
        : confirmDialog.target?.kind === 'archive-plan'
          ? 'Não foi possível arquivar o plano de leitura.'
          : 'Não foi possível limpar os capítulos selecionados.',
    );
  }

  async function handleUndoFeedback() {
    const undo = feedback?.undo;
    if (!undo || !viewingPlan || undo.planId !== viewingPlan.id) return;
    if (!actionLockRef.current.acquire('undo-bible')) return;

    setUndoPending(true);
    try {
      await toggleChapters(undo.bookCode, undo.chapters, undo.completed, undo.planId);
      setFeedback({
        tone: 'info',
        message: undo.completed
          ? `${undo.chapters.length} ${undo.chapters.length === 1 ? 'capítulo restaurado' : 'capítulos restaurados'}.`
          : 'Marcação em lote desfeita.',
      });
    } catch (err) {
      setFeedback({
        tone: 'error',
        message: extractApiErrorMessage(err, 'Não foi possível desfazer a última alteração.'),
      });
    } finally {
      actionLockRef.current.release('undo-bible');
      setUndoPending(false);
    }
  }

  return (
    <div ref={pageFallbackFocusRef} tabIndex={-1} className="space-y-6 focus:outline-none">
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

      {planId &&
      (syncMode === 'demo' || queries.plans.status === 'ready') &&
      !plans.some((plan) => plan.id === planId) ? (
        <Alert tone="info">O plano indicado neste link não está disponível.</Alert>
      ) : null}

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
                <Button type="submit" disabled={planActionPending === 'create'}>
                  {planActionPending === 'create' ? 'Criando...' : 'Criar plano'}
                </Button>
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

      {queries.plans.status === 'error' ? (
        <Alert tone="error" className="flex flex-wrap items-center justify-between gap-3">
          <span>
            {queries.plans.error ?? 'Não foi possível sincronizar os planos bíblicos com a API.'}
          </span>
          <Button type="button" size="sm" variant="outline" onClick={() => void retryPlans()}>
            Tentar novamente
          </Button>
        </Alert>
      ) : null}

      {feedback ? (
        <ActionFeedbackBanner
          tone={feedback.tone}
          message={feedback.message}
          actionPending={retryPending}
          onAction={
            feedback.retry
              ? async () => {
                  const retryFn = feedback.retry;
                  if (!retryFn) return;
                  setRetryPending(true);
                  try {
                    await retryFn();
                  } finally {
                    setRetryPending(false);
                  }
                }
              : undefined
          }
          undoPending={undoPending}
          onUndo={
            feedback.undo && viewingPlan && feedback.undo.planId === viewingPlan.id
              ? handleUndoFeedback
              : undefined
          }
          onDismiss={() => setFeedback(null)}
        />
      ) : null}

      {plans.length === 0 && syncMode === 'remote' && queries.plans.status === 'loading' ? (
        <Card className="space-y-4 p-6" aria-busy="true" aria-label="Carregando planos bíblicos">
          <div className="flex flex-wrap gap-2">
            <Skeleton className="h-9 w-40 rounded-xl" />
            <Skeleton className="h-9 w-36 rounded-xl" />
          </div>
          <div className="grid gap-6 lg:grid-cols-[340px_1fr]">
            <Skeleton className="h-80 w-full rounded-2xl" />
            <Skeleton className="h-80 w-full rounded-2xl" />
          </div>
        </Card>
      ) : plans.length === 0 && syncMode === 'remote' && queries.plans.status === 'error' ? (
        <Card className="p-6">
          <EmptyState
            icon={BookOpen}
            title="Não foi possível carregar os planos bíblicos"
            description={queries.plans.error ?? 'Tente novamente para sincronizar seus planos.'}
            action={
              <Button type="button" size="sm" variant="outline" onClick={() => void retryPlans()}>
                Tentar novamente
              </Button>
            }
          />
        </Card>
      ) : plans.length === 0 ? (
        <Card className="p-6">
          <EmptyState
            icon={BookOpen}
            title="Nenhum plano de leitura bíblica"
            description="Crie um plano sequencial, cronológico ou livre para acompanhar seus 1.189 capítulos."
            action={
              <Button size="sm" onClick={() => setShowPlanForm(true)}>
                <Plus className="h-4 w-4" />
                Criar primeiro plano
              </Button>
            }
          />
        </Card>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div
              role="group"
              aria-label="Planos de leitura bíblica"
              className="flex flex-wrap items-center gap-2"
            >
              {plans.map((plan) => {
                const isViewing = viewingPlan?.id === plan.id;
                const isActive = activePlanId === plan.id;
                const isArchived = plan.status === 'archived';
                return (
                  <button
                    key={plan.id}
                    type="button"
                    aria-pressed={isViewing}
                    onClick={() => {
                      setViewingPlanId(plan.id);
                      setFeedback((current) => (current?.undo ? null : current));
                    }}
                    className={cn(
                      'inline-flex items-center gap-2 rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors',
                      isViewing
                        ? 'border-primary bg-primary text-primary-foreground shadow-sm'
                        : 'border-border/80 bg-card text-foreground hover:bg-muted/70',
                      isArchived && !isViewing && 'opacity-75',
                    )}
                  >
                    <span>{plan.name}</span>
                    <span
                      className={cn(
                        'tabular-nums opacity-85',
                        isViewing ? 'text-primary-foreground' : 'text-muted-foreground',
                      )}
                    >
                      {plan.completedCount}/{TOTAL_BIBLE_CHAPTERS}
                    </span>
                    {isActive ? (
                      <Badge
                        variant={isViewing ? 'secondary' : 'success'}
                        className="px-1.5 py-0 text-[10px]"
                      >
                        Ativo
                      </Badge>
                    ) : isArchived ? (
                      <Badge variant="muted" className="px-1.5 py-0 text-[10px]">
                        Arquivado
                      </Badge>
                    ) : plan.status === 'completed' ? (
                      <Badge variant="info" className="px-1.5 py-0 text-[10px]">
                        Concluído
                      </Badge>
                    ) : null}
                  </button>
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

          {viewingPlan ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/80 bg-surface-subtle/50 px-4 py-3">
              <div className="space-y-0.5 text-xs">
                <div
                  role="group"
                  aria-label="Planos de leitura bíblica"
                  className="flex flex-wrap items-center gap-2"
                >
                  <p className="font-semibold text-foreground">
                    {viewingPlan.id === activePlanId
                      ? `Plano ativo da conta: ${viewingPlan.name}`
                      : viewingPlan.status === 'archived'
                        ? `Consultando plano arquivado: ${viewingPlan.name}`
                        : `Consultando plano secundário: ${viewingPlan.name}`}
                  </p>
                  <ItemSyncBadge state={getItemSyncState('bible_plan', viewingPlan.id)} />
                </div>
                <p className="text-muted-foreground">
                  {viewingPlan.id === activePlanId
                    ? 'Este plano alimenta o resumo do painel inicial e acompanha suas leituras entre dispositivos.'
                    : viewingPlan.status === 'archived'
                      ? 'Alterações aqui ficam apenas neste histórico e não modificam seu plano ativo.'
                      : 'Você pode consultar ou editar capítulos sem trocar o plano ativo atual.'}
                </p>
              </div>

              <div
                role="group"
                aria-label="Planos de leitura bíblica"
                className="flex flex-wrap items-center gap-2"
              >
                {viewingPlan.id !== activePlanId && viewingPlan.status !== 'archived' ? (
                  <Button
                    size="sm"
                    variant="default"
                    disabled={planActionPending === `activate:${viewingPlan.id}`}
                    onClick={() => void handleActivateViewingPlan(viewingPlan)}
                  >
                    <Star className="h-3.5 w-3.5" />
                    {planActionPending === `activate:${viewingPlan.id}`
                      ? 'Ativando...'
                      : 'Definir como ativo'}
                  </Button>
                ) : null}

                {viewingPlan.status === 'archived' ? (
                  <Button
                    size="sm"
                    variant="soft"
                    disabled={planActionPending === `restore:${viewingPlan.id}`}
                    onClick={() => void handleRestoreViewingPlan(viewingPlan)}
                  >
                    <ArchiveRestore className="h-3.5 w-3.5" />
                    {planActionPending === `restore:${viewingPlan.id}`
                      ? 'Restaurando...'
                      : 'Restaurar plano'}
                  </Button>
                ) : (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={confirmDialog.pending}
                    onClick={(event) =>
                      confirmDialog.open(
                        {
                          kind: 'archive-plan',
                          plan: viewingPlan,
                          isActive: viewingPlan.id === activePlanId,
                        },
                        event.currentTarget,
                      )
                    }
                  >
                    <Archive className="h-3.5 w-3.5" />
                    Arquivar
                  </Button>
                )}

                <Button
                  size="sm"
                  variant="outline"
                  className="text-destructive hover:text-destructive"
                  disabled={confirmDialog.pending}
                  onClick={(event) =>
                    confirmDialog.open(
                      {
                        kind: 'delete-plan',
                        plan: viewingPlan,
                        isActive: viewingPlan.id === activePlanId,
                      },
                      event.currentTarget,
                    )
                  }
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Excluir plano
                </Button>
              </div>
            </div>
          ) : null}

          <section className="overflow-hidden rounded-2xl border border-border bg-card shadow-card">
            <div className="grid lg:grid-cols-[340px_1fr] lg:divide-x lg:divide-border">
              <div className="flex flex-col border-b border-border lg:border-b-0">
                <div className="space-y-3 border-b border-border/80 bg-surface-subtle/40 p-4">
                  <div className="relative">
                    <Search
                      aria-hidden="true"
                      className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                    />
                    <Input
                      type="search"
                      aria-label="Buscar livro, sigla ou divisão da Bíblia"
                      placeholder="Buscar livro, sigla ou divisão (ex: Sl, Jonas)"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      className="bg-card pl-9"
                    />
                  </div>

                  <div
                    role="group"
                    aria-label="Filtrar livros da Bíblia"
                    className="grid grid-cols-3 gap-1 rounded-xl border border-border bg-muted/60 p-1"
                  >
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
                          aria-pressed={active}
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

                  <Progress
                    value={summary.percentage}
                    label={`Progresso do plano ${viewingPlan?.name ?? 'bíblico'}`}
                    valueText={`${summary.completedChapters} de ${TOTAL_BIBLE_CHAPTERS} capítulos (${summary.percentage}%)`}
                    size="sm"
                  />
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
                                aria-pressed={isSelected}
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
                            {selectedBook.testament === 'OT'
                              ? 'Antigo Testamento'
                              : 'Novo Testamento'}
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
                            disabled={batchPending || pendingChapter === nextUnreadChapter}
                            onClick={() => void runSingleChapterToggle(nextUnreadChapter, true)}
                          >
                            <ArrowRight className="h-3.5 w-3.5" />
                            Marcar cap. {nextUnreadChapter}
                          </Button>
                        ) : null}
                        <Button
                          size="sm"
                          variant="soft"
                          disabled={batchPending || selectedBookRead === selectedBook.chapters}
                          onClick={() => void handleMarkWholeBook()}
                        >
                          <CheckCheck className="h-3.5 w-3.5" />
                          Marcar livro
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={batchPending || selectedBookRead === 0}
                          onClick={(event) => void handleClearBookClick(event.currentTarget)}
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          Limpar
                        </Button>
                      </div>
                    </div>

                    <Progress
                      value={selectedBookPct}
                      label={`Progresso em ${selectedBook.namePt}`}
                      valueText={`${selectedBookRead} de ${selectedBook.chapters} capítulos (${selectedBookPct}%)`}
                      size="sm"
                      tone={selectedBookRead === selectedBook.chapters ? 'success' : 'primary'}
                    />

                    <div className="scrollbar-thin grid grid-cols-5 gap-2 pr-1 sm:grid-cols-8 md:grid-cols-10 lg:max-h-[430px] lg:overflow-y-auto">
                      {Array.from({ length: selectedBook.chapters }, (_, idx) => idx + 1).map(
                        (chapter) => {
                          const isRead = selectedBookReadList.includes(chapter);
                          const isResumeChapter =
                            selectedBook.code === bookCode &&
                            chapter === resumeChapter &&
                            (!planId || viewingPlan?.id === planId);
                          return (
                            <button
                              key={chapter}
                              type="button"
                              ref={isResumeChapter ? targetChapterRef : undefined}
                              aria-pressed={isRead}
                              aria-label={getChapterButtonLabel(selectedBook.namePt, chapter)}
                              disabled={batchPending || pendingChapter === chapter}
                              onClick={() => void runSingleChapterToggle(chapter, !isRead)}
                              className={cn(
                                'group relative flex h-11 items-center justify-center rounded-lg text-sm font-medium tabular-nums transition-colors active:scale-95',
                                isResumeChapter &&
                                  'ring-2 ring-ring ring-offset-2 ring-offset-background',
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

          {viewingPlan ? (
            <Card>
              <CardHeader className="flex-row flex-wrap items-center justify-between gap-3">
                <div>
                  <CardTitle className="font-serif text-base">
                    Histórico mensal de leitura
                  </CardTitle>
                  <CardDescription>
                    Consultado sob demanda para manter o carregamento inicial leve.
                  </CardDescription>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    const next = !showMonthlyHistory;
                    setShowMonthlyHistory(next);
                    if (next) {
                      void ensureActivityLoaded(viewingPlan.id);
                    }
                  }}
                >
                  {showMonthlyHistory ? 'Ocultar histórico' : 'Ver histórico do mês'}
                </Button>
              </CardHeader>
              {showMonthlyHistory ? (
                <CardContent className="space-y-3">
                  {queries.activity.status === 'loading' ? (
                    <div className="space-y-2" aria-busy="true">
                      <Skeleton className="h-5 w-48" />
                      <Skeleton className="h-16 w-full" />
                    </div>
                  ) : queries.activity.status === 'error' ? (
                    <Alert
                      tone="error"
                      className="flex flex-wrap items-center justify-between gap-3"
                    >
                      <span>
                        {queries.activity.error ?? 'Não foi possível carregar o histórico mensal.'}
                      </span>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => void ensureActivityLoaded(viewingPlan.id)}
                      >
                        Tentar novamente
                      </Button>
                    </Alert>
                  ) : activity && Object.keys(activity.days).length > 0 ? (
                    <div className="space-y-2">
                      <p className="text-xs text-muted-foreground tabular-nums">
                        {activity.totalChaptersInMonth} capítulos lidos em {activity.month} ·
                        Sequência atual: {activity.currentStreakDays} dias (recorde:{' '}
                        {activity.longestStreakDays} dias)
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {Object.entries(activity.days)
                          .sort(([a], [b]) => b.localeCompare(a))
                          .map(([day, count]) => (
                            <Badge key={day} variant="outline" className="tabular-nums">
                              {day}: {count} {count === 1 ? 'capítulo' : 'capítulos'}
                            </Badge>
                          ))}
                      </div>
                    </div>
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      Nenhuma leitura registrada neste mês para o plano selecionado.
                    </p>
                  )}
                </CardContent>
              ) : null}
            </Card>
          ) : null}
        </>
      )}

      <ConfirmDialog
        open={confirmDialog.isOpen}
        copy={confirmCopy}
        pending={confirmDialog.pending}
        error={confirmDialog.error}
        returnFocusTo={confirmDialog.returnFocusTo}
        fallbackFocusRef={pageFallbackFocusRef}
        onCancel={() => confirmDialog.cancel('button')}
        onConfirm={handleConfirmDialog}
      />
    </div>
  );
}
