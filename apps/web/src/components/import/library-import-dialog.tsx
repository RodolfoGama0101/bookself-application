'use client';

import type { ImportTargetMode } from '@bookself/shared';
import dynamic from 'next/dynamic';
import { useState } from 'react';
import { LibraryJsonImport } from '@/components/import/library-json-import';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';

const BookCsvImport = dynamic(
  () => import('@/components/book-csv-import').then((mod) => mod.BookCsvImport),
  {
    ssr: false,
    loading: () => <Skeleton className="h-24 w-full rounded-xl" />,
  },
);

export interface LibraryImportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  defaultMode: ImportTargetMode;
  allowModeSwitch?: boolean;
  allowCsv?: boolean;
  title?: string;
  description?: string;
  onImported?: (message: string, tone: 'success' | 'warning' | 'error') => void;
}

export function LibraryImportDialog({
  open,
  onOpenChange,
  defaultMode,
  allowModeSwitch = false,
  allowCsv = false,
  title,
  description,
  onImported,
}: LibraryImportDialogProps) {
  const [tab, setTab] = useState<'json' | 'csv'>('json');

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      setTab('json');
    }
    onOpenChange(nextOpen);
  };

  const resolvedTitle =
    title ??
    (defaultMode === 'book'
      ? 'Importar livros'
      : defaultMode === 'media' || defaultMode === 'movie' || defaultMode === 'series'
        ? 'Importar filmes e séries'
        : 'Importar lista');

  const resolvedDescription =
    description ??
    (allowCsv && tab === 'csv'
      ? 'Envie uma planilha CSV ou TSV com cabeçalho para importar até 50 livros.'
      : defaultMode === 'book'
        ? 'Cole uma lista em JSON para buscar os livros automaticamente no Google Books.'
        : 'Cole uma lista em JSON para buscar títulos automaticamente no catálogo.');

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{resolvedTitle}</DialogTitle>
          <DialogDescription>{resolvedDescription}</DialogDescription>
        </DialogHeader>

        {allowCsv ? (
          <Tabs
            value={tab}
            onValueChange={(next) => setTab(next as 'json' | 'csv')}
            className="space-y-4"
          >
            <TabsList>
              <TabsTrigger value="json">Colar JSON</TabsTrigger>
              <TabsTrigger value="csv">Arquivo CSV</TabsTrigger>
            </TabsList>
            <TabsContent value="json">
              <LibraryJsonImport
                defaultMode={defaultMode}
                allowModeSwitch={allowModeSwitch}
                onImported={(message, tone) => {
                  handleOpenChange(false);
                  onImported?.(message, tone);
                }}
                onClose={() => handleOpenChange(false)}
              />
            </TabsContent>
            <TabsContent value="csv">
              <BookCsvImport
                embedded
                onCompleted={(result) => {
                  if (result.saved + result.pending > 0 && result.errors.length === 0) {
                    handleOpenChange(false);
                    onImported?.(`Importação concluída: ${result.message}`, result.tone);
                  }
                }}
                onClose={() => handleOpenChange(false)}
              />
            </TabsContent>
          </Tabs>
        ) : (
          <LibraryJsonImport
            defaultMode={defaultMode}
            allowModeSwitch={allowModeSwitch}
            onImported={(message, tone) => {
              handleOpenChange(false);
              onImported?.(message, tone);
            }}
            onClose={() => handleOpenChange(false)}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
