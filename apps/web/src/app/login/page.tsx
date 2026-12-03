'use client';

import { LogIn, LogOut, Palette, ShieldCheck, Terminal } from 'lucide-react';
import { useState } from 'react';
import { ThemeSegmentedControl } from '@/components/theme-toggle';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PageHeader } from '@/components/ui/page-header';
import { useAuth } from '@/lib/auth-provider';

export default function LoginPage() {
  const {
    user,
    authMode,
    firebaseConfigured,
    emulatorMode,
    devUid,
    setDevUid,
    signInEmail,
    signUpEmail,
    signInGoogle,
    logout,
  } = useAuth();

  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [devInput, setDevInput] = useState(devUid);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setFeedback(null);
    setSubmitting(true);

    try {
      if (mode === 'login') {
        await signInEmail(email, password);
        setFeedback('Login realizado com sucesso via Firebase Auth.');
      } else {
        await signUpEmail(email, password);
        setFeedback('Conta criada e autenticada via Firebase Auth.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha na autenticação Firebase');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleGoogleLogin() {
    setError(null);
    setFeedback(null);
    setSubmitting(true);
    try {
      await signInGoogle();
      setFeedback('Autenticado com Google via Firebase Auth.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao entrar com Google');
    } finally {
      setSubmitting(false);
    }
  }

  function handleSaveDevUid(event: React.FormEvent) {
    event.preventDefault();
    setDevUid(devInput);
    setFeedback(
      `Identidade de desenvolvimento atualizada para dev:${devInput.trim() || 'demo-user'}`,
    );
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader
        title="Conta & Preferências"
        description="Gerencie o tema da interface, autenticação Firebase ou o UID local enviado à API Go."
        badge={
          <Badge variant={authMode === 'firebase' ? 'success' : 'secondary'}>
            {authMode === 'firebase' ? 'Firebase JWT' : 'Dev Local'}
          </Badge>
        }
      />

      <Card>
        <CardHeader className="flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Palette className="h-4 w-4 text-primary" />
              <CardTitle>Aparência</CardTitle>
            </div>
            <CardDescription>
              Escolha entre tema claro, escuro ou acompanhar automaticamente o sistema.
            </CardDescription>
          </div>
          <ThemeSegmentedControl />
        </CardHeader>
      </Card>

      <div className="grid gap-6 md:grid-cols-2">
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle>Firebase Authentication</CardTitle>
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-secondary text-primary">
                <ShieldCheck className="h-4 w-4" />
              </span>
            </div>
            <CardDescription>
              {emulatorMode
                ? 'Conectado ao Firebase Auth Emulator (127.0.0.1:9099).'
                : firebaseConfigured
                  ? 'Projeto Firebase configurado via variáveis NEXT_PUBLIC_FIREBASE_*.'
                  : 'Configure .env.local com credenciais Firebase ou ative o Emulator.'}
            </CardDescription>
          </CardHeader>

          <CardContent className="space-y-4">
            {user ? (
              <div className="space-y-3 rounded-xl border border-border/80 bg-surface-subtle/60 p-4 text-sm">
                <p className="font-semibold text-foreground">
                  {user.email ?? 'Usuário autenticado'}
                </p>
                <p className="text-xs text-muted-foreground">UID: {user.uid}</p>
                <Button variant="outline" size="sm" onClick={() => void logout()}>
                  <LogOut className="h-4 w-4" />
                  Sair da conta Firebase
                </Button>
              </div>
            ) : (
              <>
                <div className="inline-flex rounded-xl border border-border bg-muted/50 p-1">
                  <Button
                    type="button"
                    size="sm"
                    variant={mode === 'login' ? 'default' : 'ghost'}
                    onClick={() => setMode('login')}
                  >
                    Entrar
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant={mode === 'register' ? 'default' : 'ghost'}
                    onClick={() => setMode('register')}
                  >
                    Criar conta
                  </Button>
                </div>

                <form onSubmit={handleSubmit} className="space-y-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="auth-email">E-mail</Label>
                    <Input
                      id="auth-email"
                      type="email"
                      required
                      placeholder="voce@exemplo.com"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="auth-password">Senha</Label>
                    <Input
                      id="auth-password"
                      type="password"
                      required
                      minLength={6}
                      placeholder="Mínimo 6 caracteres"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                    />
                  </div>
                  <Button type="submit" className="w-full" disabled={submitting}>
                    <LogIn className="h-4 w-4" />
                    {mode === 'login' ? 'Entrar com E-mail' : 'Criar Conta'}
                  </Button>
                </form>

                <Button
                  type="button"
                  variant="outline"
                  className="w-full"
                  disabled={submitting}
                  onClick={() => void handleGoogleLogin()}
                >
                  Continuar com Google
                </Button>
              </>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle>Modo Dev Local</CardTitle>
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-info-subtle text-info-foreground">
                <Terminal className="h-4 w-4" />
              </span>
            </div>
            <CardDescription>
              Sem sessão Firebase ativa, a aplicação envia{' '}
              <code className="rounded bg-muted px-1.5 py-0.5 text-xs">Bearer dev:&lt;uid&gt;</code>{' '}
              para a API Go local.
            </CardDescription>
          </CardHeader>

          <CardContent className="space-y-4">
            <form onSubmit={handleSaveDevUid} className="space-y-3">
              <div className="space-y-1.5">
                <Label htmlFor="dev-uid">UID de desenvolvimento</Label>
                <Input
                  id="dev-uid"
                  value={devInput}
                  onChange={(e) => setDevInput(e.target.value)}
                  placeholder="demo-user"
                />
              </div>
              <Button type="submit" variant="secondary" className="w-full">
                Aplicar UID Local
              </Button>
            </form>

            <div className="rounded-xl border border-border/70 bg-surface-subtle/60 p-3.5 text-xs text-muted-foreground">
              Identidade ativa: <span className="font-semibold text-foreground">{devUid}</span>
            </div>
          </CardContent>
        </Card>
      </div>

      {error ? <Alert tone="error">{error}</Alert> : null}
      {feedback ? <Alert tone="success">{feedback}</Alert> : null}
    </div>
  );
}
