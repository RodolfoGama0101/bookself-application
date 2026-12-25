import { z } from 'zod';

export const FAMILY_RELATIONSHIPS = [
  'spouse',
  'child',
  'parent',
  'sibling',
  'grandparent',
  'grandchild',
  'relative',
  'friend',
  'other',
] as const;

export type FamilyRelationship = (typeof FAMILY_RELATIONSHIPS)[number];

export const FAMILY_RELATIONSHIP_LABELS: Record<FamilyRelationship, string> = {
  spouse: 'Cônjuge',
  child: 'Filho(a)',
  parent: 'Pai / Mãe',
  sibling: 'Irmão / Irmã',
  grandparent: 'Avô / Avó',
  grandchild: 'Neto(a)',
  relative: 'Familiar',
  friend: 'Amigo(a)',
  other: 'Outro',
};

export const FAMILY_INVITE_STATUSES = ['pending', 'accepted', 'revoked', 'expired'] as const;

export type FamilyInviteStatus = (typeof FAMILY_INVITE_STATUSES)[number];

export const FAMILY_INVITE_STATUS_LABELS: Record<FamilyInviteStatus, string> = {
  pending: 'Pendente',
  accepted: 'Aceito',
  revoked: 'Revogado',
  expired: 'Expirado',
};

export interface FamilyVisibility {
  shareBible: boolean;
  shareBooks: boolean;
  shareMovies: boolean;
  shareSeries: boolean;
  shareReadingActivity: boolean;
}

export const DEFAULT_FAMILY_VISIBILITY: FamilyVisibility = {
  shareBible: true,
  shareBooks: true,
  shareMovies: true,
  shareSeries: true,
  shareReadingActivity: true,
};

export const FAMILY_VISIBILITY_FIELDS: ReadonlyArray<{
  key: keyof FamilyVisibility;
  label: string;
  shortLabel: string;
  description: string;
}> = [
  {
    key: 'shareBible',
    label: 'Progresso da Bíblia',
    shortLabel: 'Bíblia',
    description: 'Capítulos lidos, plano ativo e sequência bíblica (sem notas pessoais).',
  },
  {
    key: 'shareBooks',
    label: 'Livros',
    shortLabel: 'Livros',
    description: 'Estante, status, páginas e avaliações (sem notas nem citações).',
  },
  {
    key: 'shareMovies',
    label: 'Filmes',
    shortLabel: 'Filmes',
    description: 'Lista de filmes, status e avaliações pessoais.',
  },
  {
    key: 'shareSeries',
    label: 'Séries',
    shortLabel: 'Séries',
    description: 'Lista de séries, episódio atual e avaliações.',
  },
  {
    key: 'shareReadingActivity',
    label: 'Atividade de leitura',
    shortLabel: 'Atividade',
    description: 'Sequência diária de leitura e resumo dos últimos 7 dias.',
  },
];

export const familyRelationshipSchema = z.enum(FAMILY_RELATIONSHIPS);

export const familyVisibilitySchema = z
  .object({
    shareBible: z.boolean(),
    shareBooks: z.boolean(),
    shareMovies: z.boolean(),
    shareSeries: z.boolean(),
    shareReadingActivity: z.boolean(),
  })
  .strict();

export const createFamilyInviteSchema = z
  .object({
    relationship: familyRelationshipSchema,
    relationshipLabel: z
      .string()
      .trim()
      .max(40, 'O rótulo personalizado pode ter no máximo 40 caracteres.')
      .nullable()
      .optional(),
    visibility: familyVisibilitySchema,
    note: z.string().trim().max(160, 'A mensagem pode ter no máximo 160 caracteres.').optional(),
  })
  .strict();

export const acceptFamilyInviteSchema = z
  .object({
    relationship: familyRelationshipSchema,
    relationshipLabel: z
      .string()
      .trim()
      .max(40, 'O rótulo personalizado pode ter no máximo 40 caracteres.')
      .nullable()
      .optional(),
    visibility: familyVisibilitySchema,
  })
  .strict();

export const updateFamilyMemberSchema = z
  .object({
    relationship: familyRelationshipSchema.optional(),
    relationshipLabel: z
      .string()
      .trim()
      .max(40, 'O rótulo personalizado pode ter no máximo 40 caracteres.')
      .nullable()
      .optional(),
    visibility: familyVisibilitySchema.optional(),
  })
  .strict()
  .refine(
    (data) =>
      data.relationship !== undefined ||
      data.relationshipLabel !== undefined ||
      data.visibility !== undefined,
    { message: 'Informe ao menos um campo para atualizar.' },
  );

export type CreateFamilyInviteInput = z.infer<typeof createFamilyInviteSchema>;
export type AcceptFamilyInviteInput = z.infer<typeof acceptFamilyInviteSchema>;
export type UpdateFamilyMemberInput = z.infer<typeof updateFamilyMemberSchema>;

export function getReciprocalRelationship(relationship: FamilyRelationship): FamilyRelationship {
  switch (relationship) {
    case 'parent':
      return 'child';
    case 'child':
      return 'parent';
    case 'grandparent':
      return 'grandchild';
    case 'grandchild':
      return 'grandparent';
    default:
      return relationship;
  }
}

export function formatRelationshipLabel(
  relationship: FamilyRelationship,
  customLabel?: string | null,
): string {
  const trimmed = customLabel?.trim() ?? '';
  if (trimmed.length > 0) {
    return trimmed;
  }
  return FAMILY_RELATIONSHIP_LABELS[relationship];
}

export function countEnabledVisibilityScopes(visibility: FamilyVisibility): number {
  let count = 0;
  if (visibility.shareBible) count += 1;
  if (visibility.shareBooks) count += 1;
  if (visibility.shareMovies) count += 1;
  if (visibility.shareSeries) count += 1;
  if (visibility.shareReadingActivity) count += 1;
  return count;
}

export function formatVisibilitySummary(visibility: FamilyVisibility): string {
  const enabled: string[] = [];
  for (const field of FAMILY_VISIBILITY_FIELDS) {
    if (visibility[field.key]) {
      enabled.push(field.shortLabel);
    }
  }
  if (enabled.length === 0) {
    return 'Nada compartilhado';
  }
  if (enabled.length === FAMILY_VISIBILITY_FIELDS.length) {
    return 'Tudo compartilhado';
  }
  return enabled.join(', ');
}

export function buildFamilyInvitePath(code: string): string {
  return `/family?invite=${encodeURIComponent(code.trim())}`;
}

export function buildFamilyInviteUrl(origin: string, code: string): string {
  const normalizedOrigin = origin.trim().replace(/\/+$/, '');
  return `${normalizedOrigin}${buildFamilyInvitePath(code)}`;
}

export function extractFamilyInviteCode(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) return '';

  try {
    const url = new URL(trimmed);
    const param = url.searchParams.get('invite');
    if (param) {
      return param.trim();
    }
  } catch {
    const match = /[?&]invite=([^&#\s]+)/i.exec(trimmed);
    if (match?.[1]) {
      try {
        return decodeURIComponent(match[1]).trim();
      } catch {
        return match[1].trim();
      }
    }
  }

  return trimmed.replace(/[^A-Za-z0-9_-]/g, '');
}

export function formatFamilyInviteShareText(input: {
  code: string;
  relationship: FamilyRelationship;
  relationshipLabel?: string | null;
  url?: string;
}): string {
  const label = formatRelationshipLabel(input.relationship, input.relationshipLabel);
  if (input.url?.trim()) {
    return `Quero compartilhar minha leitura e progresso no Bookself com você (${label}). Aceite o convite: ${input.url.trim()}`;
  }
  return `Quero compartilhar minha leitura e progresso no Bookself com você (${label}). Use o código de convite: ${input.code.trim()}`;
}
