'use client';

import { SyncMutationError } from '@bookself/shared';
import { useId, useMemo, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Field } from '@/components/ui/field';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useBookself } from '@/lib/bookself-provider';
import {
  CSV_MAX_BYTES,
  CSV_MAX_ROWS,
  importBookIdentity,
  importFields,
  mapBookHeaders,
  parseBookCsv,
  prepareBookRow,
  type CsvMapping,
} from '@/lib/book-csv';

export function BookCsvImport({ defaultOpen = false }: { defaultOpen?: boolean }) {
  const { addBook, readBooksForImport } = useBookself();
  const id = useId();
  const [file, setFile] = useState<string[][]>([]);
  const [mapping, setMapping] = useState<CsvMapping>(mapBookHeaders([]));
  const [reviewed, setReviewed] = useState<number[]>([]);
  const [problem, setProblem] = useState('');
  const [report, setReport] = useState('');
  const [busy, setBusy] = useState(false);
  const headers = file[0] ?? [];
  const rows = useMemo(
    () => file.slice(1).map((row) => prepareBookRow(row, mapping)),
    [file, mapping],
  );

  async function load(selected: File) {
    setFile([]);
    setReviewed([]);
    setProblem('');
    setReport('');
    try {
      if (selected.size > CSV_MAX_BYTES) throw new Error('Escolha um CSV de até 512 KB.');
      const data = parseBookCsv(await selected.arrayBuffer());
      if (data.length < 2 || data.length > CSV_MAX_ROWS + 1) {
        throw new Error('Inclua entre 1 e 50 livros por arquivo, além do cabeçalho.');
      }
      setMapping(mapBookHeaders(data[0] ?? []));
      setFile(data);
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'Não foi possível ler o arquivo.');
    }
  }

  async function save() {
    setBusy(true);
    setProblem('');
    setReport('');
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
        if (!row.book || (!row.book.isbn && !reviewed.includes(index))) {
          skipped++;
          continue;
        }
        const identity = importBookIdentity(row.book.title, row.book.author, row.book.isbn);
        if (seen.has(identity)) {
          conflicts++;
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
          if (result.status === 'queued') pending++;
          else saved++;
          seen.add(identity);
        } catch (error) {
          if (error instanceof SyncMutationError && error.status === 409) conflicts++;
          else errors.push(index + 2);
        }
      }
      setReport(
        `${saved} salvos, ${pending} na fila, ${conflicts} duplicidades e ${skipped} ignorados.` +
          (errors.length ? ' Falha nas linhas ' + errors.join(', ') + '.' : ''),
      );
    } catch {
      setProblem('Não foi possível conferir a estante. Verifique a conexão e tente novamente.');
    } finally {
      setBusy(false);
    }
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
        className="space-y-4 border-t border-border px-4 py-4 data-[state=closed]:hidden sm:px-5 sm:pb-5"
      >
        <Field>
          <Label htmlFor={id + '-file'}>Arquivo CSV com cabeçalho</Label>
          <Input
            id={id + '-file'}
            type="file"
            accept=".csv,.tsv,text/csv"
            disabled={busy}
            onChange={(event) => {
              const selected = event.currentTarget.files?.[0];
              if (selected) void load(selected);
            }}
          />
        </Field>
        {problem ? (
          <p className="text-sm text-destructive" role="alert">
            {problem}
          </p>
        ) : null}
        {headers.length > 0 ? (
          <>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {importFields.map(({ name, label }) => (
                <Field key={name}>
                  <Label htmlFor={`${id}-${name}`}>{label}</Label>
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
                    <SelectTrigger id={`${id}-${name}`}>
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
            <ul className="scrollbar-thin max-h-80 divide-y overflow-auto overscroll-contain rounded-md border">
              {rows.map((row, index) => (
                <li className="p-3 text-sm" key={index}>
                  <strong>Linha {index + 2}</strong>
                  <span> {row.book ? row.book.title + ' · ' + row.book.author : row.error}</span>
                  {row.book && !row.book.isbn ? (
                    <div className="mt-1 flex items-center gap-2">
                      <Checkbox
                        id={id + '-row-' + index}
                        checked={reviewed.includes(index)}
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
                        htmlFor={id + '-row-' + index}
                        className="cursor-pointer text-inherit peer-disabled:cursor-not-allowed peer-disabled:opacity-60"
                      >
                        Importar esta edição sem ISBN
                      </Label>
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
            <Button
              type="button"
              onClick={() => void save()}
              disabled={
                busy ||
                !rows.some((row, index) => row.book && (row.book.isbn || reviewed.includes(index)))
              }
            >
              {busy ? 'Importando...' : 'Confirmar importação'}
            </Button>
          </>
        ) : null}
        {report ? (
          <p className="text-sm" role="status">
            {report}
          </p>
        ) : null}
      </CollapsibleContent>
    </Collapsible>
  );
}
