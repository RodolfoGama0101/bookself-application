import { createBookSchema } from '@bookself/shared';
import { parse } from 'csv-parse/browser/esm/sync';

export const CSV_MAX_BYTES = 512_000;
export const CSV_MAX_ROWS = 50;

export function parseBookCsv(data: ArrayBuffer): string[][] {
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(data);
  } catch {
    text = new TextDecoder('windows-1252').decode(data);
  }

  for (const delimiter of [',', ';', '\t']) {
    try {
      const records: unknown = parse(text, {
        delimiter,
        bom: true,
        skip_empty_lines: true,
        relax_column_count: true,
        max_record_size: 16000,
      });
      if (Array.isArray(records) && records.every(isStringRow) && (records[0]?.length ?? 0) > 1) {
        return records;
      }
    } catch {
      // Retry with the next supported delimiter.
    }
  }
  throw new Error('Use um CSV com cabeçalho e colunas separadas por vírgulas ou ponto e vírgula.');
}

function isStringRow(row: unknown): row is string[] {
  return Array.isArray(row) && row.every((column: unknown) => typeof column === 'string');
}

export const importFields = [
  { name: 'title', label: 'Título', aliases: ['titulo', 'title'] },
  { name: 'author', label: 'Autor', aliases: ['autor', 'author', 'authors'] },
  {
    name: 'totalPages',
    label: 'Páginas',
    aliases: ['paginas', 'pages', 'page count', 'totalpages'],
  },
  { name: 'isbn', label: 'ISBN', aliases: ['isbn', 'isbn13', 'isbn10'] },
] as const;

export type CsvMapping = Record<(typeof importFields)[number]['name'], number>;

export function mapBookHeaders(headers: string[]): CsvMapping {
  const names = headers.map((name) =>
    name
      .trim()
      .toLowerCase()
      .normalize('NFD')
      .replace(/\p{Diacritic}/gu, ''),
  );
  return {
    title: names.findIndex((name) => name === 'titulo' || name === 'title'),
    author: names.findIndex((name) => importFields[1].aliases.some((alias) => name === alias)),
    totalPages: names.findIndex((name) => importFields[2].aliases.some((alias) => name === alias)),
    isbn: names.findIndex((name) => importFields[3].aliases.some((alias) => name === alias)),
  };
}

export function canonicalBookIsbn(raw: string) {
  let digits = raw.replace(/[\s-]/g, '').toUpperCase();
  const checksum = (prefix: string) =>
    (10 -
      ([...prefix].reduce((sum, char, index) => sum + Number(char) * (index % 2 ? 3 : 1), 0) %
        10)) %
    10;

  if (/^\d{9}[0-9X]$/.test(digits)) {
    const total = [...digits].reduce(
      (sum, char, index) => sum + (char === 'X' ? 10 : Number(char)) * (10 - index),
      0,
    );
    if (total % 11 !== 0) return null;
    digits = '978' + digits.slice(0, 9);
    digits += checksum(digits);
  }
  if (!/^(978|979)\d{10}$/.test(digits) || checksum(digits.slice(0, 12)) !== Number(digits[12])) {
    return null;
  }
  return digits;
}

export function importBookIdentity(title: string, author: string, isbn?: string | null) {
  return isbn && canonicalBookIsbn(isbn)
    ? 'isbn:' + canonicalBookIsbn(isbn)
    : JSON.stringify([title.trim().toLowerCase(), author.trim().toLowerCase()]);
}

export function prepareBookRow(row: string[], mapping: CsvMapping) {
  const rawIsbn = row[mapping.isbn]?.trim() ?? '';
  const isbn = rawIsbn ? canonicalBookIsbn(rawIsbn) : null;
  const result = createBookSchema.safeParse({
    title: row[mapping.title]?.trim(),
    author: row[mapping.author]?.trim(),
    totalPages: Number(row[mapping.totalPages]?.trim()),
    isbn,
    status: 'planned',
  });
  if (rawIsbn && !isbn) return { error: 'O ISBN desta linha é inválido.' } as const;
  if (!result.success)
    return { error: 'Preencha título, autor e número de páginas válidos.' } as const;
  return { book: result.data } as const;
}
