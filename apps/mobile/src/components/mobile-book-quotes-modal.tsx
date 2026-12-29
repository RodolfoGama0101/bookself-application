import { Ionicons } from '@expo/vector-icons';
import { createBookQuoteSchema, extractApiErrorMessage, isPendingEntityId } from '@bookself/shared';
import { useCallback, useEffect, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { type BookItem, type BookQuote, useBookselfMobile } from '../lib/bookself-context';
import { useMobileTheme } from '../lib/theme-provider';
import { AlertBanner, Badge, Button, Card, InputField, Sheet, SkeletonBox } from './ui';

export function MobileBookQuotesModal({
  book,
  open,
  onClose,
  onBanner,
}: {
  book: BookItem | null;
  open: boolean;
  onClose: () => void;
  onBanner?: (banner: { tone: 'success' | 'warning' | 'destructive'; message: string }) => void;
}) {
  const { colors } = useMobileTheme();
  const { listBookQuotes, createBookQuote, deleteBookQuote } = useBookselfMobile();

  const [quotes, setQuotes] = useState<BookQuote[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [showForm, setShowForm] = useState(false);
  const [text, setText] = useState('');
  const [page, setPage] = useState('');
  const [chapter, setChapter] = useState('');
  const [note, setNote] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const bookId = book?.id ?? null;
  const isOfflinePendingBook = bookId ? isPendingEntityId(bookId) : false;

  const loadQuotes = useCallback(async () => {
    if (!bookId || !open) return;
    setLoading(true);
    setError(null);
    try {
      const res = await listBookQuotes(bookId, { limit: 10 });
      setQuotes(res.items);
      setNextCursor(res.nextCursor);
    } catch (err) {
      setError(extractApiErrorMessage(err, 'Não foi possível carregar as citações.'));
    } finally {
      setLoading(false);
    }
  }, [bookId, listBookQuotes, open]);

  useEffect(() => {
    if (!open) {
      setShowForm(false);
      setFormError(null);
      return;
    }
    void loadQuotes();
  }, [loadQuotes, open]);

  async function handleLoadMore() {
    if (!bookId || !nextCursor || loadingMore) return;
    setLoadingMore(true);
    setError(null);
    try {
      const res = await listBookQuotes(bookId, { limit: 10, cursor: nextCursor });
      setQuotes((prev) => {
        const seen = new Set(prev.map((q) => q.id));
        const merged = [...prev];
        for (const item of res.items) {
          if (!seen.has(item.id)) merged.push(item);
        }
        return merged;
      });
      setNextCursor(res.nextCursor);
    } catch (err) {
      setError(extractApiErrorMessage(err, 'Não foi possível carregar mais citações.'));
    } finally {
      setLoadingMore(false);
    }
  }

  async function handleSaveQuote() {
    if (!book) return;
    setFormError(null);

    const parsedPage = page.trim() === '' ? null : Number(page);
    if (parsedPage !== null && !Number.isFinite(parsedPage)) {
      setFormError('Informe um número de página válido.');
      return;
    }

    const parsed = createBookQuoteSchema.safeParse({
      text,
      page: parsedPage,
      chapter: chapter.trim() || null,
      note: note.trim() || null,
    });

    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message ?? 'Dados inválidos');
      return;
    }

    setSaving(true);
    try {
      const created = await createBookQuote(book.id, parsed.data);
      if (created) {
        setQuotes((prev) => [created, ...prev]);
        setText('');
        setPage('');
        setChapter('');
        setNote('');
        setShowForm(false);
        onBanner?.({ tone: 'success', message: `Citação salva em "${book.title}".` });
      }
    } catch (err) {
      setFormError(extractApiErrorMessage(err, 'Não foi possível salvar a citação.'));
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteQuote(quote: BookQuote) {
    if (!book) return;
    setDeletingId(quote.id);
    setError(null);
    try {
      await deleteBookQuote(book.id, quote.id);
      setQuotes((prev) => prev.filter((item) => item.id !== quote.id));
      onBanner?.({ tone: 'success', message: `Citação removida de "${book.title}".` });
    } catch (err) {
      setError(extractApiErrorMessage(err, 'Não foi possível remover a citação.'));
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <Sheet open={open} onClose={onClose}>
      <View style={{ gap: 12, flexShrink: 1, minHeight: 0, maxHeight: '100%' }}>
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'flex-start',
            justifyContent: 'space-between',
            gap: 12,
            flexShrink: 0,
          }}
        >
          <View style={{ flex: 1, gap: 4 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Ionicons name="chatbox-ellipses-outline" size={18} color={colors.primary} />
              <Text style={{ fontSize: 17, fontWeight: '700', color: colors.foreground }}>
                Citações &amp; Notas
              </Text>
              {book ? <Badge label={String(book.quotesCount)} tone="primary" /> : null}
            </View>
            {book ? (
              <Text numberOfLines={1} style={{ fontSize: 12, color: colors.mutedForeground }}>
                {book.title} • {book.details.author}
              </Text>
            ) : null}
          </View>

          <Button
            size="icon"
            variant="ghost"
            icon="close"
            accessibilityLabel="Fechar citações"
            onPress={onClose}
          />
        </View>

        {book && !isOfflinePendingBook ? (
          <Button
            label={showForm ? 'Cancelar nova citação' : 'Nova citação'}
            icon={showForm ? 'close' : 'add'}
            variant={showForm ? 'outline' : 'secondary'}
            onPress={() => {
              setShowForm((prev) => !prev);
              setFormError(null);
            }}
          />
        ) : null}

        <ScrollView
          style={{ flexShrink: 1, minHeight: 0 }}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          <View style={{ gap: 12, paddingBottom: 16 }}>
            {isOfflinePendingBook ? (
              <AlertBanner
                tone="info"
                message="Sincronize este livro primeiro para salvar e consultar citações vinculadas a ele."
              />
            ) : null}

            {showForm ? (
              <Card style={{ gap: 10 }}>
                <InputField
                  label="Texto da citação"
                  placeholder="Digite o trecho marcante..."
                  multiline
                  value={text}
                  onChangeText={setText}
                />
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <View style={{ flex: 1 }}>
                    <InputField
                      label="Página (opcional)"
                      placeholder="42"
                      keyboardType="numeric"
                      value={page}
                      onChangeText={setPage}
                    />
                  </View>
                  <View style={{ flex: 2 }}>
                    <InputField
                      label="Capítulo (opcional)"
                      placeholder="Capítulo 4"
                      value={chapter}
                      onChangeText={setChapter}
                    />
                  </View>
                </View>
                <InputField
                  label="Anotação pessoal (opcional)"
                  placeholder="Reflexão sobre o trecho..."
                  value={note}
                  onChangeText={setNote}
                />
                {formError ? <AlertBanner tone="error" message={formError} /> : null}
                <Button
                  label={saving ? 'Salvando...' : 'Salvar citação'}
                  size="md"
                  fullWidth
                  disabled={saving}
                  onPress={() => void handleSaveQuote()}
                />
              </Card>
            ) : null}

            {error ? (
              <AlertBanner
                tone="error"
                message={error}
                actionLabel="Tentar novamente"
                onAction={() => void loadQuotes()}
              />
            ) : null}

            {loading ? (
              <View style={{ gap: 10 }}>
                <SkeletonBox height={86} borderRadius={12} />
                <SkeletonBox height={86} borderRadius={12} />
              </View>
            ) : quotes.length === 0 ? (
              <Card style={{ alignItems: 'center', paddingVertical: 20, gap: 6 }}>
                <Text style={{ fontSize: 14, fontWeight: '600', color: colors.foreground }}>
                  Nenhuma citação salva ainda
                </Text>
                <Text
                  style={{
                    fontSize: 12,
                    color: colors.mutedForeground,
                    textAlign: 'center',
                  }}
                >
                  Registre trechos inspiradores e anotações de leitura para este livro.
                </Text>
              </Card>
            ) : (
              quotes.map((quote) => (
                <Card key={quote.id} style={{ gap: 8 }}>
                  <Text
                    style={{
                      fontSize: 14,
                      fontStyle: 'italic',
                      lineHeight: 20,
                      color: colors.foreground,
                    }}
                  >
                    “{quote.text}”
                  </Text>
                  {quote.note ? (
                    <Text style={{ fontSize: 12, color: colors.mutedForeground }}>
                      {quote.note}
                    </Text>
                  ) : null}
                  <View
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                      borderTopWidth: 1,
                      borderTopColor: colors.border,
                      paddingTop: 8,
                    }}
                  >
                    <View
                      style={{
                        flex: 1,
                        flexDirection: 'row',
                        flexWrap: 'wrap',
                        alignItems: 'center',
                        gap: 6,
                      }}
                    >
                      {quote.chapter ? (
                        <Text
                          numberOfLines={1}
                          style={{ fontSize: 11, color: colors.mutedForeground }}
                        >
                          {quote.chapter}
                        </Text>
                      ) : null}
                      {quote.page ? <Badge label={`pág. ${quote.page}`} tone="muted" /> : null}
                    </View>
                    <Button
                      size="icon"
                      variant="ghost"
                      icon="trash-outline"
                      accessibilityLabel={`Remover citação "${quote.text.slice(0, 32)}"`}
                      disabled={deletingId === quote.id}
                      onPress={() => void handleDeleteQuote(quote)}
                    />
                  </View>
                </Card>
              ))
            )}

            {nextCursor ? (
              <Button
                label={loadingMore ? 'Carregando...' : 'Carregar mais citações'}
                variant="outline"
                disabled={loadingMore}
                onPress={() => void handleLoadMore()}
              />
            ) : null}
          </View>
        </ScrollView>
      </View>
    </Sheet>
  );
}
