import { AUTH_EDITORIAL_PILLARS, AUTH_EDITORIAL_QUOTE, DESIGN_TOKENS } from '@bookself/shared';
import { Ionicons } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import { type ComponentProps, type ComponentRef, useCallback, useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  Text,
  type TextInput,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { GoogleSignInButton } from '../src/components/auth/google-sign-in-button';
import {
  AlertBanner,
  Badge,
  Button,
  Card,
  InputField,
  SegmentedControl,
  Sheet,
} from '../src/components/ui';
import { getMobileWebBaseUrl } from '../src/lib/api';
import { useMobileAuth } from '../src/lib/auth-context';
import {
  type AuthFormMode,
  type AuthValidationErrors,
  getFirstAuthValidationField,
  MobileAuthError,
  validateAuthCredentials,
} from '../src/lib/auth-helpers';
import { useMobileTheme } from '../src/lib/theme-provider';

const PILLAR_ICONS: Record<
  (typeof AUTH_EDITORIAL_PILLARS)[number]['id'],
  ComponentProps<typeof Ionicons>['name']
> = {
  bible: 'book-outline',
  books: 'library-outline',
  media: 'film-outline',
};

export default function AuthScreen() {
  const {
    firebaseConfigured,
    emulatorMode,
    authInitError,
    sessionNotice,
    signInWithEmail,
    signUpWithEmail,
    sendPasswordReset,
    clearSessionNotice,
  } = useMobileAuth();
  const { colors, resolvedTheme, toggleTheme, scaleFont, scaleLineHeight } = useMobileTheme();
  const insets = useSafeAreaInsets();
  const isDark = resolvedTheme === 'dark';
  const serifFont = Platform.select({ ios: 'Georgia', android: 'serif', default: 'Georgia' });

  const [mode, setMode] = useState<AuthFormMode>('sign_in');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<AuthValidationErrors>({});
  const [submitError, setSubmitError] = useState<{ title: string; message: string } | null>(null);
  const [submitSuccess, setSubmitSuccess] = useState<string | null>(null);
  const [googleNotice, setGoogleNotice] = useState<string | null>(null);
  const [legalSheet, setLegalSheet] = useState<'privacy' | 'terms' | null>(null);

  const emailInputRef = useRef<ComponentRef<typeof TextInput> | null>(null);
  const passwordInputRef = useRef<ComponentRef<typeof TextInput> | null>(null);
  const confirmPasswordInputRef = useRef<ComponentRef<typeof TextInput> | null>(null);

  const focusEmailField = useCallback(() => {
    requestAnimationFrame(() => {
      emailInputRef.current?.focus();
    });
  }, []);

  const focusValidationField = useCallback((errors: AuthValidationErrors) => {
    const firstInvalid = getFirstAuthValidationField(errors);
    if (firstInvalid === 'email') {
      emailInputRef.current?.focus();
    } else if (firstInvalid === 'password') {
      passwordInputRef.current?.focus();
    } else if (firstInvalid === 'confirmPassword') {
      confirmPasswordInputRef.current?.focus();
    }
  }, []);

  function switchMode(nextMode: AuthFormMode, options?: { focusEmail?: boolean }) {
    setMode(nextMode);
    setFieldErrors({});
    setSubmitError(null);
    setSubmitSuccess(null);
    setGoogleNotice(null);
    if (options?.focusEmail) {
      focusEmailField();
    }
  }

  async function handleSubmit() {
    clearSessionNotice();
    setSubmitError(null);
    setSubmitSuccess(null);
    setGoogleNotice(null);

    const validation = validateAuthCredentials(mode, {
      email,
      password,
      ...(mode === 'sign_up' ? { confirmPassword } : {}),
    });
    if (validation) {
      setFieldErrors(validation);
      focusValidationField(validation);
      return;
    }

    setFieldErrors({});
    setSubmitting(true);
    try {
      if (mode === 'sign_in') {
        await signInWithEmail(email, password);
      } else if (mode === 'sign_up') {
        await signUpWithEmail(email, password);
      } else {
        await sendPasswordReset(email);
        setSubmitSuccess(
          'Se houver uma conta associada a este e-mail, enviaremos um link de recuperação em instantes.',
        );
      }
    } catch (err) {
      if (err instanceof MobileAuthError) {
        setSubmitError({ title: err.title, message: err.message });
      } else {
        setSubmitError({
          title: 'Falha na autenticação',
          message: 'Não foi possível concluir a autenticação. Tente novamente.',
        });
      }
    } finally {
      setSubmitting(false);
    }
  }

  function handleGoogleError(err: unknown) {
    if (err instanceof MobileAuthError) {
      setSubmitError({ title: err.title, message: err.message });
    } else if (err instanceof Error && err.message.trim()) {
      setSubmitError({ title: 'Falha ao entrar com Google', message: err.message });
    } else {
      setSubmitError({
        title: 'Falha ao entrar com Google',
        message: 'Não foi possível autenticar com sua conta Google. Tente novamente.',
      });
    }
  }

  function handleGoogleUnavailable() {
    setSubmitError(null);
    setSubmitSuccess(null);
    setGoogleNotice(
      'Para ativar o login com Google neste build nativo, configure EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID, EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID ou EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID.',
    );
  }

  const cardTitle =
    mode === 'sign_in'
      ? 'Entrar na sua estante'
      : mode === 'sign_up'
        ? 'Criar sua conta'
        : 'Recuperar acesso';

  const cardDescription =
    mode === 'sign_in'
      ? 'Use a mesma conta da Web para sincronizar livros, Bíblia e mídias.'
      : mode === 'sign_up'
        ? 'Crie sua conta para manter seu progresso salvo entre dispositivos.'
        : 'Informe seu e-mail cadastrado para receber o link de redefinição.';

  return (
    <SafeAreaView
      edges={['bottom', 'left', 'right']}
      style={{ flex: 1, backgroundColor: colors.background }}
    >
      <StatusBar style="light" />
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={{
            flexGrow: 1,
            paddingBottom: DESIGN_TOKENS.spacing['3xl'],
          }}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View
            style={{
              backgroundColor: colors.feature,
              borderBottomLeftRadius: 32,
              borderBottomRightRadius: 32,
              paddingTop: Math.max(insets.top, 12) + 12,
              paddingBottom: 58,
              paddingHorizontal: DESIGN_TOKENS.spacing.lg,
            }}
          >
            <View
              style={{
                width: '100%',
                maxWidth: 520,
                alignSelf: 'center',
                gap: 16,
              }}
            >
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 12,
                }}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                  <View
                    style={{
                      width: 42,
                      height: 42,
                      borderRadius: 14,
                      alignItems: 'center',
                      justifyContent: 'center',
                      backgroundColor: 'rgba(255, 255, 255, 0.14)',
                      borderWidth: 1,
                      borderColor: 'rgba(166, 198, 255, 0.35)',
                    }}
                  >
                    <Ionicons name="library-outline" size={20} color={colors.featureAccent} />
                  </View>
                  <Text
                    style={{
                      fontFamily: serifFont,
                      fontSize: scaleFont(21),
                      fontWeight: '700',
                      color: colors.featureForeground,
                      letterSpacing: -0.3,
                    }}
                  >
                    Bookself
                  </Text>
                </View>

                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  {emulatorMode ? <Badge label="Emulator" tone="info" /> : null}
                  <Button
                    accessibilityLabel={isDark ? 'Ativar tema claro' : 'Ativar tema escuro'}
                    variant="ghost"
                    size="icon"
                    onPress={toggleTheme}
                    style={{
                      backgroundColor: 'rgba(255, 255, 255, 0.12)',
                      borderWidth: 1,
                      borderColor: 'rgba(166, 198, 255, 0.3)',
                      borderRadius: 12,
                    }}
                  >
                    <Ionicons
                      name={isDark ? 'sunny-outline' : 'moon-outline'}
                      size={18}
                      color={colors.featureAccent}
                    />
                  </Button>
                </View>
              </View>

              <View style={{ gap: 6 }}>
                <Text
                  accessibilityRole="header"
                  style={{
                    fontFamily: serifFont,
                    fontSize: scaleFont(26),
                    lineHeight: scaleLineHeight(33),
                    fontWeight: '700',
                    color: colors.featureForeground,
                    letterSpacing: -0.4,
                  }}
                >
                  Sua biblioteca pessoal, no ritmo da sua leitura.
                </Text>
                <Text
                  style={{
                    fontSize: scaleFont(14),
                    lineHeight: scaleLineHeight(20),
                    color: colors.featureMuted,
                  }}
                >
                  Organize livros, acompanhe planos da Bíblia e catalogue mídias com sincronização
                  contínua.
                </Text>
              </View>

              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {AUTH_EDITORIAL_PILLARS.map((pillar) => (
                  <View
                    key={pillar.id}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 6,
                      paddingHorizontal: 12,
                      paddingVertical: 7,
                      borderRadius: 9999,
                      backgroundColor: 'rgba(255, 255, 255, 0.1)',
                      borderWidth: 1,
                      borderColor: 'rgba(166, 198, 255, 0.24)',
                    }}
                  >
                    <Ionicons
                      name={PILLAR_ICONS[pillar.id]}
                      size={14}
                      color={colors.featureAccent}
                    />
                    <Text
                      style={{
                        fontSize: 12,
                        fontWeight: '600',
                        color: colors.featureForeground,
                      }}
                    >
                      {pillar.label}
                    </Text>
                  </View>
                ))}
              </View>
            </View>
          </View>

          <View
            style={{
              width: '100%',
              maxWidth: 520 + DESIGN_TOKENS.spacing.lg * 2,
              alignSelf: 'center',
              paddingHorizontal: DESIGN_TOKENS.spacing.lg,
              marginTop: -34,
              gap: 16,
            }}
          >
            <Card
              style={{
                borderRadius: 24,
                padding: 20,
                gap: 16,
                shadowColor: '#081327',
                shadowOffset: { width: 0, height: 10 },
                shadowOpacity: isDark ? 0.35 : 0.1,
                shadowRadius: 20,
                elevation: 6,
              }}
            >
              <View style={{ gap: 4 }}>
                <Text
                  accessibilityRole="header"
                  style={{
                    fontFamily: serifFont,
                    fontSize: scaleFont(22),
                    lineHeight: scaleLineHeight(28),
                    fontWeight: '700',
                    color: colors.foreground,
                  }}
                >
                  {cardTitle}
                </Text>
                <Text
                  style={{
                    fontSize: scaleFont(13),
                    lineHeight: scaleLineHeight(19),
                    color: colors.mutedForeground,
                  }}
                >
                  {cardDescription}
                </Text>
              </View>

              {mode !== 'reset' ? (
                <SegmentedControl<'sign_in' | 'sign_up'>
                  role="tab"
                  label="Modo de autenticação"
                  value={mode}
                  options={[
                    { value: 'sign_in', label: 'Entrar', testID: 'auth-mode-sign-in' },
                    { value: 'sign_up', label: 'Criar conta', testID: 'auth-mode-sign-up' },
                  ]}
                  onValueChange={(nextMode) => switchMode(nextMode)}
                />
              ) : (
                <Button
                  label="Voltar para entrar"
                  icon="arrow-back-outline"
                  variant="ghost"
                  size="sm"
                  onPress={() => switchMode('sign_in', { focusEmail: true })}
                  style={{ alignSelf: 'flex-start', paddingHorizontal: 8 }}
                />
              )}

              {sessionNotice ? (
                <AlertBanner
                  tone={sessionNotice.tone}
                  message={sessionNotice.message}
                  actionLabel="Fechar aviso"
                  onAction={() => {
                    clearSessionNotice();
                    focusEmailField();
                  }}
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
                  message="As variáveis EXPO_PUBLIC_FIREBASE_* não estão definidas. Configure as variáveis do Firebase para entrar na sua conta."
                />
              ) : null}

              {submitError ? (
                <AlertBanner tone="error" title={submitError.title} message={submitError.message} />
              ) : null}

              {submitSuccess ? <AlertBanner tone="success" message={submitSuccess} /> : null}

              {googleNotice ? (
                <AlertBanner
                  tone="info"
                  title="Configuração de login Google"
                  message={googleNotice}
                  onDismiss={() => setGoogleNotice(null)}
                />
              ) : null}

              <View style={{ gap: 14 }}>
                <InputField
                  inputRef={emailInputRef}
                  label="E-mail"
                  testID="auth-email"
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
                  returnKeyType={mode === 'reset' ? 'done' : 'next'}
                  onSubmitEditing={() => {
                    if (mode === 'reset') {
                      void handleSubmit();
                    } else {
                      passwordInputRef.current?.focus();
                    }
                  }}
                  editable={!submitting && firebaseConfigured}
                  error={fieldErrors.email}
                />

                {mode !== 'reset' ? (
                  <InputField
                    inputRef={passwordInputRef}
                    label="Senha"
                    testID="auth-password"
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
                    onSubmitEditing={() => {
                      if (mode === 'sign_up') {
                        confirmPasswordInputRef.current?.focus();
                      } else {
                        void handleSubmit();
                      }
                    }}
                    editable={!submitting && firebaseConfigured}
                    error={fieldErrors.password}
                    helperText={
                      mode === 'sign_up' && !fieldErrors.password
                        ? 'Use pelo menos 6 caracteres.'
                        : undefined
                    }
                    rightAdornment={
                      <Button
                        onPress={() => setShowPassword((prev) => !prev)}
                        accessibilityLabel={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                        icon={showPassword ? 'eye-off-outline' : 'eye-outline'}
                        size="icon"
                        variant="ghost"
                      />
                    }
                  />
                ) : null}

                {mode === 'sign_up' ? (
                  <InputField
                    inputRef={confirmPasswordInputRef}
                    label="Confirmar senha"
                    testID="auth-password-confirmation"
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
                    onSubmitEditing={() => void handleSubmit()}
                    editable={!submitting && firebaseConfigured}
                    error={fieldErrors.confirmPassword}
                  />
                ) : null}

                {mode === 'sign_in' ? (
                  <Button
                    label="Esqueci minha senha"
                    onPress={() => switchMode('reset', { focusEmail: true })}
                    variant="link"
                    style={{ alignSelf: 'flex-end', minHeight: 36, paddingVertical: 4 }}
                  />
                ) : null}

                <Button
                  testID="auth-submit-button"
                  label={
                    submitting
                      ? mode === 'sign_in'
                        ? 'Entrando...'
                        : mode === 'sign_up'
                          ? 'Criando conta...'
                          : 'Enviando...'
                      : mode === 'sign_in'
                        ? 'Entrar com e-mail'
                        : mode === 'sign_up'
                          ? 'Criar conta e entrar'
                          : 'Enviar link de recuperação'
                  }
                  icon={
                    mode === 'sign_in'
                      ? 'log-in-outline'
                      : mode === 'sign_up'
                        ? 'person-add-outline'
                        : 'key-outline'
                  }
                  size="md"
                  fullWidth
                  disabled={submitting || !firebaseConfigured}
                  onPress={() => void handleSubmit()}
                  style={{ minHeight: 52, borderRadius: 14 }}
                />
              </View>

              {mode !== 'reset' ? (
                <>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                    <View style={{ flex: 1, height: 1, backgroundColor: colors.border }} />
                    <Text style={{ fontSize: 12, color: colors.mutedForeground }}>
                      ou continue com
                    </Text>
                    <View style={{ flex: 1, height: 1, backgroundColor: colors.border }} />
                  </View>

                  <GoogleSignInButton
                    disabled={!firebaseConfigured}
                    busy={submitting}
                    onStart={() => {
                      clearSessionNotice();
                      setFieldErrors({});
                      setSubmitError(null);
                      setSubmitSuccess(null);
                      setGoogleNotice(null);
                      setSubmitting(true);
                    }}
                    onSuccess={() => {
                      setSubmitError(null);
                    }}
                    onError={handleGoogleError}
                    onUnavailable={handleGoogleUnavailable}
                    onFinish={() => {
                      setSubmitting(false);
                    }}
                  />
                </>
              ) : null}

              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'flex-start',
                  gap: 10,
                  borderRadius: 14,
                  borderWidth: 1,
                  borderColor: colors.border,
                  backgroundColor: colors.surfaceSubtle,
                  padding: 12,
                }}
              >
                <Ionicons
                  name="shield-checkmark-outline"
                  size={17}
                  color={colors.primary}
                  style={{ marginTop: 1 }}
                />
                <Text
                  style={{
                    flex: 1,
                    fontSize: scaleFont(12),
                    lineHeight: scaleLineHeight(17),
                    color: colors.mutedForeground,
                  }}
                >
                  {emulatorMode
                    ? 'Conectado ao Firebase Auth Emulator (127.0.0.1:9099). Sua sessão local fica isolada por usuário.'
                    : 'Sua sessão permanece salva com segurança no aparelho até você sair da conta.'}
                </Text>
              </View>

              <View
                style={{
                  flexDirection: 'row',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 4,
                }}
              >
                <Text style={{ fontSize: 12, color: colors.mutedForeground }}>
                  Ao continuar, você concorda com os
                </Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Ler Termos de Uso"
                  onPress={() => setLegalSheet('terms')}
                  style={{ minHeight: 32, justifyContent: 'center', paddingHorizontal: 4 }}
                >
                  <Text
                    style={{
                      fontSize: 12,
                      fontWeight: '700',
                      color: colors.primary,
                      textDecorationLine: 'underline',
                    }}
                  >
                    Termos de Uso
                  </Text>
                </Pressable>
                <Text style={{ fontSize: 12, color: colors.mutedForeground }}>e a</Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Ler Política de Privacidade"
                  onPress={() => setLegalSheet('privacy')}
                  style={{ minHeight: 32, justifyContent: 'center', paddingHorizontal: 4 }}
                >
                  <Text
                    style={{
                      fontSize: 12,
                      fontWeight: '700',
                      color: colors.primary,
                      textDecorationLine: 'underline',
                    }}
                  >
                    Política de Privacidade
                  </Text>
                </Pressable>
              </View>
            </Card>

            <View style={{ paddingHorizontal: 12, paddingTop: 4, alignItems: 'center', gap: 4 }}>
              <Text
                style={{
                  fontFamily: serifFont,
                  fontStyle: 'italic',
                  fontSize: scaleFont(13),
                  lineHeight: scaleLineHeight(19),
                  color: colors.mutedForeground,
                  textAlign: 'center',
                }}
              >
                &ldquo;{AUTH_EDITORIAL_QUOTE.text}&rdquo;
              </Text>
              <Text style={{ fontSize: 12, fontWeight: '600', color: colors.mutedForeground }}>
                — {AUTH_EDITORIAL_QUOTE.author}
              </Text>
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>

      <Sheet open={legalSheet !== null} onClose={() => setLegalSheet(null)}>
        <ScrollView contentContainerStyle={{ gap: 12, paddingBottom: 12 }}>
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
            }}
          >
            <Text
              accessibilityRole="header"
              style={{
                fontFamily: serifFont,
                fontSize: scaleFont(20),
                fontWeight: '700',
                color: colors.foreground,
                flex: 1,
              }}
            >
              {legalSheet === 'privacy' ? 'Política de Privacidade' : 'Termos de Uso'}
            </Text>
            <Button
              accessibilityLabel="Fechar documento"
              variant="ghost"
              size="icon"
              icon="close"
              onPress={() => setLegalSheet(null)}
            />
          </View>

          {legalSheet === 'privacy' ? (
            <View style={{ gap: 10 }}>
              <Text
                style={{
                  fontSize: scaleFont(13),
                  lineHeight: scaleLineHeight(19),
                  color: colors.foreground,
                }}
              >
                1. Dados coletados: armazenamos apenas UID, e-mail, nome de exibição, provedor de
                autenticação e os registros que você cria (livros, mídias, coleções, planos
                bíblicos, sessões e preferências).
              </Text>
              <Text
                style={{
                  fontSize: scaleFont(13),
                  lineHeight: scaleLineHeight(19),
                  color: colors.mutedForeground,
                }}
              >
                2. Isolamento e LGPD: todos os dados ficam isolados por usuário na API Bookself e
                podem ser exportados em JSON/CSV ou excluídos definitivamente em Conta e
                preferências.
              </Text>
            </View>
          ) : (
            <View style={{ gap: 10 }}>
              <Text
                style={{
                  fontSize: scaleFont(13),
                  lineHeight: scaleLineHeight(19),
                  color: colors.foreground,
                }}
              >
                1. Uso pessoal: o Bookself organiza livros, mídias e planos de leitura bíblica com
                sincronização por conta autenticada.
              </Text>
              <Text
                style={{
                  fontSize: scaleFont(13),
                  lineHeight: scaleLineHeight(19),
                  color: colors.mutedForeground,
                }}
              >
                2. Responsabilidade e disponibilidade: mantenha suas credenciais seguras; capas e
                metadados públicos vêm de provedores externos sujeitos à disponibilidade deles.
              </Text>
            </View>
          )}

          <Button
            label="Abrir página completa na Web"
            variant="outline"
            icon="open-outline"
            fullWidth
            onPress={() => {
              const path = legalSheet === 'privacy' ? '/privacidade' : '/termos';
              void Linking.openURL(`${getMobileWebBaseUrl()}${path}`);
            }}
          />
        </ScrollView>
      </Sheet>
    </SafeAreaView>
  );
}
