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
      devInput.trim()
        ? `Identidade de desenvolvimento atualizada para dev:${devInput.trim()}`
        : 'Modo demonstração ativado.',
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Conta e preferências"
        description="Gerencie sua sessão e escolha como o Bookself aparece neste dispositivo."
        badge={
          <Badge variant={authMode === 'firebase' ? 'success' : 'secondary'}>
            {authMode === 'firebase'
              ? 'Conectado'
              : authMode === 'dev'
                ? 'Dev local'
                : 'Demonstração'}
          </Badge>
        }
      />

      <div className="grid items-start gap-6 lg:grid-cols-12">
        <Card className="overflow-hidden lg:col-span-7">
          <CardHeader className="reading-feature mb-5 bg-feature text-feature-foreground">
            <div className="flex items-center justify-between gap-3">
              <CardTitle className="font-serif text-xl text-feature-foreground">
                {user ? 'Sua conta' : 'Entre na sua estante'}
              </CardTitle>
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-secondary text-primary">
                <ShieldCheck className="h-4 w-4" />
              </span>
            </div>
            <CardDescription className="text-feature-muted">
              {emulatorMode
                ? 'Conectado ao Firebase Auth Emulator (127.0.0.1:9099).'
                : firebaseConfigured
                  ? 'Acesse seus livros, mídias e planos de leitura.'
                  : 'O acesso com conta está indisponível neste ambiente.'}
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
                    variant={mode === 'login' ? 'secondary' : 'ghost'}
                    aria-pressed={mode === 'login'}
                    onClick={() => setMode('login')}
                  >
                    Entrar
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant={mode === 'register' ? 'secondary' : 'ghost'}
                    aria-pressed={mode === 'register'}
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
                      autoComplete="email"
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
                      autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                      required
                      minLength={6}
                      placeholder="Mínimo 6 caracteres"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                    />
                  </div>
                  <Button type="submit" className="w-full" disabled={submitting}>
                    <LogIn className="h-4 w-4" />
                    {mode === 'login' ? 'Entrar com e-mail' : 'Criar conta'}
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
            {error ? <Alert tone="error">{error}</Alert> : null}
            {feedback ? <Alert tone="success">{feedback}</Alert> : null}
          </CardContent>
        </Card>
        <div className="space-y-6 lg:col-span-5">
          <Card>
            <CardHeader className="space-y-3">
              <div className="flex items-center justify-between gap-3">
                <CardTitle>Aparência</CardTitle>
                <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-secondary text-primary">
                  <Palette className="h-4 w-4" />
                </span>
              </div>
              <CardDescription>
                Escolha entre tema claro, escuro ou acompanhar automaticamente o sistema.
              </CardDescription>
            </CardHeader>

            <CardContent>
              <ThemeSegmentedControl />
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
                  Com um UID preenchido, a aplicação envia{' '}
                  <code className="whitespace-nowrap rounded bg-muted px-1.5 py-0.5 text-xs text-foreground">
                    Bearer dev:&lt;uid&gt;
                  </code>{' '}
                  para a API Go local. Deixe o campo em branco para usar a demonstração.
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
                    Aplicar UID local
                  </Button>
                </form>

                <div className="rounded-xl border border-border/70 bg-surface-subtle/60 p-3.5 text-xs text-muted-foreground">
                  Identidade ativa:{' '}
                  <span className="font-semibold text-foreground">{devUid || 'Demonstração'}</span>
                </div>
              </CardContent>
            </Card>
          ) : null}
        </div>
      </div>
    </div>
  );
}
