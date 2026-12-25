import {
  BIBLE_TRANSLATION,
  BIBLE_TRANSLATION_LABELS,
  type BibleTranslationPreference,
} from '@bookself/shared';

export function shouldSyncRemoteTheme(
  hasStoredLocalTheme: boolean,
  updatedAt: string | null | undefined,
): boolean {
  return Boolean(updatedAt) && !hasStoredLocalTheme;
}

export function resolveBibleTranslationDisplay(preference?: BibleTranslationPreference | null): {
  code: string;
  description: string;
} {
  const code = preference ?? BIBLE_TRANSLATION.code;
  const description =
    BIBLE_TRANSLATION_LABELS[code] ?? `${BIBLE_TRANSLATION.name} (${BIBLE_TRANSLATION.code})`;
  return { code, description };
}
