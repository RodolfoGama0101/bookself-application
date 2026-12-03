import { BookOpen, Film, Library, Music } from 'lucide-react';
import { ApiStatusBadge } from '@/components/api-status-badge';
import { BibleOverview } from '@/components/bible-overview';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

export default function HomePage() {
  return (
    <main className="mx-auto max-w-6xl space-y-8 px-4 py-10 sm:px-6">
      <header className="flex flex-col gap-4 border-b pb-6 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5">
            <BookOpen className="h-6 w-6 text-primary" />
            <h1 className="text-2xl font-bold tracking-tight">Bookself</h1>
            <Badge variant="secondary">Fase 1</Badge>
          </div>
          <p className="text-sm text-muted-foreground">
            Gestão de livros, progresso bíblico e catálogo extensível de mídias pessoais.
          </p>
        </div>

        <ApiStatusBadge />
      </header>

      <section className="grid gap-4 md:grid-cols-3">
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle>Estante de Livros</CardTitle>
              <Library className="h-4 w-4 text-primary" />
            </div>
            <CardDescription>Controle por páginas, formato, notas e status.</CardDescription>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground">
            Integrado à API Go via <code className="rounded bg-muted px-1">/v1/books</code> com
            paginação por cursor e modelo polimórfico{' '}
            <code className="rounded bg-muted px-1">mediaItems</code>.
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle>Planos Bíblicos</CardTitle>
              <BookOpen className="h-4 w-4 text-primary" />
            </div>
            <CardDescription>66 livros e 1.189 capítulos em 1 documento Firestore.</CardDescription>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground">
            Domínio compartilhado via{' '}
            <code className="rounded bg-muted px-1">@bookself/shared</code> entre Next.js, Expo e
            backend Go.
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle>Expansão Multi-mídia</CardTitle>
              <div className="flex gap-1.5 text-muted-foreground">
                <Film className="h-4 w-4" />
                <Music className="h-4 w-4" />
              </div>
            </div>
            <CardDescription>Base pronta para filmes, séries e músicas.</CardDescription>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground">
            Estantes, tags e logs de consumo já desacoplados para receber novos tipos nas próximas
            fases.
          </CardContent>
        </Card>
      </section>

      <BibleOverview />
    </main>
  );
}
