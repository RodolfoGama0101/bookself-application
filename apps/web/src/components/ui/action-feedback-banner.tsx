'use client';

import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Info,
  Loader2,
  RotateCcw,
  X,
} from 'lucide-react';
import { Alert, type AlertTone } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export type ActionFeedbackTone = AlertTone;

export interface ActionFeedbackBannerProps {
  tone?: ActionFeedbackTone;
  message: string;
  undoLabel?: string;
  undoPending?: boolean;
  onUndo?: () => Promise<void> | void;
  actionLabel?: string;
  actionPending?: boolean;
  onAction?: () => Promise<void> | void;
  onDismiss?: () => void;
  className?: string;
}

const TONE_ICONS: Record<ActionFeedbackTone, typeof Info> = {
  error: AlertCircle,
  warning: AlertTriangle,
  success: CheckCircle2,
  info: Info,
};

export function ActionFeedbackBanner({
  tone = 'info',
  message,
  undoLabel = 'Desfazer',
  undoPending = false,
  onUndo,
  actionLabel = 'Tentar novamente',
  actionPending = false,
  onAction,
  onDismiss,
  className,
}: ActionFeedbackBannerProps) {
  const Icon = TONE_ICONS[tone];

  return (
    <Alert
      tone={tone}
      showIcon={false}
      aria-live={tone === 'error' ? 'assertive' : 'polite'}
      className={cn(
        'animate-banner-enter flex flex-wrap items-center justify-between gap-3 shadow-sm',
        className,
      )}
    >
      <div className="flex min-w-0 flex-1 items-start gap-2.5">
        <Icon aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
        <p className="min-w-0 flex-1">{message}</p>
      </div>

      <div className="flex items-center gap-1.5">
        {onAction ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={actionPending}
            onClick={() => void onAction()}
            className="h-9 border-current/25 bg-card/90 text-foreground hover:bg-card"
          >
            {actionPending ? (
              <Loader2 aria-hidden="true" className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <RotateCcw aria-hidden="true" className="h-3.5 w-3.5" />
            )}
            <span>{actionPending ? 'Processando...' : actionLabel}</span>
          </Button>
        ) : null}

        {onUndo ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={undoPending}
            onClick={() => void onUndo()}
            className="h-9 border-current/25 bg-card/90 text-foreground hover:bg-card"
          >
            {undoPending ? (
              <Loader2 aria-hidden="true" className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <RotateCcw aria-hidden="true" className="h-3.5 w-3.5" />
            )}
            <span>{undoPending ? 'Desfazendo...' : undoLabel}</span>
          </Button>
        ) : null}

        {onDismiss ? (
          <Button
            type="button"
            size="icon"
            variant="ghost"
            aria-label="Dispensar aviso"
            onClick={onDismiss}
            className="h-9 w-9 text-current hover:bg-black/5 dark:hover:bg-white/10"
          >
            <X aria-hidden="true" className="h-4 w-4" />
          </Button>
        ) : null}
      </div>
    </Alert>
  );
}
