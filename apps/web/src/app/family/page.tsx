'use client';

import type { components } from '@bookself/api-client';
import {
  buildFamilyInviteUrl,
  DEFAULT_FAMILY_VISIBILITY,
  extractApiErrorMessage,
  extractFamilyInviteCode,
  FAMILY_INVITE_STATUS_LABELS,
  FAMILY_RELATIONSHIP_LABELS,
  FAMILY_RELATIONSHIPS,
  type FamilyRelationship,
  type FamilyVisibility,
  formatRelationshipLabel,
  formatUserInitials,
  formatVisibilitySummary,
  isAbortError,
} from '@bookself/shared';
import {
  Check,
  Copy,
  Eye,
  Link2,
  Loader2,
  MailPlus,
  Settings2,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useEffect, useState } from 'react';
import { MemberDetailView } from '@/components/family/member-detail-view';
import { VisibilitySwitches } from '@/components/family/visibility-switches';
import { ActionFeedbackBanner } from '@/components/ui/action-feedback-banner';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PageHeader } from '@/components/ui/page-header';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  FamilyInvitesSkeleton,
  FamilyMemberListSkeleton,
  PageSkeleton,
} from '@/components/ui/page-skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { createWebApiClient } from '@/lib/api';
import { useAuth } from '@/lib/auth-provider';

type FamilyMember = components['schemas']['FamilyMember'];
type FamilyInvite = components['schemas']['FamilyInvite'];
type FamilyInvitePreview = components['schemas']['FamilyInvitePreview'];

function formatShortDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short' }).format(date);
}

function FamilyPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const inviteParam = searchParams.get('invite');
  const memberParam = searchParams.get('member');
  const { getToken } = useAuth();

  const [members, setMembers] = useState<FamilyMember[]>([]);
  const [invites, setInvites] = useState<FamilyInvite[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'members' | 'invites'>('members');
  const [selectedMemberUid, setSelectedMemberUid] = useState<string | null>(memberParam);
  const [feedback, setFeedback] = useState<{
    tone: 'success' | 'error' | 'info' | 'warning';
    message: string;
  } | null>(null);

  // Create invite dialog state
  const [createOpen, setCreateOpen] = useState(false);
  const [createRel, setCreateRel] = useState<FamilyRelationship>('spouse');
  const [createLabel, setCreateLabel] = useState('');
  const [createNote, setCreateNote] = useState('');
  const [createVisibility, setCreateVisibility] =
    useState<FamilyVisibility>(DEFAULT_FAMILY_VISIBILITY);
  const [createPending, setCreatePending] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [createdInvite, setCreatedInvite] = useState<FamilyInvite | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Accept invite dialog state
  const [acceptOpen, setAcceptOpen] = useState(false);
  const [acceptInput, setAcceptInput] = useState('');
  const [acceptPreview, setAcceptPreview] = useState<FamilyInvitePreview | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [acceptRel, setAcceptRel] = useState<FamilyRelationship>('relative');
  const [acceptLabel, setAcceptLabel] = useState('');
  const [acceptVisibility, setAcceptVisibility] =
    useState<FamilyVisibility>(DEFAULT_FAMILY_VISIBILITY);
  const [acceptPending, setAcceptPending] = useState(false);
  const [acceptError, setAcceptError] = useState<string | null>(null);

  // Edit member dialog state
  const [editingMember, setEditingMember] = useState<FamilyMember | null>(null);
  const [editRel, setEditRel] = useState<FamilyRelationship>('relative');
  const [editLabel, setEditLabel] = useState('');
  const [editVisibility, setEditVisibility] = useState<FamilyVisibility>(DEFAULT_FAMILY_VISIBILITY);
  const [editPending, setEditPending] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  // Confirmations
  const [removingMember, setRemovingMember] = useState<FamilyMember | null>(null);
  const [removePending, setRemovePending] = useState(false);
  const [removeError, setRemoveError] = useState<string | null>(null);
  const [revokingInvite, setRevokingInvite] = useState<FamilyInvite | null>(null);
  const [revokePending, setRevokePending] = useState(false);
  const [revokeError, setRevokeError] = useState<string | null>(null);

  const loadAll = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      setLoadError(null);
      try {
        const api = createWebApiClient(getToken);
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
    [getToken],
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadAll(controller.signal);
    return () => {
      controller.abort();
    };
  }, [loadAll]);

  useEffect(() => {
    if (memberParam) {
      setSelectedMemberUid(memberParam);
    }
  }, [memberParam]);

  const loadInvitePreview = useCallback(
    async (rawInput: string) => {
      const code = extractFamilyInviteCode(rawInput);
      if (!code) {
        setAcceptError('Cole o código ou link completo do convite.');
        return;
      }
      setPreviewLoading(true);
      setAcceptError(null);
      setAcceptPreview(null);
      try {
        const api = createWebApiClient(getToken);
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
        setAcceptVisibility(DEFAULT_FAMILY_VISIBILITY);
      } catch (err) {
        setAcceptError(
          err instanceof Error ? err.message : 'Não foi possível validar esse convite.',
        );
      } finally {
        setPreviewLoading(false);
      }
    },
    [getToken],
  );

  // Auto-open invite dialog when arriving from a shared invite link (?invite=<code>).
  useEffect(() => {
    if (!inviteParam) return;
    setAcceptInput(inviteParam);
    setAcceptOpen(true);
    void loadInvitePreview(inviteParam);
  }, [inviteParam, loadInvitePreview]);

  const copyToClipboard = useCallback(async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2000);
    } catch {
      setFeedback({ tone: 'warning', message: 'Não foi possível copiar automaticamente.' });
    }
  }, []);

  const openCreateDialog = () => {
    setCreateRel('spouse');
    setCreateLabel('');
    setCreateNote('');
    setCreateVisibility(DEFAULT_FAMILY_VISIBILITY);
    setCreateError(null);
    setCreatedInvite(null);
    setCreateOpen(true);
  };

  const handleCreateInvite = async () => {
    setCreatePending(true);
    setCreateError(null);
    try {
      const api = createWebApiClient(getToken);
      const { data, error } = await api.POST('/v1/family/invites', {
        body: {
          relationship: createRel,
          relationshipLabel: createLabel.trim() || null,
          visibility: createVisibility,
          note: createNote.trim(),
        },
      });
      if (error || !data) {
        setCreateError(extractApiErrorMessage(error, 'Não foi possível criar o convite.'));
        return;
      }
      setCreatedInvite(data);
      setInvites((prev) => [data, ...prev]);
      setActiveTab('invites');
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
      const api = createWebApiClient(getToken);
      const { data, error } = await api.POST('/v1/family/invites/{code}/accept', {
        params: { path: { code: acceptPreview.code } },
        body: {
          relationship: acceptRel,
          relationshipLabel: acceptLabel.trim() || null,
          visibility: acceptVisibility,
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
      setActiveTab('members');
      setFeedback({
        tone: 'success',
        message: `${data.displayName} foi adicionado à sua família com sucesso.`,
      });
      if (inviteParam) {
        router.replace('/family');
      }
    } catch (err) {
      setAcceptError(err instanceof Error ? err.message : 'Não foi possível aceitar o convite.');
    } finally {
      setAcceptPending(false);
    }
  };

  const openEditMember = (member: FamilyMember) => {
    setEditingMember(member);
    setEditRel(member.relationship);
    setEditLabel(member.relationshipLabel ?? '');
    setEditVisibility(member.myVisibility);
    setEditError(null);
  };

  const handleSaveMember = async () => {
    if (!editingMember) return;
    setEditPending(true);
    setEditError(null);
    try {
      const api = createWebApiClient(getToken);
      const { data, error } = await api.PATCH('/v1/family/members/{memberUid}', {
        params: { path: { memberUid: editingMember.memberUid } },
        body: {
          relationship: editRel,
          relationshipLabel: editLabel.trim() || null,
          visibility: editVisibility,
        },
      });
      if (error || !data) {
        setEditError(extractApiErrorMessage(error, 'Falha ao atualizar permissões.'));
        return;
      }
      setMembers((prev) => prev.map((m) => (m.memberUid === data.memberUid ? data : m)));
      setEditingMember(null);
      setFeedback({
        tone: 'success',
        message: `Permissões de ${data.displayName} atualizadas.`,
      });
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'Falha ao atualizar permissões.');
    } finally {
      setEditPending(false);
    }
  };

  const handleRemoveMember = async () => {
    if (!removingMember) return;
    setRemovePending(true);
    setRemoveError(null);
    try {
      const api = createWebApiClient(getToken);
      const { error } = await api.DELETE('/v1/family/members/{memberUid}', {
        params: { path: { memberUid: removingMember.memberUid } },
      });
      if (error) {
        setRemoveError(extractApiErrorMessage(error, 'Falha ao remover familiar.'));
        return;
      }
      setMembers((prev) => prev.filter((m) => m.memberUid !== removingMember.memberUid));
      if (selectedMemberUid === removingMember.memberUid) {
        setSelectedMemberUid(null);
      }
      setFeedback({
        tone: 'info',
        message: `Compartilhamento com ${removingMember.displayName} encerrado.`,
      });
      setRemovingMember(null);
    } catch (err) {
      setRemoveError(err instanceof Error ? err.message : 'Falha ao remover familiar.');
    } finally {
      setRemovePending(false);
    }
  };

  const handleRevokeInvite = async () => {
    if (!revokingInvite) return;
    setRevokePending(true);
    setRevokeError(null);
    try {
      const api = createWebApiClient(getToken);
      const { error } = await api.DELETE('/v1/family/invites/{code}', {
        params: { path: { code: revokingInvite.code } },
      });
      if (error) {
        setRevokeError(extractApiErrorMessage(error, 'Falha ao revogar convite.'));
        return;
      }
      setInvites((prev) =>
        prev.map((inv) => (inv.code === revokingInvite.code ? { ...inv, status: 'revoked' } : inv)),
      );
      setFeedback({ tone: 'info', message: 'Convite revogado.' });
      setRevokingInvite(null);
    } catch (err) {
      setRevokeError(err instanceof Error ? err.message : 'Falha ao revogar convite.');
    } finally {
      setRevokePending(false);
    }
  };

  const selectedMember = members.find((m) => m.memberUid === selectedMemberUid) ?? null;
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const pendingInvitesCount = invites.filter((i) => i.status === 'pending').length;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Família"
        description="Compartilhe leitura, Bíblia, filmes e séries apenas com quem você convidar. Sem perfis públicos nem feed."
        actions={
          <>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="whitespace-nowrap"
              onClick={() => {
                setAcceptError(null);
                setAcceptPreview(null);
                setAcceptOpen(true);
              }}
            >
              <Link2 aria-hidden="true" className="h-4 w-4" />
              <span>Usar código</span>
            </Button>
            <Button
              type="button"
              size="sm"
              className="whitespace-nowrap"
              onClick={openCreateDialog}
            >
              <UserPlus aria-hidden="true" className="h-4 w-4" />
              <span>Convidar</span>
            </Button>
          </>
        }
      />

      {feedback ? (
        <ActionFeedbackBanner
          tone={feedback.tone}
          message={feedback.message}
          onDismiss={() => setFeedback(null)}
        />
      ) : null}

      {loadError ? (
        <Alert tone="error">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>{loadError}</span>
            <Button type="button" size="sm" variant="outline" onClick={() => void loadAll()}>
              Tentar novamente
            </Button>
          </div>
        </Alert>
      ) : null}

      {selectedMember ? (
        <MemberDetailView
          key={selectedMember.memberUid}
          member={selectedMember}
          getToken={getToken}
          onBack={() => {
            setSelectedMemberUid(null);
            if (memberParam) router.replace('/family');
          }}
          onEditPermissions={openEditMember}
        />
      ) : (
        <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as 'members' | 'invites')}>
          <TabsList>
            <TabsTrigger value="members">Membros ({members.length})</TabsTrigger>
            <TabsTrigger value="invites">
              Convites{pendingInvitesCount > 0 ? ` (${pendingInvitesCount})` : ''}
            </TabsTrigger>
          </TabsList>

          <TabsContent value="members" className="mt-4">
            {loading ? (
              <div aria-busy="true">
                <p role="status" aria-live="polite" className="sr-only">
                  Carregando membros da família…
                </p>
                <FamilyMemberListSkeleton count={2} />
              </div>
            ) : members.length === 0 ? (
              <EmptyState
                icon={Users}
                title="Nenhum familiar conectado ainda"
                description="Gere um convite único, defina o grau de parentesco e escolha exatamente o que deseja compartilhar. Suas notas pessoais e citações nunca são expostas."
                action={
                  <Button type="button" size="sm" onClick={openCreateDialog}>
                    <MailPlus aria-hidden="true" className="h-4 w-4" />
                    <span>Criar primeiro convite</span>
                  </Button>
                }
              />
            ) : (
              <div className="space-y-3">
                {members.map((member) => {
                  const relLabel = formatRelationshipLabel(
                    member.relationship,
                    member.relationshipLabel,
                  );
                  return (
                    <Card key={member.memberUid} className="border-border bg-card shadow-none">
                      <CardContent className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between">
                        <div className="flex min-w-0 items-start gap-3">
                          <span
                            aria-hidden="true"
                            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-secondary text-sm font-semibold text-foreground"
                          >
                            {formatUserInitials(member.displayName, member.memberUid)}
                          </span>
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="truncate text-sm font-semibold text-foreground">
                                {member.displayName}
                              </p>
                              <Badge variant="secondary">{relLabel}</Badge>
                            </div>
                            <p className="text-xs text-muted-foreground">
                              Você compartilha: {formatVisibilitySummary(member.myVisibility)}
                            </p>
                            <p className="text-xs text-muted-foreground">
                              Compartilha com você:{' '}
                              {formatVisibilitySummary(member.theirVisibility)}
                            </p>
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
                          <Button
                            type="button"
                            size="sm"
                            variant="default"
                            onClick={() => setSelectedMemberUid(member.memberUid)}
                          >
                            <Eye aria-hidden="true" className="h-4 w-4" />
                            <span>Ver progresso</span>
                          </Button>
                          <Button
                            type="button"
                            size="icon"
                            variant="outline"
                            aria-label={`Editar permissões de ${member.displayName}`}
                            title="Editar permissões"
                            onClick={() => openEditMember(member)}
                          >
                            <Settings2 aria-hidden="true" className="h-4 w-4" />
                          </Button>
                          <Button
                            type="button"
                            size="icon"
                            variant="outline"
                            aria-label={`Remover ${member.displayName}`}
                            title="Remover vínculo"
                            onClick={() => {
                              setRemoveError(null);
                              setRemovingMember(member);
                            }}
                          >
                            <Trash2 aria-hidden="true" className="h-4 w-4 text-destructive" />
                          </Button>
                        </div>
                      </CardContent>
                    </Card>
                  );
                })}
              </div>
            )}
          </TabsContent>

          <TabsContent value="invites" className="mt-4">
            {loading ? (
              <div aria-busy="true">
                <p role="status" aria-live="polite" className="sr-only">
                  Carregando convites…
                </p>
                <FamilyInvitesSkeleton />
              </div>
            ) : invites.length === 0 ? (
              <EmptyState
                icon={MailPlus}
                title="Nenhum convite enviado"
                description="Convites têm uso único e expiram automaticamente em 7 dias."
                action={
                  <Button type="button" size="sm" onClick={openCreateDialog}>
                    <UserPlus aria-hidden="true" className="h-4 w-4" />
                    <span>Convidar familiar</span>
                  </Button>
                }
              />
            ) : (
              <div className="space-y-3">
                {invites.map((invite) => {
                  const link = origin ? buildFamilyInviteUrl(origin, invite.code) : invite.code;
                  const relLabel = formatRelationshipLabel(
                    invite.relationship,
                    invite.relationshipLabel,
                  );
                  const isPending = invite.status === 'pending';
                  return (
                    <Card key={invite.code} className="border-border bg-card shadow-none">
                      <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-sm font-semibold text-foreground">
                              {invite.code}
                            </span>
                            <Badge variant={isPending ? 'default' : 'outline'}>
                              {FAMILY_INVITE_STATUS_LABELS[invite.status]}
                            </Badge>
                            <Badge variant="secondary">{relLabel}</Badge>
                          </div>
                          <p className="text-xs text-muted-foreground">
                            {formatVisibilitySummary(invite.visibility)} · válido até{' '}
                            {formatShortDate(invite.expiresAt)}
                          </p>
                          {invite.note ? (
                            <p className="text-xs text-muted-foreground">“{invite.note}”</p>
                          ) : null}
                        </div>
                        {isPending ? (
                          <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => void copyToClipboard(link, `link-${invite.code}`)}
                            >
                              {copiedKey === `link-${invite.code}` ? (
                                <Check aria-hidden="true" className="h-4 w-4 text-success" />
                              ) : (
                                <Copy aria-hidden="true" className="h-4 w-4" />
                              )}
                              <span>
                                {copiedKey === `link-${invite.code}` ? 'Copiado' : 'Copiar link'}
                              </span>
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              onClick={() => {
                                setRevokeError(null);
                                setRevokingInvite(invite);
                              }}
                            >
                              Revogar
                            </Button>
                          </div>
                        ) : null}
                      </CardContent>
                    </Card>
                  );
                })}
              </div>
            )}
          </TabsContent>
        </Tabs>
      )}

      {/* Create invite dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-w-2xl gap-4 sm:p-5">
          <DialogHeader>
            <DialogTitle>{createdInvite ? 'Convite pronto!' : 'Convidar familiar'}</DialogTitle>
            <DialogDescription>
              {createdInvite
                ? 'Envie o link ou o código abaixo para a pessoa aceitar. O convite é de uso único e expira em 7 dias.'
                : 'Escolha o parentesco e exatamente quais categorias deseja compartilhar.'}
            </DialogDescription>
          </DialogHeader>

          {createdInvite ? (
            <div className="space-y-4">
              <div className="space-y-1.5 rounded-xl border border-border bg-surface-subtle p-4">
                <p className="text-xs text-muted-foreground">Código do convite</p>
                <p className="break-all font-mono text-lg font-semibold text-foreground">
                  {createdInvite.code}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  className="flex-1"
                  onClick={() =>
                    void copyToClipboard(
                      origin
                        ? buildFamilyInviteUrl(origin, createdInvite.code)
                        : createdInvite.code,
                      'created-link',
                    )
                  }
                >
                  {copiedKey === 'created-link' ? (
                    <Check aria-hidden="true" className="h-4 w-4" />
                  ) : (
                    <Copy aria-hidden="true" className="h-4 w-4" />
                  )}
                  <span>{copiedKey === 'created-link' ? 'Link copiado' : 'Copiar link'}</span>
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => void copyToClipboard(createdInvite.code, 'created-code')}
                >
                  <span>{copiedKey === 'created-code' ? 'Copiado' : 'Copiar código'}</span>
                </Button>
              </div>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
                  Concluir
                </Button>
              </DialogFooter>
            </div>
          ) : (
            <div className="space-y-3">
              {createError ? (
                <Alert tone="error">
                  <p>{createError}</p>
                </Alert>
              ) : null}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="invite-rel">Grau de parentesco</Label>
                  <Select
                    value={createRel}
                    onValueChange={(v) => setCreateRel(v as FamilyRelationship)}
                  >
                    <SelectTrigger id="invite-rel">
                      <SelectValue placeholder="Selecione" />
                    </SelectTrigger>
                    <SelectContent>
                      {FAMILY_RELATIONSHIPS.map((rel) => (
                        <SelectItem key={rel} value={rel}>
                          {FAMILY_RELATIONSHIP_LABELS[rel]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="invite-label">Rótulo (opcional)</Label>
                  <Input
                    id="invite-label"
                    value={createLabel}
                    onChange={(e) => setCreateLabel(e.target.value)}
                    placeholder="Ex.: Esposa, Filho, Tia"
                    maxLength={40}
                    className="text-base sm:text-sm"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label>O que você compartilha</Label>
                <VisibilitySwitches
                  idPrefix="create-vis"
                  value={createVisibility}
                  onChange={setCreateVisibility}
                  disabled={createPending}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="invite-note">Recado opcional</Label>
                <Textarea
                  id="invite-note"
                  value={createNote}
                  onChange={(e) => setCreateNote(e.target.value)}
                  placeholder="Ex.: Vamos acompanhar o plano de leitura juntos!"
                  maxLength={160}
                  rows={2}
                  className="min-h-[56px] text-base sm:text-sm"
                />
              </div>

              <div className="flex items-center gap-2 rounded-lg bg-surface-subtle px-3 py-2 text-xs text-muted-foreground">
                <ShieldCheck aria-hidden="true" className="h-4 w-4 shrink-0 text-success" />
                <span>
                  Notas pessoais, citações de livros, anotações bíblicas e seu e-mail nunca são
                  compartilhados.
                </span>
              </div>

              <DialogFooter className="pt-1">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setCreateOpen(false)}
                  disabled={createPending}
                >
                  Cancelar
                </Button>
                <Button
                  type="button"
                  onClick={() => void handleCreateInvite()}
                  disabled={createPending}
                >
                  {createPending ? (
                    <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
                  ) : null}
                  <span>Gerar convite</span>
                </Button>
              </DialogFooter>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Accept invite dialog */}
      <Dialog open={acceptOpen} onOpenChange={setAcceptOpen}>
        <DialogContent className="max-w-2xl gap-4 sm:p-5">
          <DialogHeader>
            <DialogTitle>Aceitar convite familiar</DialogTitle>
            <DialogDescription>
              Cole o código ou link recebido e escolha o que você também quer compartilhar de volta.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3">
            {acceptError ? (
              <Alert tone="error">
                <p>{acceptError}</p>
              </Alert>
            ) : null}

            <div className="flex gap-2">
              <div className="min-w-0 flex-1">
                <Input
                  id="accept-code"
                  aria-label="Código ou link do convite"
                  value={acceptInput}
                  onChange={(e) => setAcceptInput(e.target.value)}
                  placeholder="Cole o código ou link /family?invite=..."
                  className="text-base sm:text-sm"
                />
              </div>
              <Button
                type="button"
                variant="outline"
                disabled={previewLoading}
                onClick={() => void loadInvitePreview(acceptInput)}
              >
                {previewLoading ? (
                  <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
                ) : (
                  'Validar'
                )}
              </Button>
            </div>

            {acceptPreview ? (
              <div className="space-y-3">
                <div className="space-y-1 rounded-xl border border-border bg-surface-subtle px-3.5 py-2.5">
                  <p className="text-sm font-semibold text-foreground">
                    Convite de {acceptPreview.inviterDisplayName}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Compartilha com você: {formatVisibilitySummary(acceptPreview.inviterVisibility)}
                  </p>
                  {acceptPreview.note ? (
                    <p className="text-xs italic text-muted-foreground">“{acceptPreview.note}”</p>
                  ) : null}
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="accept-rel">Como você classifica</Label>
                    <Select
                      value={acceptRel}
                      onValueChange={(v) => setAcceptRel(v as FamilyRelationship)}
                    >
                      <SelectTrigger id="accept-rel">
                        <SelectValue placeholder="Selecione" />
                      </SelectTrigger>
                      <SelectContent>
                        {FAMILY_RELATIONSHIPS.map((rel) => (
                          <SelectItem key={rel} value={rel}>
                            {FAMILY_RELATIONSHIP_LABELS[rel]}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="accept-label">Rótulo (opcional)</Label>
                    <Input
                      id="accept-label"
                      value={acceptLabel}
                      onChange={(e) => setAcceptLabel(e.target.value)}
                      placeholder="Ex.: Pai, Mãe, Irmão"
                      maxLength={40}
                      className="text-base sm:text-sm"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label>O que você compartilha de volta</Label>
                  <VisibilitySwitches
                    idPrefix="accept-vis"
                    value={acceptVisibility}
                    onChange={setAcceptVisibility}
                    disabled={acceptPending}
                  />
                </div>
              </div>
            ) : null}

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setAcceptOpen(false)}
                disabled={acceptPending}
              >
                Cancelar
              </Button>
              <Button
                type="button"
                onClick={() => void handleAcceptInvite()}
                disabled={!acceptPreview || acceptPending}
              >
                {acceptPending ? (
                  <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
                ) : null}
                <span>Aceitar e conectar</span>
              </Button>
            </DialogFooter>
          </div>
        </DialogContent>
      </Dialog>

      {/* Edit member permissions dialog */}
      <Dialog
        open={editingMember !== null}
        onOpenChange={(open) => !open && setEditingMember(null)}
      >
        <DialogContent className="max-w-2xl gap-4 sm:p-5">
          <DialogHeader>
            <DialogTitle>Permissões de {editingMember?.displayName}</DialogTitle>
            <DialogDescription>
              Alterações na visualização passam a valer imediatamente para esta pessoa.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3">
            {editError ? (
              <Alert tone="error">
                <p>{editError}</p>
              </Alert>
            ) : null}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="edit-rel">Grau de parentesco</Label>
                <Select value={editRel} onValueChange={(v) => setEditRel(v as FamilyRelationship)}>
                  <SelectTrigger id="edit-rel">
                    <SelectValue placeholder="Selecione" />
                  </SelectTrigger>
                  <SelectContent>
                    {FAMILY_RELATIONSHIPS.map((rel) => (
                      <SelectItem key={rel} value={rel}>
                        {FAMILY_RELATIONSHIP_LABELS[rel]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="edit-label">Rótulo (opcional)</Label>
                <Input
                  id="edit-label"
                  value={editLabel}
                  onChange={(e) => setEditLabel(e.target.value)}
                  placeholder="Ex.: Esposa, Filho"
                  maxLength={40}
                  className="text-base sm:text-sm"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label>O que você compartilha</Label>
              <VisibilitySwitches
                idPrefix="edit-vis"
                value={editVisibility}
                onChange={setEditVisibility}
                disabled={editPending}
              />
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setEditingMember(null)}
                disabled={editPending}
              >
                Cancelar
              </Button>
              <Button type="button" onClick={() => void handleSaveMember()} disabled={editPending}>
                {editPending ? (
                  <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
                ) : null}
                <span>Salvar alterações</span>
              </Button>
            </DialogFooter>
          </div>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={removingMember !== null}
        copy={
          removingMember
            ? {
                title: `Remover ${removingMember.displayName}?`,
                targetName: removingMember.displayName,
                description:
                  'O vínculo será encerrado para ambos e nenhum dos dois poderá ver o progresso do outro até um novo convite.',
                details: [
                  'O acesso ao progresso compartilhado é revogado imediatamente.',
                  'Suas leituras, notas e livros pessoais permanecem intactos.',
                ],
                confirmLabel: 'Remover vínculo',
                pendingLabel: 'Removendo…',
                cancelLabel: 'Cancelar',
                tone: 'destructive',
              }
            : null
        }
        pending={removePending}
        error={removeError}
        onCancel={() => setRemovingMember(null)}
        onConfirm={handleRemoveMember}
      />

      <ConfirmDialog
        open={revokingInvite !== null}
        copy={
          revokingInvite
            ? {
                title: 'Revogar convite?',
                targetName: revokingInvite.code,
                description: `O código ${revokingInvite.code} deixará de funcionar imediatamente.`,
                details: ['Quem receber este link não conseguirá mais se conectar.'],
                confirmLabel: 'Revogar convite',
                pendingLabel: 'Revogando…',
                cancelLabel: 'Cancelar',
                tone: 'warning',
              }
            : null
        }
        pending={revokePending}
        error={revokeError}
        onCancel={() => setRevokingInvite(null)}
        onConfirm={handleRevokeInvite}
      />
    </div>
  );
}

export default function FamilyPage() {
  return (
    <Suspense fallback={<PageSkeleton variant="family" label="Carregando família…" />}>
      <FamilyPageContent />
    </Suspense>
  );
}
