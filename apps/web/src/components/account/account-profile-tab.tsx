'use client';

import {
  BIBLE_TRANSLATION_LABELS,
  BIBLE_TRANSLATION_VALUES,
  type BibleTranslationPreference,
  COMMON_TIMEZONES,
  detectDeviceTimezone,
  USER_LOCALE_LABELS,
  USER_LOCALE_VALUES,
  type UserLocale,
} from '@bookself/shared';
import { Save } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { AccountProfileFormSkeleton } from '@/components/ui/page-skeleton';

export interface AccountProfileTabProps {
  loading: boolean;
  hasProfile: boolean;
  displayName: string;
  timezone: string;
  locale: UserLocale;
  bibleTranslation: BibleTranslationPreference;
  onDisplayNameChange: (value: string) => void;
  onTimezoneChange: (value: string) => void;
  onLocaleChange: (value: UserLocale) => void;
  onBibleTranslationChange: (value: BibleTranslationPreference) => void;
  onSave: () => Promise<void>;
}

export function AccountProfileTab({
  loading,
  hasProfile,
  displayName,
  timezone,
  locale,
  bibleTranslation,
  onDisplayNameChange,
  onTimezoneChange,
  onLocaleChange,
  onBibleTranslationChange,
  onSave,
}: AccountProfileTabProps) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const timezoneOptions = useMemo(() => {
    const exists = COMMON_TIMEZONES.some((tz) => tz.value === timezone);
    if (exists || !timezone.trim()) return COMMON_TIMEZONES;
    return [{ value: timezone, label: `${timezone} (atual)` }, ...COMMON_TIMEZONES];
  }, [timezone]);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setSuccess(null);
    setSaving(true);
    try {
      await onSave();
      setSuccess('Perfil e preferências regionais salvos.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível salvar o perfil.');
    } finally {
      setSaving(false);
    }
  }

  if (loading && !hasProfile) {
    return (
      <div aria-busy="true" className="py-1">
        <p role="status" aria-live="polite" className="sr-only">
          Carregando perfil da conta…
        </p>
        <AccountProfileFormSkeleton />
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      <div className="divide-y divide-border/80">
        <div className="grid gap-2 py-5 first:pt-1 sm:grid-cols-[minmax(0,220px)_1fr] sm:items-start sm:gap-6">
          <div className="space-y-1">
            <Label htmlFor="profile-display-name" className="text-sm font-semibold text-foreground">
              Nome de exibição
            </Label>
            <p className="text-xs leading-relaxed text-muted-foreground">
              Como seu nome aparece no menu lateral e nos resumos.
            </p>
          </div>
          <div className="max-w-md">
            <Input
              id="profile-display-name"
              value={displayName}
              maxLength={80}
              placeholder="Como você quer ser chamado"
              onChange={(e) => onDisplayNameChange(e.target.value)}
            />
          </div>
        </div>

        <div className="grid gap-2 py-5 sm:grid-cols-[minmax(0,220px)_1fr] sm:items-start sm:gap-6">
          <div className="space-y-1">
            <Label htmlFor="profile-timezone" className="text-sm font-semibold text-foreground">
              Fuso horário
            </Label>
            <p className="text-xs leading-relaxed text-muted-foreground">
              Define o virar do dia no calendário, metas e sequência.
            </p>
          </div>
          <div className="max-w-md space-y-2">
            <Select value={timezone} onValueChange={onTimezoneChange}>
              <SelectTrigger id="profile-timezone">
                <SelectValue placeholder="Selecione um fuso horário" />
              </SelectTrigger>
              <SelectContent>
                {timezoneOptions.map((tz) => (
                  <SelectItem key={tz.value} value={tz.value}>
                    {tz.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button
              variant="link"
              size="bare"
              type="button"
              className="min-h-8 px-0 text-xs"
              onClick={() => onTimezoneChange(detectDeviceTimezone())}
            >
              Usar fuso do dispositivo
            </Button>
          </div>
        </div>

        <div className="grid gap-2 py-5 sm:grid-cols-[minmax(0,220px)_1fr] sm:items-start sm:gap-6">
          <div className="space-y-1">
            <Label htmlFor="profile-locale" className="text-sm font-semibold text-foreground">
              Idioma
            </Label>
            <p className="text-xs leading-relaxed text-muted-foreground">
              A interface atualmente está disponível em Português (Brasil).
            </p>
          </div>
          <div className="max-w-md">
            <Select value={locale} onValueChange={(value) => onLocaleChange(value as UserLocale)}>
              <SelectTrigger id="profile-locale">
                <SelectValue placeholder="Selecione o idioma" />
              </SelectTrigger>
              <SelectContent>
                {USER_LOCALE_VALUES.map((loc) => (
                  <SelectItem key={loc} value={loc} disabled={loc !== 'pt-BR'}>
                    {loc === 'pt-BR'
                      ? USER_LOCALE_LABELS[loc]
                      : `${USER_LOCALE_LABELS[loc]} (Em breve)`}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="grid gap-2 py-5 sm:grid-cols-[minmax(0,220px)_1fr] sm:items-start sm:gap-6">
          <div className="space-y-1">
            <Label
              htmlFor="profile-bible-translation"
              className="text-sm font-semibold text-foreground"
            >
              Tradução bíblica padrão
            </Label>
            <p className="text-xs leading-relaxed text-muted-foreground">
              Versão de referência exibida ao abrir seus planos de leitura.
            </p>
          </div>
          <div className="max-w-md">
            <Select
              value={bibleTranslation}
              onValueChange={(value) =>
                onBibleTranslationChange(value as BibleTranslationPreference)
              }
            >
              <SelectTrigger id="profile-bible-translation">
                <SelectValue placeholder="Selecione a tradução" />
              </SelectTrigger>
              <SelectContent>
                {BIBLE_TRANSLATION_VALUES.map((tr) => (
                  <SelectItem key={tr} value={tr}>
                    {BIBLE_TRANSLATION_LABELS[tr]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
      </div>

      {error ? <Alert tone="error">{error}</Alert> : null}
      {success ? <Alert tone="success">{success}</Alert> : null}

      <div className="flex flex-wrap items-center justify-end gap-3 border-t border-border/80 pt-4">
        <Button type="submit" disabled={saving} className="w-full sm:w-auto">
          <Save className="h-4 w-4" />
          <span>{saving ? 'Salvando…' : 'Salvar alterações'}</span>
        </Button>
      </div>
    </form>
  );
}
