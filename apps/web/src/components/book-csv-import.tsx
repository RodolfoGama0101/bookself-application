'use client';

import { SyncMutationError } from '@bookself/shared';
import {
  CheckCircle2,
  ChevronDown,
  Download,
  FileSpreadsheet,
  Loader2,
  UploadCloud,
  X,
} from 'lucide-react';
import { useId, useMemo, useRef, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Progress } from '@/components/ui/progress';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  CSV_MAX_BYTES,
  CSV_MAX_ROWS,
  type CsvMapping,
  importBookIdentity,
  importFields,
  mapBookHeaders,
  parseBookCsv,
  prepareBookRow,
} from '@/lib/book-csv';
import { useBookself } from '@/lib/bookself-provider';
import { cn } from '@/lib/utils';

export interface BookCsvImportResult {
  saved: number;
  pending: number;
  conflicts: number;
  skipped: number;
  errors: number[];
  message: string;
  tone: 'success' | 'warning' | 'error';
}

export interface BookCsvImportProps {
  defaultOpen?: boolean;
  embedded?: boolean;
  onCompleted?: (result: BookCsvImportResult) => void;
  onClose?: () => void;
}

const SAMPLE_CSV_CONTENT = [
  'titulo,autor,paginas,isbn',
  'Dom Casmurro,Machado de Assis,256,9788535914849',
  'O Peregrino,John Bunyan,240,9788538300670',
].join('\n');

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1).replace('.', ',')} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`;
}

function downloadSampleCsv() {
  const blob = new Blob([SAMPLE_CSV_CONTENT], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'modelo-livros-bookself.csv';
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export function BookCsvImport({
  defaultOpen = false,
  embedded = false,
  onCompleted,
  onClose,
}: BookCsvImportProps) {
  const { addBook, readBooksForImport } = useBookself();
  const id = useId();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [file, setFile] = useState<string[][]>([]);
  const [fileMeta, setFileMeta] = useState<{ name: string; size: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const [mapping, setMapping] = useState<CsvMapping>(mapBookHeaders([]));
  const [reviewed, setReviewed] = useState<number[]>([]);
  const [problem, setProblem] = useState('');
  const [report, setReport] = useState<{ message: string; tone: 'success' | 'warning' } | null>(
    null,
  );
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState({ current: 0, total: 0 });

  const headers = file[0] ?? [];
  const rows = useMemo(
    () => file.slice(1).map((row) => prepareBookRow(row, mapping)),
    [file, mapping],
  );

  const summary = useMemo(() => {
    let validWithIsbn = 0;
    let needsReview = 0;
    let invalid = 0;
    let ready = 0;
    for (const [index, row] of rows.entries()) {
      if (!row.book) {
        invalid += 1;
      } else if (row.book.isbn) {
        validWithIsbn += 1;
        ready += 1;
      } else {
        needsReview += 1;
        if (reviewed.includes(index)) {
          ready += 1;
        }
      }
    }
    return { validWithIsbn, needsReview, invalid, ready };
  }, [reviewed, rows]);

  function clearFile() {
    setFile([]);
    setFileMeta(null);
    setReviewed([]);
    setProblem('');
    setReport(null);
    setProgress({ current: 0, total: 0 });
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  }

  async function load(selected: File) {
    setFile([]);
    setFileMeta(null);
    setReviewed([]);
    setProblem('');
    setReport(null);
    try {
      if (selected.size > CSV_MAX_BYTES) {
        throw new Error('Escolha um CSV de até 512 KB.');
      }
      const data = parseBookCsv(await selected.arrayBuffer());
      if (data.length < 2 || data.length > CSV_MAX_ROWS + 1) {
        throw new Error('Inclua entre 1 e 50 livros por arquivo, além do cabeçalho.');
      }
      setMapping(mapBookHeaders(data[0] ?? []));
      setFile(data);
      setFileMeta({ name: selected.name, size: selected.size });
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'Não foi possível ler o arquivo.');
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  }

  async function save() {
    setBusy(true);
    setProblem('');
    setReport(null);
    setProgress({ current: 0, total: rows.length });
    try {
      const session = await readBooksForImport();
      if (!session) throw new Error('Sessão indisponível.');
      const { books, signal } = session;
      const seen = new Set(
        books.map((book) => importBookIdentity(book.title, book.details.author, book.details.isbn)),
      );
      let saved = 0;
      let skipped = 0;
      let conflicts = 0;
      let pending = 0;
      const errors: number[] = [];

      for (const [index, row] of rows.entries()) {
        setProgress({ current: index + 1, total: rows.length });
        if (!row.book || (!row.book.isbn && !reviewed.includes(index))) {
          skipped += 1;
          continue;
        }
        const identity = importBookIdentity(row.book.title, row.book.author, row.book.isbn);
        if (seen.has(identity)) {
          conflicts += 1;
          continue;
        }
        try {
          const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(identity));
          const key =
            'csv-' +
            [...new Uint8Array(hash)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
          if (signal.aborted) throw new Error('Sessão encerrada.');
          const data = row.book;
          const attempt = () => {
            if (signal.aborted) throw new Error('Sessão encerrada.');
            return addBook(data, key);
          };
          let result;
          try {
            result = await attempt();
          } catch (error) {
            if (!(error instanceof SyncMutationError) || error.status !== 429) throw error;
            await new Promise((resolve) =>
              setTimeout(resolve, Math.max(1, error.retryAfterSeconds ?? 1) * 1000),
            );
            result = await attempt();
          }
          if (result.status === 'queued') pending += 1;
          else saved += 1;
          seen.add(identity);
        } catch (error) {
          if (error instanceof SyncMutationError && error.status === 409) conflicts += 1;
          else errors.push(index + 2);
        }
      }

      const parts = [
        `${saved} salvo(s)`,
        pending > 0 ? `${pending} na fila offline` : null,
        conflicts > 0 ? `${conflicts} duplicidade(s)` : null,
        skipped > 0 ? `${skipped} ignorado(s)` : null,
      ].filter(Boolean);
      const message =
        parts.join(' · ') + (errors.length ? `. Falha nas linhas ${errors.join(', ')}.` : '.');
      const tone: 'success' | 'warning' | 'error' =
        errors.length > 0 && saved + pending === 0
          ? 'error'
          : errors.length > 0 || pending > 0
            ? 'warning'
            : 'success';

      const resultPayload: BookCsvImportResult = {
        saved,
        pending,
        conflicts,
        skipped,
        errors,
        message,
        tone,
      };

      if (onCompleted && saved + pending > 0 && errors.length === 0) {
        clearFile();
        onCompleted(resultPayload);
        return;
      }

      setReport({ message, tone: tone === 'error' ? 'warning' : tone });
      onCompleted?.(resultPayload);
    } catch {
      setProblem('Não foi possível conferir a estante. Verifique a conexão e tente novamente.');
    } finally {
      setBusy(false);
    }
  }

  const content = (
    <div className="space-y-4">
      {!fileMeta ? (
        <div className="space-y-3">
          <div
            onDragOver={(event) => {
              event.preventDefault();
              if (!busy) setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(event) => {
              event.preventDefault();
              setDragging(false);
              if (busy) return;
              const dropped = event.dataTransfer.files?.[0];
              if (dropped) void load(dropped);
            }}
            className={cn(
              'relative rounded-xl border border-dashed transition-colors focus-within:ring-2 focus-within:ring-ring',
              dragging
                ? 'border-foreground bg-surface-subtle'
                : 'border-border bg-surface-subtle/35 hover:border-muted-foreground/60 hover:bg-surface-subtle/60',
            )}
          >
            <Input
              ref={fileInputRef}
              id={id + '-file'}
              type="file"
              accept=".csv,.tsv,text/csv"
              disabled={busy}
              className="sr-only"
              onChange={(event) => {
                const selected = event.currentTarget.files?.[0];
                if (selected) void load(selected);
              }}
            />
            <Label
              htmlFor={id + '-file'}
              className="flex cursor-pointer flex-col items-center justify-center gap-2.5 px-4 py-8 text-center"
            >
              <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-border bg-card text-foreground">
                <UploadCloud aria-hidden="true" className="h-5 w-5" />
              </div>
              <div className="space-y-1">
                <p className="text-sm font-semibold text-foreground">
                  Clique para escolher ou arraste seu arquivo CSV
                </p>
                <p className="text-xs text-muted-foreground">
                  CSV ou TSV com cabeçalho · até {CSV_MAX_ROWS} livros · máx. 512 KB
                </p>
              </div>
            </Label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
            <span>
              Colunas recomendadas: <span className="font-mono text-foreground">titulo</span>,{' '}
              <span className="font-mono text-foreground">autor</span>,{' '}
              <span className="font-mono text-foreground">paginas</span>,{' '}
              <span className="font-mono text-foreground">isbn</span>
            </span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="min-h-9 gap-1.5 px-2.5 text-xs"
              onClick={downloadSampleCsv}
            >
              <Download aria-hidden="true" className="h-3.5 w-3.5" />
              Baixar modelo
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-surface-subtle/40 px-3.5 py-2.5">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border bg-card text-foreground">
              <FileSpreadsheet aria-hidden="true" className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-foreground">{fileMeta.name}</p>
              <p className="font-metric text-xs text-muted-foreground">
                {formatFileSize(fileMeta.size)} · {rows.length}{' '}
                {rows.length === 1 ? 'linha' : 'linhas'}
              </p>
            </div>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="Remover arquivo CSV"
            disabled={busy}
            onClick={clearFile}
            className="h-9 w-9 shrink-0 text-muted-foreground hover:text-foreground"
          >
            <X aria-hidden="true" className="h-4 w-4" />
          </Button>
        </div>
      )}

      {problem ? <Alert tone="error">{problem}</Alert> : null}

      {headers.length > 0 ? (
        <>
          <div className="space-y-2.5 rounded-xl border border-border bg-surface-subtle/30 p-3.5">
            <p className="text-xs font-semibold text-foreground">Mapeamento de colunas</p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {importFields.map(({ name, label }) => (
                <Field key={name}>
                  <Label htmlFor={`${id}-${name}`} className="text-xs text-muted-foreground">
                    {label}
                  </Label>
                  <Select
                    value={String(mapping[name])}
                    disabled={busy}
                    onValueChange={(val) => {
                      setReviewed([]);
                      setMapping((current) => ({
                        ...current,
                        [name]: Number(val),
                      }));
                    }}
                  >
                    <SelectTrigger id={`${id}-${name}`} className="h-9 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="-1">Sem coluna</SelectItem>
                      {headers.map((header, index) => (
                        <SelectItem key={index} value={String(index)}>
                          {header || 'Coluna ' + (index + 1)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <span className="font-metric font-medium text-foreground">
              {summary.ready} pronto(s) para importar
            </span>
            {summary.needsReview > 0 ? (
              <span>· {summary.needsReview} sem ISBN (revise abaixo)</span>
            ) : null}
            {summary.invalid > 0 ? (
              <span className="text-destructive">· {summary.invalid} inválido(s)</span>
            ) : null}
          </div>

          <ul className="scrollbar-thin max-h-[34dvh] space-y-2 overflow-y-auto overscroll-contain pr-0.5 sm:max-h-[40dvh]">
            {rows.map((row, index) => {
              const rowCheckboxId = `${id}-row-${index}`;
              const isChecked = reviewed.includes(index);
              return (
                <li key={index} className="rounded-xl border border-border bg-card p-3 text-sm">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <p className="truncate font-medium text-foreground">
                        {row.book ? row.book.title : `Linha ${index + 2}`}
                      </p>
                      <p className="truncate text-xs text-muted-foreground">
                        {row.book
                          ? [row.book.author, `${row.book.totalPages} p.`, row.book.isbn]
                              .filter(Boolean)
                              .join(' · ')
                          : row.error}
                      </p>
                    </div>
                    {!row.book ? (
                      <Badge variant="destructive">Inválido</Badge>
                    ) : row.book.isbn ? (
                      <Badge variant="success">Pronto</Badge>
                    ) : isChecked ? (
                      <Badge variant="success">Confirmado</Badge>
                    ) : (
                      <Badge variant="warning">Sem ISBN</Badge>
                    )}
                  </div>

                  {row.book && !row.book.isbn ? (
                    <div className="mt-2.5 flex items-center gap-2 border-t border-border/60 pt-2">
                      <Checkbox
                        id={rowCheckboxId}
                        checked={isChecked}
                        disabled={busy}
                        onCheckedChange={(checked) => {
                          const accept = checked === true;
                          setReviewed((current) =>
                            accept
                              ? [...current, index]
                              : current.filter((entry) => entry !== index),
                          );
                        }}
                      />
                      <Label
                        htmlFor={rowCheckboxId}
                        className="cursor-pointer text-xs text-muted-foreground peer-disabled:cursor-not-allowed peer-disabled:opacity-60"
                      >
                        Importar esta edição sem ISBN
                      </Label>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>

          {busy ? (
            <div className="space-y-2">
              <div className="flex items-center gap-2 text-xs font-medium text-foreground">
                <Loader2
                  aria-hidden="true"
                  className="h-3.5 w-3.5 animate-spin text-muted-foreground"
                />
                <span className="font-metric">
                  Importando {progress.current} de {progress.total}...
                </span>
              </div>
              <Progress
                value={
                  progress.total > 0 ? Math.round((progress.current / progress.total) * 100) : 0
                }
                label="Progresso da importação CSV"
              />
            </div>
          ) : null}

          <div className="flex shrink-0 flex-col-reverse gap-2 border-t border-border pb-1 pt-3 sm:flex-row sm:items-center sm:justify-between">
            <Button type="button" variant="outline" disabled={busy} onClick={onClose ?? clearFile}>
              {onClose ? 'Cancelar' : 'Trocar arquivo'}
            </Button>
            <Button
              type="button"
              onClick={() => void save()}
              disabled={busy || summary.ready === 0}
              className="min-h-10"
            >
              {busy
                ? 'Importando...'
                : `Importar ${summary.ready} ${summary.ready === 1 ? 'livro' : 'livros'}`}
            </Button>
          </div>
        </>
      ) : onClose ? (
        <div className="flex justify-end pt-1">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancelar
          </Button>
        </div>
      ) : null}

      {report ? (
        <div className="flex items-start gap-2 rounded-xl border border-border bg-surface-subtle/50 p-3 text-xs text-foreground">
          <CheckCircle2
            aria-hidden="true"
            className={cn(
              'mt-0.5 h-4 w-4 shrink-0',
              report.tone === 'warning' ? 'text-warning' : 'text-success',
            )}
          />
          <p role="status">{report.message}</p>
        </div>
      ) : null}
    </div>
  );

  if (embedded) {
    return content;
  }

  return (
    <Collapsible defaultOpen={defaultOpen} className="rounded-xl border border-border bg-card">
      <CollapsibleTrigger asChild>
        <Button
          variant="ghost"
          size="bare"
          className="group w-full justify-between gap-3 px-4 py-3 text-left text-foreground sm:px-5"
        >
          Importar livros por CSV
          <ChevronDown
            aria-hidden="true"
            className="size-4 shrink-0 text-muted-foreground transition-transform group-data-[state=open]:rotate-180"
          />
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent
        forceMount
        className="border-t border-border px-4 py-4 data-[state=closed]:hidden sm:px-5 sm:pb-5"
      >
        {content}
      </CollapsibleContent>
    </Collapsible>
  );
}
