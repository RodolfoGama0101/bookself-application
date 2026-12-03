'use client';

import { LogIn, LogOut, ShieldCheck, Terminal } from 'lucide-react';
import { useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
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
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="space-y-1">
        <div className="flex items-center gap-2">
          <h1 className="text-3xl font-bold tracking-tight">Autenticação & Sessão</h1>
          <Badge variant={authMode === 'firebase' ? 'accent' : 'secondary'}>
            {authMode === 'firebase' ? 'Firebase JWT' : 'Dev Local'}
          </Badge>
        </div>
        <p className="text-sm text-muted-foreground">
          Conecte com Firebase Authentication (ou Emulator local) ou ajuste o UID de desenvolvimento
          enviado à API Go.
        </p>
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle>Firebase Authentication</CardTitle>
              <ShieldCheck className="h-4 w-4 text-primary" />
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
              <div className="space-y-3 rounded-lg border bg-muted/40 p-4 text-sm">
                <p className="font-medium">{user.email ?? 'Usuário autenticado'}</p>
                <p className="text-xs text-muted-foreground">UID: {user.uid}</p>
                <Button variant="outline" size="sm" onClick={() => void logout()}>
                  <LogOut className="h-4 w-4" />
                  Sair da conta Firebase
                </Button>
              </div>
            ) : (
              <>
                <div className="flex gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant={mode === 'login' ? 'default' : 'outline'}
                    onClick={() => setMode('login')}
                  >
                    Entrar
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant={mode === 'register' ? 'default' : 'outline'}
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
              <Terminal className="h-4 w-4 text-primary" />
            </div>
            <CardDescription>
              Quando não há sessão Firebase ativa, a aplicação envia{' '}
              <code className="rounded bg-muted px-1">Bearer dev:&lt;uid&gt;</code> para a API Go em
              desenvolvimento.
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

            <div className="rounded-lg bg-muted/50 p-3 text-xs text-muted-foreground">
              Identidade ativa: <span className="font-semibold text-foreground">{devUid}</span>
            </div>
          </CardContent>
        </Card>
      </div>

      {error ? <p className="text-sm text-red-600">{error}</p> : null}
      {feedback ? <p className="text-sm text-emerald-700">{feedback}</p> : null}
    </div>
  );
}
