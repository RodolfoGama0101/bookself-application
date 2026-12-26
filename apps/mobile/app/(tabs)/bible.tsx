import {
  BIBLE_BOOKS,
  BIBLE_CATCH_UP_LABELS,
  BIBLE_FREQUENCY_LABELS,
  BIBLE_PLAN_TYPE_LABELS,
  BIBLE_TRANSLATION,
  BIBLE_WEEKDAY_OPTIONS,
  type BibleBook,
  type BibleCatchUpPolicy,
  type BiblePlanSchedule,
  type BibleReadingFrequency,
  buildArchiveBiblePlanCopy,
  buildBibleReadingGuidance,
  buildClearBibleBookCopy,
  buildDeleteBiblePlanCopy,
  calculateBibleProgress,
  computeUnreadChapters,
  createBibleNoteSchema,
  createBiblePlanSchema,
  DESIGN_TOKENS,
  extractApiErrorMessage,
  formatShortCivilDatePt,
  getChapterButtonLabel,
  realignScheduleToToday,
  resolveViewingBiblePlanId,
  searchBibleBooks,
  selectFallbackActiveBiblePlan,
  shiftScheduleForResume,
  shouldConfirmClearBibleBook,
  type Testament,
  toCivilDateIso,
  TOTAL_BIBLE_CHAPTERS,
} from '@bookself/shared';
import { Ionicons } from '@expo/vector-icons';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, ScrollView, Text, View } from 'react-native';
import { MobileItemSyncBadge, SyncStatusCard } from '../../src/components/sync-status-card';
import {
  Badge,
  Button,
  Card,
  Checkbox,
  EmptyState,
  FilterChip,
  FilterList,
  InputField,
  PageHeader,
  ProgressBar,
  Screen,
  ScreenList,
  SegmentedControl,
  Sheet,
  showAlertDialog,
  SkeletonBox,
} from '../../src/components/ui';
import { useMobileAccountProfile } from '../../src/lib/account-profile-context';
import { type BibleNote, type BiblePlan, useBookselfMobile } from '../../src/lib/bookself-context';
import { resolveBibleTranslationDisplay } from '../../src/lib/preferences-helpers';
import { useMobileTheme } from '../../src/lib/theme-provider';

type TestamentTab = Testament;
type PlanStyle = 'sequential' | 'chronological' | 'free';

const MIN_TOUCH_TARGET = 48;

function formatMobileNoteDate(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '';
  return dt.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' });
}

function formatNoteReference(bookName: string, chapter: number, verse: string | null): string {
  return verse ? `${bookName} ${chapter}:${verse}` : `${bookName} ${chapter}`;
}

export default function BibleTabScreen() {
  const {
    plans,
    activePlanId,
    bibleSummary,
    activity,
    queries,
    ensurePlansLoaded,
    ensureActivityLoaded,
    retryPlans,
    getItemSyncState,
    setActivePlan,
    createPlan,
    updatePlanSchedule,
    archivePlan,
    unarchivePlan,
    deletePlan,
    toggleChapters,
    toggleChaptersBatch,
    toggleWholeBook,
    chapterSyncError,
    retryChapterSync,
    dismissChapterSyncError,
    fetchBibleNotes,
    createBibleNote,
    deleteBibleNote,
  } = useBookselfMobile();

  useEffect(() => {
    void ensurePlansLoaded();
  }, [ensurePlansLoaded]);

  const { profile } = useMobileAccountProfile();
  const { colors } = useMobileTheme();
  const { code: translationCode, description: translationDescription } =
    resolveBibleTranslationDisplay(
      profile?.preferences?.bibleTranslation ?? BIBLE_TRANSLATION.code,
    );
  const [showMonthlyHistory, setShowMonthlyHistory] = useState(false);
  const [showCalendarPanel, setShowCalendarPanel] = useState(false);
  const [showCycleActions, setShowCycleActions] = useState(false);
  const [showNotesSection, setShowNotesSection] = useState(false);
  const [showFullSearch, setShowFullSearch] = useState(false);
  const [testamentTab, setTestamentTab] = useState<TestamentTab>('OT');
  const [search, setSearch] = useState('');
  const [viewingPlanId, setViewingPlanId] = useState<string | null>(null);
  const [inlineBookCode, setInlineBookCode] = useState<string | null>(null);
  const [showPlanForm, setShowPlanForm] = useState(false);
  const [newPlanName, setNewPlanName] = useState('');
  const [newPlanType, setNewPlanType] = useState<PlanStyle>('sequential');
  const [newChaptersPerDay, setNewChaptersPerDay] = useState('3');
  const [newFrequency, setNewFrequency] = useState<BibleReadingFrequency>('daily');
  const [scheduleDraft, setScheduleDraft] = useState<{
    planId: string;
    schedule: BiblePlanSchedule;
  } | null>(null);
  const [planBusy, setPlanBusy] = useState(false);
  const [selectedBook, setSelectedBook] = useState<BibleBook | null>(null);
  const [highlightedChapter, setHighlightedChapter] = useState<number | null>(null);
  const [batchBusy, setBatchBusy] = useState(false);
  const [undoBar, setUndoBar] = useState<
    | {
        kind: 'single';
        planId: string;
        bookCode: string;
        chapters: number[];
        completed: boolean;
        message: string;
      }
    | {
        kind: 'batch';
        planId: string;
        items: Array<{ bookCode: string; chapters: number[] }>;
        completed: boolean;
        message: string;
      }
    | null
  >(null);
  const batchLockRef = useRef(false);

  // Study notes state for the active inline book
  const [notes, setNotes] = useState<BibleNote[]>([]);
  const [notesNextCursor, setNotesNextCursor] = useState<string | null>(null);
  const [notesLoading, setNotesLoading] = useState(false);
  const [notesLoadingMore, setNotesLoadingMore] = useState(false);
  const [notesError, setNotesError] = useState<string | null>(null);
  const [showNoteForm, setShowNoteForm] = useState(false);
  const [noteChapterInput, setNoteChapterInput] = useState('1');
  const [noteVerseInput, setNoteVerseInput] = useState('');
  const [noteVerseTextInput, setNoteVerseTextInput] = useState('');
  const [noteTextInput, setNoteTextInput] = useState('');
  const [noteFormError, setNoteFormError] = useState<string | null>(null);
  const [noteSaving, setNoteSaving] = useState(false);

  const effectiveViewingPlanId = useMemo(
    () => resolveViewingBiblePlanId(plans, viewingPlanId, activePlanId),
    [activePlanId, plans, viewingPlanId],
  );
  const viewingPlan = useMemo(
    () => plans.find((plan) => plan.id === effectiveViewingPlanId) ?? null,
    [effectiveViewingPlanId, plans],
  );

  const todayIso = useMemo(() => {
    if (viewingPlan?.id === activePlanId && bibleSummary?.today) {
      return bibleSummary.today;
    }
    if (activity?.planId === viewingPlan?.id && activity?.today) {
      return activity.today;
    }
    return toCivilDateIso();
  }, [activePlanId, activity, bibleSummary?.today, viewingPlan?.id]);

  const todayReadCount = useMemo(() => {
    if (viewingPlan?.id === activePlanId && bibleSummary?.today === todayIso) {
      return bibleSummary.recentDays?.[todayIso] ?? 0;
    }
    if (activity?.planId === viewingPlan?.id && activity?.today === todayIso) {
      return activity.days[todayIso] ?? 0;
    }
    return 0;
  }, [activePlanId, activity, bibleSummary, todayIso, viewingPlan?.id]);

  const guidance = useMemo(
    () =>
      viewingPlan ? buildBibleReadingGuidance(viewingPlan, todayIso, { todayReadCount }) : null,
    [todayIso, todayReadCount, viewingPlan],
  );

  const activeScheduleDraft = useMemo(() => {
    if (!viewingPlan || !guidance) return null;
    if (scheduleDraft?.planId === viewingPlan.id) return scheduleDraft.schedule;
    return guidance.schedule;
  }, [guidance, scheduleDraft, viewingPlan]);

  const completedMap = useMemo(() => viewingPlan?.completedChapters ?? {}, [viewingPlan]);
  const summary = useMemo(() => calculateBibleProgress(completedMap), [completedMap]);

  const testamentBooks = useMemo(() => searchBibleBooks('', testamentTab), [testamentTab]);

  const books = useMemo(
    () => searchBibleBooks(search, search.trim() ? 'ALL' : testamentTab),
    [search, testamentTab],
  );

  const inlineBook = useMemo(() => {
    if (inlineBookCode) {
      const matched = BIBLE_BOOKS.find((b) => b.code === inlineBookCode);
      if (matched) return matched;
    }
    if (guidance?.nextChapter && guidance.nextChapter.book.testament === testamentTab) {
      return guidance.nextChapter.book;
    }
    return testamentBooks[0] ?? BIBLE_BOOKS[0]!;
  }, [guidance?.nextChapter, inlineBookCode, testamentBooks, testamentTab]);

  const todayChaptersByBook = useMemo(() => {
    const map = new Map<string, Set<number>>();
    if (!guidance) return map;
    for (const group of guidance.todayGroups) {
      const set = map.get(group.bookCode) ?? new Set<number>();
      for (const ch of group.chapters) set.add(ch);
      map.set(group.bookCode, set);
    }
    return map;
  }, [guidance]);

  const loadNotesForBook = useCallback(
    async (bookCode: string) => {
      setNotesLoading(true);
      setNotesError(null);
      try {
        const res = await fetchBibleNotes({ bookCode, limit: 20 });
        setNotes(res.items);
        setNotesNextCursor(res.nextCursor);
      } catch (err) {
        setNotesError(
          extractApiErrorMessage(err, 'Não foi possível carregar as anotações deste livro.'),
        );
      } finally {
        setNotesLoading(false);
      }
    },
    [fetchBibleNotes],
  );

  const activeBookForNotes = selectedBook ?? inlineBook;
  const activeBookReadCountRef = useRef(0);
  activeBookReadCountRef.current = (completedMap[activeBookForNotes.code] ?? []).length;
  const viewingPlanIdForNotes = viewingPlan?.id ?? null;

  useEffect(() => {
    if (!viewingPlanIdForNotes || !selectedBook) return;
    setNotes([]);
    setNotesNextCursor(null);
    setNoteChapterInput(
      String(Math.min(selectedBook.chapters, Math.max(1, activeBookReadCountRef.current + 1))),
    );
    setNoteFormError(null);
    setShowNoteForm(false);
    setShowNotesSection(false);
    void loadNotesForBook(selectedBook.code);
  }, [loadNotesForBook, selectedBook, viewingPlanIdForNotes]);

  async function handleLoadMoreNotes() {
    if (!notesNextCursor || notesLoadingMore) return;
    setNotesLoadingMore(true);
    setNotesError(null);
    try {
      const res = await fetchBibleNotes({
        bookCode: activeBookForNotes.code,
        limit: 20,
        cursor: notesNextCursor,
      });
      setNotes((prev) => {
        const seen = new Set(prev.map((item) => item.id));
        const merged = [...prev];
        for (const item of res.items) {
          if (!seen.has(item.id)) {
            seen.add(item.id);
            merged.push(item);
          }
        }
        return merged;
      });
      setNotesNextCursor(res.nextCursor);
    } catch (err) {
      setNotesError(extractApiErrorMessage(err, 'Não foi possível carregar mais anotações.'));
    } finally {
      setNotesLoadingMore(false);
    }
  }

  async function handleCreateNote() {
    setNoteFormError(null);
    const parsed = createBibleNoteSchema.safeParse({
      bookCode: activeBookForNotes.code,
      chapter: Number(noteChapterInput) || 1,
      verse: noteVerseInput.trim() ? noteVerseInput.trim() : null,
      verseText: noteVerseTextInput.trim() ? noteVerseTextInput.trim() : null,
      note: noteTextInput,
    });
    if (!parsed.success) {
      setNoteFormError(parsed.error.issues[0]?.message ?? 'Verifique os campos da anotação.');
      return;
    }

    setNoteSaving(true);
    try {
      const created = await createBibleNote(parsed.data);
      if (created) {
        setNotes((prev) => [created, ...prev.filter((item) => item.id !== created.id)]);
        setNoteVerseInput('');
        setNoteVerseTextInput('');
        setNoteTextInput('');
        setShowNoteForm(false);
      }
    } catch (err) {
      setNoteFormError(extractApiErrorMessage(err, 'Não foi possível salvar a anotação.'));
    } finally {
      setNoteSaving(false);
    }
  }

  function handleDeleteNote(item: BibleNote) {
    const refLabel = formatNoteReference(
      activeBookForNotes.namePt,
      item.chapter,
      item.verse ?? null,
    );
    showAlertDialog(
      {
        title: `Excluir anotação de ${refLabel}?`,
        targetName: refLabel,
        description: 'A anotação e o versículo em destaque serão removidos permanentemente.',
        details: [item.verseText ? `Versículo: “${item.verseText}”` : 'Sem versículo citado.'],
        confirmLabel: 'Excluir',
        pendingLabel: 'Excluindo...',
        cancelLabel: 'Cancelar',
        tone: 'destructive',
      },
      () => {
        void deleteBibleNote(item.id)
          .then(() => setNotes((prev) => prev.filter((entry) => entry.id !== item.id)))
          .catch((err) =>
            Alert.alert(
              'Erro',
              extractApiErrorMessage(err, 'Não foi possível excluir a anotação.'),
            ),
          );
      },
    );
  }

  async function handleCreatePlan() {
    if (planBusy) return;
    const paceNum = Math.max(1, Math.min(30, Number(newChaptersPerDay) || 3));
    const parsed = createBiblePlanSchema.safeParse({
      name: newPlanName,
      planType: newPlanType,
      ...(newPlanType !== 'free'
        ? {
            schedule: {
              startDate: todayIso,
              chaptersPerDay: paceNum,
              frequency: newFrequency,
              ...(newFrequency === 'custom' ? { daysOfWeek: [1, 2, 3, 4, 5] } : {}),
              catchUpPolicy: 'recalculate' as const,
              pausedAt: null,
            },
          }
        : {}),
    });
    if (!parsed.success) {
      Alert.alert('Dados inválidos', parsed.error.issues[0]?.message ?? 'Informe o nome do plano.');
      return;
    }

    setPlanBusy(true);
    try {
      const created = await createPlan(parsed.data);
      if (created) {
        setViewingPlanId(created.id);
        setInlineBookCode(null);
      }
      setNewPlanName('');
      setShowPlanForm(false);
    } catch (err) {
      Alert.alert('Erro', extractApiErrorMessage(err, 'Não foi possível criar o plano.'));
    } finally {
      setPlanBusy(false);
    }
  }

  async function handleSaveSchedule(nextSchedule: BiblePlanSchedule) {
    if (planBusy || !viewingPlan) return;
    setPlanBusy(true);
    try {
      const updated = await updatePlanSchedule(viewingPlan.id, nextSchedule);
      if (updated?.schedule) {
        setScheduleDraft({ planId: viewingPlan.id, schedule: updated.schedule });
      }
    } catch (err) {
      Alert.alert('Erro', extractApiErrorMessage(err, 'Não foi possível salvar o calendário.'));
    } finally {
      setPlanBusy(false);
    }
  }

  async function handleCompleteTodayBatch() {
    if (batchLockRef.current || !viewingPlan || !guidance || guidance.todayGroups.length === 0) {
      return;
    }
    const items = guidance.todayGroups.map((group) => ({
      bookCode: group.bookCode,
      chapters: [...group.chapters],
    }));
    const label = guidance.todaySummaryLabel ?? `${guidance.todayTargetCount} capítulos`;
    batchLockRef.current = true;
    setBatchBusy(true);
    try {
      const outcome = await toggleChaptersBatch(items, true, viewingPlan.id);
      setUndoBar({
        kind: 'batch',
        planId: viewingPlan.id,
        items,
        completed: false,
        message: `Leitura concluída: ${label}${outcome.status === 'queued' ? ' (pendente de envio)' : ''}.`,
      });
    } catch (err) {
      Alert.alert(
        'Erro',
        extractApiErrorMessage(err, 'Não foi possível registrar a leitura de hoje.'),
      );
    } finally {
      batchLockRef.current = false;
      setBatchBusy(false);
    }
  }

  async function handleActivatePlan(plan: BiblePlan) {
    if (planBusy || plan.status === 'archived') return;
    setPlanBusy(true);
    try {
      await setActivePlan(plan.id);
    } catch (err) {
      Alert.alert('Erro', extractApiErrorMessage(err, 'Não foi possível definir o plano ativo.'));
    } finally {
      setPlanBusy(false);
    }
  }

  async function handleRestorePlan(plan: BiblePlan) {
    if (planBusy) return;
    setPlanBusy(true);
    try {
      await unarchivePlan(plan.id);
    } catch (err) {
      Alert.alert('Erro', extractApiErrorMessage(err, 'Não foi possível restaurar o plano.'));
    } finally {
      setPlanBusy(false);
    }
  }

  function handleArchivePlan(plan: BiblePlan) {
    if (planBusy) return;
    const isActive = plan.id === activePlanId;
    const fallback = isActive ? selectFallbackActiveBiblePlan(plans, plan.id) : null;
    const copy = buildArchiveBiblePlanCopy({
      name: plan.name,
      completedCount: plan.completedCount,
      isActive,
      remainingActiveFallbackName: fallback?.name ?? null,
    });
    showAlertDialog(copy, () => {
      void (async () => {
        setPlanBusy(true);
        try {
          await archivePlan(plan.id);
        } catch (err) {
          Alert.alert('Erro', extractApiErrorMessage(err, 'Não foi possível arquivar o plano.'));
        } finally {
          setPlanBusy(false);
        }
      })();
    });
  }

  function handleDeletePlan(plan: BiblePlan) {
    if (planBusy) return;
    const isActive = plan.id === activePlanId;
    const fallback = isActive ? selectFallbackActiveBiblePlan(plans, plan.id) : null;
    const planSummary = calculateBibleProgress(plan.completedChapters);
    const copy = buildDeleteBiblePlanCopy({
      name: plan.name,
      completedCount: plan.completedCount,
      completedBooks: planSummary.completedBooks,
      isActive,
      remainingActiveFallbackName: fallback?.name ?? null,
    });
    showAlertDialog(copy, () => {
      void (async () => {
        setPlanBusy(true);
        try {
          await deletePlan(plan.id);
        } catch (err) {
          Alert.alert('Erro', extractApiErrorMessage(err, 'Não foi possível excluir o plano.'));
        } finally {
          setPlanBusy(false);
        }
      })();
    });
  }

  async function runMarkWholeBook(book: BibleBook) {
    if (batchLockRef.current || !viewingPlan) return;
    const currentRead = completedMap[book.code] ?? [];
    const unread = computeUnreadChapters(book.chapters, currentRead);
    if (unread.length === 0) return;

    batchLockRef.current = true;
    setBatchBusy(true);
    try {
      const outcome = await toggleWholeBook(book.code, true, viewingPlan.id);
      setUndoBar({
        kind: 'single',
        planId: viewingPlan.id,
        bookCode: book.code,
        chapters: unread,
        completed: false,
        message: `${unread.length} ${unread.length === 1 ? 'capítulo marcado' : 'capítulos marcados'} em ${book.namePt}${outcome.status === 'queued' ? ' (pendente de envio)' : ''}.`,
      });
    } catch (err) {
      Alert.alert('Erro', extractApiErrorMessage(err, `Não foi possível marcar ${book.namePt}.`));
    } finally {
      batchLockRef.current = false;
      setBatchBusy(false);
    }
  }

  async function executeClearBook(
    targetPlanId: string,
    book: BibleBook,
    chaptersToClear: number[],
  ) {
    if (batchLockRef.current || chaptersToClear.length === 0) return;

    batchLockRef.current = true;
    setBatchBusy(true);
    try {
      const outcome = await toggleChapters(book.code, chaptersToClear, false, targetPlanId);
      setUndoBar({
        kind: 'single',
        planId: targetPlanId,
        bookCode: book.code,
        chapters: chaptersToClear,
        completed: true,
        message: `${chaptersToClear.length} ${chaptersToClear.length === 1 ? 'capítulo desmarcado' : 'capítulos desmarcados'} em ${book.namePt}${outcome.status === 'queued' ? ' (pendente de envio)' : ''}.`,
      });
    } catch (err) {
      Alert.alert(
        'Erro',
        extractApiErrorMessage(err, `Não foi possível limpar os capítulos de ${book.namePt}.`),
      );
    } finally {
      batchLockRef.current = false;
      setBatchBusy(false);
    }
  }

  function handleClearBook(book: BibleBook) {
    if (batchLockRef.current || !viewingPlan) return;
    const chaptersToClear = [...(completedMap[book.code] ?? [])];
    if (chaptersToClear.length === 0) return;

    if (shouldConfirmClearBibleBook(chaptersToClear.length)) {
      const copy = buildClearBibleBookCopy({
        bookName: book.namePt,
        readCount: chaptersToClear.length,
        totalChapters: book.chapters,
        planName: viewingPlan.name,
      });
      showAlertDialog(copy, () => void executeClearBook(viewingPlan.id, book, chaptersToClear));
      return;
    }

    void executeClearBook(viewingPlan.id, book, chaptersToClear);
  }

  async function handleUndoBatch() {
    if (!undoBar || !viewingPlan || undoBar.planId !== viewingPlan.id || batchLockRef.current) {
      return;
    }
    batchLockRef.current = true;
    setBatchBusy(true);
    try {
      if (undoBar.kind === 'batch') {
        await toggleChaptersBatch(undoBar.items, undoBar.completed, undoBar.planId);
      } else {
        await toggleChapters(undoBar.bookCode, undoBar.chapters, undoBar.completed, undoBar.planId);
      }
      setUndoBar(null);
    } catch (err) {
      Alert.alert('Erro', extractApiErrorMessage(err, 'Não foi possível desfazer a alteração.'));
    } finally {
      batchLockRef.current = false;
      setBatchBusy(false);
    }
  }

  async function handleSingleChapterToggle(bookCode: string, chapter: number, completed: boolean) {
    if (batchLockRef.current || !viewingPlan) return;
    try {
      const outcome = await toggleChapters(bookCode, [chapter], completed, viewingPlan.id);
      if (outcome.status === 'queued') {
        setUndoBar({
          kind: 'single',
          planId: viewingPlan.id,
          bookCode,
          chapters: [chapter],
          completed: !completed,
          message: `Capítulo ${chapter} salvo na fila pendente (aguardando rede).`,
        });
      }
    } catch (err) {
      const message = extractApiErrorMessage(err, 'Não foi possível atualizar o capítulo.');
      Alert.alert('Erro ao salvar', message, [
        { text: 'Fechar', style: 'cancel' },
        {
          text: 'Tentar novamente',
          onPress: () => void handleSingleChapterToggle(bookCode, chapter, completed),
        },
      ]);
    }
  }

  function renderBook({ item }: { item: BibleBook }) {
    const readCount = (completedMap[item.code] ?? []).length;
    const isDone = readCount === item.chapters;

    return (
      <Button
        variant="outline"
        size="bare"
        testID={'bible-book-' + item.code}
        onPress={() => {
          setHighlightedChapter(null);
          setInlineBookCode(item.code);
          setSelectedBook(item);
        }}
        accessibilityRole="button"
        accessibilityLabel={`${item.namePt}: ${readCount} de ${item.chapters} capítulos lidos`}
        accessibilityHint="Abre os capítulos"
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginBottom: 8,
          minHeight: MIN_TOUCH_TARGET,
          borderRadius: DESIGN_TOKENS.radius.md,
          borderWidth: 1,
          borderColor: colors.border,
          backgroundColor: colors.card,
          paddingHorizontal: 14,
          paddingVertical: 12,
          gap: 12,
        }}
      >
        <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Text
            style={{
              width: 34,
              fontSize: 12,
              fontWeight: '500',
              color: colors.mutedForeground,
              fontVariant: ['tabular-nums'],
            }}
          >
            {item.abbrPt}
          </Text>
          <Text
            numberOfLines={1}
            style={{ flex: 1, fontSize: 15, fontWeight: '500', color: colors.foreground }}
          >
            {item.namePt}
          </Text>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Text
            style={{
              fontSize: 12,
              color: isDone ? colors.success : colors.mutedForeground,
              fontWeight: isDone ? '600' : '400',
              fontVariant: ['tabular-nums'],
            }}
          >
            {readCount}/{item.chapters}
          </Text>
          {isDone ? (
            <Ionicons name="checkmark" size={16} color={colors.success} />
          ) : (
            <Ionicons name="chevron-forward" size={14} color={colors.mutedForeground} />
          )}
        </View>
      </Button>
    );
  }

  const selectedReadCount = selectedBook ? (completedMap[selectedBook.code] ?? []).length : 0;
  const selectedPct = selectedBook
    ? Math.round((selectedReadCount / selectedBook.chapters) * 100)
    : 0;
  const selectedSheetTodaySet = selectedBook
    ? todayChaptersByBook.get(selectedBook.code)
    : undefined;

  return (
    <Screen>
      <ScreenList
        refreshing={queries.plans.status === 'loading' && plans.length > 0}
        onRefresh={() => {
          void retryPlans();
        }}
        data={viewingPlan ? books : []}
        keyExtractor={(item) => item.code}
        renderItem={renderBook}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
        ListHeaderComponent={
          <View style={{ gap: 14, marginBottom: 14 }}>
            <PageHeader
              title="Bíblia"
              description={translationDescription}
              action={
                <Button
                  label={showPlanForm ? 'Fechar' : 'Criar plano'}
                  testID="bible-new-plan"
                  icon={showPlanForm ? 'close' : 'add'}
                  variant={showPlanForm ? 'outline' : 'primary'}
                  onPress={() => setShowPlanForm((prev) => !prev)}
                />
              }
            />

            {plans.length > 0 ? (
              <FilterList>
                {plans.map((plan) => {
                  const isViewing = viewingPlan?.id === plan.id;
                  const isActive = plan.id === activePlanId;
                  const suffix = isActive
                    ? ' · Ativo'
                    : plan.status === 'archived'
                      ? ' · Arquivado'
                      : plan.status === 'completed'
                        ? ' · Concluído'
                        : '';
                  return (
                    <FilterChip
                      key={plan.id}
                      label={`${plan.name}${suffix}`}
                      active={isViewing}
                      onPress={() => {
                        setViewingPlanId(plan.id);
                        setInlineBookCode(null);
                      }}
                    />
                  );
                })}
              </FilterList>
            ) : null}

            {queries.plans.status === 'error' ? (
              <Card style={{ gap: 8 }}>
                <Text style={{ fontSize: 12, color: colors.destructive }}>
                  {queries.plans.error ?? 'Não foi possível carregar os planos bíblicos da API.'}
                </Text>
                <Button
                  label="Tentar novamente"
                  variant="outline"
                  onPress={() => void retryPlans()}
                />
              </Card>
            ) : null}

            <SyncStatusCard compact />

            {showPlanForm ? (
              <Card style={{ gap: 10 }}>
                <Text style={{ fontSize: 13, fontWeight: '700', color: colors.foreground }}>
                  Criar ciclo de leitura ({translationCode})
                </Text>
                <InputField
                  placeholder="Nome do ciclo (ex: Leitura 2026)"
                  testID="bible-plan-title"
                  value={newPlanName}
                  onChangeText={setNewPlanName}
                />
                <FilterList>
                  {(
                    [
                      { key: 'sequential', label: 'Sequencial' },
                      { key: 'chronological', label: 'Cronológico' },
                      { key: 'free', label: 'Livre' },
                    ] as const
                  ).map((item) => (
                    <FilterChip
                      key={item.key}
                      label={item.label}
                      active={newPlanType === item.key}
                      onPress={() => setNewPlanType(item.key)}
                    />
                  ))}
                </FilterList>
                {newPlanType !== 'free' ? (
                  <View style={{ gap: 8 }}>
                    <InputField
                      label="Capítulos por dia (1–30)"
                      keyboardType="number-pad"
                      value={newChaptersPerDay}
                      onChangeText={setNewChaptersPerDay}
                    />
                    <FilterList>
                      {(
                        [
                          { key: 'daily', label: 'Todos os dias' },
                          { key: 'weekdays', label: 'Seg–Sex' },
                          { key: 'weekends', label: 'Fins de semana' },
                        ] as const
                      ).map((freq) => (
                        <FilterChip
                          key={freq.key}
                          label={freq.label}
                          active={newFrequency === freq.key}
                          onPress={() => setNewFrequency(freq.key)}
                        />
                      ))}
                    </FilterList>
                  </View>
                ) : null}
                <Button
                  label={planBusy ? 'Criando...' : 'Criar ciclo'}
                  testID="bible-save-plan"
                  disabled={planBusy}
                  onPress={() => void handleCreatePlan()}
                />
              </Card>
            ) : null}

            {viewingPlan ? (
              <>
                <Card style={{ gap: 14 }}>
                  <View
                    style={{
                      flexDirection: 'row',
                      alignItems: 'flex-start',
                      justifyContent: 'space-between',
                      gap: 10,
                    }}
                  >
                    <View style={{ flex: 1, gap: 4 }}>
                      <View
                        style={{
                          flexDirection: 'row',
                          flexWrap: 'wrap',
                          alignItems: 'baseline',
                          gap: 8,
                        }}
                      >
                        <Text
                          style={{
                            fontSize: 18,
                            fontWeight: '600',
                            color: colors.foreground,
                            fontVariant: ['tabular-nums'],
                          }}
                        >
                          {summary.completedChapters.toLocaleString('pt-BR')} de{' '}
                          {TOTAL_BIBLE_CHAPTERS.toLocaleString('pt-BR')} capítulos
                        </Text>
                        <Text
                          style={{
                            fontSize: 13,
                            fontWeight: '600',
                            color: summary.percentage > 0 ? colors.success : colors.mutedForeground,
                            fontVariant: ['tabular-nums'],
                          }}
                        >
                          {summary.percentage}%
                        </Text>
                      </View>
                      <Text
                        style={{
                          fontSize: 12,
                          color: colors.mutedForeground,
                          fontVariant: ['tabular-nums'],
                        }}
                      >
                        {viewingPlan.name} · {BIBLE_PLAN_TYPE_LABELS[viewingPlan.planType]} · AT{' '}
                        {summary.oldTestament.completed}/{summary.oldTestament.total} · NT{' '}
                        {summary.newTestament.completed}/{summary.newTestament.total}
                      </Text>
                    </View>
                    <MobileItemSyncBadge state={getItemSyncState('bible_plan', viewingPlan.id)} />
                  </View>

                  <ProgressBar
                    value={summary.percentage}
                    label={`Progresso do ciclo ${viewingPlan.name}`}
                    valueText={`${summary.completedChapters} de ${TOTAL_BIBLE_CHAPTERS} capítulos`}
                    tone="success"
                    height={6}
                  />

                  {guidance ? (
                    <View
                      style={{
                        borderTopWidth: 1,
                        borderColor: colors.border,
                        paddingTop: 12,
                        gap: 10,
                      }}
                    >
                      <View style={{ gap: 2 }}>
                        <Text style={{ fontSize: 12, color: colors.mutedForeground }}>
                          Leitura de hoje
                          {viewingPlan.planType !== 'free' || viewingPlan.schedule
                            ? ` · ${guidance.schedule.chaptersPerDay} cap./dia`
                            : ''}
                        </Text>
                        <Text
                          numberOfLines={1}
                          style={{
                            fontSize: 15,
                            fontWeight: '600',
                            color: colors.foreground,
                          }}
                        >
                          {guidance.status === 'completed'
                            ? 'Ciclo concluído'
                            : guidance.status === 'paused'
                              ? 'Leitura pausada'
                              : guidance.todaySummaryLabel
                                ? guidance.todaySummaryLabel
                                : guidance.nextChapter
                                  ? `${guidance.nextChapter.book.namePt} ${guidance.nextChapter.chapter}`
                                  : 'Em dia'}
                        </Text>
                      </View>

                      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                        {guidance.status === 'paused' ? (
                          <Button
                            label="Retomar"
                            icon="play-outline"
                            disabled={planBusy}
                            onPress={() =>
                              void handleSaveSchedule(
                                shiftScheduleForResume(guidance.schedule, todayIso),
                              )
                            }
                          />
                        ) : guidance.todayGroups.length > 0 && guidance.status !== 'completed' ? (
                          <Button
                            label={batchBusy ? 'Salvando...' : 'Concluir hoje'}
                            icon="checkmark-outline"
                            disabled={batchBusy}
                            onPress={() => void handleCompleteTodayBatch()}
                          />
                        ) : null}

                        {guidance.nextChapter ? (
                          <Button
                            label={`Abrir ${guidance.nextChapter.book.abbrPt} ${guidance.nextChapter.chapter}`}
                            icon="arrow-forward-outline"
                            variant="outline"
                            onPress={() => {
                              setTestamentTab(guidance.nextChapter!.book.testament);
                              setInlineBookCode(guidance.nextChapter!.bookCode);
                              setHighlightedChapter(guidance.nextChapter!.chapter);
                              setSelectedBook(guidance.nextChapter!.book);
                            }}
                          />
                        ) : null}
                      </View>
                    </View>
                  ) : null}

                  <View
                    style={{
                      flexDirection: 'row',
                      flexWrap: 'wrap',
                      gap: 8,
                      borderTopWidth: 1,
                      borderColor: colors.border,
                      paddingTop: 10,
                    }}
                  >
                    <Button
                      label={showCalendarPanel ? 'Ocultar ritmo' : 'Ritmo e calendário'}
                      icon="calendar-outline"
                      variant={showCalendarPanel ? 'secondary' : 'ghost'}
                      onPress={() => setShowCalendarPanel((prev) => !prev)}
                    />
                    <Button
                      label={showMonthlyHistory ? 'Ocultar histórico' : 'Histórico mensal'}
                      icon="time-outline"
                      variant={showMonthlyHistory ? 'secondary' : 'ghost'}
                      onPress={() => {
                        const next = !showMonthlyHistory;
                        setShowMonthlyHistory(next);
                        if (next) {
                          void ensureActivityLoaded(viewingPlan.id);
                        }
                      }}
                    />
                    <Button
                      label={showCycleActions ? 'Menos' : 'Opções do ciclo'}
                      icon="ellipsis-horizontal"
                      variant={showCycleActions ? 'secondary' : 'ghost'}
                      onPress={() => setShowCycleActions((prev) => !prev)}
                    />
                  </View>

                  {showCycleActions ? (
                    <View
                      style={{
                        flexDirection: 'row',
                        flexWrap: 'wrap',
                        gap: 8,
                        borderRadius: DESIGN_TOKENS.radius.md,
                        backgroundColor: colors.surfaceSubtle,
                        padding: 10,
                      }}
                    >
                      {viewingPlan.id !== activePlanId && viewingPlan.status !== 'archived' ? (
                        <Button
                          label="Definir como ativo"
                          icon="star-outline"
                          variant="outline"
                          disabled={planBusy}
                          onPress={() => void handleActivatePlan(viewingPlan)}
                        />
                      ) : null}
                      {viewingPlan.status === 'archived' ? (
                        <Button
                          label="Restaurar"
                          icon="arrow-undo-outline"
                          variant="outline"
                          disabled={planBusy}
                          onPress={() => void handleRestorePlan(viewingPlan)}
                        />
                      ) : (
                        <Button
                          label="Arquivar"
                          icon="archive-outline"
                          variant="outline"
                          disabled={planBusy}
                          onPress={() => handleArchivePlan(viewingPlan)}
                        />
                      )}
                      <Button
                        label="Excluir"
                        icon="trash-outline"
                        variant="destructive"
                        disabled={planBusy}
                        onPress={() => handleDeletePlan(viewingPlan)}
                      />
                    </View>
                  ) : null}

                  {!selectedBook &&
                  chapterSyncError &&
                  viewingPlan &&
                  chapterSyncError.planId === viewingPlan.id ? (
                    <View
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 10,
                        borderRadius: 12,
                        borderWidth: 1,
                        borderColor: colors.destructive,
                        backgroundColor: colors.surfaceSubtle,
                        paddingHorizontal: 12,
                        paddingVertical: 8,
                      }}
                    >
                      <Text style={{ flex: 1, fontSize: 12, color: colors.foreground }}>
                        {chapterSyncError.message}
                      </Text>
                      {chapterSyncError.recoverable ? (
                        <Button
                          label="Tentar"
                          variant="secondary"
                          icon="refresh-outline"
                          onPress={() => void retryChapterSync()}
                        />
                      ) : null}
                      <Button label="Fechar" variant="ghost" onPress={dismissChapterSyncError} />
                    </View>
                  ) : null}

                  {undoBar && undoBar.kind === 'batch' && undoBar.planId === viewingPlan.id ? (
                    <View
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 10,
                        borderRadius: DESIGN_TOKENS.radius.md,
                        borderWidth: 1,
                        borderColor: colors.border,
                        backgroundColor: colors.surfaceSubtle,
                        paddingHorizontal: 12,
                        paddingVertical: 8,
                      }}
                    >
                      <Text style={{ flex: 1, fontSize: 12, color: colors.foreground }}>
                        {undoBar.message}
                      </Text>
                      <Button
                        label="Desfazer"
                        variant="secondary"
                        icon="arrow-undo-outline"
                        disabled={batchBusy}
                        onPress={() => void handleUndoBatch()}
                      />
                      <Button
                        size="icon"
                        variant="ghost"
                        icon="close"
                        accessibilityLabel="Fechar aviso de desfazer"
                        onPress={() => setUndoBar(null)}
                      />
                    </View>
                  ) : null}
                </Card>

                {guidance && showCalendarPanel && activeScheduleDraft ? (
                  <Card style={{ gap: 10 }}>
                    {guidance.upcomingDays.length > 0 ? (
                      <View style={{ gap: 6 }}>
                        <Text style={{ fontSize: 12, fontWeight: '700', color: colors.foreground }}>
                          Próximos dias
                        </Text>
                        <FilterList>
                          {guidance.upcomingDays.map((day) => {
                            const firstGroup = day.groups[0];
                            const firstChapter = firstGroup?.chapters[0];
                            return (
                              <Button
                                variant="outline"
                                size="bare"
                                key={day.date}
                                accessibilityRole="button"
                                accessibilityLabel={`Leitura de ${formatShortCivilDatePt(day.date)}: ${day.summaryLabel}`}
                                onPress={() => {
                                  if (firstGroup && firstChapter) {
                                    setTestamentTab(firstGroup.book.testament);
                                    setInlineBookCode(firstGroup.bookCode);
                                    setHighlightedChapter(firstChapter);
                                    setSelectedBook(firstGroup.book);
                                  }
                                }}
                                style={{
                                  borderRadius: 10,
                                  borderWidth: 1,
                                  borderColor: colors.border,
                                  backgroundColor: colors.surfaceSubtle,
                                  paddingHorizontal: 10,
                                  paddingVertical: 8,
                                  minWidth: 130,
                                  flexDirection: 'column',
                                  alignItems: 'flex-start',
                                  flexShrink: 0,
                                  gap: 2,
                                }}
                              >
                                <Text
                                  style={{
                                    fontSize: 11,
                                    fontWeight: '700',
                                    color: colors.mutedForeground,
                                  }}
                                >
                                  {day.date === todayIso
                                    ? `Hoje (${formatShortCivilDatePt(day.date)})`
                                    : formatShortCivilDatePt(day.date)}
                                </Text>
                                <Text
                                  numberOfLines={1}
                                  style={{
                                    fontSize: 12,
                                    fontWeight: '600',
                                    color: colors.foreground,
                                  }}
                                >
                                  {day.summaryLabel}
                                </Text>
                              </Button>
                            );
                          })}
                        </FilterList>
                      </View>
                    ) : null}

                    <InputField
                      label="Data de início (AAAA-MM-DD)"
                      value={activeScheduleDraft.startDate}
                      onChangeText={(text) =>
                        setScheduleDraft({
                          planId: viewingPlan.id,
                          schedule: { ...activeScheduleDraft, startDate: text },
                        })
                      }
                    />
                    <InputField
                      label="Capítulos por dia (1–30)"
                      keyboardType="number-pad"
                      value={String(activeScheduleDraft.chaptersPerDay)}
                      onChangeText={(text) => {
                        const parsed = Math.max(1, Math.min(30, Number(text) || 1));
                        setScheduleDraft({
                          planId: viewingPlan.id,
                          schedule: { ...activeScheduleDraft, chaptersPerDay: parsed },
                        });
                      }}
                    />

                    <View style={{ gap: 6 }}>
                      <Text style={{ fontSize: 12, fontWeight: '600', color: colors.foreground }}>
                        Frequência
                      </Text>
                      <FilterList>
                        {(
                          Object.entries(BIBLE_FREQUENCY_LABELS) as Array<
                            [BibleReadingFrequency, string]
                          >
                        ).map(([key, label]) => (
                          <FilterChip
                            key={key}
                            label={label}
                            active={activeScheduleDraft.frequency === key}
                            onPress={() =>
                              setScheduleDraft({
                                planId: viewingPlan.id,
                                schedule: {
                                  ...activeScheduleDraft,
                                  frequency: key,
                                  ...(key === 'custom'
                                    ? {
                                        daysOfWeek: activeScheduleDraft.daysOfWeek?.length
                                          ? activeScheduleDraft.daysOfWeek
                                          : [1, 2, 3, 4, 5],
                                      }
                                    : {}),
                                },
                              })
                            }
                          />
                        ))}
                      </FilterList>
                    </View>

                    {activeScheduleDraft.frequency === 'custom' ? (
                      <View style={{ gap: 6 }}>
                        <Text style={{ fontSize: 12, fontWeight: '600', color: colors.foreground }}>
                          Dias da semana
                        </Text>
                        <FilterList>
                          {BIBLE_WEEKDAY_OPTIONS.map((option) => {
                            const days = activeScheduleDraft.daysOfWeek ?? [1, 2, 3, 4, 5];
                            const active = days.includes(option.day);
                            return (
                              <FilterChip
                                key={option.day}
                                label={option.short}
                                active={active}
                                onPress={() => {
                                  const nextDays = active
                                    ? days.filter((d) => d !== option.day)
                                    : [...days, option.day].sort((a, b) => a - b);
                                  if (nextDays.length === 0) return;
                                  setScheduleDraft({
                                    planId: viewingPlan.id,
                                    schedule: { ...activeScheduleDraft, daysOfWeek: nextDays },
                                  });
                                }}
                              />
                            );
                          })}
                        </FilterList>
                      </View>
                    ) : null}

                    <View style={{ gap: 6 }}>
                      <Text style={{ fontSize: 12, fontWeight: '600', color: colors.foreground }}>
                        Em caso de atraso
                      </Text>
                      <FilterList>
                        {(
                          Object.entries(BIBLE_CATCH_UP_LABELS) as Array<
                            [BibleCatchUpPolicy, string]
                          >
                        ).map(([key, label]) => (
                          <FilterChip
                            key={key}
                            label={label}
                            active={activeScheduleDraft.catchUpPolicy === key}
                            onPress={() =>
                              setScheduleDraft({
                                planId: viewingPlan.id,
                                schedule: { ...activeScheduleDraft, catchUpPolicy: key },
                              })
                            }
                          />
                        ))}
                      </FilterList>
                    </View>

                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                      <Button
                        label={planBusy ? 'Salvando...' : 'Salvar ritmo'}
                        disabled={planBusy}
                        onPress={() => void handleSaveSchedule(activeScheduleDraft)}
                      />
                      {activeScheduleDraft.pausedAt ? (
                        <Button
                          label="Retomar"
                          variant="outline"
                          disabled={planBusy}
                          onPress={() =>
                            void handleSaveSchedule(
                              shiftScheduleForResume(activeScheduleDraft, todayIso),
                            )
                          }
                        />
                      ) : (
                        <Button
                          label="Pausar"
                          variant="outline"
                          disabled={planBusy}
                          onPress={() =>
                            void handleSaveSchedule({
                              ...activeScheduleDraft,
                              pausedAt: todayIso,
                            })
                          }
                        />
                      )}
                      {guidance.behindChapters > 0 ? (
                        <Button
                          label="Zerar atraso"
                          variant="outline"
                          disabled={planBusy}
                          onPress={() =>
                            void handleSaveSchedule(
                              realignScheduleToToday(
                                activeScheduleDraft,
                                viewingPlan.completedCount,
                                todayIso,
                              ),
                            )
                          }
                        />
                      ) : null}
                    </View>
                  </Card>
                ) : null}

                {/* Testament Toggle + Search Toggle */}
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <View style={{ flex: 1 }}>
                    <SegmentedControl
                      label="Selecionar testamento"
                      role="tab"
                      value={testamentTab}
                      onValueChange={(next) => {
                        setTestamentTab(next);
                        setInlineBookCode(null);
                      }}
                      options={[
                        { value: 'OT', label: 'AT (39)' },
                        { value: 'NT', label: 'NT (27)' },
                      ]}
                    />
                  </View>
                  <Button
                    size="icon"
                    variant={showFullSearch ? 'secondary' : 'outline'}
                    icon={showFullSearch ? 'close' : 'search-outline'}
                    accessibilityLabel={
                      showFullSearch ? 'Fechar busca de livros' : 'Buscar entre os 66 livros'
                    }
                    onPress={() => {
                      setShowFullSearch((prev) => {
                        if (prev) setSearch('');
                        return !prev;
                      });
                    }}
                    style={{ minWidth: MIN_TOUCH_TARGET, minHeight: MIN_TOUCH_TARGET }}
                  />
                </View>

                {showFullSearch ? (
                  <InputField
                    icon="search-outline"
                    placeholder="Buscar entre os 66 livros (ex: Salmos, Jonas)..."
                    value={search}
                    onChangeText={setSearch}
                  />
                ) : null}

                <Text
                  style={{
                    fontSize: 13,
                    fontWeight: '600',
                    color: colors.mutedForeground,
                    paddingTop: 2,
                  }}
                >
                  {books.length} {books.length === 1 ? 'livro' : 'livros'}
                </Text>
              </>
            ) : null}
          </View>
        }
        ListEmptyComponent={
          viewingPlan === null ? (
            queries.plans.status === 'loading' ? (
              <View style={{ gap: 12 }}>
                <SkeletonBox height={130} borderRadius={16} />
                <SkeletonBox height={90} borderRadius={16} />
              </View>
            ) : queries.plans.status === 'error' ? (
              <EmptyState
                icon="book-outline"
                title="Não foi possível carregar os planos"
                description={queries.plans.error ?? 'Tente novamente para sincronizar os planos.'}
                actionLabel="Tentar novamente"
                onAction={() => void retryPlans()}
              />
            ) : (
              <EmptyState
                icon="book-outline"
                title="Nenhum plano de leitura"
                description={`Crie um plano para acompanhar seus capítulos lidos na Bíblia ${translationCode}.`}
                actionLabel="Criar primeiro plano"
                onAction={() => setShowPlanForm(true)}
              />
            )
          ) : (
            <EmptyState
              icon="book-outline"
              title="Nenhum livro encontrado"
              description="Ajuste sua busca ou o filtro de testamento."
              actionLabel="Limpar filtros"
              onAction={() => {
                setSearch('');
                setTestamentTab('OT');
              }}
            />
          )
        }
        ListFooterComponent={
          viewingPlan && showMonthlyHistory ? (
            <Card style={{ marginTop: 12, gap: 10 }}>
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                }}
              >
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 14, fontWeight: '600', color: colors.foreground }}>
                    Histórico mensal
                  </Text>
                  <Text style={{ fontSize: 12, color: colors.mutedForeground }}>
                    Consultado sob demanda.
                  </Text>
                </View>
                <Button
                  label="Ocultar"
                  variant="ghost"
                  onPress={() => setShowMonthlyHistory(false)}
                />
              </View>
              {queries.activity.status === 'loading' ? (
                <SkeletonBox height={44} borderRadius={10} />
              ) : queries.activity.status === 'error' ? (
                <View style={{ gap: 8 }}>
                  <Text style={{ fontSize: 12, color: colors.destructive }}>
                    {queries.activity.error ?? 'Não foi possível carregar o histórico mensal.'}
                  </Text>
                  <Button
                    label="Tentar novamente"
                    variant="outline"
                    onPress={() => void ensureActivityLoaded(viewingPlan.id)}
                  />
                </View>
              ) : activity && Object.keys(activity.days).length > 0 ? (
                <View style={{ gap: 12 }}>
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <View
                      style={{
                        flex: 1,
                        borderRadius: DESIGN_TOKENS.radius.md,
                        borderWidth: 1,
                        borderColor: colors.border,
                        backgroundColor: colors.surfaceSubtle,
                        padding: 10,
                        gap: 2,
                      }}
                    >
                      <Text style={{ fontSize: 11, color: colors.mutedForeground }}>No mês</Text>
                      <Text
                        style={{
                          fontSize: 18,
                          fontWeight: '600',
                          color: colors.foreground,
                          fontVariant: ['tabular-nums'],
                        }}
                      >
                        {activity.totalChaptersInMonth}
                      </Text>
                    </View>
                    <View
                      style={{
                        flex: 1,
                        borderRadius: DESIGN_TOKENS.radius.md,
                        borderWidth: 1,
                        borderColor: colors.border,
                        backgroundColor: colors.surfaceSubtle,
                        padding: 10,
                        gap: 2,
                      }}
                    >
                      <Text style={{ fontSize: 11, color: colors.mutedForeground }}>Sequência</Text>
                      <Text
                        style={{
                          fontSize: 18,
                          fontWeight: '600',
                          color:
                            activity.currentStreakDays > 0 ? colors.success : colors.foreground,
                          fontVariant: ['tabular-nums'],
                        }}
                      >
                        {activity.currentStreakDays}d
                      </Text>
                    </View>
                    <View
                      style={{
                        flex: 1,
                        borderRadius: DESIGN_TOKENS.radius.md,
                        borderWidth: 1,
                        borderColor: colors.border,
                        backgroundColor: colors.surfaceSubtle,
                        padding: 10,
                        gap: 2,
                      }}
                    >
                      <Text style={{ fontSize: 11, color: colors.mutedForeground }}>Recorde</Text>
                      <Text
                        style={{
                          fontSize: 18,
                          fontWeight: '600',
                          color: colors.foreground,
                          fontVariant: ['tabular-nums'],
                        }}
                      >
                        {activity.longestStreakDays}d
                      </Text>
                    </View>
                  </View>

                  <View style={{ gap: 6 }}>
                    {(() => {
                      const entries = Object.entries(activity.days)
                        .filter(([, count]) => count > 0)
                        .sort(([a], [b]) => b.localeCompare(a))
                        .slice(0, 10);
                      const maxCount = Math.max(...entries.map(([, count]) => count), 1);
                      return entries.map(([dateIso, count]) => (
                        <View
                          key={dateIso}
                          style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}
                        >
                          <Text
                            style={{
                              width: 50,
                              fontSize: 11,
                              color: colors.mutedForeground,
                              fontVariant: ['tabular-nums'],
                            }}
                          >
                            {formatShortCivilDatePt(dateIso)}
                          </Text>
                          <View style={{ flex: 1 }}>
                            <ProgressBar
                              value={Math.round((count / maxCount) * 100)}
                              label={`${formatShortCivilDatePt(dateIso)}: ${count} capítulos`}
                              valueText={`${count}`}
                              tone="success"
                              height={6}
                            />
                          </View>
                          <Text
                            style={{
                              width: 34,
                              textAlign: 'right',
                              fontSize: 11,
                              fontWeight: '600',
                              color: colors.foreground,
                              fontVariant: ['tabular-nums'],
                            }}
                          >
                            {count} cap.
                          </Text>
                        </View>
                      ));
                    })()}
                  </View>
                </View>
              ) : (
                <Text style={{ fontSize: 12, color: colors.mutedForeground }}>
                  Nenhuma leitura registrada neste mês para o plano selecionado.
                </Text>
              )}
            </Card>
          ) : undefined
        }
      />

      <Sheet open={selectedBook !== null} onClose={() => setSelectedBook(null)}>
        {selectedBook ? (
          <ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{ paddingTop: 4, paddingBottom: 8 }}
          >
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'flex-start',
                justifyContent: 'space-between',
                gap: 12,
                marginBottom: 12,
              }}
            >
              <View style={{ flex: 1, gap: 4 }}>
                <View
                  style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}
                >
                  <Text
                    accessibilityRole="header"
                    style={{
                      fontSize: 20,
                      fontWeight: '600',
                      color: colors.foreground,
                    }}
                  >
                    {selectedBook.namePt}
                  </Text>
                  <Badge label={selectedBook.abbrPt} tone="muted" />
                  <Badge
                    label={selectedBook.testament === 'OT' ? 'AT' : 'NT'}
                    tone={selectedBook.testament === 'OT' ? 'secondary' : 'info'}
                  />
                </View>
                <Text
                  style={{
                    fontSize: 12,
                    color: colors.mutedForeground,
                    fontVariant: ['tabular-nums'],
                  }}
                >
                  {selectedBook.division} — {selectedReadCount} de {selectedBook.chapters} capítulos
                  ({selectedPct}%)
                </Text>
              </View>

              <Button
                testID="bible-close-chapters"
                onPress={() => setSelectedBook(null)}
                accessibilityLabel="Fechar capítulos"
                variant="outline"
                size="icon"
                icon="close"
                style={{ minWidth: MIN_TOUCH_TARGET, minHeight: MIN_TOUCH_TARGET }}
              />
            </View>

            <ProgressBar
              value={selectedPct}
              label={`Progresso em ${selectedBook.namePt}`}
              valueText={`${selectedReadCount} de ${selectedBook.chapters} capítulos (${selectedPct}%)`}
              tone="success"
              height={6}
            />

            <View
              style={{
                flexDirection: 'row',
                flexWrap: 'wrap',
                gap: 8,
                marginTop: 14,
                marginBottom: 16,
              }}
            >
              <Button
                label="+3 cap."
                icon="add-circle-outline"
                variant="secondary"
                disabled={batchBusy || selectedReadCount >= selectedBook.chapters}
                onPress={() => {
                  const readSet = new Set(completedMap[selectedBook.code] ?? []);
                  const nextThree: number[] = [];
                  for (let ch = 1; ch <= selectedBook.chapters && nextThree.length < 3; ch += 1) {
                    if (!readSet.has(ch)) nextThree.push(ch);
                  }
                  if (nextThree.length > 0 && viewingPlan) {
                    void toggleChaptersBatch(
                      [{ bookCode: selectedBook.code, chapters: nextThree }],
                      true,
                      viewingPlan.id,
                    );
                  }
                }}
              />
              <Button
                label="Marcar livro inteiro"
                icon="checkmark-done-outline"
                disabled={batchBusy || selectedReadCount === selectedBook.chapters}
                onPress={() => void runMarkWholeBook(selectedBook)}
              />
              <Button
                label="Limpar"
                variant="outline"
                icon="refresh-outline"
                disabled={batchBusy || selectedReadCount === 0}
                onPress={() => handleClearBook(selectedBook)}
              />
            </View>

            <View
              style={{
                flexDirection: 'row',
                flexWrap: 'wrap',
                alignItems: 'center',
                gap: 12,
                marginBottom: 12,
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <View
                  style={{
                    width: 12,
                    height: 12,
                    borderRadius: 4,
                    backgroundColor: colors.successSubtle,
                    borderWidth: 1,
                    borderColor: colors.success,
                  }}
                />
                <Text style={{ fontSize: 11, color: colors.mutedForeground }}>Lido</Text>
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <View
                  style={{
                    width: 12,
                    height: 12,
                    borderRadius: 4,
                    backgroundColor: colors.card,
                    borderWidth: 2,
                    borderColor: colors.foreground,
                  }}
                />
                <Text style={{ fontSize: 11, color: colors.mutedForeground }}>Hoje</Text>
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <View
                  style={{
                    width: 12,
                    height: 12,
                    borderRadius: 4,
                    backgroundColor: colors.card,
                    borderWidth: 1,
                    borderColor: colors.border,
                  }}
                />
                <Text style={{ fontSize: 11, color: colors.mutedForeground }}>Pendente</Text>
              </View>
            </View>

            {chapterSyncError && viewingPlan && chapterSyncError.planId === viewingPlan.id ? (
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                  marginBottom: 12,
                  borderRadius: 12,
                  borderWidth: 1,
                  borderColor: colors.destructive,
                  backgroundColor: colors.surfaceSubtle,
                  paddingHorizontal: 12,
                  paddingVertical: 8,
                }}
              >
                <Text style={{ flex: 1, fontSize: 12, color: colors.foreground }}>
                  {chapterSyncError.message}
                </Text>
                {chapterSyncError.recoverable ? (
                  <Button
                    label="Tentar"
                    variant="secondary"
                    icon="refresh-outline"
                    onPress={() => void retryChapterSync()}
                  />
                ) : null}
                <Button label="Fechar" variant="ghost" onPress={dismissChapterSyncError} />
              </View>
            ) : null}

            {undoBar &&
            undoBar.kind === 'single' &&
            viewingPlan &&
            undoBar.planId === viewingPlan.id &&
            undoBar.bookCode === selectedBook.code ? (
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                  marginBottom: 12,
                  borderRadius: 12,
                  borderWidth: 1,
                  borderColor: colors.border,
                  backgroundColor: colors.surfaceSubtle,
                  paddingHorizontal: 12,
                  paddingVertical: 8,
                }}
              >
                <Text style={{ flex: 1, fontSize: 12, color: colors.foreground }}>
                  {undoBar.message}
                </Text>
                <Button
                  label="Desfazer"
                  variant="secondary"
                  icon="arrow-undo-outline"
                  disabled={batchBusy}
                  onPress={() => void handleUndoBatch()}
                />
              </View>
            ) : null}

            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingBottom: 12 }}>
              {Array.from({ length: selectedBook.chapters }, (_, idx) => idx + 1).map((chapter) => {
                const isRead = (completedMap[selectedBook.code] ?? []).includes(chapter);
                const isToday = selectedSheetTodaySet?.has(chapter) ?? false;
                const isHighlighted = highlightedChapter === chapter;
                return (
                  <Checkbox
                    key={chapter}
                    testID={'bible-chapter-' + chapter}
                    label={String(chapter)}
                    disabled={batchBusy}
                    checked={isRead}
                    highlighted={isHighlighted || (!isRead && isToday)}
                    accessibilityLabel={`${getChapterButtonLabel(selectedBook.namePt, chapter)}, ${isRead ? 'lido' : isToday ? 'sugerido para hoje' : 'pendente'}`}
                    onCheckedChange={(checked) =>
                      void handleSingleChapterToggle(selectedBook.code, chapter, checked)
                    }
                    style={[
                      {
                        width: '18%',
                        minWidth: MIN_TOUCH_TARGET,
                        minHeight: MIN_TOUCH_TARGET,
                      },
                      !isRead && isToday
                        ? {
                            backgroundColor: colors.card,
                            borderWidth: 2,
                            borderColor: colors.foreground,
                          }
                        : isRead
                          ? {
                              backgroundColor: colors.successSubtle,
                              borderColor: colors.success,
                            }
                          : undefined,
                    ]}
                  />
                );
              })}
            </View>

            <View
              style={{
                borderTopWidth: 1,
                borderColor: colors.border,
                paddingTop: 14,
                gap: 12,
                paddingBottom: 12,
              }}
            >
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                }}
              >
                <Text style={{ fontSize: 14, fontWeight: '600', color: colors.foreground }}>
                  Anotações ({notes.length})
                </Text>
                <Button
                  label={showNotesSection ? 'Ocultar' : 'Ver anotações'}
                  variant="ghost"
                  onPress={() => setShowNotesSection((prev) => !prev)}
                />
              </View>

              {showNotesSection ? (
                <View style={{ gap: 10 }}>
                  <Button
                    label={showNoteForm ? 'Fechar formulário' : 'Nova anotação'}
                    icon={showNoteForm ? 'close' : 'add'}
                    variant={showNoteForm ? 'outline' : 'secondary'}
                    onPress={() => {
                      setNoteFormError(null);
                      setShowNoteForm((prev) => !prev);
                    }}
                  />

                  {showNoteForm ? (
                    <View
                      style={{
                        gap: 10,
                        borderRadius: DESIGN_TOKENS.radius.md,
                        borderWidth: 1,
                        borderColor: colors.border,
                        backgroundColor: colors.surfaceSubtle,
                        padding: 12,
                      }}
                    >
                      <View style={{ flexDirection: 'row', gap: 10 }}>
                        <View style={{ flex: 1 }}>
                          <InputField
                            label={`Capítulo (1–${selectedBook.chapters})`}
                            keyboardType="number-pad"
                            value={noteChapterInput}
                            onChangeText={setNoteChapterInput}
                          />
                        </View>
                        <View style={{ flex: 1 }}>
                          <InputField
                            label="Versículo (opcional)"
                            placeholder="Ex: 1 ou 1-3"
                            value={noteVerseInput}
                            onChangeText={setNoteVerseInput}
                          />
                        </View>
                      </View>
                      <InputField
                        label="Versículo em destaque (opcional)"
                        placeholder="Trecho bíblico para destacar..."
                        multiline
                        value={noteVerseTextInput}
                        onChangeText={setNoteVerseTextInput}
                      />
                      <InputField
                        label="Anotação"
                        placeholder="Escreva sua reflexão ou estudo..."
                        multiline
                        value={noteTextInput}
                        onChangeText={setNoteTextInput}
                      />
                      {noteFormError ? (
                        <Text
                          style={{ fontSize: 12, fontWeight: '600', color: colors.destructive }}
                        >
                          {noteFormError}
                        </Text>
                      ) : null}
                      <Button
                        label={noteSaving ? 'Salvando...' : 'Salvar anotação'}
                        icon="bookmark-outline"
                        disabled={noteSaving}
                        onPress={() => void handleCreateNote()}
                      />
                    </View>
                  ) : null}

                  {notesLoading ? (
                    <SkeletonBox height={68} borderRadius={10} />
                  ) : notesError ? (
                    <View style={{ gap: 8 }}>
                      <Text style={{ fontSize: 12, color: colors.destructive }}>{notesError}</Text>
                      <Button
                        label="Tentar novamente"
                        variant="outline"
                        onPress={() => void loadNotesForBook(selectedBook.code)}
                      />
                    </View>
                  ) : notes.length === 0 ? (
                    <Text style={{ fontSize: 12, color: colors.mutedForeground }}>
                      Nenhuma anotação salva em {selectedBook.namePt}.
                    </Text>
                  ) : (
                    <View style={{ gap: 10 }}>
                      {notes.map((item) => {
                        const refLabel = formatNoteReference(
                          selectedBook.namePt,
                          item.chapter,
                          item.verse ?? null,
                        );
                        return (
                          <View
                            key={item.id}
                            style={{
                              borderRadius: DESIGN_TOKENS.radius.md,
                              borderWidth: 1,
                              borderColor: colors.border,
                              backgroundColor: colors.surfaceSubtle,
                              padding: 12,
                              gap: 8,
                            }}
                          >
                            <View
                              style={{
                                flexDirection: 'row',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                gap: 8,
                              }}
                            >
                              <Text
                                style={{
                                  fontSize: 12,
                                  fontWeight: '600',
                                  color: colors.foreground,
                                  fontVariant: ['tabular-nums'],
                                }}
                              >
                                {refLabel} · {formatMobileNoteDate(item.createdAt)}
                              </Text>
                              <Button
                                size="icon"
                                variant="ghost"
                                icon="trash-outline"
                                accessibilityLabel={`Excluir anotação de ${refLabel}`}
                                onPress={() => handleDeleteNote(item)}
                                style={{ minWidth: MIN_TOUCH_TARGET, minHeight: MIN_TOUCH_TARGET }}
                              />
                            </View>
                            {item.verseText ? (
                              <View
                                style={{
                                  borderLeftWidth: 2,
                                  borderLeftColor: colors.border,
                                  paddingLeft: 10,
                                }}
                              >
                                <Text
                                  style={{
                                    fontSize: 13,
                                    fontStyle: 'italic',
                                    color: colors.foreground,
                                  }}
                                >
                                  “{item.verseText}”
                                </Text>
                              </View>
                            ) : null}
                            <Text
                              style={{ fontSize: 13, lineHeight: 20, color: colors.foreground }}
                            >
                              {item.note}
                            </Text>
                          </View>
                        );
                      })}

                      {notesNextCursor ? (
                        <Button
                          label={notesLoadingMore ? 'Carregando...' : 'Carregar mais anotações'}
                          variant="outline"
                          disabled={notesLoadingMore}
                          onPress={() => void handleLoadMoreNotes()}
                        />
                      ) : null}
                    </View>
                  )}
                </View>
              ) : null}
            </View>
          </ScrollView>
        ) : null}
      </Sheet>
    </Screen>
  );
}
