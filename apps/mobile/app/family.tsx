import type { components } from '@bookself/api-client';
import {
  buildFamilyInviteUrl,
  DEFAULT_FAMILY_VISIBILITY,
  DESIGN_TOKENS,
  extractApiErrorMessage,
  extractFamilyInviteCode,
  FAMILY_INVITE_STATUS_LABELS,
  FAMILY_RELATIONSHIP_LABELS,
  FAMILY_RELATIONSHIPS,
  FAMILY_VISIBILITY_FIELDS,
  type FamilyRelationship,
  type FamilyVisibility,
  formatFamilyInviteShareText,
  formatRelationshipLabel,
  formatSeriesPosition,
  formatUserInitials,
  formatVisibilitySummary,
  isAbortError,
  TOTAL_BIBLE_CHAPTERS,
} from '@bookself/shared';
import { Ionicons } from '@expo/vector-icons';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { MobileCover } from '../src/components/mobile-cover';
import {
  AlertBanner,
  Badge,
  Button,
  Card,
  EmptyState,
  FilterChip,
  FilterList,
  InputField,
  ProgressBar,
  ScreenScrollView,
  SegmentedControl,
  SettingsRow,
  Sheet,
  SheetHeader,
  showAlertDialog,
  SkeletonBox,
  SwitchField,
} from '../src/components/ui';
import { createMobileApiClient, getMobileWebBaseUrl } from '../src/lib/api';
import { useMobileAuth } from '../src/lib/auth-context';
import { useMobileTheme } from '../src/lib/theme-provider';

type FamilyMember = components['schemas']['FamilyMember'];
type FamilyInvite = components['schemas']['FamilyInvite'];
type FamilyInvitePreview = components['schemas']['FamilyInvitePreview'];
type FamilyMemberOverview = components['schemas']['FamilyMemberOverview'];
type SharedMediaItem = components['schemas']['SharedMediaItem'];
type MediaType = components['schemas']['MediaType'];

const STATUS_LABELS: Record<components['schemas']['MediaStatus'], string> = {
  planned: 'Planejado',
  in_progress: 'Em andamento',
  completed: 'Concluído',
  paused: 'Pausado',
  dropped: 'Abandonado',
};

function formatShortDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short' }).format(d);
}

function RelationshipPicker({
  value,
  onChange,
}: {
  value: FamilyRelationship;
  onChange: (next: FamilyRelationship) => void;
}) {
  return (
    <FilterList>
      {FAMILY_RELATIONSHIPS.map((rel) => (
        <FilterChip
          key={rel}
          label={FAMILY_RELATIONSHIP_LABELS[rel]}
          active={value === rel}
          onPress={() => onChange(rel)}
        />
      ))}
    </FilterList>
  );
}

function VisibilityToggleList({
  value,
  onChange,
  disabled,
}: {
  value: FamilyVisibility;
  onChange: (next: FamilyVisibility) => void;
  disabled?: boolean;
}) {
  const { colors } = useMobileTheme();
  return (
    <View style={{ gap: DESIGN_TOKENS.spacing.sm }}>
      {FAMILY_VISIBILITY_FIELDS.map((field) => (
        <View key={field.key} style={{ gap: 2 }}>
          <SwitchField
            label={field.label}
            checked={value[field.key]}
            disabled={disabled}
            onCheckedChange={(checked) => onChange({ ...value, [field.key]: checked })}
          />
          {field.description ? (
            <Text style={{ fontSize: 11, color: colors.mutedForeground }}>{field.description}</Text>
          ) : null}
        </View>
      ))}
    </View>
  );
}

export default function FamilyScreen() {
  const params = useLocalSearchParams<{ invite?: string }>();
  const { getAuthToken } = useMobileAuth();
  const { colors } = useMobileTheme();

  const [members, setMembers] = useState<FamilyMember[]>([]);
  const [invites, setInvites] = useState<FamilyInvite[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [tab, setTab] = useState<'members' | 'invites'>('members');
  const [banner, setBanner] = useState<{
    tone: 'info' | 'success' | 'warning' | 'error';
    message: string;
  } | null>(null);

  // Create invite sheet
  const [createOpen, setCreateOpen] = useState(false);
  const [createRel, setCreateRel] = useState<FamilyRelationship>('spouse');
  const [createLabel, setCreateLabel] = useState('');
  const [createNote, setCreateNote] = useState('');
  const [createVis, setCreateVis] = useState<FamilyVisibility>(DEFAULT_FAMILY_VISIBILITY);
  const [createPending, setCreatePending] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [createdInvite, setCreatedInvite] = useState<FamilyInvite | null>(null);

  // Accept invite sheet
  const [acceptOpen, setAcceptOpen] = useState(false);
  const [acceptInput, setAcceptInput] = useState('');
  const [acceptPreview, setAcceptPreview] = useState<FamilyInvitePreview | null>(null);
  const [previewPending, setPreviewPending] = useState(false);
  const [acceptRel, setAcceptRel] = useState<FamilyRelationship>('relative');
  const [acceptLabel, setAcceptLabel] = useState('');
  const [acceptVis, setAcceptVis] = useState<FamilyVisibility>(DEFAULT_FAMILY_VISIBILITY);
  const [acceptPending, setAcceptPending] = useState(false);
  const [acceptError, setAcceptError] = useState<string | null>(null);

  // Edit permissions sheet
  const [editingMember, setEditingMember] = useState<FamilyMember | null>(null);
  const [actionMember, setActionMember] = useState<FamilyMember | null>(null);
  const [editRel, setEditRel] = useState<FamilyRelationship>('relative');
  const [editLabel, setEditLabel] = useState('');
  const [editVis, setEditVis] = useState<FamilyVisibility>(DEFAULT_FAMILY_VISIBILITY);
  const [editPending, setEditPending] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  // Detail sheet
  const [detailMember, setDetailMember] = useState<FamilyMember | null>(null);
  const [detailOverview, setDetailOverview] = useState<FamilyMemberOverview | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [detailType, setDetailType] = useState<MediaType>('book');
  const [detailItemsByType, setDetailItemsByType] = useState<
    Partial<Record<MediaType, SharedMediaItem[]>>
  >({});
  const [detailCursorByType, setDetailCursorByType] = useState<
    Partial<Record<MediaType, string | null>>
  >({});
  const [detailItemsLoading, setDetailItemsLoading] = useState(false);
  const [detailItemsError, setDetailItemsError] = useState<string | null>(null);

  const loadAll = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      setLoadError(null);
      try {
        const api = createMobileApiClient(getAuthToken);
        const [membersRes, invitesRes] = await Promise.all([
          api.GET('/v1/family/members', { ...(signal ? { signal } : {}) }),
          api.GET('/v1/family/invites', { ...(signal ? { signal } : {}) }),
        ]);
        if (signal?.aborted) return;
        if (membersRes.error || !membersRes.data) {
          setLoadError(
            extractApiErrorMessage(membersRes.error, 'Não foi possível carregar os familiares.'),
          );
          return;
        }
        if (invitesRes.error || !invitesRes.data) {
          setLoadError(
            extractApiErrorMessage(invitesRes.error, 'Não foi possível carregar os convites.'),
          );
          return;
        }
        setMembers(membersRes.data.items);
        setInvites(invitesRes.data.items);
      } catch (err) {
        if (signal?.aborted || isAbortError(err)) return;
        setLoadError(
          err instanceof Error ? err.message : 'Não foi possível carregar os dados da família.',
        );
      } finally {
        if (!signal?.aborted) {
          setLoading(false);
        }
      }
    },
    [getAuthToken],
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadAll(controller.signal);
    return () => {
      controller.abort();
    };
  }, [loadAll]);

  const loadPreview = useCallback(
    async (raw: string) => {
      const code = extractFamilyInviteCode(raw);
      if (!code) {
        setAcceptError('Cole o código ou link do convite.');
        return;
      }
      setPreviewPending(true);
      setAcceptError(null);
      setAcceptPreview(null);
      try {
        const api = createMobileApiClient(getAuthToken);
        const { data, error } = await api.GET('/v1/family/invites/{code}/preview', {
          params: { path: { code } },
        });
        if (error || !data) {
          setAcceptError(extractApiErrorMessage(error, 'Convite inválido ou expirado.'));
          return;
        }
        setAcceptPreview(data);
        setAcceptRel(data.suggestedRelationship);
        setAcceptLabel('');
        setAcceptVis(DEFAULT_FAMILY_VISIBILITY);
      } catch (err) {
        setAcceptError(err instanceof Error ? err.message : 'Convite inválido ou expirado.');
      } finally {
        setPreviewPending(false);
      }
    },
    [getAuthToken],
  );

  useEffect(() => {
    if (typeof params.invite === 'string' && params.invite.trim()) {
      setAcceptInput(params.invite.trim());
      setAcceptOpen(true);
      void loadPreview(params.invite.trim());
    }
  }, [loadPreview, params.invite]);

  const openDetail = useCallback(
    async (member: FamilyMember) => {
      setDetailMember(member);
      setDetailOverview(null);
      setDetailItemsByType({});
      setDetailCursorByType({});
      setDetailError(null);
      setDetailLoading(true);
      const initialType: MediaType = member.theirVisibility.shareBooks
        ? 'book'
        : member.theirVisibility.shareMovies
          ? 'movie'
          : 'series';
      setDetailType(initialType);
      try {
        const api = createMobileApiClient(getAuthToken);
        const { data, error } = await api.GET('/v1/family/members/{memberUid}/overview', {
          params: { path: { memberUid: member.memberUid } },
        });
        if (error || !data) {
          setDetailError(extractApiErrorMessage(error, 'Não foi possível abrir o progresso.'));
          return;
        }
        setDetailOverview(data);
      } catch (err) {
        setDetailError(err instanceof Error ? err.message : 'Não foi possível abrir o progresso.');
      } finally {
        setDetailLoading(false);
      }
    },
    [getAuthToken],
  );

  const loadDetailItems = useCallback(
    async (member: FamilyMember, type: MediaType, cursor?: string | null) => {
      const allowed =
        (type === 'book' && member.theirVisibility.shareBooks) ||
        (type === 'movie' && member.theirVisibility.shareMovies) ||
        (type === 'series' && member.theirVisibility.shareSeries);
      if (!allowed) {
        return;
      }
      setDetailItemsLoading(true);
      setDetailItemsError(null);
      try {
        const api = createMobileApiClient(getAuthToken);
        const { data, error } = await api.GET('/v1/family/members/{memberUid}/items', {
          params: {
            path: { memberUid: member.memberUid },
            query: { type, limit: 20, ...(cursor ? { cursor } : {}) },
          },
        });
        if (error || !data) {
          setDetailItemsError(
            extractApiErrorMessage(error, 'Não foi possível carregar os itens compartilhados.'),
          );
          return;
        }
        setDetailItemsByType((prev) => ({
          ...prev,
          [type]: cursor ? [...(prev[type] ?? []), ...data.items] : data.items,
        }));
        setDetailCursorByType((prev) => ({ ...prev, [type]: data.nextCursor ?? null }));
      } catch (err) {
        setDetailItemsError(
          extractApiErrorMessage(err, 'Não foi possível carregar os itens compartilhados.'),
        );
      } finally {
        setDetailItemsLoading(false);
      }
    },
    [getAuthToken],
  );

  useEffect(() => {
    if (detailMember && detailItemsByType[detailType] === undefined) {
      void loadDetailItems(detailMember, detailType);
    }
  }, [detailItemsByType, detailMember, detailType, loadDetailItems]);

  const detailItems = detailItemsByType[detailType] ?? [];
  const detailNextCursor = detailCursorByType[detailType] ?? null;

  const copyTextWithFeedback = async (value: string, successLabel: string) => {
    const nav = (
      globalThis as {
        navigator?: { clipboard?: { writeText: (text: string) => Promise<void> } };
      }
    ).navigator;
    if (Platform.OS === 'web' && nav?.clipboard) {
      try {
        await nav.clipboard.writeText(value);
        setBanner({ tone: 'success', message: successLabel });
        return;
      } catch {
        // Fall through to Share dialog.
      }
    }
    try {
      await Share.share({ message: value });
    } catch {
      Alert.alert(successLabel, value);
    }
  };

  const handleShareInvite = async (invite: FamilyInvite) => {
    const url = buildFamilyInviteUrl(getMobileWebBaseUrl(), invite.code);
    const message = formatFamilyInviteShareText({
      code: invite.code,
      relationship: invite.relationship,
      relationshipLabel: invite.relationshipLabel,
      url,
    });
    await Share.share({ message, title: 'Convite Bookself Família' });
  };

  const handleCreateInvite = async () => {
    setCreatePending(true);
    setCreateError(null);
    try {
      const api = createMobileApiClient(getAuthToken);
      const { data, error } = await api.POST('/v1/family/invites', {
        body: {
          relationship: createRel,
          relationshipLabel: createLabel.trim() || null,
          visibility: createVis,
          note: createNote.trim(),
        },
      });
      if (error || !data) {
        setCreateError(extractApiErrorMessage(error, 'Não foi possível criar o convite.'));
        return;
      }
      setCreatedInvite(data);
      setInvites((prev) => [data, ...prev]);
      setTab('invites');
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'Não foi possível criar o convite.');
    } finally {
      setCreatePending(false);
    }
  };

  const handleAcceptInvite = async () => {
    if (!acceptPreview) return;
    setAcceptPending(true);
    setAcceptError(null);
    try {
      const api = createMobileApiClient(getAuthToken);
      const { data, error } = await api.POST('/v1/family/invites/{code}/accept', {
        params: { path: { code: acceptPreview.code } },
        body: {
          relationship: acceptRel,
          relationshipLabel: acceptLabel.trim() || null,
          visibility: acceptVis,
        },
      });
      if (error || !data) {
        setAcceptError(extractApiErrorMessage(error, 'Não foi possível aceitar o convite.'));
        return;
      }
      setMembers((prev) => [data, ...prev.filter((m) => m.memberUid !== data.memberUid)]);
      setAcceptOpen(false);
      setAcceptPreview(null);
      setAcceptInput('');
      setTab('members');
      setBanner({
        tone: 'success',
        message: `${data.displayName} foi adicionado à sua família.`,
      });
    } catch (err) {
      setAcceptError(err instanceof Error ? err.message : 'Não foi possível aceitar o convite.');
    } finally {
      setAcceptPending(false);
    }
  };

  const handleSaveEdit = async () => {
    if (!editingMember) return;
    setEditPending(true);
    setEditError(null);
    try {
      const api = createMobileApiClient(getAuthToken);
      const { data, error } = await api.PATCH('/v1/family/members/{memberUid}', {
        params: { path: { memberUid: editingMember.memberUid } },
        body: {
          relationship: editRel,
          relationshipLabel: editLabel.trim() || null,
          visibility: editVis,
        },
      });
      if (error || !data) {
        setEditError(extractApiErrorMessage(error, 'Falha ao atualizar permissões.'));
        return;
      }
      setMembers((prev) => prev.map((m) => (m.memberUid === data.memberUid ? data : m)));
      if (detailMember?.memberUid === data.memberUid) {
        setDetailMember(data);
      }
      setEditingMember(null);
      setBanner({ tone: 'success', message: `Permissões de ${data.displayName} atualizadas.` });
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'Falha ao atualizar permissões.');
    } finally {
      setEditPending(false);
    }
  };

  const confirmRemoveMember = (member: FamilyMember) => {
    showAlertDialog(
      {
        title: `Remover ${member.displayName}?`,
        targetName: member.displayName,
        description: 'O compartilhamento será encerrado para ambos imediatamente.',
        details: ['Suas leituras, livros e notas pessoais não serão afetados.'],
        confirmLabel: 'Remover',
        pendingLabel: 'Removendo…',
        cancelLabel: 'Cancelar',
        tone: 'destructive',
      },
      () => {
        void (async () => {
          try {
            const api = createMobileApiClient(getAuthToken);
            const { error } = await api.DELETE('/v1/family/members/{memberUid}', {
              params: { path: { memberUid: member.memberUid } },
            });
            if (error) {
              setBanner({
                tone: 'error',
                message: extractApiErrorMessage(error, 'Não foi possível remover o familiar.'),
              });
              return;
            }
            setMembers((prev) => prev.filter((m) => m.memberUid !== member.memberUid));
            setDetailMember(null);
            setBanner({ tone: 'info', message: `Vínculo com ${member.displayName} removido.` });
          } catch {
            setBanner({ tone: 'error', message: 'Não foi possível remover o familiar.' });
          }
        })();
      },
    );
  };

  const confirmRevokeInvite = (invite: FamilyInvite) => {
    showAlertDialog(
      {
        title: 'Revogar convite?',
        targetName: invite.code,
        description: `O código ${invite.code} deixará de funcionar imediatamente.`,
        details: [],
        confirmLabel: 'Revogar',
        pendingLabel: 'Revogando…',
        cancelLabel: 'Cancelar',
        tone: 'warning',
      },
      () => {
        void (async () => {
          try {
            const api = createMobileApiClient(getAuthToken);
            const { error } = await api.DELETE('/v1/family/invites/{code}', {
              params: { path: { code: invite.code } },
            });
            if (error) {
              setBanner({
                tone: 'error',
                message: extractApiErrorMessage(error, 'Não foi possível revogar o convite.'),
              });
              return;
            }
            setInvites((prev) =>
              prev.map((inv) => (inv.code === invite.code ? { ...inv, status: 'revoked' } : inv)),
            );
            setBanner({ tone: 'info', message: 'Convite revogado.' });
          } catch {
            setBanner({ tone: 'error', message: 'Não foi possível revogar o convite.' });
          }
        })();
      },
    );
  };

  const pendingCount = invites.filter((i) => i.status === 'pending').length;

  const openCreateInvite = () => {
    setCreateRel('spouse');
    setCreateLabel('');
    setCreateNote('');
    setCreateVis(DEFAULT_FAMILY_VISIBILITY);
    setCreateError(null);
    setCreatedInvite(null);
    setCreateOpen(true);
  };

  return (
    <ScreenScrollView
      pushed
      avoidKeyboard
      refreshing={loading && members.length > 0}
      onRefresh={() => {
        void loadAll();
      }}
      contentContainerStyle={{ gap: 16 }}
    >
      <Stack.Screen
        options={{
          title: 'Família',
          headerRight: () => (
            <Button
              accessibilityLabel="Convidar familiar"
              icon="person-add-outline"
              size="icon"
              variant="ghost"
              onPress={openCreateInvite}
            />
          ),
        }}
      />

      {banner ? (
        <AlertBanner
          tone={banner.tone}
          message={banner.message}
          onDismiss={() => setBanner(null)}
        />
      ) : null}

      {loadError ? (
        <AlertBanner
          tone="error"
          message={loadError}
          actionLabel="Tentar novamente"
          onAction={() => void loadAll()}
        />
      ) : null}

      <SegmentedControl
        label="Seções da família"
        role="tab"
        value={tab}
        onValueChange={setTab}
        options={[
          { value: 'members', label: `Membros (${members.length})`, icon: 'people-outline' },
          {
            value: 'invites',
            label: pendingCount > 0 ? `Convites (${pendingCount})` : 'Convites',
            icon: 'mail-outline',
          },
        ]}
      />

      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Inserir código de convite recebido"
        onPress={() => {
          setAcceptError(null);
          setAcceptPreview(null);
          setAcceptOpen(true);
        }}
        style={({ pressed }) => ({
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          borderRadius: 14,
          borderWidth: StyleSheet.hairlineWidth,
          borderColor: colors.border,
          backgroundColor: colors.card,
          paddingHorizontal: 14,
          paddingVertical: 12,
          opacity: pressed ? 0.78 : 1,
        })}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
          <View
            style={{
              width: 34,
              height: 34,
              borderRadius: 10,
              backgroundColor: colors.surfaceSubtle,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Ionicons name="link-outline" size={17} color={colors.foreground} />
          </View>
          <View style={{ flex: 1, gap: 1 }}>
            <Text style={{ fontSize: 14, fontWeight: '600', color: colors.foreground }}>
              Recebeu um convite?
            </Text>
            <Text style={{ fontSize: 12, color: colors.mutedForeground }}>
              Toque para inserir o código ou link
            </Text>
          </View>
        </View>
        <Ionicons name="chevron-forward" size={16} color={colors.mutedForeground} />
      </Pressable>

      {loading ? (
        <View style={{ gap: DESIGN_TOKENS.spacing.sm }}>
          <SkeletonBox height={86} borderRadius={16} />
          <SkeletonBox height={86} borderRadius={16} />
        </View>
      ) : tab === 'members' ? (
        members.length === 0 ? (
          <EmptyState
            icon="people-outline"
            title="Nenhum familiar conectado"
            description="Toque no ícone de convite acima para compartilhar seu progresso com privacidade."
          />
        ) : (
          <View style={{ gap: 10 }}>
            {members.map((member) => (
              <Pressable
                key={member.memberUid}
                accessibilityRole="button"
                accessibilityLabel={`Ver progresso de ${member.displayName}`}
                onPress={() => void openDetail(member)}
                style={({ pressed }) => ({
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 12,
                  borderRadius: 16,
                  borderWidth: StyleSheet.hairlineWidth,
                  borderColor: colors.border,
                  backgroundColor: colors.card,
                  padding: 14,
                  opacity: pressed ? 0.78 : 1,
                })}
              >
                <View
                  style={{
                    width: 44,
                    height: 44,
                    borderRadius: 22,
                    backgroundColor: colors.secondary,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Text style={{ fontSize: 14, fontWeight: '700', color: colors.foreground }}>
                    {formatUserInitials(member.displayName, member.memberUid)}
                  </Text>
                </View>
                <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                  <View
                    style={{
                      flexDirection: 'row',
                      flexWrap: 'wrap',
                      alignItems: 'center',
                      gap: 6,
                    }}
                  >
                    <Text
                      numberOfLines={1}
                      style={{ fontSize: 15, fontWeight: '600', color: colors.foreground }}
                    >
                      {member.displayName}
                    </Text>
                    <Badge
                      label={formatRelationshipLabel(member.relationship, member.relationshipLabel)}
                      tone="secondary"
                    />
                  </View>
                  <Text numberOfLines={1} style={{ fontSize: 12, color: colors.mutedForeground }}>
                    Recebe: {formatVisibilitySummary(member.theirVisibility)}
                  </Text>
                </View>
                <Button
                  accessibilityLabel={`Opções de ${member.displayName}`}
                  icon="ellipsis-horizontal"
                  variant="ghost"
                  size="icon"
                  onPress={() => setActionMember(member)}
                />
              </Pressable>
            ))}
          </View>
        )
      ) : invites.length === 0 ? (
        <EmptyState
          icon="mail-outline"
          title="Nenhum convite enviado"
          description="Convites têm uso único e expiram em 7 dias."
        />
      ) : (
        <View style={{ gap: DESIGN_TOKENS.spacing.sm }}>
          {invites.map((invite) => (
            <Card key={invite.code} style={{ gap: DESIGN_TOKENS.spacing.sm }}>
              <View
                style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}
              >
                <Text
                  style={{
                    fontSize: 15,
                    fontWeight: '600',
                    color: colors.foreground,
                    fontVariant: ['tabular-nums'],
                  }}
                >
                  {invite.code}
                </Text>
                <Badge
                  label={FAMILY_INVITE_STATUS_LABELS[invite.status]}
                  tone={invite.status === 'pending' ? 'success' : 'muted'}
                />
                <Badge
                  label={formatRelationshipLabel(invite.relationship, invite.relationshipLabel)}
                  tone="secondary"
                />
              </View>
              <Text style={{ fontSize: 12, color: colors.mutedForeground }}>
                {formatVisibilitySummary(invite.visibility)} · válido até{' '}
                {formatShortDate(invite.expiresAt)}
              </Text>
              {invite.note ? (
                <Text style={{ fontSize: 12, color: colors.foreground }}>{invite.note}</Text>
              ) : null}
              {invite.status === 'pending' ? (
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  <Button
                    label="Copiar código"
                    icon="copy-outline"
                    variant="outline"
                    size="sm"
                    onPress={() =>
                      void copyTextWithFeedback(invite.code, 'Código do convite copiado.')
                    }
                  />
                  <Button
                    label="Copiar link"
                    icon="link-outline"
                    variant="outline"
                    size="sm"
                    onPress={() =>
                      void copyTextWithFeedback(
                        buildFamilyInviteUrl(getMobileWebBaseUrl(), invite.code),
                        'Link do convite copiado.',
                      )
                    }
                  />
                  <Button
                    label="Compartilhar"
                    icon="share-social-outline"
                    variant="outline"
                    size="sm"
                    onPress={() => void handleShareInvite(invite)}
                  />
                  <Button
                    label="Revogar"
                    variant="ghost"
                    size="sm"
                    onPress={() => confirmRevokeInvite(invite)}
                  />
                </View>
              ) : null}
            </Card>
          ))}
        </View>
      )}

      {/* Create invite sheet */}
      <Sheet open={createOpen} onClose={() => setCreateOpen(false)}>
        <ScrollView
          style={{ flexShrink: 1, minHeight: 0 }}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ gap: DESIGN_TOKENS.spacing.md, paddingBottom: 20 }}
        >
          <SheetHeader
            title={createdInvite ? 'Convite pronto!' : 'Convidar familiar'}
            onClose={() => setCreateOpen(false)}
          />
          {createdInvite ? (
            <>
              <Card>
                <Text style={{ fontSize: 12, color: colors.mutedForeground }}>Código único</Text>
                <Text
                  selectable
                  style={{
                    fontSize: 20,
                    fontWeight: '700',
                    color: colors.foreground,
                    marginTop: 4,
                  }}
                >
                  {createdInvite.code}
                </Text>
              </Card>
              <Button
                label="Copiar código"
                icon="copy-outline"
                variant="outline"
                fullWidth
                onPress={() =>
                  void copyTextWithFeedback(createdInvite.code, 'Código do convite copiado.')
                }
              />
              <Button
                label="Enviar convite"
                icon="share-social-outline"
                fullWidth
                onPress={() => void handleShareInvite(createdInvite)}
              />
              <Button
                label="Concluir"
                variant="outline"
                fullWidth
                onPress={() => setCreateOpen(false)}
              />
            </>
          ) : (
            <>
              {createError ? <AlertBanner tone="error" message={createError} /> : null}
              <Text style={{ fontSize: 13, fontWeight: '600', color: colors.foreground }}>
                Grau de parentesco
              </Text>
              <RelationshipPicker value={createRel} onChange={setCreateRel} />
              <InputField
                label="Rótulo personalizado (opcional)"
                value={createLabel}
                onChangeText={setCreateLabel}
                placeholder="Ex.: Esposa, Filho, Tia"
                maxLength={40}
              />
              <Text style={{ fontSize: 13, fontWeight: '600', color: colors.foreground }}>
                O que você compartilha
              </Text>
              <VisibilityToggleList
                value={createVis}
                onChange={setCreateVis}
                disabled={createPending}
              />
              <InputField
                label="Recado opcional"
                value={createNote}
                onChangeText={setCreateNote}
                placeholder="Vamos acompanhar juntos!"
                maxLength={160}
              />
              <AlertBanner
                tone="info"
                message="Notas pessoais, citações, anotações bíblicas e seu e-mail nunca são compartilhados."
              />
              <Button
                label={createPending ? 'Gerando…' : 'Gerar convite'}
                fullWidth
                disabled={createPending}
                onPress={() => void handleCreateInvite()}
              />
              <Button
                label="Cancelar"
                variant="ghost"
                fullWidth
                onPress={() => setCreateOpen(false)}
              />
            </>
          )}
        </ScrollView>
      </Sheet>

      {/* Accept invite sheet */}
      <Sheet open={acceptOpen} onClose={() => setAcceptOpen(false)}>
        <ScrollView
          style={{ flexShrink: 1, minHeight: 0 }}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ gap: DESIGN_TOKENS.spacing.md, paddingBottom: 20 }}
        >
          <SheetHeader title="Aceitar convite familiar" onClose={() => setAcceptOpen(false)} />
          {acceptError ? <AlertBanner tone="error" message={acceptError} /> : null}
          <InputField
            label="Código ou link do convite"
            value={acceptInput}
            onChangeText={setAcceptInput}
            placeholder="Cole o código ou link recebido"
            autoCapitalize="none"
          />
          <Button
            label={previewPending ? 'Validando…' : 'Validar convite'}
            variant="outline"
            fullWidth
            disabled={previewPending}
            onPress={() => void loadPreview(acceptInput)}
          />
          {acceptPreview ? (
            <>
              <Card>
                <Text style={{ fontSize: 15, fontWeight: '600', color: colors.foreground }}>
                  Convite de {acceptPreview.inviterDisplayName}
                </Text>
                <Text style={{ fontSize: 12, color: colors.mutedForeground, marginTop: 4 }}>
                  Compartilha com você: {formatVisibilitySummary(acceptPreview.inviterVisibility)}
                </Text>
                {acceptPreview.note ? (
                  <Text
                    style={{
                      fontSize: 12,
                      color: colors.mutedForeground,
                      fontStyle: 'italic',
                      marginTop: 4,
                    }}
                  >
                    “{acceptPreview.note}”
                  </Text>
                ) : null}
              </Card>
              <Text style={{ fontSize: 13, fontWeight: '600', color: colors.foreground }}>
                Como você classifica
              </Text>
              <RelationshipPicker value={acceptRel} onChange={setAcceptRel} />
              <InputField
                label="Rótulo (opcional)"
                value={acceptLabel}
                onChangeText={setAcceptLabel}
                placeholder="Ex.: Pai, Mãe, Irmão"
                maxLength={40}
              />
              <Text style={{ fontSize: 13, fontWeight: '600', color: colors.foreground }}>
                O que você compartilha de volta
              </Text>
              <VisibilityToggleList
                value={acceptVis}
                onChange={setAcceptVis}
                disabled={acceptPending}
              />
              <Button
                label={acceptPending ? 'Conectando…' : 'Aceitar e conectar'}
                fullWidth
                disabled={acceptPending}
                onPress={() => void handleAcceptInvite()}
              />
            </>
          ) : null}
          <Button label="Fechar" variant="ghost" fullWidth onPress={() => setAcceptOpen(false)} />
        </ScrollView>
      </Sheet>

      {/* Member action sheet */}
      <Sheet open={actionMember !== null} onClose={() => setActionMember(null)}>
        {actionMember ? (
          <View style={{ gap: 10, paddingBottom: 10 }}>
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
              }}
            >
              <Text
                numberOfLines={1}
                style={{ flex: 1, fontSize: 17, fontWeight: '700', color: colors.foreground }}
              >
                {actionMember.displayName}
              </Text>
              <Button
                size="icon"
                variant="ghost"
                icon="close"
                accessibilityLabel="Fechar opções do familiar"
                onPress={() => setActionMember(null)}
              />
            </View>
            <View
              style={{
                borderRadius: 16,
                borderWidth: StyleSheet.hairlineWidth,
                borderColor: colors.border,
                backgroundColor: colors.card,
                overflow: 'hidden',
              }}
            >
              <SettingsRow
                icon="eye-outline"
                title="Ver progresso"
                onPress={() => {
                  const target = actionMember;
                  setActionMember(null);
                  void openDetail(target);
                }}
              />
              <SettingsRow
                icon="options-outline"
                title="Editar permissões"
                subtitle={`Compartilha: ${formatVisibilitySummary(actionMember.myVisibility)}`}
                onPress={() => {
                  const target = actionMember;
                  setActionMember(null);
                  setEditingMember(target);
                  setEditRel(target.relationship);
                  setEditLabel(target.relationshipLabel ?? '');
                  setEditVis(target.myVisibility);
                  setEditError(null);
                }}
              />
              <SettingsRow
                icon="trash-outline"
                title="Remover familiar"
                destructive
                isLast
                onPress={() => {
                  const target = actionMember;
                  setActionMember(null);
                  confirmRemoveMember(target);
                }}
              />
            </View>
          </View>
        ) : null}
      </Sheet>

      {/* Edit permissions sheet */}
      <Sheet open={editingMember !== null} onClose={() => setEditingMember(null)}>
        <ScrollView
          style={{ flexShrink: 1, minHeight: 0 }}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ gap: DESIGN_TOKENS.spacing.md, paddingBottom: 20 }}
        >
          <SheetHeader
            title={`Permissões de ${editingMember?.displayName ?? ''}`}
            onClose={() => setEditingMember(null)}
          />
          {editError ? <AlertBanner tone="error" message={editError} /> : null}
          <Text style={{ fontSize: 13, fontWeight: '600', color: colors.foreground }}>
            Grau de parentesco
          </Text>
          <RelationshipPicker value={editRel} onChange={setEditRel} />
          <InputField
            label="Rótulo (opcional)"
            value={editLabel}
            onChangeText={setEditLabel}
            placeholder="Ex.: Esposa, Filho"
            maxLength={40}
          />
          <Text style={{ fontSize: 13, fontWeight: '600', color: colors.foreground }}>
            O que você compartilha
          </Text>
          <VisibilityToggleList value={editVis} onChange={setEditVis} disabled={editPending} />
          <Button
            label={editPending ? 'Salvando…' : 'Salvar alterações'}
            fullWidth
            disabled={editPending}
            onPress={() => void handleSaveEdit()}
          />
          <Button
            label="Cancelar"
            variant="ghost"
            fullWidth
            onPress={() => setEditingMember(null)}
          />
        </ScrollView>
      </Sheet>

      {/* Member detail sheet */}
      <Sheet open={detailMember !== null} onClose={() => setDetailMember(null)}>
        <ScrollView
          style={{ flexShrink: 1, minHeight: 0 }}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ gap: DESIGN_TOKENS.spacing.md, paddingBottom: 20 }}
        >
          {detailMember ? (
            <>
              <SheetHeader title={detailMember.displayName} onClose={() => setDetailMember(null)} />
              <View style={{ gap: 6 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Badge
                    label={formatRelationshipLabel(
                      detailMember.relationship,
                      detailMember.relationshipLabel,
                    )}
                    tone="secondary"
                  />
                </View>
                <Text style={{ fontSize: 12, color: colors.mutedForeground }}>
                  Compartilhado com você: {formatVisibilitySummary(detailMember.theirVisibility)}
                </Text>
                <Button
                  label="Editar permissões"
                  icon="settings-outline"
                  variant="outline"
                  size="sm"
                  style={{ alignSelf: 'flex-start', marginTop: 4 }}
                  onPress={() => {
                    const target = detailMember;
                    setDetailMember(null);
                    setEditingMember(target);
                    setEditVis(target.myVisibility);
                    setEditError(null);
                  }}
                />
              </View>

              {detailError ? <AlertBanner tone="error" message={detailError} /> : null}

              {detailLoading ? (
                <View style={{ gap: 8 }}>
                  <SkeletonBox height={80} />
                  <SkeletonBox height={80} />
                </View>
              ) : detailOverview ? (
                <View style={{ gap: DESIGN_TOKENS.spacing.sm }}>
                  {detailOverview.bible ? (
                    <Card style={{ gap: 6 }}>
                      <Text style={{ fontSize: 13, fontWeight: '600', color: colors.foreground }}>
                        Bíblia — {detailOverview.bible.chaptersRead}/{TOTAL_BIBLE_CHAPTERS} cap.
                      </Text>
                      <ProgressBar
                        label="Progresso da Bíblia do familiar"
                        value={Math.round(
                          (detailOverview.bible.chaptersRead / TOTAL_BIBLE_CHAPTERS) * 100,
                        )}
                        tone="success"
                      />
                    </Card>
                  ) : (
                    <Card subtle>
                      <Text style={{ fontSize: 12, color: colors.mutedForeground }}>
                        Bíblia · Não compartilhado
                      </Text>
                    </Card>
                  )}
                  {detailOverview.books ? (
                    <Card>
                      <Text style={{ fontSize: 13, fontWeight: '600', color: colors.foreground }}>
                        Livros
                      </Text>
                      <Text style={{ fontSize: 12, color: colors.mutedForeground, marginTop: 2 }}>
                        {detailOverview.books.completed} concluídos ·{' '}
                        {detailOverview.books.inProgress} lendo ·{' '}
                        {detailOverview.books.pagesReadTotal.toLocaleString('pt-BR')} págs.
                      </Text>
                    </Card>
                  ) : (
                    <Card subtle>
                      <Text style={{ fontSize: 12, color: colors.mutedForeground }}>
                        Livros · Não compartilhado
                      </Text>
                    </Card>
                  )}
                  {detailOverview.media ? (
                    <Card>
                      <Text style={{ fontSize: 13, fontWeight: '600', color: colors.foreground }}>
                        Filmes & Séries
                      </Text>
                      <Text style={{ fontSize: 12, color: colors.mutedForeground, marginTop: 2 }}>
                        {detailOverview.media.moviesCount !== null
                          ? `${detailOverview.media.moviesCount} filmes`
                          : 'Filmes privados'}
                        {' · '}
                        {detailOverview.media.seriesCount !== null
                          ? `${detailOverview.media.seriesCount} séries`
                          : 'Séries privadas'}
                      </Text>
                    </Card>
                  ) : (
                    <Card subtle>
                      <Text style={{ fontSize: 12, color: colors.mutedForeground }}>
                        Filmes & Séries · Não compartilhado
                      </Text>
                    </Card>
                  )}
                  {detailOverview.reading ? (
                    <Card>
                      <Text style={{ fontSize: 13, fontWeight: '600', color: colors.foreground }}>
                        Sequência: {detailOverview.reading.currentStreakDays} dias
                      </Text>
                      <Text style={{ fontSize: 12, color: colors.mutedForeground, marginTop: 2 }}>
                        Recorde: {detailOverview.reading.longestStreakDays} dias ·{' '}
                        {detailOverview.reading.weeklyPagesRead} págs. na semana
                      </Text>
                    </Card>
                  ) : (
                    <Card subtle>
                      <Text style={{ fontSize: 12, color: colors.mutedForeground }}>
                        Sequência de leitura · Não compartilhado
                      </Text>
                    </Card>
                  )}
                </View>
              ) : null}

              {detailMember.theirVisibility.shareBooks ||
              detailMember.theirVisibility.shareMovies ||
              detailMember.theirVisibility.shareSeries ? (
                <>
                  <FilterList>
                    {detailMember.theirVisibility.shareBooks ? (
                      <FilterChip
                        label="Livros"
                        active={detailType === 'book'}
                        onPress={() => setDetailType('book')}
                      />
                    ) : null}
                    {detailMember.theirVisibility.shareMovies ? (
                      <FilterChip
                        label="Filmes"
                        active={detailType === 'movie'}
                        onPress={() => setDetailType('movie')}
                      />
                    ) : null}
                    {detailMember.theirVisibility.shareSeries ? (
                      <FilterChip
                        label="Séries"
                        active={detailType === 'series'}
                        onPress={() => setDetailType('series')}
                      />
                    ) : null}
                  </FilterList>

                  {detailItemsError ? (
                    <AlertBanner
                      tone="error"
                      message={detailItemsError}
                      actionLabel="Tentar novamente"
                      onAction={() => {
                        if (detailMember) {
                          void loadDetailItems(detailMember, detailType);
                        }
                      }}
                    />
                  ) : null}

                  {detailItemsLoading && detailItems.length === 0 ? (
                    <SkeletonBox height={72} />
                  ) : detailItems.length === 0 ? (
                    <Text style={{ fontSize: 12, color: colors.mutedForeground }}>
                      Nenhum item compartilhado nesta categoria.
                    </Text>
                  ) : (
                    <View style={{ gap: 6 }}>
                      {detailItems.map((item) => {
                        const progress =
                          item.type === 'book' && item.bookDetails
                            ? `${item.bookDetails.currentPage}/${item.bookDetails.totalPages} págs.`
                            : item.type === 'series' && item.mediaDetails
                              ? (() => {
                                  const pos = formatSeriesPosition(item.mediaDetails);
                                  return pos.badge ?? pos.progressLabel;
                                })()
                              : null;
                        return (
                          <Card
                            key={item.id}
                            style={{
                              flexDirection: 'row',
                              alignItems: 'center',
                              gap: 10,
                              padding: 10,
                            }}
                          >
                            <MobileCover
                              coverUrl={item.coverUrl}
                              title={item.title}
                              type={item.type}
                              width={38}
                              height={54}
                            />
                            <View style={{ flex: 1, gap: 2 }}>
                              <Text
                                numberOfLines={2}
                                style={{
                                  fontSize: 14,
                                  fontWeight: '600',
                                  color: colors.foreground,
                                }}
                              >
                                {item.title}
                              </Text>
                              <Text style={{ fontSize: 12, color: colors.mutedForeground }}>
                                {STATUS_LABELS[item.status]}
                                {progress ? ` · ${progress}` : ''}
                                {item.rating ? ` · ★ ${item.rating}` : ''}
                              </Text>
                            </View>
                          </Card>
                        );
                      })}
                      {detailNextCursor ? (
                        <Button
                          label={detailItemsLoading ? 'Carregando...' : 'Carregar mais'}
                          variant="outline"
                          disabled={detailItemsLoading}
                          onPress={() => {
                            if (detailMember && detailNextCursor) {
                              void loadDetailItems(detailMember, detailType, detailNextCursor);
                            }
                          }}
                        />
                      ) : null}
                    </View>
                  )}
                </>
              ) : null}

              <Button
                label="Fechar"
                variant="outline"
                fullWidth
                onPress={() => setDetailMember(null)}
              />
            </>
          ) : null}
        </ScrollView>
      </Sheet>
    </ScreenScrollView>
  );
}
