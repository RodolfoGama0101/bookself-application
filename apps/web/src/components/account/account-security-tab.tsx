'use client';

import {
  ACCOUNT_DELETE_CONFIRMATION,
  extractApiErrorMessage,
  generateIdempotencyKey,
  isValidDeleteConfirmation,
} from '@bookself/shared';
import {
  ChevronRight,
  FileText,
  MailCheck,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { createWebApiClient } from '@/lib/api';
import type { AuthMode } from '@/lib/auth-provider';

export interface AccountSecurityTabProps {
  authMode: AuthMode;
  authProvider: string | undefined;
  providerLabel: string;
  emailProviderUser: boolean;
  isEmailVerified: boolean;
  environmentLabel: string;
  verificationBadge: {
    label: string;
    variant: 'secondary' | 'success' | 'warning';
  };
  deleteCopy: {
    title: string;
    description: string;
    details: string[];
  };
  uidToClean: string | null | undefined;
  getToken: (forceRefresh?: boolean) => Promise<string | null>;
  onResendVerification: () => Promise<void>;
  onRefreshVerification: () => Promise<void>;
  verificationBusy: boolean;
  onReauthenticateWithPassword: (password: string) => Promise<void>;
  onReauthenticateWithGoogle: () => Promise<void>;
  onClearProfile: () => void;
  onCompleteAccountDeletionCleanup: (uid: string) => Promise<void>;
}

export function AccountSecurityTab({
  authMode,
  authProvider,
  providerLabel,
  emailProviderUser,
  isEmailVerified,
  environmentLabel,
  verificationBadge,
  deleteCopy,
  uidToClean,
  getToken,
  onResendVerification,
  onRefreshVerification,
  verificationBusy,
  onReauthenticateWithPassword,
  onReauthenticateWithGoogle,
  onClearProfile,
  onCompleteAccountDeletionCleanup,
}: AccountSecurityTabProps) {
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteConfirmation, setDeleteConfirmation] = useState('');
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleteReauthNeeded, setDeleteReauthNeeded] = useState(false);
  const [googleReauthed, setGoogleReauthed] = useState(false);

  async function handleGoogleReauthForDelete() {
    setDeleteError(null);
    setDeletingAccount(true);
    try {
      await onReauthenticateWithGoogle();
      setGoogleReauthed(true);
      setDeleteReauthNeeded(false);
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : 'Falha ao reautenticar com Google.');
    } finally {
      setDeletingAccount(false);
    }
  }

  async function handleDeleteAccount(event: React.FormEvent) {
    event.preventDefault();
    setDeleteError(null);

    if (!isValidDeleteConfirmation(deleteConfirmation)) {
      setDeleteError(`Digite ${ACCOUNT_DELETE_CONFIRMATION} para confirmar a exclusão permanente.`);
      return;
    }

    const provider = authProvider ?? (authMode === 'dev' ? 'dev' : 'password');
    if (authMode === 'firebase' && provider === 'password' && !deletePassword.trim()) {
      setDeleteError('Informe sua senha atual para confirmar a exclusão da conta.');
      return;
    }
    if (authMode === 'firebase' && provider === 'google.com' && !googleReauthed) {
      setDeleteError('Confirme sua identidade com o Google antes de excluir a conta.');
      return;
    }

    setDeletingAccount(true);
    try {
      if (authMode === 'firebase' && provider === 'password') {
        await onReauthenticateWithPassword(deletePassword);
      }

      const client = createWebApiClient(() => getToken(authMode === 'firebase'));
      const res = await client.DELETE('/v1/me', {
        params: {
          header: { 'Idempotency-Key': generateIdempotencyKey() },
        },
        body: {
          confirmation: ACCOUNT_DELETE_CONFIRMATION,
        },
      });

      if (res.error || !res.data?.deleted) {
        if (res.response.status === 403) {
          setDeleteReauthNeeded(true);
        }
        throw new Error(
          extractApiErrorMessage(
            res.error,
            'Não foi possível concluir a exclusão agora. Você pode tentar novamente com segurança.',
          ),
        );
      }

      onClearProfile();
      if (uidToClean) {
        await onCompleteAccountDeletionCleanup(uidToClean);
      }

      setDeleteOpen(false);
      setDeletePassword('');
      setDeleteConfirmation('');
    } catch (err) {
      setDeleteError(
        err instanceof Error
          ? err.message
          : 'Erro ao excluir a conta. Tente novamente para concluir a remoção.',
      );
    } finally {
      setDeletingAccount(false);
    }
  }

  return (
    <div className="divide-y divide-border/80">
      <section className="space-y-4 pb-6 pt-1">
        <div className="space-y-0.5">
          <h2 className="text-sm font-semibold text-foreground">Acesso e verificação</h2>
          <p className="text-xs text-muted-foreground">
            Informações sobre o método de entrada e o ambiente da sua sessão.
          </p>
        </div>

        <dl className="divide-y divide-border/70 border-y border-border/70 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 py-3">
            <dt className="text-muted-foreground">Método de login</dt>
            <dd className="font-medium text-foreground">{providerLabel}</dd>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 py-3">
            <dt className="text-muted-foreground">Verificação de e-mail</dt>
            <dd className="flex flex-wrap items-center gap-2">
              <Badge variant={verificationBadge.variant}>
                <ShieldCheck aria-hidden="true" className="h-3.5 w-3.5" />
                <span>{verificationBadge.label}</span>
              </Badge>
            </dd>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 py-3">
            <dt className="text-muted-foreground">Ambiente</dt>
            <dd className="font-medium text-foreground">{environmentLabel}</dd>
          </div>
        </dl>

        {emailProviderUser && !isEmailVerified ? (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={verificationBusy}
              onClick={() => void onResendVerification()}
            >
              <MailCheck className="h-3.5 w-3.5" />
              <span>Reenviar verificação</span>
            </Button>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={verificationBusy}
              onClick={() => void onRefreshVerification()}
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Já verifiquei</span>
            </Button>
          </div>
        ) : null}
      </section>

      <section className="space-y-3 py-6">
        <div className="space-y-0.5">
          <h2 className="text-sm font-semibold text-foreground">Atalhos e documentos legais</h2>
          <p className="text-xs text-muted-foreground">
            Acesse recursos complementares da biblioteca, privacidade e termos.
          </p>
        </div>

        <div className="divide-y divide-border/70 border-y border-border/70">
          <Link
            href="/collections"
            className="flex min-h-11 items-center justify-between gap-3 py-2.5 text-sm font-medium text-foreground transition-colors hover:text-primary"
          >
            <span>Coleções e vitrines</span>
            <ChevronRight aria-hidden="true" className="h-4 w-4 text-muted-foreground" />
          </Link>
          <Link
            href="/reading"
            className="flex min-h-11 items-center justify-between gap-3 py-2.5 text-sm font-medium text-foreground transition-colors hover:text-primary"
          >
            <span>Leitura e metas</span>
            <ChevronRight aria-hidden="true" className="h-4 w-4 text-muted-foreground" />
          </Link>
          <Link
            href="/privacidade"
            className="flex min-h-11 items-center justify-between gap-3 py-2.5 text-sm font-medium text-foreground transition-colors hover:text-primary"
          >
            <span className="flex items-center gap-2">
              <ShieldCheck aria-hidden="true" className="h-4 w-4 text-muted-foreground" />
              <span>Política de Privacidade</span>
            </span>
            <ChevronRight aria-hidden="true" className="h-4 w-4 text-muted-foreground" />
          </Link>
          <Link
            href="/termos"
            className="flex min-h-11 items-center justify-between gap-3 py-2.5 text-sm font-medium text-foreground transition-colors hover:text-primary"
          >
            <span className="flex items-center gap-2">
              <FileText aria-hidden="true" className="h-4 w-4 text-muted-foreground" />
              <span>Termos de Uso</span>
            </span>
            <ChevronRight aria-hidden="true" className="h-4 w-4 text-muted-foreground" />
          </Link>
        </div>
      </section>

      <section className="space-y-4 pt-6">
        <div className="flex flex-col gap-3 rounded-xl border border-destructive/30 bg-destructive-subtle/25 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-start gap-2.5">
            <ShieldAlert
              aria-hidden="true"
              className="mt-0.5 h-4 w-4 shrink-0 text-destructive-foreground"
            />
            <div className="space-y-0.5">
              <h2 className="text-sm font-semibold text-destructive-foreground">Excluir conta</h2>
              <p className="text-xs text-muted-foreground">
                Remove permanentemente livros, mídias, estantes, histórico e acesso.
              </p>
            </div>
          </div>

          {!deleteOpen ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="w-full shrink-0 border-destructive/40 text-destructive-foreground hover:bg-destructive-subtle sm:w-auto"
              onClick={() => {
                setDeleteOpen(true);
                setDeleteError(null);
                setDeleteReauthNeeded(false);
              }}
            >
              <Trash2 className="h-4 w-4" />
              <span>Solicitar exclusão da conta</span>
            </Button>
          ) : null}
        </div>

        {deleteOpen ? (
          <form
            onSubmit={handleDeleteAccount}
            className="space-y-3 rounded-xl border border-destructive/35 bg-card p-4"
          >
            <div className="space-y-1.5 rounded-lg bg-destructive-subtle/50 p-3 text-xs text-destructive-foreground">
              <p className="font-semibold">{deleteCopy.title}</p>
              <p>{deleteCopy.description}</p>
              <ul className="list-disc space-y-1 pl-4">
                {deleteCopy.details.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>

            {authMode === 'firebase' && (authProvider ?? 'password') === 'password' ? (
              <Field>
                <Label htmlFor="delete-account-password">
                  Confirme sua senha atual (reautenticação)
                </Label>
                <Input
                  id="delete-account-password"
                  type="password"
                  autoComplete="current-password"
                  required
                  placeholder="Sua senha atual"
                  value={deletePassword}
                  onChange={(e) => setDeletePassword(e.target.value)}
                />
              </Field>
            ) : null}

            {authMode === 'firebase' && authProvider === 'google.com' ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="w-full sm:w-auto"
                disabled={deletingAccount}
                onClick={() => void handleGoogleReauthForDelete()}
              >
                {googleReauthed ? 'Identidade Google confirmada' : 'Reautenticar com Google'}
              </Button>
            ) : null}

            <Field>
              <Label htmlFor="delete-account-confirmation">
                Digite <strong>{ACCOUNT_DELETE_CONFIRMATION}</strong> para confirmar
              </Label>
              <Input
                id="delete-account-confirmation"
                value={deleteConfirmation}
                placeholder={ACCOUNT_DELETE_CONFIRMATION}
                onChange={(e) => setDeleteConfirmation(e.target.value)}
              />
            </Field>

            {deleteReauthNeeded ? (
              <Alert tone="info">
                Confirme sua senha ou entre novamente com Google para renovar a sessão e tentar
                novamente.
              </Alert>
            ) : null}
            {deleteError ? <Alert tone="error">{deleteError}</Alert> : null}

            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={deletingAccount}
                onClick={() => {
                  setDeleteOpen(false);
                  setDeletePassword('');
                  setDeleteConfirmation('');
                  setDeleteError(null);
                }}
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                size="sm"
                disabled={deletingAccount || !isValidDeleteConfirmation(deleteConfirmation)}
                className="border border-destructive/40 bg-destructive-subtle text-destructive-foreground hover:bg-destructive/20"
                variant="ghost"
              >
                <Trash2 className="h-4 w-4" />
                <span>{deletingAccount ? 'Excluindo conta…' : 'Excluir permanentemente'}</span>
              </Button>
            </div>
          </form>
        ) : null}
      </section>
    </div>
  );
}
