import { createBookSchema } from './schemas.ts';

export const CSV_MAX_BYTES = 512_000;
export const CSV_MAX_ROWS = 50;
const CSV_MAX_RECORD_SIZE = 16_000;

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

function parseDelimitedText(text: string, delimiter: string): string[][] {
  const input = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  let recordLength = 0;

  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i]!;
    recordLength += 1;
    if (recordLength > CSV_MAX_RECORD_SIZE) {
      throw new Error('Linha do CSV excede o limite permitido.');
    }

    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      if (field.length === 0) {
        inQuotes = true;
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === delimiter) {
      row.push(field);
      field = '';
      continue;
    }

    if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && input[i + 1] === '\n') {
        i += 1;
      }
      row.push(field);
      field = '';
      if (row.some((cell) => cell.length > 0)) {
        rows.push(row);
      }
      row = [];
      recordLength = 0;
      continue;
    }

    field += ch;
  }

  if (inQuotes) {
    throw new Error('Aspas não fechadas no CSV.');
  }

  row.push(field);
  if (row.some((cell) => cell.length > 0)) {
    rows.push(row);
  }
  return rows;
}

export function parseBookCsvText(text: string): string[][] {
  for (const delimiter of [',', ';', '\t']) {
    try {
      const records = parseDelimitedText(text, delimiter);
      if ((records[0]?.length ?? 0) > 1) {
        return records;
      }
    } catch {
      // Retry with the next supported delimiter.
    }
  }
  throw new Error('Use um CSV com cabeçalho e colunas separadas por vírgulas ou ponto e vírgula.');
}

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

export function canonicalBookIsbn(raw: string): string | null {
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

export function importBookIdentity(title: string, author: string, isbn?: string | null): string {
  const canonical = isbn ? canonicalBookIsbn(isbn) : null;
  return canonical
    ? 'isbn:' + canonical
    : JSON.stringify([title.trim().toLowerCase(), author.trim().toLowerCase()]);
}

export function prepareBookRow(row: string[], mapping: CsvMapping) {
  const rawIsbn = mapping.isbn >= 0 ? (row[mapping.isbn]?.trim() ?? '') : '';
  const isbn = rawIsbn ? canonicalBookIsbn(rawIsbn) : null;
  const result = createBookSchema.safeParse({
    title: mapping.title >= 0 ? row[mapping.title]?.trim() : undefined,
    author: mapping.author >= 0 ? row[mapping.author]?.trim() : undefined,
    totalPages: mapping.totalPages >= 0 ? Number(row[mapping.totalPages]?.trim()) : undefined,
    isbn,
    status: 'planned',
  });
  if (rawIsbn && !isbn) return { error: 'O ISBN desta linha é inválido.' } as const;
  if (!result.success)
    return { error: 'Preencha título, autor e número de páginas válidos.' } as const;
  return { book: result.data } as const;
}
