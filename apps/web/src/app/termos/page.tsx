import type { Metadata } from 'next';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { PageHeader } from '@/components/ui/page-header';

export const metadata: Metadata = {
  title: 'Termos de Uso',
  description: 'Condições gerais para uso da aplicação Bookself.',
};

export default function TermsOfUsePage() {
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader
        className="border-0 pb-0"
        title="Termos de Uso"
        description="Condições gerais para utilização do Bookself na organização de livros, leitura bíblica e mídias pessoais."
        actions={
          <Button asChild variant="outline" size="sm">
            <Link href="/">Voltar ao início</Link>
          </Button>
        }
      />

      <div className="space-y-4">
        <Card>
          <CardHeader>
            <CardTitle className="text-base font-semibold">1. Sobre o serviço</CardTitle>
          </CardHeader>
          <CardContent className="text-sm leading-relaxed text-muted-foreground">
            O Bookself é uma plataforma de uso pessoal para catalogar livros, filmes, séries e
            músicas, organizar estantes e acompanhar planos e sessões de leitura bíblica.
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base font-semibold">2. Conta e responsabilidade</CardTitle>
          </CardHeader>
          <CardContent className="text-sm leading-relaxed text-muted-foreground">
            Você é responsável por manter a confidencialidade de suas credenciais de acesso
            (e-mail/senha ou conta Google) e pelas informações, notas e avaliações registradas na
            sua estante pessoal.
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base font-semibold">
              3. Uso aceitável e limites de serviço
            </CardTitle>
          </CardHeader>
          <CardContent className="text-sm leading-relaxed text-muted-foreground">
            Não é permitido tentar acessar dados de outros usuários, contornar controles de
            autenticação ou realizar automações abusivas. A API aplica limites de taxa por conta
            para preservar a estabilidade e a disponibilidade gratuita do serviço.
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base font-semibold">
              4. Metadados externos e disponibilidade
            </CardTitle>
          </CardHeader>
          <CardContent className="text-sm leading-relaxed text-muted-foreground">
            Informações e capas obtidas de catálogos públicos externos pertencem aos respectivos
            provedores e podem variar conforme disponibilidade. O serviço é oferecido &ldquo;como
            está&rdquo;, podendo passar por melhorias e manutenções programadas.
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base font-semibold">
              5. Encerramento da conta e privacidade
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm leading-relaxed text-muted-foreground">
            <p>
              Você pode encerrar o uso e excluir permanentemente sua conta e dados associados a
              qualquer momento em{' '}
              <Link
                href="/account"
                className="font-medium text-foreground underline underline-offset-4"
              >
                Conta e preferências
              </Link>
              . O tratamento de dados segue a nossa{' '}
              <Link
                href="/privacidade"
                className="font-medium text-foreground underline underline-offset-4"
              >
                Política de Privacidade
              </Link>
              .
            </p>
            <div className="flex flex-wrap gap-2 pt-1">
              <Button asChild size="sm">
                <Link href="/privacidade">Ver Política de Privacidade</Link>
              </Button>
              <Button asChild size="sm" variant="outline">
                <Link href="/">Voltar ao início</Link>
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
