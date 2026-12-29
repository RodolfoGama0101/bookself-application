import {
  ACCOUNT_DELETE_CONFIRMATION,
  type ActionImpactCopy,
  isValidDeleteConfirmation,
} from '@bookself/shared';
import * as Google from 'expo-auth-session/providers/google';
import { type Href, useRouter } from 'expo-router';
import { useState } from 'react';
import { Platform, View } from 'react-native';
import {
  parseGoogleAuthSessionOutcome,
  resolveMobileGoogleAuthConfig,
} from '../../lib/auth-helpers';
import { useMobileTheme } from '../../lib/theme-provider';
import { AlertBanner, Button, Card, InputField, SettingsRow, SettingsSection } from '../ui';

export function NativeGoogleReauthDeleteButton({
  disabled,
  deleting,
  onConfirmWithIdToken,
  onError,
}: {
  disabled: boolean;
  deleting: boolean;
  onConfirmWithIdToken: (idToken: string) => void;
  onError: (message: string) => void;
}) {
  const googleConfig = resolveMobileGoogleAuthConfig();
  const [request, , promptAsync] = Google.useIdTokenAuthRequest({
    ...(googleConfig.webClientId ? { webClientId: googleConfig.webClientId } : {}),
    ...(googleConfig.iosClientId ? { iosClientId: googleConfig.iosClientId } : {}),
    ...(googleConfig.androidClientId ? { androidClientId: googleConfig.androidClientId } : {}),
  });
  const [prompting, setPrompting] = useState(false);

  async function handlePress() {
    if (!request) return;
    setPrompting(true);
    try {
      const result = await promptAsync();
      const outcome = parseGoogleAuthSessionOutcome(result);
      if (outcome.status === 'cancelled') {
        return;
      }
      if (outcome.status === 'error') {
        onError(outcome.message);
        return;
      }
      onConfirmWithIdToken(outcome.idToken);
    } catch (err) {
      onError(
        err instanceof Error
          ? err.message
          : 'Não foi possível confirmar sua identidade com o Google.',
      );
    } finally {
      setPrompting(false);
    }
  }

  return (
    <Button
      label={deleting || prompting ? 'Confirmando...' : 'Confirmar com Google e excluir'}
      variant="destructive"
      icon="trash-outline"
      disabled={disabled || deleting || prompting || !request}
      onPress={() => void handlePress()}
    />
  );
}

interface MobileAccountSecurityTabProps {
  providerLabel: string;
  persistenceLabel: string;
  collectionsCount: number;
  achievementsUnlockedCount: number;
  isPasswordProvider: boolean;
  isGoogleProvider: boolean;
  googleAuthConfigured: boolean;
  deleteOpen: boolean;
  deleteCopy: ActionImpactCopy;
  deletePassword: string;
  deleteConfirmation: string;
  deletingAccount: boolean;
  deleteError: string | null;
  onOpenLegal: (doc: 'privacy' | 'terms') => void;
  onToggleDeleteOpen: () => void;
  onCancelDelete: () => void;
  onChangeDeletePassword: (value: string) => void;
  onChangeDeleteConfirmation: (value: string) => void;
  onDeleteError: (message: string) => void;
  onDeleteAccount: (googleIdToken?: string) => void;
}

export function MobileAccountSecurityTab({
  providerLabel,
  persistenceLabel,
  collectionsCount,
  achievementsUnlockedCount,
  isPasswordProvider,
  isGoogleProvider,
  googleAuthConfigured,
  deleteOpen,
  deleteCopy,
  deletePassword,
  deleteConfirmation,
  deletingAccount,
  deleteError,
  onOpenLegal,
  onToggleDeleteOpen,
  onCancelDelete,
  onChangeDeletePassword,
  onChangeDeleteConfirmation,
  onDeleteError,
  onDeleteAccount,
}: MobileAccountSecurityTabProps) {
  const router = useRouter();
  const { colors } = useMobileTheme();

  return (
    <View style={{ gap: 14 }}>
      <SettingsSection title="Sessão e armazenamento">
        <SettingsRow icon="key-outline" title="Método de login" value={providerLabel} />
        <SettingsRow
          icon="phone-portrait-outline"
          iconTone="muted"
          title="Armazenamento local"
          value={persistenceLabel}
          isLast
        />
      </SettingsSection>

      <SettingsSection title="Atalhos da biblioteca">
        <SettingsRow
          icon="layers-outline"
          title="Coleções"
          subtitle="Estantes temáticas e vitrines compartilháveis"
          badge={{
            label: `${collectionsCount} ${collectionsCount === 1 ? 'estante' : 'estantes'}`,
            tone: 'secondary',
          }}
          onPress={() => router.push('/collections' as unknown as Href)}
        />
        <SettingsRow
          icon="trophy-outline"
          iconTone="success"
          title="Conquistas"
          subtitle="Badges temáticos, nível e próximos marcos"
          badge={{
            label: `${achievementsUnlockedCount} ${achievementsUnlockedCount === 1 ? 'badge' : 'badges'}`,
            tone: 'muted',
          }}
          onPress={() => router.push('/achievements' as unknown as Href)}
        />
        <SettingsRow
          icon="people-outline"
          title="Família"
          subtitle="Convites privados com controle de visualização"
          isLast
          onPress={() => router.push('/family' as unknown as Href)}
        />
      </SettingsSection>

      <SettingsSection title="Privacidade e termos">
        <SettingsRow
          icon="shield-checkmark-outline"
          title="Política de Privacidade"
          subtitle="Armazenamento, isolamento por UID e direitos LGPD"
          onPress={() => onOpenLegal('privacy')}
        />
        <SettingsRow
          icon="document-outline"
          title="Termos de Uso"
          subtitle="Regras de uso da biblioteca e limites de serviço"
          isLast
          onPress={() => onOpenLegal('terms')}
        />
      </SettingsSection>

      <SettingsSection title="Zona de perigo">
        <SettingsRow
          icon="trash-outline"
          destructive
          title="Excluir conta permanentemente"
          subtitle="Remove todos os dados no servidor e encerra o acesso Firebase"
          isLast
          onPress={onToggleDeleteOpen}
        />
      </SettingsSection>

      {deleteOpen ? (
        <Card style={{ gap: 12, borderColor: colors.destructive }}>
          <AlertBanner
            tone="warning"
            title={deleteCopy.title}
            message={`${deleteCopy.description}\n\n${deleteCopy.details.join('\n')}`}
          />

          {isPasswordProvider ? (
            <InputField
              label="Senha atual (reautenticação)"
              icon="lock-closed-outline"
              placeholder="Confirme sua senha atual"
              value={deletePassword}
              onChangeText={onChangeDeletePassword}
              secureTextEntry
              autoCapitalize="none"
              autoCorrect={false}
            />
          ) : null}

          <InputField
            label={`Digite ${ACCOUNT_DELETE_CONFIRMATION} para confirmar`}
            icon="warning-outline"
            placeholder={ACCOUNT_DELETE_CONFIRMATION}
            value={deleteConfirmation}
            onChangeText={onChangeDeleteConfirmation}
            autoCapitalize="characters"
            autoCorrect={false}
          />

          {deleteError ? <AlertBanner tone="error" message={deleteError} /> : null}

          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            <Button
              label="Cancelar"
              variant="outline"
              disabled={deletingAccount}
              onPress={onCancelDelete}
            />
            {isGoogleProvider && Platform.OS !== 'web' && googleAuthConfigured ? (
              <NativeGoogleReauthDeleteButton
                disabled={!isValidDeleteConfirmation(deleteConfirmation)}
                deleting={deletingAccount}
                onConfirmWithIdToken={(idToken) => onDeleteAccount(idToken)}
                onError={onDeleteError}
              />
            ) : (
              <Button
                label={deletingAccount ? 'Excluindo...' : 'Excluir definitivamente'}
                variant="destructive"
                icon="trash-outline"
                disabled={deletingAccount || !isValidDeleteConfirmation(deleteConfirmation)}
                onPress={() => onDeleteAccount()}
              />
            )}
          </View>
        </Card>
      ) : null}
    </View>
  );
}
