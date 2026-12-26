import { DESIGN_TOKENS } from '@bookself/shared';
import * as Google from 'expo-auth-session/providers/google';
import * as WebBrowser from 'expo-web-browser';
import { Platform } from 'react-native';
import { useMobileAuth } from '../../lib/auth-context';
import {
  parseGoogleAuthSessionOutcome,
  resolveMobileGoogleAuthConfig,
} from '../../lib/auth-helpers';
import { Button } from '../ui';

WebBrowser.maybeCompleteAuthSession();

export interface GoogleSignInButtonProps {
  disabled?: boolean;
  busy?: boolean;
  onStart?: () => void;
  onSuccess?: () => void;
  onError: (err: unknown) => void;
  onUnavailable: () => void;
  onFinish?: () => void;
}

const GOOGLE_BUTTON_STYLE = {
  minHeight: DESIGN_TOKENS.layout.minTouchTarget,
  borderRadius: DESIGN_TOKENS.radius.md,
} as const;

function NativeGoogleSignInButton({
  disabled = false,
  busy = false,
  onStart,
  onSuccess,
  onError,
  onFinish,
}: Omit<GoogleSignInButtonProps, 'onUnavailable'>) {
  const { signInWithGoogleCredential } = useMobileAuth();
  const googleConfig = resolveMobileGoogleAuthConfig();

  const [request, , promptAsync] = Google.useIdTokenAuthRequest({
    ...(googleConfig.webClientId ? { webClientId: googleConfig.webClientId } : {}),
    ...(googleConfig.iosClientId ? { iosClientId: googleConfig.iosClientId } : {}),
    ...(googleConfig.androidClientId ? { androidClientId: googleConfig.androidClientId } : {}),
  });

  async function handleNativePress() {
    if (!request) return;
    onStart?.();
    try {
      const result = await promptAsync();
      const outcome = parseGoogleAuthSessionOutcome(result);
      if (outcome.status === 'cancelled') {
        return;
      }
      if (outcome.status === 'error') {
        onError(new Error(outcome.message));
        return;
      }
      await signInWithGoogleCredential(outcome.idToken);
      onSuccess?.();
    } catch (err) {
      onError(err);
    } finally {
      onFinish?.();
    }
  }

  return (
    <Button
      testID="auth-google-button"
      label={busy ? 'Conectando com Google...' : 'Continuar com Google'}
      icon="logo-google"
      variant="outline"
      size="md"
      fullWidth
      disabled={disabled || busy || !request}
      onPress={() => void handleNativePress()}
      style={GOOGLE_BUTTON_STYLE}
    />
  );
}

export function GoogleSignInButton({
  disabled = false,
  busy = false,
  onStart,
  onSuccess,
  onError,
  onUnavailable,
  onFinish,
}: GoogleSignInButtonProps) {
  const { googleAuthConfigured, signInWithGooglePopup } = useMobileAuth();

  async function handleWebPress() {
    onStart?.();
    try {
      await signInWithGooglePopup();
      onSuccess?.();
    } catch (err) {
      onError(err);
    } finally {
      onFinish?.();
    }
  }

  if (Platform.OS === 'web') {
    return (
      <Button
        testID="auth-google-button"
        label={busy ? 'Conectando com Google...' : 'Continuar com Google'}
        icon="logo-google"
        variant="outline"
        size="md"
        fullWidth
        disabled={disabled || busy}
        onPress={() => void handleWebPress()}
        style={GOOGLE_BUTTON_STYLE}
      />
    );
  }

  if (!googleAuthConfigured) {
    return (
      <Button
        testID="auth-google-button"
        label="Continuar com Google"
        icon="logo-google"
        variant="outline"
        size="md"
        fullWidth
        disabled={disabled || busy}
        onPress={onUnavailable}
        style={GOOGLE_BUTTON_STYLE}
      />
    );
  }

  return (
    <NativeGoogleSignInButton
      disabled={disabled}
      busy={busy}
      onStart={onStart}
      onSuccess={onSuccess}
      onError={onError}
      onFinish={onFinish}
    />
  );
}
