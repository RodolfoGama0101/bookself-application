'use client';

import {
  type AuthFormMode,
  type AuthValidationErrors,
  getFirstAuthValidationField,
  validateAuthForm,
} from '@bookself/shared';
import { ArrowLeft, Eye, EyeOff } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import bookselfIcon from '@/app/icon.png';
import { GoogleIcon } from '@/components/auth/google-icon';
import { ThemeQuickSwitcher } from '@/components/theme-quick-switcher';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Separator } from '@/components/ui/separator';
import { useAuth } from '@/lib/auth-provider';
import { cn } from '@/lib/utils';

export default function LoginPage() {
  const {
    firebaseConfigured,
    emulatorMode,
    devUid,
    sessionNotice,
    clearSessionNotice,
    setDevUid,
    signInEmail,
    signUpEmail,
    signInGoogle,
    sendPasswordReset,
  } = useAuth();

  const [mode, setMode] = useState<AuthFormMode>('sign_in');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [devInput, setDevInput] = useState(devUid);
  const [submitting, setSubmitting] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<AuthValidationErrors>({});
  const [devUidError, setDevUidError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const emailInputRef = useRef<HTMLInputElement>(null);
  const passwordInputRef = useRef<HTMLInputElement>(null);
  const devUidInputRef = useRef<HTMLInputElement>(null);
  const errorAlertRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setDevInput(devUid);
  }, [devUid]);

  const focusEmailField = useCallback(() => {
    window.requestAnimationFrame(() => {
      emailInputRef.current?.focus();
    });
  }, []);

  const switchMode = useCallback(
    (nextMode: AuthFormMode, options?: { focusEmail?: boolean }) => {
      setMode(nextMode);
      setFieldErrors({});
      setError(null);
      setFeedback(null);
      if (options?.focusEmail) {
        focusEmailField();
      }
    },
    [focusEmailField],
  );

  function focusValidationField(errors: AuthValidationErrors) {
    const firstInvalid = getFirstAuthValidationField(errors);
    if (firstInvalid === 'email') {
      emailInputRef.current?.focus();
    } else if (firstInvalid === 'password') {
      passwordInputRef.current?.focus();
    }
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    clearSessionNotice();
    setError(null);
    setFeedback(null);

    const validation = validateAuthForm(mode, {
      email,
      password,
      requirePasswordConfirmation: false,
    });
    if (validation) {
      setFieldErrors(validation);
      focusValidationField(validation);
      return;
    }

    setFieldErrors({});
    setSubmitting(true);

    try {
      if (mode === 'sign_in') {
        await signInEmail(email, password);
        setFeedback('Login realizado com sucesso.');
      } else if (mode === 'sign_up') {
        await signUpEmail(email, password);
        setFeedback(
          'Conta criada e autenticada. Se necessário, confira sua caixa de entrada para verificar o e-mail.',
        );
      } else {
        await sendPasswordReset(email);
        setFeedback(
          'Se houver uma conta associada a este e-mail, enviaremos um link de recuperação em instantes.',
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha na autenticação.');
      window.requestAnimationFrame(() => {
        errorAlertRef.current?.focus();
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleGoogleLogin() {
    clearSessionNotice();
    setFieldErrors({});
    setError(null);
    setFeedback(null);
    setSubmitting(true);
    try {
      await signInGoogle();
      setFeedback('Autenticado com Google.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao entrar com Google.');
      window.requestAnimationFrame(() => {
        errorAlertRef.current?.focus();
      });
    } finally {
      setSubmitting(false);
    }
  }

  function handleSaveDevUid(event: React.FormEvent) {
    event.preventDefault();
    const trimmed = devInput.trim();
    if (!trimmed) {
      setDevUidError('Informe um UID de desenvolvimento para entrar no modo dev local.');
      devUidInputRef.current?.focus();
      return;
    }
    clearSessionNotice();
    setDevUidError(null);
    setError(null);
    setDevUid(trimmed);
    setFeedback(`Identidade de desenvolvimento ativada para dev:${trimmed}`);
  }

  const headingTitle =
    mode === 'sign_in' ? 'Entrar' : mode === 'sign_up' ? 'Criar conta' : 'Recuperar acesso';

  const headingDescription =
    mode === 'sign_in'
      ? 'Acesse sua biblioteca pessoal.'
      : mode === 'sign_up'
        ? 'Crie sua conta para salvar seu progresso.'
        : 'Informe seu e-mail para receber o link de recuperação.';

  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center bg-background px-4 py-10 text-foreground">
      <div className="fixed right-4 top-4 z-20">
        <ThemeQuickSwitcher />
      </div>
      <div className="animate-stagger-item w-full max-w-[400px] space-y-6">
        <div className="flex flex-col items-center gap-2 text-center">
          <div className="flex items-center gap-2.5">
            <img
              src={bookselfIcon.src}
              alt=""
              width={32}
              height={32}
              className="rounded-lg border border-border/60"
            />
            <span className="text-base font-semibold tracking-tight text-foreground">Bookself</span>
          </div>
          {emulatorMode || !firebaseConfigured ? (
            <div className="flex items-center gap-2">
              {emulatorMode ? <Badge variant="muted">Emulator</Badge> : null}
              {!firebaseConfigured ? <Badge variant="muted">Local</Badge> : null}
            </div>
          ) : null}
        </div>

        {sessionNotice ? (
          <Alert
            tone={sessionNotice.tone}
            className="flex flex-wrap items-center justify-between gap-2"
          >
            <span>{sessionNotice.message}</span>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => {
                clearSessionNotice();
                focusEmailField();
              }}
            >
              Fechar
            </Button>
          </Alert>
        ) : null}

        {!firebaseConfigured ? (
          <Alert tone="warning">
            Firebase não configurado neste ambiente. Use o modo dev local abaixo para acessar.
          </Alert>
        ) : null}

        <Card className="p-6">
          <div className="space-y-5">
            <div className="space-y-1">
              <h1 className="text-xl font-semibold tracking-tight text-foreground">
                {headingTitle}
              </h1>
              <p className="text-sm text-muted-foreground">{headingDescription}</p>
            </div>

            {mode !== 'reset' ? (
              <div className="grid grid-cols-2 gap-1 rounded-lg bg-surface-subtle p-1">
                <Button
                  type="button"
                  variant="ghost"
                  aria-pressed={mode === 'sign_in'}
                  onClick={() => switchMode('sign_in')}
                  className={cn(
                    'h-9 rounded-md px-3 text-sm font-medium',
                    mode === 'sign_in'
                      ? 'bg-card text-foreground hover:bg-card hover:text-foreground'
                      : 'text-muted-foreground hover:bg-transparent hover:text-foreground',
                  )}
                >
                  Entrar
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  aria-pressed={mode === 'sign_up'}
                  onClick={() => switchMode('sign_up')}
                  className={cn(
                    'h-9 rounded-md px-3 text-sm font-medium',
                    mode === 'sign_up'
                      ? 'bg-card text-foreground hover:bg-card hover:text-foreground'
                      : 'text-muted-foreground hover:bg-transparent hover:text-foreground',
                  )}
                >
                  Criar conta
                </Button>
              </div>
            ) : (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => switchMode('sign_in', { focusEmail: true })}
                className="-ml-2"
              >
                <ArrowLeft aria-hidden="true" className="h-4 w-4" />
                Voltar para entrar
              </Button>
            )}

            {error ? (
              <Alert ref={errorAlertRef} tabIndex={-1} tone="error" className="focus:outline-none">
                {error}
              </Alert>
            ) : null}
            {feedback ? <Alert tone="success">{feedback}</Alert> : null}

            <form onSubmit={handleSubmit} noValidate className="space-y-4">
              <Field>
                <Label htmlFor="auth-email">E-mail</Label>
                <Input
                  ref={emailInputRef}
                  id="auth-email"
                  type="email"
                  autoComplete="email"
                  disabled={submitting || !firebaseConfigured}
                  placeholder="voce@exemplo.com"
                  value={email}
                  aria-invalid={Boolean(fieldErrors.email)}
                  aria-describedby={fieldErrors.email ? 'auth-email-error' : undefined}
                  className={cn(
                    'h-11',
                    fieldErrors.email &&
                      'border-destructive focus-visible:border-destructive focus-visible:ring-destructive/20',
                  )}
                  onChange={(event) => {
                    setEmail(event.target.value);
                    if (fieldErrors.email) {
                      setFieldErrors((prev) => ({ ...prev, email: undefined }));
                    }
                  }}
                />
                {fieldErrors.email ? (
                  <p
                    id="auth-email-error"
                    role="alert"
                    className="text-xs font-medium text-destructive"
                  >
                    {fieldErrors.email}
                  </p>
                ) : null}
              </Field>

              {mode !== 'reset' ? (
                <Field>
                  <div className="flex items-center justify-between gap-2">
                    <Label htmlFor="auth-password">Senha</Label>
                    {mode === 'sign_in' ? (
                      <Button
                        variant="link"
                        size="bare"
                        type="button"
                        className="min-h-9 px-1 text-xs text-muted-foreground hover:text-foreground"
                        onClick={() => switchMode('reset', { focusEmail: true })}
                      >
                        Esqueci minha senha
                      </Button>
                    ) : null}
                  </div>
                  <div className="relative">
                    <Input
                      ref={passwordInputRef}
                      id="auth-password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete={mode === 'sign_in' ? 'current-password' : 'new-password'}
                      disabled={submitting || !firebaseConfigured}
                      placeholder={
                        mode === 'sign_up' ? 'Mínimo de 6 caracteres' : 'Digite sua senha'
                      }
                      value={password}
                      aria-invalid={Boolean(fieldErrors.password)}
                      aria-describedby={
                        fieldErrors.password
                          ? 'auth-password-error'
                          : mode === 'sign_up'
                            ? 'auth-password-hint'
                            : undefined
                      }
                      className={cn(
                        'h-11 pr-11',
                        fieldErrors.password &&
                          'border-destructive focus-visible:border-destructive focus-visible:ring-destructive/20',
                      )}
                      onChange={(event) => {
                        setPassword(event.target.value);
                        if (fieldErrors.password) {
                          setFieldErrors((prev) => ({ ...prev, password: undefined }));
                        }
                      }}
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      disabled={submitting || !firebaseConfigured}
                      aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                      aria-pressed={showPassword}
                      onClick={() => setShowPassword((prev) => !prev)}
                      className="absolute right-1 top-1/2 h-9 w-9 -translate-y-1/2"
                    >
                      {showPassword ? (
                        <EyeOff aria-hidden="true" className="h-4 w-4" />
                      ) : (
                        <Eye aria-hidden="true" className="h-4 w-4" />
                      )}
                    </Button>
                  </div>
                  {fieldErrors.password ? (
                    <p
                      id="auth-password-error"
                      role="alert"
                      className="text-xs font-medium text-destructive"
                    >
                      {fieldErrors.password}
                    </p>
                  ) : mode === 'sign_up' ? (
                    <p id="auth-password-hint" className="text-xs text-muted-foreground">
                      Mínimo de 6 caracteres.
                    </p>
                  ) : null}
                </Field>
              ) : null}

              <Button
                type="submit"
                className="h-11 w-full text-sm font-medium"
                disabled={submitting || !firebaseConfigured}
              >
                {mode === 'sign_in'
                  ? 'Entrar'
                  : mode === 'sign_up'
                    ? 'Criar conta'
                    : 'Enviar link de recuperação'}
              </Button>
            </form>

            {mode !== 'reset' ? (
              <>
                <div className="flex items-center gap-3" aria-hidden="true">
                  <Separator className="flex-1" />
                  <span className="text-xs text-muted-foreground">ou</span>
                  <Separator className="flex-1" />
                </div>

                <Button
                  type="button"
                  variant="outline"
                  className="h-11 w-full text-sm font-medium"
                  disabled={submitting || !firebaseConfigured}
                  onClick={() => void handleGoogleLogin()}
                >
                  <GoogleIcon className="h-4 w-4 shrink-0" />
                  Continuar com Google
                </Button>
              </>
            ) : null}
          </div>
        </Card>

        {!firebaseConfigured ? (
          <Card>
            <CardHeader className="p-6 pb-3">
              <CardTitle className="text-sm font-semibold">Modo dev local</CardTitle>
              <CardDescription className="text-xs">
                Entre com um UID local para testar a aplicação sem Firebase.
              </CardDescription>
            </CardHeader>

            <CardContent className="p-6 pt-0">
              <form onSubmit={handleSaveDevUid} noValidate className="space-y-3">
                <Field>
                  <Label htmlFor="dev-uid">UID de desenvolvimento</Label>
                  <Input
                    ref={devUidInputRef}
                    id="dev-uid"
                    value={devInput}
                    aria-invalid={Boolean(devUidError)}
                    aria-describedby={devUidError ? 'dev-uid-error' : undefined}
                    className={cn(
                      'h-11',
                      devUidError &&
                        'border-destructive focus-visible:border-destructive focus-visible:ring-destructive/20',
                    )}
                    onChange={(event) => {
                      setDevInput(event.target.value);
                      if (devUidError) {
                        setDevUidError(null);
                      }
                    }}
                    placeholder="dev-user"
                  />
                  {devUidError ? (
                    <p
                      id="dev-uid-error"
                      role="alert"
                      className="text-xs font-medium text-destructive"
                    >
                      {devUidError}
                    </p>
                  ) : null}
                </Field>
                <Button type="submit" variant="secondary" className="h-10 w-full">
                  Entrar com UID local
                </Button>
              </form>
            </CardContent>
          </Card>
        ) : null}

        <p className="px-2 text-center text-xs leading-relaxed text-muted-foreground">
          Ao continuar, você concorda com os{' '}
          <Link
            href="/termos"
            className="text-foreground underline underline-offset-4 hover:text-muted-foreground"
          >
            Termos de Uso
          </Link>{' '}
          e a{' '}
          <Link
            href="/privacidade"
            className="text-foreground underline underline-offset-4 hover:text-muted-foreground"
          >
            Política de Privacidade
          </Link>
          .
        </p>
      </div>
    </div>
  );
}
