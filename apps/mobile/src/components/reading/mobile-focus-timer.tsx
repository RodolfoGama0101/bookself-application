import {
  buildBibleReadingGuidance,
  type CreateReadingSessionInput,
  DESIGN_TOKENS,
  elapsedSecondsToDurationMinutes,
  extractApiErrorMessage,
  formatFocusTimerClock,
  type MutationOutcome,
} from '@bookself/shared';
import { Ionicons } from '@expo/vector-icons';
import { useEffect, useMemo, useState } from 'react';
import { Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import type { BiblePlan, BookItem, CreateReadingSessionResult } from '../../lib/bookself-context';
import { useMobileTheme } from '../../lib/theme-provider';

type TimerMode = 'pomodoro' | 'livre';
type TimerStatus = 'idle' | 'running' | 'paused';

const POMODORO_SECONDS = 25 * 60;

export interface MobileFocusTimerProps {
  books: readonly BookItem[];
  activePlan: BiblePlan | null;
  todayStr: string;
  todayBibleReadCount: number;
  initialBookId?: string;
  initialMode?: TimerMode;
  autoStart?: boolean;
  onLogSession: (
    input: CreateReadingSessionInput,
  ) => Promise<MutationOutcome<CreateReadingSessionResult>>;
  onToggleBibleBatch: (
    items: Array<{ bookCode: string; chapters: number[] }>,
    completed: boolean,
    planId?: string,
  ) => Promise<MutationOutcome>;
  onFeedback: (banner: { tone: 'success' | 'warning' | 'destructive'; message: string }) => void;
}

function resolveDefaultTargetKey(
  books: readonly BookItem[],
  activePlan: BiblePlan | null,
  initialBookId?: string,
): string {
  if (initialBookId && books.some((b) => b.id === initialBookId)) {
    return `book:${initialBookId}`;
  }
  const reading = books.find((b) => b.status === 'in_progress');
  if (reading) return `book:${reading.id}`;
  if (books[0]) return `book:${books[0].id}`;
  if (activePlan) return 'bible';
  return '';
}

export function MobileFocusTimer({
  books,
  activePlan,
  todayStr,
  todayBibleReadCount,
  initialBookId,
  initialMode,
  autoStart = false,
  onLogSession,
  onToggleBibleBatch,
  onFeedback,
}: MobileFocusTimerProps) {
  const { colors } = useMobileTheme();

  const defaultTarget = useMemo(
    () => resolveDefaultTargetKey(books, activePlan, initialBookId),
    [activePlan, books, initialBookId],
  );

  const [targetKey, setTargetKey] = useState(defaultTarget);
  const [mode, setMode] = useState<TimerMode>(initialMode ?? 'pomodoro');
  const [status, setStatus] = useState<TimerStatus>(autoStart ? 'running' : 'idle');
  const [accumulatedMs, setAccumulatedMs] = useState(0);
  const [startedAtMs, setStartedAtMs] = useState<number | null>(() =>
    autoStart ? Date.now() : null,
  );
  const [nowMs, setNowMs] = useState(() => Date.now());

  const [showFinishForm, setShowFinishForm] = useState(false);
  const [pagesDeltaInput, setPagesDeltaInput] = useState('15');
  const [noteInput, setNoteInput] = useState('');
  const [finishError, setFinishError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!targetKey && defaultTarget) {
      setTargetKey(defaultTarget);
    }
  }, [defaultTarget, targetKey]);

  useEffect(() => {
    if (status !== 'running') return;
    setNowMs(Date.now());
    const id = setInterval(() => {
      setNowMs(Date.now());
    }, 250);
    return () => clearInterval(id);
  }, [status]);

  const elapsedMs =
    status === 'running' && startedAtMs !== null
      ? accumulatedMs + Math.max(0, nowMs - startedAtMs)
      : accumulatedMs;
  const elapsedSeconds = Math.floor(elapsedMs / 1000);
  const pomodoroCompleted = mode === 'pomodoro' && elapsedSeconds >= POMODORO_SECONDS;
  const durationMinutes = elapsedSecondsToDurationMinutes(elapsedSeconds);

  const selectedBook = useMemo(() => {
    if (!targetKey.startsWith('book:')) return null;
    const bookId = targetKey.slice(5);
    return books.find((b) => b.id === bookId) ?? null;
  }, [books, targetKey]);

  const bibleGuidance = useMemo(() => {
    if (!activePlan) return null;
    return buildBibleReadingGuidance(activePlan, todayStr, {
      todayReadCount: todayBibleReadCount,
    });
  }, [activePlan, todayBibleReadCount, todayStr]);

  const clockText = useMemo(() => {
    if (mode === 'livre') {
      return formatFocusTimerClock(elapsedSeconds);
    }
    if (elapsedSeconds <= POMODORO_SECONDS) {
      return formatFocusTimerClock(POMODORO_SECONDS - elapsedSeconds);
    }
    return `+${formatFocusTimerClock(elapsedSeconds - POMODORO_SECONDS)}`;
  }, [elapsedSeconds, mode]);

  const hasTargets = books.length > 0 || activePlan !== null;

  function handleStartOrPause() {
    const now = Date.now();
    if (status === 'running') {
      const nextAcc =
        startedAtMs !== null ? accumulatedMs + Math.max(0, now - startedAtMs) : accumulatedMs;
      setAccumulatedMs(nextAcc);
      setStartedAtMs(null);
      setStatus('paused');
      return;
    }

    setNowMs(now);
    setShowFinishForm(false);
    setFinishError(null);
    setStartedAtMs(now);
    setStatus('running');
  }

  function handleReset() {
    setStatus('idle');
    setAccumulatedMs(0);
    setStartedAtMs(null);
    setShowFinishForm(false);
    setFinishError(null);
  }

  function handleOpenFinish() {
    const now = Date.now();
    if (status === 'running') {
      const nextAcc =
        startedAtMs !== null ? accumulatedMs + Math.max(0, now - startedAtMs) : accumulatedMs;
      setAccumulatedMs(nextAcc);
      setStartedAtMs(null);
      setStatus('paused');
    }
    setFinishError(null);
    setShowFinishForm((prev) => !prev);
  }

  async function handleConfirmBookSession() {
    if (!selectedBook) {
      setFinishError('Selecione um livro para registrar a sessão.');
      return;
    }
    const delta = Number(pagesDeltaInput);
    if (!Number.isInteger(delta) || delta < 1 || delta > 50000) {
      setFinishError('Informe um número inteiro válido de páginas lidas.');
      return;
    }

    setFinishError(null);
    setSaving(true);
    try {
      const outcome = await onLogSession({
        bookId: selectedBook.id,
        kind: 'reading',
        source: 'timer',
        pagesDelta: delta,
        durationMinutes,
        loggedDate: todayStr,
        note: noteInput.trim(),
        syncBookProgress: true,
      });
      setNoteInput('');
      setShowFinishForm(false);
      setStatus('idle');
      setAccumulatedMs(0);
      setStartedAtMs(null);
      onFeedback({
        tone: outcome.status === 'queued' ? 'warning' : 'success',
        message:
          outcome.status === 'queued'
            ? `Sessão de ${durationMinutes} min salva na fila offline.`
            : `Sessão de foco (${durationMinutes} min) salva em ${selectedBook.title}.`,
      });
    } catch (err) {
      setFinishError(extractApiErrorMessage(err, 'Não foi possível registrar a sessão.'));
    } finally {
      setSaving(false);
    }
  }

  async function handleConfirmBibleReading() {
    if (!activePlan || !bibleGuidance) return;
    const batchItems =
      bibleGuidance.todayGroups.length > 0
        ? bibleGuidance.todayGroups.map((g) => ({
            bookCode: g.bookCode,
            chapters: [...g.chapters],
          }))
        : bibleGuidance.nextChapter
          ? [
              {
                bookCode: bibleGuidance.nextChapter.bookCode,
                chapters: [bibleGuidance.nextChapter.chapter],
              },
            ]
          : [];
    if (batchItems.length === 0) return;

    setFinishError(null);
    setSaving(true);
    try {
      const outcome = await onToggleBibleBatch(batchItems, true, activePlan.id);
      setShowFinishForm(false);
      setStatus('idle');
      setAccumulatedMs(0);
      setStartedAtMs(null);
      onFeedback({
        tone: outcome.status === 'queued' ? 'warning' : 'success',
        message:
          outcome.status === 'queued'
            ? 'Leitura bíblica salva na fila offline.'
            : `Leitura bíblica concluída após ${durationMinutes} min de foco.`,
      });
    } catch (err) {
      setFinishError(extractApiErrorMessage(err, 'Não foi possível marcar a leitura bíblica.'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <View
      style={{
        backgroundColor: colors.feature,
        borderRadius: DESIGN_TOKENS.radius.xl,
        padding: 18,
        gap: 14,
      }}
    >
      {/* Header */}
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
        }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <View
            style={{
              width: 8,
              height: 8,
              borderRadius: 9999,
              backgroundColor: status === 'running' ? colors.featureAccent : colors.featureMuted,
            }}
          />
          <Text
            style={{
              fontFamily: Platform.select({ ios: 'Georgia', android: 'serif', default: 'Georgia' }),
              fontSize: 19,
              fontWeight: '600',
              color: colors.featureForeground,
            }}
          >
            Sessão de Foco ao Vivo
          </Text>
        </View>
        <Text
          style={{
            fontSize: 11,
            fontWeight: '600',
            color: colors.featureAccent,
            fontVariant: ['tabular-nums'],
          }}
        >
          {durationMinutes} min
        </Text>
      </View>

      {/* Target picker chips */}
      {hasTargets ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ gap: 8 }}
        >
          {books.map((book) => {
            const key = `book:${book.id}`;
            const active = targetKey === key;
            return (
              <Pressable
                key={book.id}
                accessibilityRole="button"
                accessibilityLabel={`Selecionar livro ${book.title}`}
                accessibilityState={{ selected: active }}
                onPress={() => setTargetKey(key)}
                style={{
                  minHeight: DESIGN_TOKENS.layout.minTouchTarget,
                  paddingHorizontal: 14,
                  borderRadius: 9999,
                  justifyContent: 'center',
                  backgroundColor: active ? colors.primary : 'rgba(255,255,255,0.1)',
                  borderWidth: 1,
                  borderColor: active ? colors.featureAccent : 'rgba(255,255,255,0.16)',
                }}
              >
                <Text
                  numberOfLines={1}
                  style={{
                    fontSize: 12,
                    fontWeight: '600',
                    color: colors.featureForeground,
                    maxWidth: 180,
                  }}
                >
                  {book.title}
                </Text>
              </Pressable>
            );
          })}

          {activePlan ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Selecionar plano bíblico ${activePlan.name}`}
              accessibilityState={{ selected: targetKey === 'bible' }}
              onPress={() => setTargetKey('bible')}
              style={{
                minHeight: DESIGN_TOKENS.layout.minTouchTarget,
                paddingHorizontal: 14,
                borderRadius: 9999,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 6,
                backgroundColor: targetKey === 'bible' ? colors.primary : 'rgba(255,255,255,0.1)',
                borderWidth: 1,
                borderColor:
                  targetKey === 'bible' ? colors.featureAccent : 'rgba(255,255,255,0.16)',
              }}
            >
              <Ionicons name="book-outline" size={14} color={colors.featureForeground} />
              <Text
                numberOfLines={1}
                style={{ fontSize: 12, fontWeight: '600', color: colors.featureForeground }}
              >
                Plano Bíblico
              </Text>
            </Pressable>
          ) : null}
        </ScrollView>
      ) : (
        <Text style={{ fontSize: 12, color: colors.featureMuted }}>
          Cadastre um livro ou inicie um plano bíblico para cronometrar sua leitura.
        </Text>
      )}

      {/* Mode Pills + Clock */}
      <View style={{ gap: 10 }}>
        <View
          style={{
            flexDirection: 'row',
            borderRadius: 9999,
            backgroundColor: 'rgba(0,0,0,0.22)',
            padding: 4,
            gap: 4,
          }}
        >
          {(
            [
              { key: 'livre', label: 'Livre' },
              { key: 'pomodoro', label: 'Pomodoro 25m' },
            ] as const
          ).map((opt) => {
            const active = mode === opt.key;
            return (
              <Pressable
                key={opt.key}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                onPress={() => setMode(opt.key)}
                style={{
                  flex: 1,
                  minHeight: DESIGN_TOKENS.layout.minTouchTarget,
                  borderRadius: 9999,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: active ? colors.primary : 'transparent',
                }}
              >
                <Text
                  style={{
                    fontSize: 13,
                    fontWeight: '600',
                    color: active ? colors.primaryForeground : colors.featureMuted,
                  }}
                >
                  {opt.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <View style={{ alignItems: 'center', paddingVertical: 6, gap: 4 }}>
          <Text
            style={{
              fontSize: 11,
              fontWeight: '600',
              letterSpacing: 0.6,
              textTransform: 'uppercase',
              color: colors.featureMuted,
            }}
          >
            {mode === 'pomodoro'
              ? pomodoroCompleted
                ? 'Tempo extra após 25m'
                : 'Pomodoro 25m restante'
              : 'Tempo decorrido'}
          </Text>
          <Text
            style={{
              fontFamily: Platform.select({
                ios: 'Menlo',
                android: 'monospace',
                default: 'monospace',
              }),
              fontSize: 44,
              fontWeight: '700',
              color: '#FFFFFF',
              fontVariant: ['tabular-nums'],
            }}
          >
            {clockText}
          </Text>
          {pomodoroCompleted ? (
            <Text style={{ fontSize: 12, fontWeight: '600', color: colors.featureAccent }}>
              Ciclo de 25 min concluído
            </Text>
          ) : null}
        </View>
      </View>

      {/* Action Buttons (48px+ targets) */}
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Pressable
          accessibilityRole="button"
          disabled={!hasTargets}
          onPress={handleStartOrPause}
          style={{
            flex: 1,
            minHeight: DESIGN_TOKENS.layout.minTouchTarget,
            borderRadius: DESIGN_TOKENS.radius.md,
            borderWidth: 1,
            borderColor: 'rgba(255,255,255,0.24)',
            backgroundColor: 'rgba(255,255,255,0.12)',
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 6,
            opacity: hasTargets ? 1 : 0.5,
          }}
        >
          <Ionicons
            name={status === 'running' ? 'pause' : 'play'}
            size={16}
            color={colors.featureForeground}
          />
          <Text style={{ fontSize: 13, fontWeight: '600', color: colors.featureForeground }}>
            {status === 'running' ? 'Pausar' : status === 'paused' ? 'Retomar' : 'Iniciar'}
          </Text>
        </Pressable>

        {elapsedSeconds > 0 || status !== 'idle' ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Reiniciar cronômetro"
            onPress={handleReset}
            style={{
              minWidth: DESIGN_TOKENS.layout.minTouchTarget,
              minHeight: DESIGN_TOKENS.layout.minTouchTarget,
              borderRadius: DESIGN_TOKENS.radius.md,
              backgroundColor: 'rgba(255,255,255,0.08)',
              alignItems: 'center',
              justifyContent: 'center',
              paddingHorizontal: 12,
            }}
          >
            <Ionicons name="refresh" size={18} color={colors.featureMuted} />
          </Pressable>
        ) : null}

        <Pressable
          accessibilityRole="button"
          disabled={!hasTargets}
          onPress={handleOpenFinish}
          style={{
            flex: 1.4,
            minHeight: DESIGN_TOKENS.layout.minTouchTarget,
            borderRadius: DESIGN_TOKENS.radius.md,
            backgroundColor: '#FFFFFF',
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 6,
            paddingHorizontal: 12,
            opacity: hasTargets ? 1 : 0.5,
          }}
        >
          <Ionicons name="checkmark-circle-outline" size={17} color={colors.feature} />
          <Text style={{ fontSize: 13, fontWeight: '700', color: colors.feature }}>
            Finalizar e registrar
          </Text>
        </Pressable>
      </View>

      {/* Inline Finish Form */}
      {showFinishForm ? (
        <View
          style={{
            backgroundColor: 'rgba(0,0,0,0.24)',
            borderRadius: DESIGN_TOKENS.radius.md,
            borderWidth: 1,
            borderColor: 'rgba(255,255,255,0.16)',
            padding: 14,
            gap: 10,
          }}
        >
          {targetKey === 'bible' && activePlan && bibleGuidance ? (
            <>
              <Text style={{ fontSize: 13, fontWeight: '700', color: '#FFFFFF' }}>
                Registrar leitura bíblica ({durationMinutes} min)
              </Text>
              <Text style={{ fontSize: 12, color: colors.featureMuted }}>
                {bibleGuidance.todaySummaryLabel
                  ? `Sugestão de hoje: ${bibleGuidance.todaySummaryLabel}`
                  : bibleGuidance.nextChapter
                    ? `Próximo capítulo: ${bibleGuidance.nextChapter.book.namePt} ${bibleGuidance.nextChapter.chapter}`
                    : 'Plano bíblico concluído!'}
              </Text>
              {finishError ? (
                <Text style={{ fontSize: 12, color: '#FCA5A5' }}>{finishError}</Text>
              ) : null}
              {bibleGuidance.todayGroups.length > 0 || bibleGuidance.nextChapter ? (
                <Pressable
                  accessibilityRole="button"
                  disabled={saving}
                  onPress={() => void handleConfirmBibleReading()}
                  style={{
                    minHeight: DESIGN_TOKENS.layout.minTouchTarget,
                    borderRadius: DESIGN_TOKENS.radius.md,
                    backgroundColor: '#FFFFFF',
                    alignItems: 'center',
                    justifyContent: 'center',
                    paddingHorizontal: 14,
                  }}
                >
                  <Text style={{ fontSize: 13, fontWeight: '700', color: colors.feature }}>
                    {saving ? 'Registrando...' : 'Marcar leitura concluída'}
                  </Text>
                </Pressable>
              ) : null}
            </>
          ) : selectedBook ? (
            <>
              <Text style={{ fontSize: 13, fontWeight: '700', color: '#FFFFFF' }}>
                Salvar {durationMinutes} min em {selectedBook.title}
              </Text>
              <View style={{ gap: 6 }}>
                <Text style={{ fontSize: 12, color: colors.featureMuted }}>
                  Páginas lidas (atual: {selectedBook.details.currentPage}/
                  {selectedBook.details.totalPages})
                </Text>
                <TextInput
                  keyboardType="numeric"
                  value={pagesDeltaInput}
                  onChangeText={setPagesDeltaInput}
                  placeholder="15"
                  placeholderTextColor={colors.featureMuted}
                  style={{
                    minHeight: DESIGN_TOKENS.layout.minTouchTarget,
                    borderRadius: DESIGN_TOKENS.radius.md,
                    borderWidth: 1,
                    borderColor: 'rgba(255,255,255,0.22)',
                    backgroundColor: 'rgba(255,255,255,0.1)',
                    paddingHorizontal: 12,
                    color: '#FFFFFF',
                    fontSize: 14,
                  }}
                />
              </View>
              <TextInput
                value={noteInput}
                onChangeText={setNoteInput}
                placeholder="Nota rápida (opcional)"
                placeholderTextColor={colors.featureMuted}
                style={{
                  minHeight: DESIGN_TOKENS.layout.minTouchTarget,
                  borderRadius: DESIGN_TOKENS.radius.md,
                  borderWidth: 1,
                  borderColor: 'rgba(255,255,255,0.22)',
                  backgroundColor: 'rgba(255,255,255,0.1)',
                  paddingHorizontal: 12,
                  color: '#FFFFFF',
                  fontSize: 13,
                }}
              />
              {finishError ? (
                <Text style={{ fontSize: 12, color: '#FCA5A5' }}>{finishError}</Text>
              ) : null}
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setShowFinishForm(false)}
                  style={{
                    flex: 1,
                    minHeight: DESIGN_TOKENS.layout.minTouchTarget,
                    borderRadius: DESIGN_TOKENS.radius.md,
                    borderWidth: 1,
                    borderColor: 'rgba(255,255,255,0.2)',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Text style={{ fontSize: 13, fontWeight: '600', color: colors.featureMuted }}>
                    Cancelar
                  </Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  disabled={saving}
                  onPress={() => void handleConfirmBookSession()}
                  style={{
                    flex: 1.5,
                    minHeight: DESIGN_TOKENS.layout.minTouchTarget,
                    borderRadius: DESIGN_TOKENS.radius.md,
                    backgroundColor: '#FFFFFF',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Text style={{ fontSize: 13, fontWeight: '700', color: colors.feature }}>
                    {saving ? 'Salvando...' : 'Salvar sessão'}
                  </Text>
                </Pressable>
              </View>
            </>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}
