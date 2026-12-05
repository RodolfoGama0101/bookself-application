import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AlertBanner, Badge, Button, Card, InputField, ThemeToggle } from '../src/components/ui';
import { useMobileAuth } from '../src/lib/auth-context';
import {
  type AuthValidationErrors,
  MobileAuthError,
  validateAuthCredentials,
} from '../src/lib/auth-helpers';
import { useMobileTheme } from '../src/lib/theme-provider';

export default function AuthScreen() {
  const {
    firebaseConfigured,
    emulatorMode,
    authInitError,
    sessionNotice,
    signInWithEmail,
    signUpWithEmail,
    enterDemoMode,
    clearSessionNotice,
  } = useMobileAuth();
  const { colors } = useMobileTheme();

  const [mode, setMode] = useState<'sign_in' | 'sign_up'>('sign_in');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<AuthValidationErrors>({});
  const [submitError, setSubmitError] = useState<{ title: string; message: string } | null>(null);

  function switchMode(nextMode: 'sign_in' | 'sign_up') {
    setMode(nextMode);
    setFieldErrors({});
    setSubmitError(null);
  }

  async function handleSubmit() {
    clearSessionNotice();
    setSubmitError(null);

    const validation = validateAuthCredentials(mode, {
      email,
      password,
      ...(mode === 'sign_up' ? { confirmPassword } : {}),
    });
    if (validation) {
      setFieldErrors(validation);
      return;
    }

    setFieldErrors({});
    setSubmitting(true);
    try {
      if (mode === 'sign_in') {
        await signInWithEmail(email, password);
      } else {
        await signUpWithEmail(email, password);
      }
    } catch (err) {
      if (err instanceof MobileAuthError) {
        setSubmitError({ title: err.title, message: err.message });
      } else {
        setSubmitError({
          title: 'Falha na autenticação',
          message: err instanceof Error ? err.message : 'Não foi possível concluir a autenticação.',
        });
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={{ padding: 20, paddingBottom: 36, gap: 16 }}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
            }}
          >
            <View
              style={{
                backgroundColor: colors.secondary,
                paddingHorizontal: 12,
                paddingVertical: 6,
                borderRadius: 9999,
              }}
            >
              <Text
                style={{
                  fontSize: 11,
                  fontWeight: '700',
                  letterSpacing: 0.8,
                  color: colors.secondaryForeground,
                }}
              >
                BOOKSELF
              </Text>
            </View>
            <ThemeToggle />
          </View>

          <View style={{ gap: 6 }}>
            <Text
              accessibilityRole="header"
              style={{
                fontSize: 26,
                fontWeight: '700',
                letterSpacing: -0.5,
                color: colors.foreground,
              }}
            >
              {mode === 'sign_in' ? 'Entrar na sua estante' : 'Criar conta Bookself'}
            </Text>
            <Text style={{ fontSize: 14, lineHeight: 20, color: colors.mutedForeground }}>
              Use a mesma conta da Web para sincronizar seus livros, mídias e planos de leitura da
              Bíblia.
            </Text>
          </View>

          {sessionNotice ? (
            <AlertBanner
              tone={sessionNotice.tone}
              message={sessionNotice.message}
              actionLabel="Fechar aviso"
              onAction={clearSessionNotice}
            />
          ) : null}

          {authInitError ? (
            <AlertBanner
              tone="error"
              title="Serviço de autenticação indisponível"
              message={authInitError}
            />
          ) : null}

          {!firebaseConfigured ? (
            <AlertBanner
              tone="warning"
              title="Firebase não configurado neste build"
              message="As variáveis EXPO_PUBLIC_FIREBASE_* não estão definidas. Você ainda pode testar o app usando o modo demonstração local abaixo."
            />
          ) : null}

          <Card style={{ gap: 14 }}>
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
              }}
            >
              <Text style={{ fontSize: 15, fontWeight: '700', color: colors.foreground }}>
                Conta Firebase
              </Text>
              <Badge
                label={
                  emulatorMode ? 'Emulator' : firebaseConfigured ? 'Firebase Auth' : 'Indisponível'
                }
                tone={firebaseConfigured ? 'info' : 'warning'}
              />
            </View>

            <View
              accessibilityRole="tablist"
              style={{
                flexDirection: 'row',
                borderRadius: 10,
                borderWidth: 1,
                borderColor: colors.border,
                backgroundColor: colors.surfaceSubtle,
                padding: 4,
                gap: 4,
              }}
            >
              <Pressable
                accessibilityRole="tab"
                accessibilityState={{ selected: mode === 'sign_in' }}
                onPress={() => switchMode('sign_in')}
                style={{
                  flex: 1,
                  minHeight: 38,
                  borderRadius: 8,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: mode === 'sign_in' ? colors.primary : 'transparent',
                }}
              >
                <Text
                  style={{
                    fontSize: 13,
                    fontWeight: '600',
                    color: mode === 'sign_in' ? colors.primaryForeground : colors.mutedForeground,
                  }}
                >
                  Entrar
                </Text>
              </Pressable>

              <Pressable
                accessibilityRole="tab"
                accessibilityState={{ selected: mode === 'sign_up' }}
                onPress={() => switchMode('sign_up')}
                style={{
                  flex: 1,
                  minHeight: 38,
                  borderRadius: 8,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: mode === 'sign_up' ? colors.primary : 'transparent',
                }}
              >
                <Text
                  style={{
                    fontSize: 13,
                    fontWeight: '600',
                    color: mode === 'sign_up' ? colors.primaryForeground : colors.mutedForeground,
                  }}
                >
                  Criar conta
                </Text>
              </Pressable>
            </View>

            {submitError ? (
              <AlertBanner tone="error" title={submitError.title} message={submitError.message} />
            ) : null}

            <InputField
              label="E-mail"
              icon="mail-outline"
              placeholder="voce@exemplo.com"
              value={email}
              onChangeText={(value) => {
                setEmail(value);
                if (fieldErrors.email) {
                  setFieldErrors((prev) => ({ ...prev, email: undefined }));
                }
              }}
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="email"
              textContentType="emailAddress"
              returnKeyType="next"
              editable={!submitting && firebaseConfigured}
              error={fieldErrors.email}
            />

            <InputField
              label="Senha"
              icon="lock-closed-outline"
              placeholder={mode === 'sign_up' ? 'Mínimo de 6 caracteres' : 'Sua senha'}
              value={password}
              onChangeText={(value) => {
                setPassword(value);
                if (fieldErrors.password) {
                  setFieldErrors((prev) => ({ ...prev, password: undefined }));
                }
              }}
              secureTextEntry={!showPassword}
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete={mode === 'sign_up' ? 'new-password' : 'current-password'}
              textContentType={mode === 'sign_up' ? 'newPassword' : 'password'}
              returnKeyType={mode === 'sign_up' ? 'next' : 'done'}
              editable={!submitting && firebaseConfigured}
              error={fieldErrors.password}
              rightAdornment={
                <Pressable
                  onPress={() => setShowPassword((prev) => !prev)}
                  accessibilityRole="button"
                  accessibilityLabel={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                  hitSlop={8}
                  style={{ padding: 4 }}
                >
                  <Ionicons
                    name={showPassword ? 'eye-off-outline' : 'eye-outline'}
                    size={18}
                    color={colors.mutedForeground}
                  />
                </Pressable>
              }
            />

            {mode === 'sign_up' ? (
              <InputField
                label="Confirmar senha"
                icon="shield-checkmark-outline"
                placeholder="Repita sua senha"
                value={confirmPassword}
                onChangeText={(value) => {
                  setConfirmPassword(value);
                  if (fieldErrors.confirmPassword) {
                    setFieldErrors((prev) => ({ ...prev, confirmPassword: undefined }));
                  }
                }}
                secureTextEntry={!showPassword}
                autoCapitalize="none"
                autoCorrect={false}
                textContentType="newPassword"
                returnKeyType="done"
                editable={!submitting && firebaseConfigured}
                error={fieldErrors.confirmPassword}
              />
            ) : null}

            <Button
              label={
                submitting
                  ? mode === 'sign_in'
                    ? 'Entrando...'
                    : 'Criando conta...'
                  : mode === 'sign_in'
                    ? 'Entrar com e-mail'
                    : 'Criar conta e entrar'
              }
              icon={mode === 'sign_in' ? 'log-in-outline' : 'person-add-outline'}
              size="md"
              fullWidth
              disabled={submitting || !firebaseConfigured}
              onPress={() => void handleSubmit()}
            />

            <Text style={{ fontSize: 11, lineHeight: 16, color: colors.mutedForeground }}>
              Sua sessão permanece salva com segurança no aparelho até você sair da conta.
            </Text>
          </Card>

          <Card style={{ gap: 10 }}>
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
              }}
            >
              <Text style={{ fontSize: 15, fontWeight: '700', color: colors.foreground }}>
                Demonstração local
              </Text>
              <Badge label="Offline · Sem conta" tone="muted" />
            </View>
            <Text style={{ fontSize: 12, lineHeight: 18, color: colors.mutedForeground }}>
              Explore o aplicativo com dados de exemplo salvos apenas neste aparelho. Alterações no
              modo demonstração não são enviadas para nenhuma conta na nuvem.
            </Text>
            <Button
              label="Explorar em modo demonstração"
              variant="outline"
              size="md"
              icon="compass-outline"
              fullWidth
              disabled={submitting}
              onPress={enterDemoMode}
            />
          </Card>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
