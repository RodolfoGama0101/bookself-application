import { type GoogleBookSuggestion, normalizeBookIsbn } from './google-books.ts';
import type { BookFormat, MediaStatus } from './media.ts';
import { buildCreateMediaInputFromSuggestion } from './media-catalog.ts';
import type { MediaSearchSuggestion } from './media-search.ts';
import {
  type CatalogMediaType,
  type CreateBookInput,
  createBookSchema,
  type CreateMediaItemInput,
} from './schemas.ts';

export const IMPORT_MAX_BYTES = 512_000;
export const IMPORT_MAX_ITEMS = 50;
export const IMPORT_SEARCH_DELAY_MS = 220;
export const IMPORT_SEARCH_RESULT_LIMIT = 5;

export type ImportItemKind = 'book' | CatalogMediaType;
export type ImportDraftKind = ImportItemKind | 'media';
export type ImportTargetMode = 'book' | 'movie' | 'series' | 'media' | 'auto';

export interface ImportDraftItem {
  id: string;
  kind: ImportDraftKind;
  title: string;
  author: string | null;
  isbn: string | null;
  totalPages: number | null;
  format: BookFormat | null;
  creator: string | null;
  releaseYear: number | null;
  status: MediaStatus | null;
  notes: string;
  rawQuery: string;
}

export interface ParseImportJsonOptions {
  defaultKind: ImportTargetMode;
  maxItems?: number;
}

export type ParseImportJsonResult =
  | {
      ok: true;
      items: ImportDraftItem[];
      warnings: string[];
    }
  | {
      ok: false;
      error: string;
    };

export const IMPORT_EXAMPLE_JSON_BY_MODE: Record<ImportTargetMode, string> = {
  book: JSON.stringify(
    [
      'Dom Casmurro',
      { titulo: 'Duna', autor: 'Frank Herbert' },
      { titulo: 'O Peregrino', autor: 'John Bunyan', status: 'completed' },
    ],
    null,
    2,
  ),
  movie: JSON.stringify(
    [
      'Interestelar',
      { titulo: 'Cidade de Deus', ano: 2002 },
      { titulo: 'O Senhor dos Anéis: A Sociedade do Anel', status: 'completed' },
    ],
    null,
    2,
  ),
  series: JSON.stringify(
    [
      'Breaking Bad',
      { titulo: 'The Last of Us', ano: 2023 },
      { titulo: 'Dark', status: 'completed' },
    ],
    null,
    2,
  ),
  media: JSON.stringify(
    [
      { titulo: 'Interestelar', tipo: 'filme', ano: 2014 },
      { titulo: 'Breaking Bad', tipo: 'serie', status: 'completed' },
      'Duna',
    ],
    null,
    2,
  ),
  auto: JSON.stringify(
    {
      livros: [{ titulo: 'O Peregrino', autor: 'John Bunyan' }],
      filmes: [{ titulo: 'Interestelar', ano: 2014 }],
      series: ['Dark'],
    },
    null,
    2,
  ),
};

export function buildImportAiPrompt(mode: ImportTargetMode): string {
  if (mode === 'book') {
    return (
      'Converta minha lista de livros em um JSON válido (sem texto extra) no formato de array de objetos com as chaves ' +
      '"titulo" (obrigatório), "autor" (opcional), "isbn" (opcional) e "status" (opcional: "planned", "in_progress" ou "completed"). ' +
      'Exemplo: [{"titulo": "Duna", "autor": "Frank Herbert", "status": "planned"}].'
    );
  }
  if (mode === 'movie') {
    return (
      'Converta minha lista de filmes em um JSON válido (sem texto extra) no formato de array de objetos com as chaves ' +
      '"titulo" (obrigatório), "ano" (opcional, número) e "status" (opcional: "planned", "in_progress" ou "completed"). ' +
      'Exemplo: [{"titulo": "Interestelar", "ano": 2014, "status": "completed"}].'
    );
  }
  if (mode === 'series') {
    return (
      'Converta minha lista de séries em um JSON válido (sem texto extra) no formato de array de objetos com as chaves ' +
      '"titulo" (obrigatório), "ano" (opcional, número) e "status" (opcional: "planned", "in_progress" ou "completed"). ' +
      'Exemplo: [{"titulo": "Dark", "ano": 2017, "status": "completed"}].'
    );
  }
  if (mode === 'media') {
    return (
      'Converta minha lista de filmes e séries em um JSON válido (sem texto extra) no formato de array de objetos com as chaves ' +
      '"titulo" (obrigatório), "tipo" ("filme" ou "serie"), "ano" (opcional, número) e "status" (opcional: "planned", "in_progress" ou "completed"). ' +
      'Exemplo: [{"titulo": "Interestelar", "tipo": "filme", "ano": 2014}, {"titulo": "Dark", "tipo": "serie"}].'
    );
  }
  return (
    'Converta minha lista em um JSON válido (sem texto extra) agrupado pelas chaves "livros", "filmes" e "series". ' +
    'Use objetos com "titulo" (obrigatório), "autor" (livros), "ano" (filmes/séries) e "status" (opcional: "planned", "in_progress" ou "completed").'
  );
}

function normalizeKey(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/[^a-z0-9]/g, '');
}

function normalizeComparableText(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function tokenizeComparable(raw: string): string[] {
  const normalized = normalizeComparableText(raw);
  if (!normalized) return [];
  return Array.from(new Set(normalized.split(' ').filter((token) => token.length >= 2)));
}

function stripJsonCodeFence(raw: string): string {
  const trimmed = raw.trim().replace(/^\uFEFF/, '');
  const fencedMatch = /^```(?:json|jsonc|javascript|js)?\s*\r?\n([\s\S]*?)\r?\n?```$/i.exec(
    trimmed,
  );
  if (fencedMatch?.[1] !== undefined) {
    return fencedMatch[1].trim();
  }
  return trimmed;
}

function stripTrailingCommas(raw: string): string {
  let out = '';
  let inString = false;
  let escaped = false;

  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (ch === undefined) break;

    if (inString) {
      out += ch;
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
      out += ch;
      continue;
    }

    if (ch === ',') {
      let j = i + 1;
      while (j < raw.length && /\s/.test(raw[j] ?? '')) {
        j += 1;
      }
      const next = raw[j];
      if (next === ']' || next === '}') {
        continue;
      }
    }

    out += ch;
  }

  return out;
}

function parseForgivingJson(rawText: string): { ok: true; value: unknown } | { ok: false } {
  const cleaned = stripJsonCodeFence(rawText);
  const attempts = [
    cleaned,
    stripTrailingCommas(cleaned),
    stripTrailingCommas(cleaned.replace(/[“”]/g, '"').replace(/[‘’]/g, "'")),
  ];

  for (const candidate of attempts) {
    if (!candidate) continue;
    try {
      return { ok: true, value: JSON.parse(candidate) };
    } catch {
      // Try next cleanup pass.
    }
  }

  return { ok: false };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readStringField(obj: Record<string, unknown>, aliases: readonly string[]): string | null {
  const normalizedAliases = new Set(aliases.map(normalizeKey));
  for (const [key, val] of Object.entries(obj)) {
    if (!normalizedAliases.has(normalizeKey(key))) continue;
    if (typeof val === 'string') {
      const trimmed = val.trim();
      if (trimmed) return trimmed;
    } else if (Array.isArray(val)) {
      const joined = val
        .filter((entry): entry is string => typeof entry === 'string')
        .map((entry) => entry.trim())
        .filter(Boolean)
        .join(', ');
      if (joined) return joined;
    }
  }
  return null;
}

function readIntField(obj: Record<string, unknown>, aliases: readonly string[]): number | null {
  const normalizedAliases = new Set(aliases.map(normalizeKey));
  for (const [key, val] of Object.entries(obj)) {
    if (!normalizedAliases.has(normalizeKey(key))) continue;
    if (typeof val === 'number' && Number.isFinite(val)) {
      return Math.trunc(val);
    }
    if (typeof val === 'string') {
      const digits = val.trim().match(/^\d{1,5}$/);
      if (digits?.[0]) {
        return Number(digits[0]);
      }
    }
  }
  return null;
}

function normalizeImportStatus(raw: string | null): MediaStatus | null {
  if (!raw) return null;
  const key = normalizeKey(raw);
  if (
    key === 'planned' ||
    key === 'planejado' ||
    key === 'queroler' ||
    key === 'queroassistir' ||
    key === 'lista' ||
    key === 'wishlist' ||
    key === 'towatch' ||
    key === 'toread' ||
    key === 'backlog'
  ) {
    return 'planned';
  }
  if (
    key === 'inprogress' ||
    key === 'emandamento' ||
    key === 'lendo' ||
    key === 'assistindo' ||
    key === 'reading' ||
    key === 'watching'
  ) {
    return 'in_progress';
  }
  if (
    key === 'completed' ||
    key === 'concluido' ||
    key === 'concluida' ||
    key === 'lido' ||
    key === 'assistido' ||
    key === 'finished' ||
    key === 'done' ||
    key === 'read' ||
    key === 'watched'
  ) {
    return 'completed';
  }
  if (key === 'paused' || key === 'pausado' || key === 'pausada' || key === 'onhold') {
    return 'paused';
  }
  if (key === 'dropped' || key === 'abandonado' || key === 'abandonada' || key === 'desisti') {
    return 'dropped';
  }
  return null;
}

function normalizeImportFormat(raw: string | null): BookFormat | null {
  if (!raw) return null;
  const key = normalizeKey(raw);
  if (key === 'physical' || key === 'fisico' || key === 'impresso' || key === 'paperback') {
    return 'physical';
  }
  if (key === 'ebook' || key === 'digital' || key === 'kindle') {
    return 'ebook';
  }
  if (key === 'audiobook' || key === 'audio' || key === 'audiolivro') {
    return 'audiobook';
  }
  return null;
}

function normalizeExplicitKind(raw: string | null): ImportItemKind | null {
  if (!raw) return null;
  const key = normalizeKey(raw);
  if (key === 'book' || key === 'books' || key === 'livro' || key === 'livros') {
    return 'book';
  }
  if (
    key === 'movie' ||
    key === 'movies' ||
    key === 'filme' ||
    key === 'filmes' ||
    key === 'film' ||
    key === 'cinema'
  ) {
    return 'movie';
  }
  if (
    key === 'series' ||
    key === 'serie' ||
    key === 'tv' ||
    key === 'show' ||
    key === 'shows' ||
    key === 'tvshow' ||
    key === 'anime' ||
    key === 'minisserie'
  ) {
    return 'series';
  }
  return null;
}

function resolveItemKind(
  obj: Record<string, unknown> | null,
  fallbackKind: ImportTargetMode,
): ImportDraftKind {
  if (obj) {
    const explicit = normalizeExplicitKind(readStringField(obj, ['type', 'tipo', 'kind', 'midia']));
    if (explicit) {
      if (fallbackKind === 'book') return 'book';
      if (fallbackKind === 'media' && explicit === 'book') return 'media';
      return explicit;
    }

    if (fallbackKind === 'auto') {
      const hasBookSignals =
        readStringField(obj, [
          'author',
          'autor',
          'authors',
          'autores',
          'isbn',
          'isbn13',
          'isbn10',
        ]) !== null || readIntField(obj, ['totalPages', 'paginas', 'pages', 'pageCount']) !== null;
      const hasMediaSignals =
        readStringField(obj, ['director', 'diretor', 'creator', 'criador']) !== null ||
        readIntField(obj, [
          'releaseYear',
          'year',
          'ano',
          'lancamento',
          'runtimeMinutes',
          'totalEpisodes',
        ]) !== null;
      if (hasBookSignals && !hasMediaSignals) return 'book';
      if (hasMediaSignals && !hasBookSignals) return 'media';
      return 'book';
    }
  }

  return fallbackKind === 'auto' ? 'book' : fallbackKind;
}

export function buildBookImportQuery(
  draft: Pick<ImportDraftItem, 'title' | 'author' | 'isbn'>,
): string {
  const validIsbn = draft.isbn ? normalizeBookIsbn(draft.isbn) : null;
  if (validIsbn) {
    return `isbn:${validIsbn}`;
  }
  const parts = [draft.title.trim()];
  if (draft.author?.trim()) {
    parts.push(draft.author.trim());
  }
  return parts.join(' ').replace(/\s+/g, ' ').slice(0, 120);
}

export function buildMediaImportQuery(draft: Pick<ImportDraftItem, 'title'>): string {
  return draft.title.trim().replace(/\s+/g, ' ').slice(0, 120);
}

export function buildImportQuery(draft: ImportDraftItem): string {
  return draft.kind === 'book' ? buildBookImportQuery(draft) : buildMediaImportQuery(draft);
}

function parseEntry(
  rawEntry: unknown,
  fallbackKind: ImportTargetMode,
  index: number,
  warnings: string[],
): ImportDraftItem | null {
  if (typeof rawEntry === 'string') {
    const title = rawEntry.trim();
    if (!title) {
      warnings.push(`Item ${index + 1} ignorado: texto vazio.`);
      return null;
    }
    const kind: ImportDraftKind = fallbackKind === 'auto' ? 'book' : fallbackKind;
    const draft: ImportDraftItem = {
      id: `imp-${index}`,
      kind,
      title: title.slice(0, 200),
      author: null,
      isbn: null,
      totalPages: null,
      format: null,
      creator: null,
      releaseYear: null,
      status: null,
      notes: '',
      rawQuery: '',
    };
    draft.rawQuery = buildImportQuery(draft);
    return draft;
  }

  if (!isRecord(rawEntry)) {
    warnings.push(`Item ${index + 1} ignorado: use texto ou objeto JSON.`);
    return null;
  }

  const title = readStringField(rawEntry, ['title', 'titulo', 'nome', 'name', 'obra']);
  const rawIsbn = readStringField(rawEntry, ['isbn', 'isbn13', 'isbn10']);
  const normalizedIsbn = rawIsbn ? normalizeBookIsbn(rawIsbn) : null;

  if (!title && !normalizedIsbn) {
    warnings.push(`Item ${index + 1} ignorado: campo "titulo" ausente.`);
    return null;
  }

  const explicitRawKind = normalizeExplicitKind(
    readStringField(rawEntry, ['type', 'tipo', 'kind', 'midia']),
  );
  if (fallbackKind === 'book' && explicitRawKind && explicitRawKind !== 'book') {
    warnings.push(
      `Item "${title ?? rawIsbn}": tipo "${explicitRawKind}" ajustado para pesquisa em livros.`,
    );
  }
  if (
    (fallbackKind === 'media' || fallbackKind === 'movie' || fallbackKind === 'series') &&
    explicitRawKind === 'book'
  ) {
    warnings.push(`Item "${title ?? rawIsbn}": ignorado por estar marcado como livro.`);
    return null;
  }

  const kind = resolveItemKind(rawEntry, fallbackKind);
  const author = readStringField(rawEntry, ['author', 'autor', 'authors', 'autores']);
  const creator = readStringField(rawEntry, ['creator', 'criador', 'director', 'diretor']);
  const rawPages = readIntField(rawEntry, ['totalPages', 'paginas', 'pages', 'pageCount']);
  const totalPages = rawPages !== null && rawPages >= 1 && rawPages <= 50000 ? rawPages : null;
  const rawYear = readIntField(rawEntry, ['releaseYear', 'year', 'ano', 'lancamento']);
  const releaseYear = rawYear !== null && rawYear >= 1000 && rawYear <= 2100 ? rawYear : null;
  const status = normalizeImportStatus(readStringField(rawEntry, ['status', 'situacao', 'estado']));
  const format = normalizeImportFormat(readStringField(rawEntry, ['format', 'formato']));
  const notes = readStringField(rawEntry, ['notes', 'notas', 'observacoes', 'comentario']) ?? '';

  if (rawIsbn && !normalizedIsbn) {
    warnings.push(`Item "${title ?? rawIsbn}": ISBN inválido ignorado; buscando pelo título.`);
  }

  const draft: ImportDraftItem = {
    id: `imp-${index}`,
    kind,
    title: (title ?? normalizedIsbn ?? '').slice(0, 200),
    author: author ? author.slice(0, 200) : null,
    isbn: normalizedIsbn,
    totalPages,
    format,
    creator: creator ? creator.slice(0, 200) : null,
    releaseYear,
    status,
    notes: notes.slice(0, 5000),
    rawQuery: '',
  };
  draft.rawQuery = buildImportQuery(draft);
  return draft;
}

const WRAPPER_BOOK_KEYS = new Set(['books', 'livros', 'book']);
const WRAPPER_MOVIE_KEYS = new Set(['movies', 'filmes', 'movie', 'filme']);
const WRAPPER_SERIES_KEYS = new Set(['series', 'serie', 'tv', 'shows', 'tvshows']);
const WRAPPER_GENERIC_KEYS = new Set([
  'media',
  'midias',
  'mediaitems',
  'items',
  'itens',
  'list',
  'lista',
  'catalog',
  'catalogo',
]);

export function parseImportJson(
  rawText: string,
  options: ParseImportJsonOptions,
): ParseImportJsonResult {
  const maxItems = Math.min(IMPORT_MAX_ITEMS, Math.max(1, options.maxItems ?? IMPORT_MAX_ITEMS));
  const trimmed = rawText.trim();
  if (!trimmed) {
    return { ok: false, error: 'Cole um JSON com a lista de itens para importar.' };
  }

  if (trimmed.length > IMPORT_MAX_BYTES) {
    return { ok: false, error: 'O JSON excede o limite de 512 KB.' };
  }

  const parsed = parseForgivingJson(trimmed);
  if (!parsed.ok) {
    return {
      ok: false,
      error:
        'JSON inválido. Use uma lista como ["Dom Casmurro", "Duna"] ou [{"titulo": "Duna", "autor": "Frank Herbert"}].',
    };
  }

  const warnings: string[] = [];
  const rawEntries: Array<{ entry: unknown; fallbackKind: ImportTargetMode }> = [];
  const root = parsed.value;

  if (Array.isArray(root)) {
    for (const entry of root) {
      rawEntries.push({ entry, fallbackKind: options.defaultKind });
    }
  } else if (isRecord(root)) {
    let matchedWrapper = false;
    for (const [key, val] of Object.entries(root)) {
      if (!Array.isArray(val)) continue;
      const normKey = normalizeKey(key);
      if (WRAPPER_BOOK_KEYS.has(normKey)) {
        matchedWrapper = true;
        if (
          options.defaultKind === 'media' ||
          options.defaultKind === 'movie' ||
          options.defaultKind === 'series'
        ) {
          warnings.push(`Seção "${key}" ignorada nesta tela de mídias.`);
          continue;
        }
        for (const entry of val) {
          rawEntries.push({ entry, fallbackKind: 'book' });
        }
      } else if (WRAPPER_MOVIE_KEYS.has(normKey)) {
        matchedWrapper = true;
        if (options.defaultKind === 'book') {
          warnings.push(`Seção "${key}" ignorada nesta tela de livros.`);
          continue;
        }
        for (const entry of val) {
          rawEntries.push({ entry, fallbackKind: 'movie' });
        }
      } else if (WRAPPER_SERIES_KEYS.has(normKey)) {
        matchedWrapper = true;
        if (options.defaultKind === 'book') {
          warnings.push(`Seção "${key}" ignorada nesta tela de livros.`);
          continue;
        }
        for (const entry of val) {
          rawEntries.push({ entry, fallbackKind: 'series' });
        }
      } else if (WRAPPER_GENERIC_KEYS.has(normKey)) {
        matchedWrapper = true;
        for (const entry of val) {
          rawEntries.push({ entry, fallbackKind: options.defaultKind });
        }
      }
    }

    if (!matchedWrapper) {
      // Allow pasting a single JSON object like {"titulo": "Duna"}
      rawEntries.push({ entry: root, fallbackKind: options.defaultKind });
    }
  } else {
    return {
      ok: false,
      error: 'O JSON precisa ser uma lista ([...]) ou um objeto com as listas de itens.',
    };
  }

  if (rawEntries.length === 0) {
    return { ok: false, error: 'Nenhum item compatível encontrado neste JSON.' };
  }

  if (rawEntries.length > maxItems) {
    warnings.push(
      `Limite de ${maxItems} itens por importação: os primeiros ${maxItems} foram carregados.`,
    );
  }

  const items: ImportDraftItem[] = [];
  const limited = rawEntries.slice(0, maxItems);
  for (let i = 0; i < limited.length; i += 1) {
    const slot = limited[i];
    if (!slot) continue;
    const item = parseEntry(slot.entry, slot.fallbackKind, i, warnings);
    if (item) {
      items.push(item);
    }
  }

  if (items.length === 0) {
    return {
      ok: false,
      error: warnings[0] ?? 'Nenhum item válido encontrado no JSON.',
    };
  }

  return { ok: true, items, warnings };
}

export function rankBookImportCandidates(
  draft: Pick<ImportDraftItem, 'title' | 'author' | 'isbn'>,
  candidates: readonly GoogleBookSuggestion[],
): GoogleBookSuggestion[] {
  if (candidates.length <= 1) return [...candidates];

  const targetIsbn = draft.isbn ? normalizeBookIsbn(draft.isbn) : null;
  const targetTitle = normalizeComparableText(draft.title);
  const titleTokens = tokenizeComparable(draft.title);
  const authorTokens = draft.author ? tokenizeComparable(draft.author) : [];
  const adaptationNoisePhrases = [
    'graphic novel',
    'quadrinhos',
    'hq',
    'manga',
    'box',
    'kit',
    'guia',
    'resumo',
    'colorir',
  ];
  const queryRequestsAdaptation = adaptationNoisePhrases.some((phrase) =>
    targetTitle.includes(phrase),
  );

  const scored = candidates.map((candidate, index) => {
    let score = 0;
    const candIsbn = candidate.isbn ? normalizeBookIsbn(candidate.isbn) : null;
    if (targetIsbn && candIsbn === targetIsbn) {
      score += 200;
    }

    const candTitle = normalizeComparableText(candidate.title);
    const candFull = normalizeComparableText(
      candidate.subtitle ? `${candidate.title} ${candidate.subtitle}` : candidate.title,
    );
    if (targetTitle && (candTitle === targetTitle || candFull === targetTitle)) {
      score += 120;
    } else if (targetTitle && candTitle.startsWith(targetTitle)) {
      score += 70;
    }

    if (titleTokens.length > 0) {
      const matched = titleTokens.filter((token) => candFull.includes(token)).length;
      score += Math.round((matched / titleTokens.length) * 60);
    }

    if (authorTokens.length > 0) {
      const candAuthor = normalizeComparableText(candidate.author);
      const matchedAuthor = authorTokens.filter((token) => candAuthor.includes(token)).length;
      score += Math.round((matchedAuthor / authorTokens.length) * 55);
    }

    if (!queryRequestsAdaptation) {
      for (const phrase of adaptationNoisePhrases) {
        if (candFull.includes(phrase)) {
          score -= 28;
          break;
        }
      }
    }

    if (candidate.language?.toLowerCase().startsWith('pt')) score += 18;
    if (candidate.coverUrl) score += 15;
    if (candidate.totalPages && candidate.totalPages >= 40) score += 12;
    if (candIsbn) score += 6;

    return { candidate, score, index };
  });

  scored.sort((a, b) => (b.score !== a.score ? b.score - a.score : a.index - b.index));
  return scored.map((entry) => entry.candidate);
}

export function rankMediaImportCandidates(
  draft: Pick<ImportDraftItem, 'title' | 'creator' | 'releaseYear' | 'kind'>,
  candidates: readonly MediaSearchSuggestion[],
): MediaSearchSuggestion[] {
  if (candidates.length <= 1) return [...candidates];

  const targetTitle = normalizeComparableText(draft.title);
  const titleTokens = tokenizeComparable(draft.title);
  const creatorTokens = draft.creator ? tokenizeComparable(draft.creator) : [];

  const scored = candidates.map((candidate, index) => {
    let score = 0;
    const candTitle = normalizeComparableText(candidate.title);
    const candOriginal = candidate.originalTitle
      ? normalizeComparableText(candidate.originalTitle)
      : '';

    if (targetTitle && (candTitle === targetTitle || candOriginal === targetTitle)) {
      score += 120;
    } else if (
      targetTitle &&
      (candTitle.startsWith(targetTitle) || (candOriginal && candOriginal.startsWith(targetTitle)))
    ) {
      score += 70;
    }

    if (titleTokens.length > 0) {
      const haystack = `${candTitle} ${candOriginal}`;
      const matched = titleTokens.filter((token) => haystack.includes(token)).length;
      score += Math.round((matched / titleTokens.length) * 60);
    }

    if (draft.releaseYear && candidate.releaseYear) {
      const diff = Math.abs(draft.releaseYear - candidate.releaseYear);
      if (diff === 0) score += 45;
      else if (diff === 1) score += 20;
      else score -= 10;
    }

    if (creatorTokens.length > 0 && candidate.creator) {
      const candCreator = normalizeComparableText(candidate.creator);
      const matchedCreator = creatorTokens.filter((token) => candCreator.includes(token)).length;
      score += Math.round((matchedCreator / creatorTokens.length) * 35);
    }

    if (draft.kind === 'movie' || draft.kind === 'series') {
      if (candidate.type === draft.kind) score += 25;
      else score -= 25;
    }

    if (candidate.coverUrl) score += 15;
    if (candidate.externalRating && candidate.externalRating > 0) score += 6;
    if (candidate.description) score += 5;

    return { candidate, score, index };
  });

  scored.sort((a, b) => (b.score !== a.score ? b.score - a.score : a.index - b.index));
  return scored.map((entry) => entry.candidate);
}

export function buildBookImportIdentity(
  title: string,
  author: string,
  isbn?: string | null,
): string {
  const canonical = isbn ? normalizeBookIsbn(isbn) : null;
  if (canonical) {
    return `isbn:${canonical}`;
  }
  return JSON.stringify([title.trim().toLowerCase(), author.trim().toLowerCase()]);
}

export function buildMediaImportIdentity(
  type: CatalogMediaType,
  title: string,
  releaseYear?: number | null,
  externalSource?: { provider: string; id: string } | null,
): string {
  if (externalSource?.provider && externalSource?.id) {
    return `ext:${type}|${externalSource.provider}|${externalSource.id}`;
  }
  return `media:${type}|${normalizeComparableText(title)}|${releaseYear ?? ''}`;
}

export function formatImportIdempotencyKey(prefix: 'import' | 'csv', hexHash: string): string {
  return `${prefix}-${hexHash.slice(0, 64)}`;
}

export function buildCreateBookInputFromImport(
  suggestion: GoogleBookSuggestion,
  draft: Pick<ImportDraftItem, 'author' | 'isbn' | 'totalPages' | 'format' | 'status' | 'notes'>,
  defaultStatus: MediaStatus = 'planned',
  overridePages?: number | null,
): { ok: true; data: CreateBookInput } | { ok: false; missingPages: boolean; error: string } {
  const resolvedPages = overridePages ?? suggestion.totalPages ?? draft.totalPages ?? null;
  if (!resolvedPages || resolvedPages < 1) {
    return {
      ok: false,
      missingPages: true,
      error: 'Informe o total de páginas para salvar este livro.',
    };
  }

  const resolvedStatus = draft.status ?? defaultStatus;
  const resolvedIsbn = suggestion.isbn ?? draft.isbn ?? null;
  const resolvedAuthor =
    suggestion.author && suggestion.author !== 'Autor desconhecido'
      ? suggestion.author
      : (draft.author ?? suggestion.author ?? 'Autor desconhecido');

  const parsed = createBookSchema.safeParse({
    title: suggestion.title.slice(0, 200),
    author: resolvedAuthor.slice(0, 200),
    coverUrl: suggestion.coverUrl ?? null,
    status: resolvedStatus,
    totalPages: Math.min(50000, Math.round(resolvedPages)),
    currentPage: resolvedStatus === 'completed' ? Math.min(50000, Math.round(resolvedPages)) : 0,
    format: draft.format ?? 'physical',
    isbn: resolvedIsbn,
    publisher: suggestion.publisher ? suggestion.publisher.slice(0, 120) : null,
    tags: suggestion.categories.slice(0, 5).map((tag) => tag.slice(0, 40)),
    notes: (draft.notes || suggestion.description || '').slice(0, 5000),
  });

  if (!parsed.success) {
    return {
      ok: false,
      missingPages: false,
      error: parsed.error.issues[0]?.message ?? 'Dados inválidos para salvar o livro.',
    };
  }

  return { ok: true, data: parsed.data };
}

export function buildCreateMediaInputFromImport(
  suggestion: MediaSearchSuggestion,
  draft: Pick<ImportDraftItem, 'status' | 'notes'>,
  defaultStatus: MediaStatus = 'planned',
): { ok: true; data: CreateMediaItemInput } | { ok: false; error: string } {
  const resolvedStatus = draft.status ?? defaultStatus;
  const parsed = buildCreateMediaInputFromSuggestion(suggestion, resolvedStatus);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? 'Dados inválidos para salvar a mídia.',
    };
  }

  const notes = (draft.notes || parsed.data.notes || '').slice(0, 5000);
  return {
    ok: true,
    data: {
      ...parsed.data,
      notes,
    },
  };
}
