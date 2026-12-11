'use client';

import { KeyRound, LogIn, ShieldCheck, Terminal } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useAuth } from '@/lib/auth-provider';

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

  const [mode, setMode] = useState<'login' | 'register' | 'reset'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [devInput, setDevInput] = useState(devUid);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    setDevInput(devUid);
  }, [devUid]);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    clearSessionNotice();
    setError(null);
    setFeedback(null);
    setSubmitting(true);

    try {
      if (mode === 'login') {
        await signInEmail(email, password);
        setFeedback('Login realizado com sucesso.');
      } else if (mode === 'register') {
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
    } finally {
      setSubmitting(false);
    }
  }

  async function handleGoogleLogin() {
    clearSessionNotice();
    setError(null);
    setFeedback(null);
    setSubmitting(true);
    try {
      await signInGoogle();
      setFeedback('Autenticado com Google.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao entrar com Google.');
    } finally {
      setSubmitting(false);
    }
  }

  function handleSaveDevUid(event: React.FormEvent) {
    event.preventDefault();
    const trimmed = devInput.trim();
    if (!trimmed) {
      setError('Informe um UID de desenvolvimento para entrar no modo dev local.');
      return;
    }
    clearSessionNotice();
    setError(null);
    setDevUid(trimmed);
    setFeedback(`Identidade de desenvolvimento ativada para dev:${trimmed}`);
  }

  return (
    <div className="mx-auto w-full max-w-xl space-y-6">
      <div className="space-y-1.5 text-center">
        <h1 className="font-serif text-3xl font-bold tracking-tight text-foreground">
          {mode === 'login'
            ? 'Entrar no Bookself'
            : mode === 'register'
              ? 'Criar conta no Bookself'
              : 'Recuperar acesso'}
        </h1>
        <p className="text-sm text-muted-foreground">
          Entre com sua conta para acessar seus livros, mídias e planos de leitura em qualquer
          dispositivo.
        </p>
      </div>

      {sessionNotice ? (
        <Alert
          tone={sessionNotice.tone}
          className="flex flex-wrap items-center justify-between gap-2"
        >
          <span>{sessionNotice.message}</span>
          <Button type="button" size="sm" variant="ghost" onClick={clearSessionNotice}>
            Fechar
          </Button>
        </Alert>
      ) : null}

      {!firebaseConfigured ? (
        <Alert tone="warning">
          A autenticação Firebase não está configurada neste ambiente. Configure as variáveis{' '}
          <code className="rounded bg-muted px-1 py-0.5 text-xs">NEXT_PUBLIC_FIREBASE_*</code> ou
          use um UID de desenvolvimento local abaixo.
        </Alert>
      ) : null}

      <Card className="overflow-hidden">
        <CardHeader className="reading-feature mb-5 bg-feature text-feature-foreground">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <CardTitle className="font-serif text-xl text-feature-foreground">
                {mode === 'reset' ? 'Recuperar senha' : 'Entre na sua estante'}
              </CardTitle>
              <Badge variant={firebaseConfigured ? 'info' : 'secondary'}>
                {emulatorMode ? 'Emulator' : firebaseConfigured ? 'Firebase Auth' : 'Indisponível'}
              </Badge>
            </div>
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-secondary text-primary">
              <ShieldCheck className="h-4 w-4" />
            </span>
          </div>
          <CardDescription className="text-feature-muted">
            {emulatorMode
              ? 'Conectado ao Firebase Auth Emulator (127.0.0.1:9099).'
              : firebaseConfigured
                ? 'Seus dados ficam sincronizados com segurança na sua conta.'
                : 'O acesso com Firebase está indisponível neste ambiente.'}
          </CardDescription>
        </CardHeader>

        <CardContent className="space-y-4">
          <div className="inline-flex flex-wrap rounded-xl border border-border bg-muted/50 p-1">
            <Button
              type="button"
              size="sm"
              variant={mode === 'login' ? 'secondary' : 'ghost'}
              aria-pressed={mode === 'login'}
              onClick={() => {
                setMode('login');
                setError(null);
              }}
            >
              Entrar
            </Button>
            <Button
              type="button"
              size="sm"
              variant={mode === 'register' ? 'secondary' : 'ghost'}
              aria-pressed={mode === 'register'}
              onClick={() => {
                setMode('register');
                setError(null);
              }}
            >
              Criar conta
            </Button>
            <Button
              type="button"
              size="sm"
              variant={mode === 'reset' ? 'secondary' : 'ghost'}
              aria-pressed={mode === 'reset'}
              onClick={() => {
                setMode('reset');
                setError(null);
              }}
            >
              Recuperar senha
            </Button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-3">
            <Field>
              <Label htmlFor="auth-email">E-mail</Label>
              <Input
                id="auth-email"
                type="email"
                autoComplete="email"
                required
                disabled={submitting || !firebaseConfigured}
                placeholder="voce@exemplo.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </Field>

            {mode !== 'reset' ? (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <Label htmlFor="auth-password">Senha</Label>
                  {mode === 'login' ? (
                    <Button
                      variant="link"
                      size="bare"
                      type="button"
                      className="min-h-8 px-1.5 text-xs"
                      onClick={() => {
                        setMode('reset');
                        setError(null);
                        setFeedback(null);
                      }}
                    >
                      Esqueci minha senha
                    </Button>
                  ) : null}
                </div>
                <Input
                  id="auth-password"
                  type="password"
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                  required
                  minLength={6}
                  disabled={submitting || !firebaseConfigured}
                  placeholder="Mínimo 6 caracteres"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">
                Informe o e-mail da sua conta para receber as instruções de redefinição de senha.
              </p>
            )}

            <Button type="submit" className="w-full" disabled={submitting || !firebaseConfigured}>
              {mode === 'reset' ? <KeyRound className="h-4 w-4" /> : <LogIn className="h-4 w-4" />}
              {mode === 'login'
                ? 'Entrar com e-mail'
                : mode === 'register'
                  ? 'Criar conta'
                  : 'Enviar link de recuperação'}
            </Button>
          </form>

          {mode !== 'reset' ? (
            <Button
              type="button"
              variant="outline"
              className="w-full"
              disabled={submitting || !firebaseConfigured}
              onClick={() => void handleGoogleLogin()}
            >
              Continuar com Google
            </Button>
          ) : null}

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

          {error ? <Alert tone="error">{error}</Alert> : null}
          {feedback ? <Alert tone="success">{feedback}</Alert> : null}
        </CardContent>
      </Card>

      {!firebaseConfigured ? (
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between gap-3">
              <CardTitle>Modo dev local</CardTitle>
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-info-subtle text-info-foreground">
                <Terminal className="h-4 w-4" />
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
            <form onSubmit={handleSaveDevUid} className="space-y-3">
              <Field>
                <Label htmlFor="dev-uid">UID de desenvolvimento</Label>
                <Input
                  id="dev-uid"
                  required
                  value={devInput}
                  onChange={(e) => setDevInput(e.target.value)}
                  placeholder="dev-user"
                />
              </Field>
              <Button type="submit" variant="secondary" className="w-full">
                Entrar com UID local
              </Button>
            </form>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
