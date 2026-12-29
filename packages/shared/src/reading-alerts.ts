import { z } from 'zod';

export const MAX_READING_ALERTS = 6;

export const READING_ALERT_TARGETS = ['bible', 'books'] as const;
export type ReadingAlertTarget = (typeof READING_ALERT_TARGETS)[number];

export const READING_ALERT_TARGET_LABELS: Record<ReadingAlertTarget, string> = {
  bible: 'Bíblia',
  books: 'Livros',
};

export const READING_ALERT_DAY_OPTIONS = [
  { value: 0, label: 'Domingo', shortLabel: 'Dom', tinyLabel: 'D', icsDay: 'SU' },
  { value: 1, label: 'Segunda-feira', shortLabel: 'Seg', tinyLabel: 'S', icsDay: 'MO' },
  { value: 2, label: 'Terça-feira', shortLabel: 'Ter', tinyLabel: 'T', icsDay: 'TU' },
  { value: 3, label: 'Quarta-feira', shortLabel: 'Qua', tinyLabel: 'Q', icsDay: 'WE' },
  { value: 4, label: 'Quinta-feira', shortLabel: 'Qui', tinyLabel: 'Q', icsDay: 'TH' },
  { value: 5, label: 'Sexta-feira', shortLabel: 'Sex', tinyLabel: 'S', icsDay: 'FR' },
  { value: 6, label: 'Sábado', shortLabel: 'Sáb', tinyLabel: 'S', icsDay: 'SA' },
] as const;

export type ReadingAlertDay = (typeof READING_ALERT_DAY_OPTIONS)[number]['value'];

export const READING_ALERT_DAY_PRESETS = {
  all: [0, 1, 2, 3, 4, 5, 6] as ReadingAlertDay[],
  weekdays: [1, 2, 3, 4, 5] as ReadingAlertDay[],
  weekends: [0, 6] as ReadingAlertDay[],
};

export const READING_ALERT_TIME_PRESETS = [
  '06:30',
  '07:30',
  '08:00',
  '12:30',
  '18:00',
  '20:00',
  '21:30',
  '22:00',
] as const;

export const readingAlertTargetSchema = z.enum(READING_ALERT_TARGETS);

export const readingAlertTimeSchema = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Informe um horário válido no formato HH:MM.');

export const readingAlertSchema = z
  .object({
    id: z
      .string()
      .trim()
      .min(1)
      .max(64)
      .regex(/^[a-zA-Z0-9_-]+$/, 'Identificador de alerta inválido.'),
    target: readingAlertTargetSchema,
    label: z
      .string()
      .trim()
      .min(1, 'Dê um nome ao alerta.')
      .max(60, 'O nome pode ter no máximo 60 caracteres.'),
    time: readingAlertTimeSchema,
    daysOfWeek: z
      .array(z.number().int().min(0).max(6))
      .min(1, 'Selecione ao menos um dia da semana.')
      .max(7)
      .transform((days) => Array.from(new Set(days)).sort((a, b) => a - b)),
    enabled: z.boolean(),
    bookId: z.string().trim().max(128).nullable().optional(),
    message: z
      .string()
      .trim()
      .max(120, 'A mensagem pode ter no máximo 120 caracteres.')
      .nullable()
      .optional(),
  })
  .strict()
  .superRefine((alert, ctx) => {
    if (alert.target === 'bible' && alert.bookId && alert.bookId.trim().length > 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['bookId'],
        message: 'Alertas da Bíblia não podem ser vinculados a um livro específico.',
      });
    }
  });

export type ReadingAlert = z.infer<typeof readingAlertSchema>;

export const readingAlertsListSchema = z
  .array(readingAlertSchema)
  .max(MAX_READING_ALERTS, `Você pode criar no máximo ${MAX_READING_ALERTS} alertas.`)
  .superRefine((alerts, ctx) => {
    const seen = new Set<string>();
    for (const alert of alerts) {
      if (seen.has(alert.id)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Identificador de alerta duplicado.',
        });
        return;
      }
      seen.add(alert.id);
    }
  });

export interface ReadingAlertTemplate {
  key: string;
  target: ReadingAlertTarget;
  label: string;
  time: string;
  daysOfWeek: ReadingAlertDay[];
  description: string;
  message?: string;
}

export const READING_ALERT_TEMPLATES: readonly ReadingAlertTemplate[] = [
  {
    key: 'bible-morning',
    target: 'bible',
    label: 'Devocional da manhã',
    time: '07:30',
    daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
    description: 'Bíblia · Todos os dias às 07:30',
    message: 'Separe alguns minutos para a leitura bíblica de hoje.',
  },
  {
    key: 'books-bedtime',
    target: 'books',
    label: 'Leitura antes de dormir',
    time: '21:30',
    daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
    description: 'Livros · Todos os dias às 21:30',
    message: 'Feche o dia avançando algumas páginas do seu livro.',
  },
  {
    key: 'books-lunch',
    target: 'books',
    label: 'Pausa do almoço',
    time: '12:30',
    daysOfWeek: [1, 2, 3, 4, 5],
    description: 'Livros · Seg–Sex às 12:30',
    message: 'Aproveite a pausa para ler um pouco.',
  },
  {
    key: 'bible-sunday',
    target: 'bible',
    label: 'Estudo de domingo',
    time: '09:00',
    daysOfWeek: [0],
    description: 'Bíblia · Dom às 09:00',
    message: 'Hora tranquila para aprofundar seu plano bíblico.',
  },
] as const;

export function createReadingAlertId(
  target: ReadingAlertTarget,
  existingIds: ReadonlySet<string> = new Set(),
): string {
  const base = `${target}-${Date.now().toString(36)}`;
  if (!existingIds.has(base)) return base;
  let counter = 1;
  while (existingIds.has(`${base}-${counter}`)) {
    counter += 1;
  }
  return `${base}-${counter}`;
}

export function normalizeReadingAlerts(raw: unknown): ReadingAlert[] {
  if (!Array.isArray(raw)) return [];
  const out: ReadingAlert[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (out.length >= MAX_READING_ALERTS) break;
    const parsed = readingAlertSchema.safeParse(item);
    if (!parsed.success) continue;
    if (seen.has(parsed.data.id)) continue;
    seen.add(parsed.data.id);
    out.push({
      id: parsed.data.id,
      target: parsed.data.target,
      label: parsed.data.label,
      time: parsed.data.time,
      daysOfWeek: parsed.data.daysOfWeek,
      enabled: parsed.data.enabled,
      ...(parsed.data.target === 'books' && parsed.data.bookId
        ? { bookId: parsed.data.bookId }
        : {}),
      ...(parsed.data.message ? { message: parsed.data.message } : {}),
    });
  }
  return out;
}

export function formatReadingAlertDays(daysOfWeek: readonly number[]): string {
  const sorted = Array.from(
    new Set(daysOfWeek.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6)),
  ).sort((a, b) => a - b);

  if (sorted.length === 0) return 'Sem dias';
  if (sorted.length === 7) return 'Todos os dias';
  if (sorted.length === 5 && sorted.join(',') === '1,2,3,4,5') return 'Seg–Sex';
  if (sorted.length === 2 && sorted.join(',') === '0,6') return 'Fim de semana';

  return sorted
    .map((day) => READING_ALERT_DAY_OPTIONS.find((opt) => opt.value === day)?.shortLabel ?? '')
    .filter(Boolean)
    .join(', ');
}

export interface NextReadingAlertInfo {
  alert: ReadingAlert;
  nextDate: Date;
  relativeLabel: string;
}

export function computeNextReadingAlert(
  alerts: readonly ReadingAlert[],
  now: Date = new Date(),
): NextReadingAlertInfo | null {
  let best: { alert: ReadingAlert; date: Date; dayOffset: number } | null = null;

  for (const alert of alerts) {
    if (!alert.enabled || alert.daysOfWeek.length === 0) continue;
    const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(alert.time.trim());
    if (!match) continue;
    const hour = Number(match[1]);
    const minute = Number(match[2]);
    const allowedDays = new Set(alert.daysOfWeek);

    for (let offset = 0; offset <= 7; offset += 1) {
      const candidate = new Date(now.getTime());
      candidate.setDate(now.getDate() + offset);
      candidate.setHours(hour, minute, 0, 0);
      if (!allowedDays.has(candidate.getDay())) continue;
      if (candidate.getTime() <= now.getTime()) continue;

      if (!best || candidate.getTime() < best.date.getTime()) {
        best = { alert, date: candidate, dayOffset: offset };
      }
      break;
    }
  }

  if (!best) return null;

  const dayShort =
    READING_ALERT_DAY_OPTIONS.find((opt) => opt.value === best.date.getDay())?.shortLabel ?? '';
  const relativeLabel =
    best.dayOffset === 0
      ? `Hoje às ${best.alert.time}`
      : best.dayOffset === 1
        ? `Amanhã às ${best.alert.time}`
        : `${dayShort} às ${best.alert.time}`;

  return {
    alert: best.alert,
    nextDate: best.date,
    relativeLabel,
  };
}

export function formatReadingAlertsSummary(
  alerts: readonly ReadingAlert[],
  now: Date = new Date(),
): string {
  const activeCount = alerts.filter((a) => a.enabled).length;
  if (activeCount === 0) return 'Nenhum alerta ativo';
  const countLabel = activeCount === 1 ? '1 alerta ativo' : `${activeCount} alertas ativos`;
  const next = computeNextReadingAlert(alerts, now);
  return next ? `${countLabel} · Próximo: ${next.relativeLabel}` : countLabel;
}

export interface ReadingAlertNotificationContext {
  bibleTranslation?: string;
  bibleStreakDays?: number;
  bookTitle?: string | null;
  bookProgressLabel?: string | null;
}

export function buildReadingAlertNotificationCopy(
  alert: ReadingAlert,
  context: ReadingAlertNotificationContext = {},
): { title: string; body: string } {
  const customMessage = alert.message?.trim();
  if (alert.target === 'bible') {
    const title = alert.label || 'Hora da leitura bíblica';
    if (customMessage) {
      return { title, body: customMessage };
    }
    const streakHint =
      context.bibleStreakDays && context.bibleStreakDays > 0
        ? ` Mantenha sua sequência de ${context.bibleStreakDays} ${context.bibleStreakDays === 1 ? 'dia' : 'dias'}!`
        : '';
    const translation = context.bibleTranslation ? ` (${context.bibleTranslation})` : '';
    return {
      title,
      body: `Hora de ler seu plano bíblico${translation}.${streakHint}`,
    };
  }

  const title = alert.label || 'Hora de ler';
  if (customMessage) {
    return {
      title,
      body: context.bookTitle ? `${context.bookTitle}: ${customMessage}` : customMessage,
    };
  }
  if (context.bookTitle) {
    const progressPart = context.bookProgressLabel ? ` (${context.bookProgressLabel})` : '';
    return {
      title,
      body: `Continue a leitura de "${context.bookTitle}"${progressPart}.`,
    };
  }
  return {
    title,
    body: 'Separe alguns minutos para avançar algumas páginas do seu livro atual.',
  };
}

function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

function formatIcsLocalDateTime(date: Date): string {
  const y = String(date.getFullYear()).padStart(4, '0');
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  const ss = '00';
  return `${y}${m}${d}T${hh}${mm}${ss}`;
}

function formatIcsUtcStamp(date: Date): string {
  const y = String(date.getUTCFullYear()).padStart(4, '0');
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  const hh = String(date.getUTCHours()).padStart(2, '0');
  const mm = String(date.getUTCMinutes()).padStart(2, '0');
  const ss = String(date.getUTCSeconds()).padStart(2, '0');
  return `${y}${m}${d}T${hh}${mm}${ss}Z`;
}

export function buildReadingAlertsIcs(
  alerts: readonly ReadingAlert[],
  context: {
    bibleTranslation?: string;
    booksById?: Readonly<Record<string, { title: string }>>;
    now?: Date;
  } = {},
): string {
  const now = context.now ?? new Date();
  const dtStamp = formatIcsUtcStamp(now);
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Bookself//Alertas de Leitura//PT-BR',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'X-WR-CALNAME:Bookself - Alertas de Leitura',
  ];

  for (const alert of alerts) {
    if (!alert.enabled || alert.daysOfWeek.length === 0) continue;
    const next = computeNextReadingAlert([alert], now);
    if (!next) continue;

    const endDate = new Date(next.nextDate.getTime() + 15 * 60_000);
    const byDays = alert.daysOfWeek
      .map((day) => READING_ALERT_DAY_OPTIONS.find((opt) => opt.value === day)?.icsDay)
      .filter((day): day is NonNullable<typeof day> => Boolean(day))
      .join(',');

    const bookTitle = alert.bookId ? (context.booksById?.[alert.bookId]?.title ?? null) : null;
    const copy = buildReadingAlertNotificationCopy(alert, {
      bibleTranslation: context.bibleTranslation,
      bookTitle,
    });

    lines.push('BEGIN:VEVENT');
    lines.push(`UID:bookself-alert-${alert.id}@bookself.app`);
    lines.push(`DTSTAMP:${dtStamp}`);
    lines.push(`DTSTART:${formatIcsLocalDateTime(next.nextDate)}`);
    lines.push(`DTEND:${formatIcsLocalDateTime(endDate)}`);
    lines.push(`RRULE:FREQ=WEEKLY;BYDAY=${byDays}`);
    lines.push(`SUMMARY:${escapeIcsText(copy.title)}`);
    lines.push(`DESCRIPTION:${escapeIcsText(copy.body)}`);
    lines.push('BEGIN:VALARM');
    lines.push('ACTION:DISPLAY');
    lines.push(`DESCRIPTION:${escapeIcsText(copy.title)}`);
    lines.push('TRIGGER:PT0M');
    lines.push('END:VALARM');
    lines.push('END:VEVENT');
  }

  lines.push('END:VCALENDAR');
  return lines.join('\r\n') + '\r\n';
}
