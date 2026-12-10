import { BookOpen } from 'lucide-react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';

export default function NotFoundPage() {
  return (
    <div className="flex min-h-[60vh] items-center justify-center py-10">
      <Card className="w-full max-w-lg border-dashed">
        <CardContent className="flex flex-col items-center px-6 py-12 text-center sm:px-8">
          <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-xl border border-border/70 bg-secondary text-secondary-foreground">
            <BookOpen aria-hidden="true" className="h-5 w-5" />
          </div>
          <p className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">
            Erro 404
          </p>
          <h1 className="mt-1.5 font-serif text-2xl font-semibold text-foreground sm:text-3xl">
            Página não encontrada
          </h1>
          <p className="mt-2 max-w-sm text-sm leading-relaxed text-muted-foreground">
            O endereço acessado não existe ou foi movido. Continue sua leitura a partir do início ou
            abra sua estante de livros.
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
            <Button asChild>
              <Link href="/">Voltar ao início</Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/books">Ir para livros</Link>
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
