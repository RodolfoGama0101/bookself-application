'use client';

import {
  buildCollectionSharePath,
  buildCollectionShareUrl,
  type CollectionComputedStats,
  formatCollectionShareText,
} from '@bookself/shared';
import { Check, Copy, ExternalLink, RefreshCw, Share2, ShieldOff, Sparkles } from 'lucide-react';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { Collection, SharedCollectionShowcase } from '@/lib/bookself-provider';

interface CollectionSharePanelProps {
  collection: Collection;
  stats: CollectionComputedStats;
  busy: boolean;
  error: string | null;
  onPublish: () => Promise<SharedCollectionShowcase | null>;
  onRevoke: () => Promise<void>;
  onNotify: (tone: 'success' | 'error', message: string) => void;
}

function formatShareTimestamp(raw: string | null | undefined): string {
  if (!raw) return '';
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return '';
  return new Intl.DateTimeFormat('pt-BR', {
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(parsed);
}

export function CollectionSharePanel({
  collection,
  stats,
  busy,
  error,
  onPublish,
  onRevoke,
  onNotify,
}: CollectionSharePanelProps) {
  const [copiedKind, setCopiedKind] = useState<'link' | 'summary' | null>(null);

  const shareId = collection.shareId ?? null;
  const sharePath = shareId ? buildCollectionSharePath(shareId) : '';
  const shareUrl = useMemo(() => {
    if (!shareId) return '';
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    return buildCollectionShareUrl(shareId, origin);
  }, [shareId]);

  async function writeClipboard(text: string, kind: 'link' | 'summary', successMsg: string) {
    try {
      if (typeof navigator === 'undefined' || !navigator.clipboard) {
        onNotify('error', 'Área de transferência indisponível neste navegador.');
        return;
      }
      await navigator.clipboard.writeText(text);
      setCopiedKind(kind);
      window.setTimeout(() => {
        setCopiedKind((current) => (current === kind ? null : current));
      }, 2200);
      onNotify('success', successMsg);
    } catch {
      onNotify('error', 'Não foi possível copiar para a área de transferência.');
    }
  }

  async function handleCopySummary() {
    if (!shareUrl) return;
    const summaryText = formatCollectionShareText(
      {
        name: collection.name,
        itemCount: stats.totalItems,
        completedCount: stats.completedCount,
        averageRating: stats.averageRating,
        typeCounts: stats.typeCounts,
      },
      shareUrl,
    );
    await writeClipboard(summaryText, 'summary', 'Resumo e link da vitrine copiados.');
  }

  return (
    <div className="rounded-2xl border border-primary/25 bg-surface-subtle p-4 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Share2 className="h-4 w-4 text-primary" aria-hidden="true" />
            <h4 className="font-serif text-base font-bold text-foreground">
              Vitrine compartilhável
            </h4>
            {shareId ? (
              <Badge variant="success">Link ativo</Badge>
            ) : (
              <Badge variant="muted">Privada</Badge>
            )}
          </div>
          <p className="text-xs leading-relaxed text-muted-foreground">
            {shareId
              ? 'Qualquer pessoa com o link visualiza a vitrine somente leitura em 1 leitura. Notas privadas e dados da sua conta nunca são exibidos.'
              : 'Gere um snapshot público somente leitura com mosaico de capas, progresso e avaliações — mantendo anotações privadas protegidas.'}
          </p>
        </div>
      </div>

      {error ? <Alert tone="error">{error}</Alert> : null}

      {shareId ? (
        <div className="space-y-3">
          <div className="flex flex-col gap-2 sm:flex-row">
            <Input
              id={`collection-share-url-${collection.id}`}
              aria-label="Link público da vitrine"
              readOnly
              value={shareUrl}
              onFocus={(e) => e.currentTarget.select()}
              className="font-mono text-xs bg-card"
            />
            <div className="flex flex-wrap gap-2 shrink-0">
              <Button
                type="button"
                size="sm"
                onClick={() =>
                  void writeClipboard(
                    shareUrl,
                    'link',
                    'Link da vitrine copiado para a área de transferência.',
                  )
                }
              >
                {copiedKind === 'link' ? (
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>{copiedKind === 'link' ? 'Copiado' : 'Copiar link'}</span>
              </Button>
              <Button asChild size="sm" variant="outline">
                <Link href={sharePath} target="_blank" rel="noopener noreferrer">
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Abrir vitrine</span>
                </Link>
              </Button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <span className="text-xs text-muted-foreground">
              {collection.sharedAt
                ? `Publicada em ${formatShareTimestamp(collection.sharedAt)}`
                : 'Vitrine ativa'}
            </span>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() => void handleCopySummary()}
              >
                {copiedKind === 'summary' ? (
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>{copiedKind === 'summary' ? 'Resumo copiado' : 'Copiar resumo'}</span>
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() => void onPublish()}
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{busy ? 'Atualizando…' : 'Atualizar snapshot'}</span>
              </Button>
              <Button
                type="button"
                size="sm"
                variant="destructive"
                disabled={busy}
                onClick={() => void onRevoke()}
              >
                <ShieldOff className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Revogar link</span>
              </Button>
            </div>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs text-muted-foreground">
            Até 50 itens são incluídos automaticamente no snapshot público.
          </span>
          <Button type="button" size="sm" disabled={busy} onClick={() => void onPublish()}>
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{busy ? 'Gerando vitrine…' : 'Gerar link da vitrine'}</span>
          </Button>
        </div>
      )}
    </div>
  );
}
