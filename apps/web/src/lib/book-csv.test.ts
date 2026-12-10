import assert from 'node:assert/strict';
import test from 'node:test';
import {
  canonicalBookIsbn,
  importBookIdentity,
  mapBookHeaders,
  parseBookCsv,
  prepareBookRow,
} from './book-csv.ts';

test('loads Windows-1252 with semicolons, quoted columns and ISBN-10', () => {
  const bytes = Uint8Array.from(
    'Título;Autor;Páginas;ISBN\r\n"Livro; novo";Autora;123;0-306-40615-2',
    (char) => char.charCodeAt(0),
  );
  const [headers = [], row = []] = parseBookCsv(bytes.buffer);
  const result = prepareBookRow(row, mapBookHeaders(headers));
  assert.equal(result.book?.title, 'Livro; novo');
  assert.equal(result.book?.isbn, '9780306406157');
  assert.equal(canonicalBookIsbn('9780306406158'), null);
});

test('identifies duplicates across ISBN formats and validates incomplete rows', () => {
  const mapping = mapBookHeaders(['ISBN', 'Páginas', 'Autor', 'Título']);
  assert.ok(prepareBookRow(['', '0', 'Autora', 'Livro'], mapping).error);
  assert.equal(
    importBookIdentity('Livro', 'Autora', '0-306-40615-2'),
    importBookIdentity('Outro título', 'Outro autor', '9780306406157'),
  );
});
