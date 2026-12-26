import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  canonicalBookIsbn,
  importBookIdentity,
  mapBookHeaders,
  parseBookCsvText,
  prepareBookRow,
} from './book-csv.ts';

describe('shared book-csv helpers', () => {
  it('parses semicolon-delimited CSV with BOM and quoted fields', () => {
    const csv =
      '\uFEFFTítulo;Autor;Páginas;ISBN\r\n"Duna, Edição Especial";Frank Herbert;680;8576570084\r\n';
    const rows = parseBookCsvText(csv);
    assert.equal(rows.length, 2);
    assert.equal(rows[1]?.[0], 'Duna, Edição Especial');
    const mapping = mapBookHeaders(rows[0]!);
    assert.deepEqual(mapping, { title: 0, author: 1, totalPages: 2, isbn: 3 });

    const prepared = prepareBookRow(rows[1]!, mapping);
    assert.ok('book' in prepared && prepared.book);
    assert.equal(prepared.book.title, 'Duna, Edição Especial');
    assert.equal(prepared.book.isbn, '9788576570080');
  });

  it('deduplicates books across ISBN-10 and ISBN-13 formats', () => {
    assert.equal(canonicalBookIsbn('85-7657-008-4'), '9788576570080');
    assert.equal(
      importBookIdentity('Duna', 'Frank Herbert', '8576570084'),
      importBookIdentity('Duna (Nova Ed.)', 'F. Herbert', '9788576570080'),
    );
    assert.equal(canonicalBookIsbn('1234567890'), null);
  });

  it('validates incomplete rows and invalid ISBNs', () => {
    const mapping = { title: 0, author: 1, totalPages: 2, isbn: 3 };
    const badIsbn = prepareBookRow(['Duna', 'Frank Herbert', '680', 'invalid'], mapping);
    assert.ok('error' in badIsbn);
    const missingPages = prepareBookRow(['Duna', 'Frank Herbert', '', ''], mapping);
    assert.ok('error' in missingPages);
  });
});
