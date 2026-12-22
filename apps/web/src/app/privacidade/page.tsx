import type { Metadata } from 'next';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { PageHeader } from '@/components/ui/page-header';

export const metadata: Metadata = {
  title: 'Política de Privacidade',
  description: 'Como o Bookself coleta, armazena, exporta e exclui seus dados pessoais.',
};

export default function PrivacyPolicyPage() {
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader
        className="border-0 pb-0"
        title="Política de Privacidade"
        description="Transparência sobre os dados tratados pelo Bookself, onde ficam armazenados e como você pode exportá-los ou removê-los."
        actions={
          <Button asChild variant="outline" size="sm">
            <Link href="/">Voltar ao início</Link>
          </Button>
        }
      />

      <div className="space-y-4">
        <Card>
          <CardHeader>
            <CardTitle className="text-base font-semibold">1. Dados coletados</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2.5 text-sm leading-relaxed text-muted-foreground">
            <p>
              Quando você cria uma conta ou entra via Firebase Authentication (e-mail/senha ou
              Google), tratamos apenas os dados necessários para identificar sua sessão: UID da
              conta, e-mail, nome de exibição e provedor de autenticação.
            </p>
            <p>
              Também armazenamos os registros que você adiciona voluntariamente: livros, filmes,
              séries, músicas, estantes/coleções, planos de leitura bíblica, capítulos concluídos,
              sessões/metas de leitura e preferências de conta (fuso horário, idioma, tradução e
              tema).
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base font-semibold">2. Finalidade e armazenamento</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2.5 text-sm leading-relaxed text-muted-foreground">
            <p>
              Os dados são utilizados exclusivamente para sincronizar sua biblioteca pessoal,
              acompanhar seu progresso de leitura e manter suas preferências entre dispositivos.
            </p>
            <p>
              O armazenamento em nuvem ocorre no Cloud Firestore sob isolamento estrito por usuário
              (UID) por meio da API oficial do Bookself, com bloqueio de acesso direto ao banco pelo
              navegador. Não vendemos dados pessoais e não exibimos anúncios.
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base font-semibold">
              3. Cache local e provedores externos
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2.5 text-sm leading-relaxed text-muted-foreground">
            <p>
              Para oferecer carregamento rápido e consulta offline, a aplicação mantém cópia local
              no navegador separada por conta (UID) e limpa esses dados ao sair ou excluir a conta.
            </p>
            <p>
              Buscas de catálogo e capas (como Google Books, Open Library, TMDB, TVMaze, Deezer e
              iTunes) enviam apenas os termos pesquisados pela API, sem compartilhar seu e-mail ou
              identificador de conta com esses provedores.
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base font-semibold">
              4. Seus direitos (LGPD — Exportação e Exclusão)
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm leading-relaxed text-muted-foreground">
            <p>
              Você pode baixar uma cópia completa dos seus dados em formato JSON e solicitar a
              exclusão definitiva da sua conta — removendo registros do Cloud Firestore e o usuário
              do Firebase Authentication — diretamente na página{' '}
              <Link
                href="/account"
                className="font-medium text-foreground underline underline-offset-4"
              >
                Conta e preferências
              </Link>
              .
            </p>
            <div className="flex flex-wrap gap-2 pt-1">
              <Button asChild size="sm">
                <Link href="/account">Gerenciar conta e dados</Link>
              </Button>
              <Button asChild size="sm" variant="outline">
                <Link href="/termos">Ler Termos de Uso</Link>
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
