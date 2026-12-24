'use client';

import { getCoverImageUrl } from '@bookself/shared';
import { X } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogOverlay, DialogPortal } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';

export interface DetailSheetFrameProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  closeLabel?: string;
  closeDisabled?: boolean;
  backdropCoverUrl?: string | null;
  headerLeft?: ReactNode;
  hero: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  className?: string;
  onCloseAutoFocus?: (event: Event) => void;
}

export function DetailSheetFrame({
  open,
  onOpenChange,
  closeLabel = 'Fechar detalhes',
  closeDisabled = false,
  backdropCoverUrl,
  headerLeft,
  hero,
  children,
  footer,
  className,
  onCloseAutoFocus,
}: DetailSheetFrameProps) {
  const ambientUrl = getCoverImageUrl(backdropCoverUrl, 160);

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && closeDisabled) return;
        onOpenChange(next);
      }}
    >
      <DialogPortal>
        <DialogOverlay />
        <DialogContent
          showCloseButton={false}
          onCloseAutoFocus={onCloseAutoFocus}
          onInteractOutside={(event) => {
            if (closeDisabled) event.preventDefault();
          }}
          onEscapeKeyDown={(event) => {
            if (closeDisabled) event.preventDefault();
          }}
          className={cn(
            'animate-sheet-surface bottom-0 left-0 right-0 top-auto flex max-h-[92dvh] w-full max-w-none translate-x-0 translate-y-0 flex-col gap-0 overflow-hidden rounded-b-none rounded-t-3xl border-b-0 bg-card p-0 pb-0 shadow-2xl sm:bottom-auto sm:left-1/2 sm:right-auto sm:top-1/2 sm:max-h-[88dvh] sm:w-[calc(100%-2rem)] sm:max-w-2xl sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl sm:border-b sm:p-0',
            className,
          )}
        >
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain scrollbar-thin">
            <div className="relative overflow-hidden border-b border-border/60 bg-surface-subtle/50">
              {ambientUrl ? (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 overflow-hidden"
                >
                  <img
                    src={ambientUrl}
                    alt=""
                    referrerPolicy="no-referrer"
                    decoding="async"
                    className="h-full w-full scale-125 object-cover opacity-20 blur-2xl saturate-125 dark:opacity-25"
                  />
                  <div className="absolute inset-0 bg-gradient-to-b from-card/35 via-card/75 to-card" />
                </div>
              ) : (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 bg-gradient-to-b from-surface-subtle to-card"
                />
              )}

              <div className="relative">
                <div aria-hidden="true" className="flex justify-center pt-2 sm:hidden">
                  <span className="h-1 w-10 rounded-full bg-foreground/20" />
                </div>

                {headerLeft ? (
                  <div className="flex items-center justify-between gap-2 px-4 pt-2 sm:px-6 sm:pt-4">
                    <div className="min-w-0 flex-1">{headerLeft}</div>
                    <Button
                      type="button"
                      size="icon"
                      variant="outline"
                      disabled={closeDisabled}
                      aria-label={closeLabel}
                      onClick={() => onOpenChange(false)}
                      className="h-9 w-9 shrink-0 rounded-full border-border/80 bg-card/85 text-foreground backdrop-blur-md hover:bg-card"
                    >
                      <X aria-hidden="true" className="h-4 w-4" />
                    </Button>
                  </div>
                ) : (
                  <Button
                    type="button"
                    size="icon"
                    variant="outline"
                    disabled={closeDisabled}
                    aria-label={closeLabel}
                    onClick={() => onOpenChange(false)}
                    className="absolute right-4 top-3 z-10 h-9 w-9 shrink-0 rounded-full border-border/80 bg-card/85 text-foreground backdrop-blur-md hover:bg-card sm:right-5 sm:top-5"
                  >
                    <X aria-hidden="true" className="h-4 w-4" />
                  </Button>
                )}

                <div
                  className={cn(
                    'px-5 pb-5 sm:px-7 sm:pb-6',
                    headerLeft ? 'pt-2 sm:pt-3' : 'pt-4 sm:pr-16 sm:pt-7',
                  )}
                >
                  {hero}
                </div>
              </div>
            </div>

            <div className="space-y-6 px-5 py-5 sm:px-7 sm:py-6">{children}</div>
          </div>

          {footer ? (
            <div className="shrink-0 border-t border-border bg-card/95 px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur-sm sm:px-7 sm:py-4">
              {footer}
            </div>
          ) : (
            <div aria-hidden="true" className="h-[env(safe-area-inset-bottom)] shrink-0" />
          )}
        </DialogContent>
      </DialogPortal>
    </Dialog>
  );
}

export function DetailSection({
  title,
  action,
  children,
  className,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn('space-y-2.5', className)}>
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-sm font-semibold text-foreground">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  );
}

export interface DetailSpecItem {
  label: string;
  value: string;
  tabular?: boolean;
}

export function DetailSpecGrid({ items }: { items: readonly DetailSpecItem[] }) {
  if (items.length === 0) return null;

  return (
    <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-border bg-border">
      {items.map((item, index) => (
        <div
          key={item.label}
          className={cn(
            'min-w-0 bg-card px-3.5 py-3',
            items.length % 2 === 1 && index === items.length - 1 && 'col-span-2',
          )}
        >
          <dt className="text-xs text-muted-foreground">{item.label}</dt>
          <dd
            className={cn(
              'mt-0.5 truncate text-sm font-medium text-foreground',
              item.tabular && 'font-metric',
            )}
            title={item.value}
          >
            {item.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function formatDetailDate(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return null;
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(parsed);
}
