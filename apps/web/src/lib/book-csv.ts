import { parseBookCsvText } from '@bookself/shared';

export {
  canonicalBookIsbn,
  CSV_MAX_BYTES,
  CSV_MAX_ROWS,
  type CsvMapping,
  importBookIdentity,
  importFields,
  mapBookHeaders,
  prepareBookRow,
} from '@bookself/shared';

export function parseBookCsv(data: ArrayBuffer): string[][] {
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(data);
  } catch {
    text = new TextDecoder('windows-1252').decode(data);
  }
  return parseBookCsvText(text);
}
