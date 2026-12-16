'use client';

import {
  AUTH_EDITORIAL_PILLARS,
  AUTH_EDITORIAL_QUOTE,
  type AuthFormMode,
  type AuthValidationErrors,
  getFirstAuthValidationField,
  validateAuthForm,
} from '@bookself/shared';
import {
  ArrowLeft,
  BookOpen,
  Clapperboard,
  Eye,
  EyeOff,
  KeyRound,
  Library,
  LogIn,
  ShieldCheck,
  Terminal,
  UserPlus,
} from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import bookselfIcon from '@/app/icon.png';
import { GoogleIcon } from '@/components/auth/google-icon';
import { ThemeToggle } from '@/components/theme-toggle';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useAuth } from '@/lib/auth-provider';
import { cn } from '@/lib/utils';

const PILLAR_ICONS = {
  bible: BookOpen,
  books: Library,
  media: Clapperboard,
} as const;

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
    mode === 'sign_in'
      ? 'Entrar no Bookself'
      : mode === 'sign_up'
        ? 'Criar conta no Bookself'
        : 'Recuperar acesso';

  const headingDescription =
    mode === 'sign_in'
      ? 'Acesse sua estante sincronizada de livros, Bíblia e mídias.'
      : mode === 'sign_up'
        ? 'Crie sua conta para manter seu progresso salvo em qualquer dispositivo.'
        : 'Informe o e-mail cadastrado para receber as instruções de redefinição de senha.';

  return (
    <div className="min-h-screen bg-background text-foreground lg:grid lg:grid-cols-2">
      <section
        aria-label="Apresentação do Bookself"
        className="reading-feature relative overflow-hidden rounded-b-[2rem] bg-feature px-5 pb-12 pt-5 text-feature-foreground sm:px-8 lg:flex lg:min-h-screen lg:flex-col lg:justify-between lg:rounded-none lg:border-r lg:border-white/10 lg:px-12 lg:py-10 xl:px-16 xl:py-12"
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <img
              src={bookselfIcon.src}
              alt=""
              width={38}
              height={38}
              className="rounded-xl ring-1 ring-white/15"
            />
            <span className="font-serif text-xl font-semibold tracking-tight text-feature-foreground sm:text-2xl">
              Bookself
            </span>
          </div>
          <div className="flex items-center gap-2 lg:hidden">
            {emulatorMode ? <Badge variant="info">Emulator</Badge> : null}
            <ThemeToggle />
          </div>
        </div>

        <div className="mt-6 max-w-lg space-y-5 lg:my-auto">
          <div className="space-y-2.5">
            <h2 className="font-serif text-[1.65rem] font-semibold leading-[1.18] tracking-tight text-feature-foreground sm:text-3xl lg:text-[2.35rem] lg:leading-[1.15]">
              Sua biblioteca pessoal, no ritmo da sua leitura.
            </h2>
            <p className="text-sm leading-relaxed text-feature-muted sm:text-base">
              Reúna livros, planos diários da Bíblia e mídias em um espaço editorial feito para
              acompanhar sua constância.
            </p>
          </div>

          <ul
            aria-label="Pilares do Bookself"
            className="flex flex-wrap gap-2.5 lg:grid lg:grid-cols-1 lg:gap-3"
          >
            {AUTH_EDITORIAL_PILLARS.map((pillar) => {
              const Icon = PILLAR_ICONS[pillar.id];
              return (
                <li
                  key={pillar.id}
                  className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/[0.08] px-3.5 py-2 lg:flex lg:items-start lg:gap-3 lg:rounded-2xl lg:px-4 lg:py-3"
                >
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-white/10 text-feature-accent lg:mt-0.5 lg:h-8 lg:w-8">
                    <Icon aria-hidden="true" className="h-3.5 w-3.5 lg:h-4 lg:w-4" />
                  </span>
                  <div className="min-w-0">
                    <span className="block text-xs font-semibold text-feature-foreground sm:text-sm">
                      {pillar.label}
                    </span>
                    <p className="mt-0.5 hidden text-xs leading-relaxed text-feature-muted lg:block">
                      {pillar.description}
                    </p>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>

        <blockquote className="hidden max-w-md space-y-1.5 border-l-2 border-feature-accent/60 pl-5 lg:block">
          <p className="font-serif text-base italic leading-relaxed text-feature-foreground/95">
            &ldquo;{AUTH_EDITORIAL_QUOTE.text}&rdquo;
          </p>
          <footer className="text-xs font-medium tracking-wide text-feature-accent">
            — {AUTH_EDITORIAL_QUOTE.author}
          </footer>
        </blockquote>
      </section>

      <div className="flex flex-col justify-between px-4 pb-10 pt-0 sm:px-8 lg:min-h-screen lg:px-12 lg:py-10 xl:px-16">
        <div className="hidden items-center justify-end gap-2.5 lg:flex">
          {emulatorMode ? <Badge variant="info">Emulator</Badge> : null}
          {!firebaseConfigured ? <Badge variant="secondary">Ambiente local</Badge> : null}
          <ThemeToggle />
        </div>

        <div className="mx-auto -mt-7 w-full max-w-[440px] space-y-5 lg:my-auto">
          {sessionNotice ? (
            <Alert
              tone={sessionNotice.tone}
              className="flex flex-wrap items-center justify-between gap-2 shadow-card"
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
            <Alert tone="warning" className="shadow-card">
              A autenticação Firebase não está configurada neste ambiente. Configure as variáveis{' '}
              <code className="rounded bg-muted px-1 py-0.5 text-xs">NEXT_PUBLIC_FIREBASE_*</code>{' '}
              ou use um UID de desenvolvimento local abaixo.
            </Alert>
          ) : null}

          <Card className="overflow-hidden border-border/90 bg-card shadow-card-hover">
            <CardHeader className="space-y-4 pb-4">
              <div className="space-y-1.5">
                <h1 className="font-serif text-2xl font-semibold tracking-tight text-foreground sm:text-[1.75rem]">
                  {headingTitle}
                </h1>
                <CardDescription className="leading-relaxed">{headingDescription}</CardDescription>
              </div>

              {mode !== 'reset' ? (
                <div className="grid grid-cols-2 gap-1 rounded-xl border border-border bg-surface-subtle p-1">
                  <button
                    type="button"
                    aria-pressed={mode === 'sign_in'}
                    onClick={() => switchMode('sign_in')}
                    className={cn(
                      'min-h-10 rounded-lg px-3 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                      mode === 'sign_in'
                        ? 'bg-card text-foreground shadow-sm'
                        : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    Entrar
                  </button>
                  <button
                    type="button"
                    aria-pressed={mode === 'sign_up'}
                    onClick={() => switchMode('sign_up')}
                    className={cn(
                      'min-h-10 rounded-lg px-3 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                      mode === 'sign_up'
                        ? 'bg-card text-foreground shadow-sm'
                        : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    Criar conta
                  </button>
                </div>
              ) : (
                <div className="flex items-center">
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
                </div>
              )}
            </CardHeader>

            <CardContent className="space-y-4">
              {error ? (
                <Alert
                  ref={errorAlertRef}
                  tabIndex={-1}
                  tone="error"
                  className="focus:outline-none"
                >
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
                      'h-12',
                      fieldErrors.email &&
                        'border-destructive focus-visible:border-destructive focus-visible:ring-destructive',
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
                          className="min-h-8 px-1.5 text-xs"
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
                          mode === 'sign_up' ? 'Mínimo 6 caracteres' : 'Digite sua senha'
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
                          'h-12 pr-12',
                          fieldErrors.password &&
                            'border-destructive focus-visible:border-destructive focus-visible:ring-destructive',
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
                        className="absolute right-1.5 top-1/2 h-9 w-9 -translate-y-1/2"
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
                  className="h-12 w-full text-sm font-semibold"
                  disabled={submitting || !firebaseConfigured}
                >
                  {mode === 'reset' ? (
                    <KeyRound aria-hidden="true" className="h-4 w-4" />
                  ) : mode === 'sign_up' ? (
                    <UserPlus aria-hidden="true" className="h-4 w-4" />
                  ) : (
                    <LogIn aria-hidden="true" className="h-4 w-4" />
                  )}
                  {mode === 'sign_in'
                    ? 'Entrar com e-mail'
                    : mode === 'sign_up'
                      ? 'Criar conta'
                      : 'Enviar link de recuperação'}
                </Button>
              </form>

              {mode !== 'reset' ? (
                <>
                  <div className="relative flex items-center py-0.5" aria-hidden="true">
                    <div className="w-full border-t border-border" />
                    <span className="shrink-0 bg-card px-3 text-xs text-muted-foreground">
                      ou continue com
                    </span>
                    <div className="w-full border-t border-border" />
                  </div>

                  <Button
                    type="button"
                    variant="outline"
                    className="h-12 w-full text-sm font-semibold"
                    disabled={submitting || !firebaseConfigured}
                    onClick={() => void handleGoogleLogin()}
                  >
                    <GoogleIcon className="h-4 w-4 shrink-0" />
                    Continuar com Google
                  </Button>
                </>
              ) : null}

              <div className="flex items-start gap-2.5 rounded-xl border border-border/80 bg-surface-subtle/80 px-3.5 py-3 text-xs leading-relaxed text-muted-foreground">
                <ShieldCheck aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                <span>
                  {emulatorMode
                    ? 'Conectado ao Firebase Auth Emulator (127.0.0.1:9099) para testes locais.'
                    : 'Sua biblioteca, notas bíblicas e metas ficam sincronizadas com segurança entre Web e Mobile.'}
                </span>
              </div>

              <p className="text-center text-xs leading-relaxed text-muted-foreground">
                Ao entrar ou criar uma conta, você concorda com os{' '}
                <Link
                  href="/termos"
                  className="font-medium text-foreground underline underline-offset-4 hover:text-primary"
                >
                  Termos de Uso
                </Link>{' '}
                e a{' '}
                <Link
                  href="/privacidade"
                  className="font-medium text-foreground underline underline-offset-4 hover:text-primary"
                >
                  Política de Privacidade
                </Link>
                .
              </p>
            </CardContent>
          </Card>

          {!firebaseConfigured ? (
            <Card className="border-border/90 bg-card shadow-card">
              <CardHeader className="pb-3">
                <div className="flex items-center justify-between gap-3">
                  <CardTitle className="text-base">Modo dev local</CardTitle>
                  <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-info-subtle text-info-foreground">
                    <Terminal aria-hidden="true" className="h-4 w-4" />
                  </span>
                </div>
                <CardDescription>
                  Informe um UID de desenvolvimento para enviar{' '}
                  <code className="whitespace-nowrap rounded bg-muted px-1.5 py-0.5 text-xs text-foreground">
                    Bearer dev:&lt;uid&gt;
                  </code>{' '}
                  para a API Go local.
                </CardDescription>
              </CardHeader>

              <CardContent className="space-y-4">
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
                          'border-destructive focus-visible:border-destructive focus-visible:ring-destructive',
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
                  <Button type="submit" variant="secondary" className="h-11 w-full">
                    Entrar com UID local
                  </Button>
                </form>
              </CardContent>
            </Card>
          ) : null}

          <blockquote className="space-y-1 px-2 text-center lg:hidden">
            <p className="font-serif text-sm italic leading-relaxed text-muted-foreground">
              &ldquo;{AUTH_EDITORIAL_QUOTE.text}&rdquo;
            </p>
            <footer className="text-xs font-medium text-muted-foreground">
              — {AUTH_EDITORIAL_QUOTE.author}
            </footer>
          </blockquote>
        </div>

        <p className="hidden text-center text-xs text-muted-foreground lg:block">
          Bookself · Bíblia, livros e mídias sincronizados na sua conta
        </p>
      </div>
    </div>
  );
}
