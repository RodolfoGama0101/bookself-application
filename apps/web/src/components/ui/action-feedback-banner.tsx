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
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export type ActionFeedbackTone = 'error' | 'warning' | 'success' | 'info';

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

const TONE_STYLES: Record<ActionFeedbackTone, string> = {
  error: 'border-destructive/35 bg-destructive-subtle text-destructive-foreground',
  warning: 'border-warning/35 bg-warning-subtle text-warning-foreground',
  success: 'border-success/35 bg-success-subtle text-success-foreground',
  info: 'border-info/35 bg-info-subtle text-info-foreground',
};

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
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      aria-live={tone === 'error' ? 'assertive' : 'polite'}
      className={cn(
        'flex flex-wrap items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-xs font-medium leading-relaxed shadow-sm',
        TONE_STYLES[tone],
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
    </div>
  );
}
