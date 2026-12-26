import {
  type BookFormat,
  BOOK_FORMAT_LABELS as FORMAT_LABELS,
  BOOK_STATUS_LABELS as STATUS_LABELS,
  calculateBookProgress,
  DESIGN_TOKENS,
  estimateBookRemainingMinutes,
  formatRemainingReadingTime,
  getStatusTone,
  type MediaStatus,
  QUICK_PAGE_INCREMENTS,
  type UpdateBookInput,
  updateBookSchema,
} from '@bookself/shared';
import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { type BookItem, type ReadingSession, useBookselfMobile } from '../lib/bookself-context';
import { useMobileTheme } from '../lib/theme-provider';
import { MobileCover } from './mobile-cover';
import { MobileItemCollections } from './mobile-item-collections';
import { MobileItemSyncBadge } from './sync-status-card';
import { AlertBanner, Badge, Button, FilterChip, InputField, ProgressBar, Sheet } from './ui';
import type { ItemSyncState } from '@bookself/shared';

const STATUS_CHOICES: readonly MediaStatus[] = [
  'planned',
  'in_progress',
  'completed',
  'paused',
  'dropped',
];

const FORMAT_CHOICES: readonly BookFormat[] = ['physical', 'ebook', 'audiobook'];

function formatDetailDate(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export interface MobileBookDetailSheetProps {
  book: BookItem | null;
  open: boolean;
  onClose: () => void;
  syncState?: ItemSyncState;
  onQuickUpdate: (book: BookItem, patch: UpdateBookInput, label: string) => Promise<boolean | void>;
  onAdvancePages: (book: BookItem, delta: number) => Promise<void>;
  onMarkCompleted: (book: BookItem) => Promise<void>;
  onOpenQuotes: (book: BookItem) => void;
  onOpenSession: (book: BookItem) => void;
  onRequestDelete: (book: BookItem) => void;
  onBanner?: (banner: { tone: 'success' | 'warning' | 'destructive'; message: string }) => void;
}

export function MobileBookDetailSheet({
  book,
  open,
  onClose,
  syncState,
  onQuickUpdate,
  onAdvancePages,
  onMarkCompleted,
  onOpenQuotes,
  onOpenSession,
  onRequestDelete,
  onBanner,
}: MobileBookDetailSheetProps) {
  const { colors } = useMobileTheme();
  const { listBookReadingSessions } = useBookselfMobile();
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sessionsOpen, setSessionsOpen] = useState(false);
  const [sessionsLoading, setSessionsLoading] = useState(false);
  const [sessionsItems, setSessionsItems] = useState<ReadingSession[]>([]);
  const [sessionsError, setSessionsError] = useState<string | null>(null);

  const [editTitle, setEditTitle] = useState('');
  const [editAuthor, setEditAuthor] = useState('');
  const [editCurrentPage, setEditCurrentPage] = useState('0');
  const [editTotalPages, setEditTotalPages] = useState('1');
  const [editStatus, setEditStatus] = useState<MediaStatus>('in_progress');
  const [editFormat, setEditFormat] = useState<BookFormat>('physical');
  const [editPublisher, setEditPublisher] = useState('');
  const [editIsbn, setEditIsbn] = useState('');
  const [editCoverUrl, setEditCoverUrl] = useState('');
  const [editTags, setEditTags] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [editRating, setEditRating] = useState<number | null>(null);
  const [editError, setEditError] = useState<string | null>(null);

  useEffect(() => {
    setEditing(false);
    setEditError(null);
    setSessionsOpen(false);
    setSessionsItems([]);
    setSessionsError(null);
  }, [book?.id, open]);

  if (!book) return null;

  const currentBook = book;
  const progress = calculateBookProgress(
    currentBook.details.currentPage,
    currentBook.details.totalPages,
  );
  const remainingMinutes =
    currentBook.status === 'completed'
      ? null
      : estimateBookRemainingMinutes(progress.currentPage, progress.totalPages);
  const tone = getStatusTone(currentBook.status);
  const startedLabel = formatDetailDate(currentBook.startedAt);
  const finishedLabel = formatDetailDate(currentBook.finishedAt);

  const specItems: Array<{ label: string; value: string; tabular?: boolean }> = [
    { label: 'Formato', value: FORMAT_LABELS[currentBook.details.format] },
    { label: 'Páginas', value: String(currentBook.details.totalPages), tabular: true },
    ...(currentBook.details.publisher
      ? [{ label: 'Editora', value: currentBook.details.publisher }]
      : []),
    ...(currentBook.details.isbn
      ? [{ label: 'ISBN', value: currentBook.details.isbn, tabular: true }]
      : []),
    ...(startedLabel ? [{ label: 'Iniciado em', value: startedLabel, tabular: true }] : []),
    ...(finishedLabel ? [{ label: 'Concluído em', value: finishedLabel, tabular: true }] : []),
  ];

  function openEdit() {
    setEditTitle(currentBook.title);
    setEditAuthor(currentBook.details.author);
    setEditCurrentPage(String(currentBook.details.currentPage));
    setEditTotalPages(String(currentBook.details.totalPages));
    setEditStatus(currentBook.status);
    setEditFormat(currentBook.details.format);
    setEditPublisher(currentBook.details.publisher ?? '');
    setEditIsbn(currentBook.details.isbn ?? '');
    setEditCoverUrl(currentBook.coverUrl ?? '');
    setEditTags(currentBook.tags.join(', '));
    setEditNotes(currentBook.notes);
    setEditRating(currentBook.rating ?? null);
    setEditError(null);
    setEditing(true);
  }

  async function handleSaveEdit() {
    setEditError(null);
    const parsed = updateBookSchema.safeParse({
      title: editTitle,
      author: editAuthor,
      currentPage: Number(editCurrentPage),
      totalPages: Number(editTotalPages),
      status: editStatus,
      format: editFormat,
      publisher: editPublisher.trim() || null,
      isbn: editIsbn.trim() || null,
      coverUrl: editCoverUrl.trim() || null,
      rating: editRating,
      tags: Array.from(
        new Set(
          editTags
            .split(',')
            .map((t) => t.trim())
            .filter(Boolean),
        ),
      ),
      notes: editNotes,
    });

    if (!parsed.success) {
      setEditError(parsed.error.issues[0]?.message ?? 'Confira os dados informados.');
      return;
    }

    setBusy(true);
    try {
      const ok = await onQuickUpdate(
        currentBook,
        parsed.data,
        `Alterações em "${editTitle.trim()}"`,
      );
      if (ok !== false) {
        setEditing(false);
      } else {
        setEditError(
          'Não foi possível salvar as alterações. Verifique a conexão e tente novamente.',
        );
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleAdvance(delta: number) {
    if (busy) return;
    setBusy(true);
    try {
      await onAdvancePages(currentBook, delta);
    } finally {
      setBusy(false);
    }
  }

  async function handleComplete() {
    if (busy) return;
    setBusy(true);
    try {
      await onMarkCompleted(currentBook);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet open={open} onClose={onClose}>
      <View style={styles.root}>
        <View style={styles.handleRow}>
          <View style={[styles.handle, { backgroundColor: colors.border }]} />
        </View>

        <View style={styles.topBar}>
          {editing ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Voltar aos detalhes"
              onPress={() => setEditing(false)}
              style={styles.backButton}
            >
              <Ionicons name="arrow-back" size={18} color={colors.foreground} accessible={false} />
              <Text style={{ fontSize: 13, fontWeight: '500', color: colors.foreground }}>
                Detalhes
              </Text>
            </Pressable>
          ) : (
            <View />
          )}

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Fechar detalhes do livro"
            onPress={onClose}
            style={[
              styles.closeButton,
              {
                backgroundColor: colors.surfaceSubtle,
                borderColor: colors.border,
              },
            ]}
          >
            <Ionicons name="close" size={18} color={colors.foreground} accessible={false} />
          </Pressable>
        </View>

        <ScrollView
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.scrollContent}
        >
          <View style={styles.hero}>
            <MobileCover
              type="book"
              title={currentBook.title}
              coverUrl={currentBook.coverUrl}
              width={108}
              height={162}
              priority="high"
            />

            <View style={{ alignItems: 'center', gap: 6, paddingHorizontal: 8 }}>
              <View
                style={{
                  flexDirection: 'row',
                  flexWrap: 'wrap',
                  justifyContent: 'center',
                  gap: 6,
                }}
              >
                <Badge label={STATUS_LABELS[currentBook.status]} tone={tone} />
                <Badge label={FORMAT_LABELS[currentBook.details.format]} tone="muted" />
                {syncState ? <MobileItemSyncBadge state={syncState} /> : null}
              </View>

              <Text
                style={{
                  fontSize: 21,
                  lineHeight: 27,
                  fontWeight: '600',
                  color: colors.foreground,
                  textAlign: 'center',
                }}
              >
                {editing ? `Editar: ${currentBook.title}` : currentBook.title}
              </Text>

              <Text
                style={{
                  fontSize: 14,
                  color: colors.mutedForeground,
                  textAlign: 'center',
                }}
              >
                {currentBook.details.author}
                {currentBook.details.publisher ? ` · ${currentBook.details.publisher}` : ''}
              </Text>

              {!editing ? (
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 2,
                    marginTop: 4,
                  }}
                >
                  {[1, 2, 3, 4, 5].map((star) => {
                    const active = (currentBook.rating ?? 0) >= star;
                    const selected = currentBook.rating === star;
                    return (
                      <Pressable
                        key={star}
                        accessibilityRole="button"
                        accessibilityLabel={
                          selected
                            ? `Remover nota de ${star} estrelas`
                            : `Avaliar com ${star} estrelas`
                        }
                        accessibilityState={{ selected }}
                        onPress={() =>
                          void onQuickUpdate(
                            currentBook,
                            { rating: selected ? null : star },
                            selected ? 'Remoção de avaliação' : 'Avaliação',
                          )
                        }
                        style={styles.starButton}
                      >
                        <Ionicons
                          name={active ? 'star' : 'star-outline'}
                          size={22}
                          color={active ? colors.warning : colors.mutedForeground}
                          accessible={false}
                        />
                      </Pressable>
                    );
                  })}
                </View>
              ) : null}
            </View>
          </View>

          {editing ? (
            <View style={{ gap: 14 }}>
              <InputField
                label="Título"
                value={editTitle}
                onChangeText={setEditTitle}
                maxLength={200}
              />
              <InputField
                label="Autor"
                value={editAuthor}
                onChangeText={setEditAuthor}
                maxLength={200}
              />

              <InputField
                label="URL da capa (opcional)"
                placeholder="https://books.google.com/..."
                value={editCoverUrl}
                onChangeText={setEditCoverUrl}
                autoCapitalize="none"
                autoCorrect={false}
              />

              <View style={{ flexDirection: 'row', gap: 10 }}>
                <View style={{ flex: 1 }}>
                  <InputField
                    label="Página atual"
                    value={editCurrentPage}
                    onChangeText={setEditCurrentPage}
                    keyboardType="number-pad"
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <InputField
                    label="Total de páginas"
                    value={editTotalPages}
                    onChangeText={setEditTotalPages}
                    keyboardType="number-pad"
                  />
                </View>
              </View>

              <View style={{ gap: 6 }}>
                <Text style={{ fontSize: 13, fontWeight: '500', color: colors.foreground }}>
                  Status
                </Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  {STATUS_CHOICES.map((choice) => (
                    <FilterChip
                      key={choice}
                      label={STATUS_LABELS[choice]}
                      active={editStatus === choice}
                      onPress={() => setEditStatus(choice)}
                    />
                  ))}
                </View>
              </View>

              <View style={{ gap: 6 }}>
                <Text style={{ fontSize: 13, fontWeight: '500', color: colors.foreground }}>
                  Formato
                </Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  {FORMAT_CHOICES.map((choice) => (
                    <FilterChip
                      key={choice}
                      label={FORMAT_LABELS[choice]}
                      active={editFormat === choice}
                      onPress={() => setEditFormat(choice)}
                    />
                  ))}
                </View>
              </View>

              <View style={{ flexDirection: 'row', gap: 10 }}>
                <View style={{ flex: 1 }}>
                  <InputField
                    label="Editora"
                    value={editPublisher}
                    onChangeText={setEditPublisher}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <InputField label="ISBN" value={editIsbn} onChangeText={setEditIsbn} />
                </View>
              </View>

              <InputField
                label="Tags (separadas por vírgula)"
                value={editTags}
                onChangeText={setEditTags}
              />

              <InputField
                label="Notas pessoais"
                value={editNotes}
                onChangeText={setEditNotes}
                multiline
                maxLength={5000}
              />

              {editError ? <AlertBanner tone="error" message={editError} /> : null}
            </View>
          ) : (
            <View style={{ gap: 20 }}>
              <View
                style={[
                  styles.progressCard,
                  {
                    backgroundColor: colors.surfaceSubtle,
                    borderColor: colors.border,
                  },
                ]}
              >
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'flex-end',
                    justifyContent: 'space-between',
                    gap: 8,
                  }}
                >
                  <View style={{ gap: 2 }}>
                    <Text style={{ fontSize: 12, color: colors.mutedForeground }}>
                      Progresso de leitura
                    </Text>
                    <Text
                      style={{
                        fontSize: 14,
                        fontWeight: '600',
                        color: colors.foreground,
                        fontVariant: ['tabular-nums'],
                      }}
                    >
                      {progress.currentPage} de {progress.totalPages} páginas
                    </Text>
                  </View>

                  <View style={{ alignItems: 'flex-end', gap: 1 }}>
                    <Text
                      style={{
                        fontSize: 20,
                        fontWeight: '600',
                        color:
                          currentBook.status === 'completed' ? colors.success : colors.foreground,
                        fontVariant: ['tabular-nums'],
                      }}
                    >
                      {progress.percentage}%
                    </Text>
                    {remainingMinutes !== null ? (
                      <Text
                        style={{
                          fontSize: 11,
                          color: colors.mutedForeground,
                          fontVariant: ['tabular-nums'],
                        }}
                      >
                        {formatRemainingReadingTime(remainingMinutes)}
                      </Text>
                    ) : null}
                  </View>
                </View>

                <ProgressBar
                  value={progress.percentage}
                  label={`Progresso de ${currentBook.title}`}
                  valueText={`${progress.currentPage} de ${progress.totalPages} páginas (${progress.percentage}%)`}
                  tone="success"
                  height={8}
                />

                {currentBook.status !== 'completed' ? (
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingTop: 2 }}>
                    {QUICK_PAGE_INCREMENTS.map((delta) => (
                      <Pressable
                        key={delta}
                        accessibilityRole="button"
                        accessibilityLabel={`Avançar ${delta} páginas`}
                        disabled={busy}
                        onPress={() => void handleAdvance(delta)}
                        style={[
                          styles.quickPill,
                          {
                            backgroundColor: colors.card,
                            borderColor: colors.border,
                            opacity: busy ? 0.6 : 1,
                          },
                        ]}
                      >
                        <Text
                          style={{
                            fontSize: 13,
                            fontWeight: '500',
                            color: colors.foreground,
                            fontVariant: ['tabular-nums'],
                          }}
                        >
                          +{delta}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                ) : null}
              </View>

              <View style={{ gap: 8 }}>
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                  }}
                >
                  <Text style={{ fontSize: 14, fontWeight: '600', color: colors.foreground }}>
                    Notas pessoais
                  </Text>
                  {currentBook.notes.trim() ? (
                    <Button label="Editar notas" variant="ghost" onPress={openEdit} />
                  ) : null}
                </View>

                {currentBook.notes.trim() ? (
                  <View
                    style={{
                      borderRadius: DESIGN_TOKENS.radius.lg,
                      borderWidth: 1,
                      borderColor: colors.border,
                      backgroundColor: colors.card,
                      padding: 14,
                    }}
                  >
                    <Text
                      style={{
                        fontSize: 14,
                        lineHeight: 22,
                        color: colors.foreground,
                      }}
                    >
                      {currentBook.notes}
                    </Text>
                  </View>
                ) : (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Adicionar notas e impressões"
                    onPress={openEdit}
                    style={[
                      styles.emptyNotesPrompt,
                      {
                        borderColor: colors.border,
                        backgroundColor: colors.surfaceSubtle,
                      },
                    ]}
                  >
                    <Ionicons
                      name="create-outline"
                      size={18}
                      color={colors.mutedForeground}
                      accessible={false}
                    />
                    <Text style={{ fontSize: 13, color: colors.mutedForeground, flex: 1 }}>
                      Adicionar notas e impressões sobre esta leitura
                    </Text>
                  </Pressable>
                )}
              </View>

              {currentBook.tags.length > 0 ? (
                <View style={{ gap: 8 }}>
                  <Text style={{ fontSize: 14, fontWeight: '600', color: colors.foreground }}>
                    Tags
                  </Text>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                    {currentBook.tags.map((tag) => (
                      <View
                        key={tag}
                        style={{
                          borderRadius: DESIGN_TOKENS.radius.sm,
                          backgroundColor: colors.surfaceSubtle,
                          paddingHorizontal: 10,
                          paddingVertical: 5,
                        }}
                      >
                        <Text
                          style={{
                            fontSize: 12,
                            fontWeight: '500',
                            color: colors.mutedForeground,
                          }}
                        >
                          {tag}
                        </Text>
                      </View>
                    ))}
                  </View>
                </View>
              ) : null}

              <View style={{ gap: 8 }}>
                <Text style={{ fontSize: 14, fontWeight: '600', color: colors.foreground }}>
                  Coleções
                </Text>
                <MobileItemCollections
                  itemId={currentBook.id}
                  itemTitle={currentBook.title}
                  itemType="book"
                  collectionIds={currentBook.collectionIds}
                  onBanner={onBanner}
                />
              </View>

              <View style={{ gap: 8 }}>
                <Text style={{ fontSize: 14, fontWeight: '600', color: colors.foreground }}>
                  Ficha da edição
                </Text>
                <View
                  style={[
                    styles.specGrid,
                    { borderColor: colors.border, backgroundColor: colors.card },
                  ]}
                >
                  {specItems.map((spec, index) => (
                    <View
                      key={spec.label}
                      style={[
                        styles.specCell,
                        {
                          width:
                            specItems.length % 2 === 1 && index === specItems.length - 1
                              ? '100%'
                              : '50%',
                          borderColor: colors.border,
                          borderTopWidth: index >= 2 ? 1 : 0,
                          borderLeftWidth: index % 2 === 1 ? 1 : 0,
                        },
                      ]}
                    >
                      <Text style={{ fontSize: 11, color: colors.mutedForeground }}>
                        {spec.label}
                      </Text>
                      <Text
                        numberOfLines={1}
                        style={{
                          fontSize: 13,
                          fontWeight: '500',
                          color: colors.foreground,
                          marginTop: 2,
                          ...(spec.tabular ? { fontVariant: ['tabular-nums'] as const } : {}),
                        }}
                      >
                        {spec.value}
                      </Text>
                    </View>
                  ))}
                </View>
              </View>

              <View
                style={{
                  flexDirection: 'row',
                  flexWrap: 'wrap',
                  gap: 8,
                  borderTopWidth: 1,
                  borderTopColor: colors.border,
                  paddingTop: 14,
                }}
              >
                <Button
                  label={`Citações (${currentBook.quotesCount})`}
                  icon="chatbox-ellipses-outline"
                  variant="outline"
                  onPress={() => {
                    onClose();
                    onOpenQuotes(currentBook);
                  }}
                />
                <Button
                  label={sessionsOpen ? 'Ocultar sessões' : 'Sessões de leitura'}
                  icon="time-outline"
                  variant="outline"
                  onPress={() => {
                    const nextOpen = !sessionsOpen;
                    setSessionsOpen(nextOpen);
                    if (nextOpen && !sessionsLoading) {
                      setSessionsLoading(true);
                      setSessionsError(null);
                      void listBookReadingSessions(currentBook.id, { limit: 10 })
                        .then((res) => setSessionsItems(res.items))
                        .catch((err) =>
                          setSessionsError(
                            err instanceof Error
                              ? err.message
                              : 'Não foi possível carregar as sessões.',
                          ),
                        )
                        .finally(() => setSessionsLoading(false));
                    }
                  }}
                />
                <Button
                  label="Registrar sessão"
                  icon="calendar-outline"
                  variant="outline"
                  onPress={() => {
                    onClose();
                    onOpenSession(currentBook);
                  }}
                />
                <Button
                  label="Excluir livro"
                  icon="trash-outline"
                  variant="destructive"
                  onPress={() => onRequestDelete(currentBook)}
                />
              </View>

              {sessionsOpen ? (
                <View style={{ gap: 8, paddingTop: 4 }}>
                  {sessionsError ? <AlertBanner tone="error" message={sessionsError} /> : null}
                  {sessionsLoading ? (
                    <Text style={{ fontSize: 12, color: colors.mutedForeground }}>
                      Carregando sessões...
                    </Text>
                  ) : sessionsItems.length === 0 ? (
                    <Text style={{ fontSize: 12, color: colors.mutedForeground }}>
                      Nenhuma sessão registrada para este livro ainda.
                    </Text>
                  ) : (
                    sessionsItems.map((session) => (
                      <View
                        key={session.id}
                        style={{
                          borderRadius: 10,
                          borderWidth: 1,
                          borderColor: colors.border,
                          backgroundColor: colors.surfaceSubtle,
                          padding: 10,
                          gap: 2,
                        }}
                      >
                        <Text style={{ fontSize: 13, fontWeight: '600', color: colors.foreground }}>
                          {session.loggedDate} ·{' '}
                          {session.amount > 0 ? `+${session.amount}` : session.amount}{' '}
                          {session.unit}
                        </Text>
                        <Text style={{ fontSize: 12, color: colors.mutedForeground }}>
                          Pág. {session.toPage}
                          {session.durationMinutes ? ` · ${session.durationMinutes} min` : ''}
                        </Text>
                      </View>
                    ))
                  )}
                </View>
              ) : null}
            </View>
          )}
        </ScrollView>

        <View style={[styles.footer, { borderTopColor: colors.border }]}>
          {editing ? (
            <>
              <Button
                label="Cancelar"
                variant="outline"
                disabled={busy}
                onPress={() => setEditing(false)}
              />
              <View style={{ flex: 1 }}>
                <Button
                  label={busy ? 'Salvando...' : 'Salvar alterações'}
                  variant="primary"
                  fullWidth
                  disabled={busy}
                  onPress={() => void handleSaveEdit()}
                />
              </View>
            </>
          ) : (
            <>
              {currentBook.status !== 'completed' ? (
                <>
                  <View style={{ flex: 1 }}>
                    <Button
                      label="+10 págs"
                      icon="add-circle-outline"
                      variant="primary"
                      fullWidth
                      disabled={busy}
                      onPress={() => void handleAdvance(10)}
                    />
                  </View>
                  <Button
                    label="Concluir"
                    icon="checkmark-circle-outline"
                    variant="outline"
                    disabled={busy}
                    onPress={() => void handleComplete()}
                  />
                </>
              ) : (
                <View style={{ flex: 1 }}>
                  <Button
                    label="Registrar sessão"
                    icon="calendar-outline"
                    variant="outline"
                    fullWidth
                    onPress={() => {
                      onClose();
                      onOpenSession(currentBook);
                    }}
                  />
                </View>
              )}
              <Button label="Editar" icon="create-outline" variant="outline" onPress={openEdit} />
            </>
          )}
        </View>
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  root: { maxHeight: '100%' },
  handleRow: { alignItems: 'center', paddingBottom: 8 },
  handle: { width: 40, height: 4, borderRadius: 9999 },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  backButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: DESIGN_TOKENS.layout.minTouchTarget,
    paddingHorizontal: 4,
  },
  closeButton: {
    width: DESIGN_TOKENS.layout.minTouchTarget,
    height: DESIGN_TOKENS.layout.minTouchTarget,
    borderRadius: 9999,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrollContent: {
    paddingBottom: 20,
    gap: 20,
  },
  hero: {
    alignItems: 'center',
    gap: 14,
    paddingTop: 4,
  },
  starButton: {
    minWidth: DESIGN_TOKENS.layout.minTouchTarget,
    minHeight: DESIGN_TOKENS.layout.minTouchTarget,
    alignItems: 'center',
    justifyContent: 'center',
  },
  progressCard: {
    borderRadius: DESIGN_TOKENS.radius.lg,
    borderWidth: 1,
    padding: 14,
    gap: 10,
  },
  quickPill: {
    minHeight: DESIGN_TOKENS.layout.minTouchTarget,
    minWidth: 52,
    paddingHorizontal: 14,
    borderRadius: DESIGN_TOKENS.radius.md,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyNotesPrompt: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderRadius: DESIGN_TOKENS.radius.lg,
    paddingHorizontal: 14,
    paddingVertical: 14,
    minHeight: DESIGN_TOKENS.layout.minTouchTarget,
  },
  specGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    borderRadius: DESIGN_TOKENS.radius.lg,
    borderWidth: 1,
    overflow: 'hidden',
  },
  specCell: {
    width: '50%',
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderTopWidth: 1,
    paddingTop: 12,
  },
});
