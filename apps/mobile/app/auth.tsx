import { DESIGN_TOKENS } from '@bookself/shared';
import { Ionicons } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import { type ComponentRef, useCallback, useRef, useState } from 'react';
import {
  Image,
  KeyboardAvoidingView,
  Linking,
  Platform,
  ScrollView,
  Text,
  type TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import BOOKSELF_ICON from '../assets/icon.png';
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
  const isDark = resolvedTheme === 'dark';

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
      'O login com Google não está disponível nesta versão do app. Entre com e-mail e senha.',
    );
  }

  const cardTitle =
    mode === 'sign_in' ? 'Entrar' : mode === 'sign_up' ? 'Criar conta' : 'Recuperar acesso';

  const cardDescription =
    mode === 'sign_in'
      ? 'Acesse sua biblioteca pessoal.'
      : mode === 'sign_up'
        ? 'Crie sua conta para salvar seu progresso.'
        : 'Informe seu e-mail para receber o link de recuperação.';

  return (
    <SafeAreaView
      edges={['top', 'bottom', 'left', 'right']}
      style={{ flex: 1, backgroundColor: colors.background }}
    >
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={{
            flexGrow: 1,
            justifyContent: 'center',
            paddingHorizontal: DESIGN_TOKENS.spacing.lg,
            paddingVertical: DESIGN_TOKENS.spacing['2xl'],
          }}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View
            style={{
              width: '100%',
              maxWidth: 400,
              alignSelf: 'center',
              gap: 20,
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
                <Image
                  source={BOOKSELF_ICON}
                  style={{
                    width: 32,
                    height: 32,
                    borderRadius: DESIGN_TOKENS.radius.md,
                  }}
                  accessibilityIgnoresInvertColors
                />
                <Text
                  style={{
                    fontSize: scaleFont(17),
                    fontWeight: '600',
                    color: colors.foreground,
                    letterSpacing: -0.3,
                  }}
                >
                  Bookself
                </Text>
              </View>

              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                {emulatorMode ? (
                  <Badge label="Emulator" tone="muted" style={{ alignSelf: 'center' }} />
                ) : null}
                <Button
                  accessibilityLabel={isDark ? 'Ativar tema claro' : 'Ativar tema escuro'}
                  variant="ghost"
                  size="icon"
                  onPress={toggleTheme}
                >
                  <Ionicons
                    name={isDark ? 'sunny-outline' : 'moon-outline'}
                    size={18}
                    color={colors.mutedForeground}
                  />
                </Button>
              </View>
            </View>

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

            <Card
              style={{
                borderRadius: DESIGN_TOKENS.radius.lg,
                padding: 20,
                gap: 16,
              }}
            >
              <View style={{ gap: 4 }}>
                <Text
                  accessibilityRole="header"
                  style={{
                    fontSize: scaleFont(20),
                    lineHeight: scaleLineHeight(26),
                    fontWeight: '600',
                    letterSpacing: -0.3,
                    color: colors.foreground,
                  }}
                >
                  {cardTitle}
                </Text>
                <Text
                  style={{
                    fontSize: scaleFont(14),
                    lineHeight: scaleLineHeight(20),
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
                  <View style={{ gap: 6 }}>
                    {mode === 'sign_in' ? (
                      <View
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 8,
                        }}
                      >
                        <Text
                          style={{
                            fontSize: scaleFont(13),
                            fontWeight: '600',
                            color: colors.foreground,
                          }}
                        >
                          Senha
                        </Text>
                        <Text
                          accessibilityRole="link"
                          onPress={() => switchMode('reset', { focusEmail: true })}
                          style={{
                            fontSize: scaleFont(12),
                            fontWeight: '500',
                            color: colors.mutedForeground,
                            textDecorationLine: 'underline',
                          }}
                        >
                          Esqueci minha senha
                        </Text>
                      </View>
                    ) : null}
                    <InputField
                      inputRef={passwordInputRef}
                      label={mode === 'sign_in' ? undefined : 'Senha'}
                      accessibilityLabel="Senha"
                      testID="auth-password"
                      placeholder={
                        mode === 'sign_up' ? 'Mínimo de 6 caracteres' : 'Digite sua senha'
                      }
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
                          ? 'Mínimo de 6 caracteres.'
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
                  </View>
                ) : null}

                {mode === 'sign_up' ? (
                  <InputField
                    inputRef={confirmPasswordInputRef}
                    label="Confirmar senha"
                    testID="auth-password-confirmation"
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
                        ? 'Entrar'
                        : mode === 'sign_up'
                          ? 'Criar conta'
                          : 'Enviar link de recuperação'
                  }
                  size="md"
                  fullWidth
                  disabled={submitting || !firebaseConfigured}
                  onPress={() => void handleSubmit()}
                  style={{ minHeight: DESIGN_TOKENS.layout.minTouchTarget }}
                />
              </View>

              {mode !== 'reset' ? (
                <>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                    <View style={{ flex: 1, height: 1, backgroundColor: colors.border }} />
                    <Text style={{ fontSize: 12, color: colors.mutedForeground }}>ou</Text>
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
            </Card>

            <Text
              style={{
                fontSize: 12,
                lineHeight: 18,
                color: colors.mutedForeground,
                textAlign: 'center',
                paddingHorizontal: 12,
              }}
            >
              Ao continuar, você concorda com os{' '}
              <Text
                accessibilityRole="link"
                accessibilityLabel="Ler Termos de Uso"
                onPress={() => setLegalSheet('terms')}
                style={{
                  fontWeight: '500',
                  color: colors.foreground,
                  textDecorationLine: 'underline',
                }}
              >
                Termos de Uso
              </Text>{' '}
              e a{' '}
              <Text
                accessibilityRole="link"
                accessibilityLabel="Ler Política de Privacidade"
                onPress={() => setLegalSheet('privacy')}
                style={{
                  fontWeight: '500',
                  color: colors.foreground,
                  textDecorationLine: 'underline',
                }}
              >
                Política de Privacidade
              </Text>
              .
            </Text>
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
                fontSize: scaleFont(18),
                fontWeight: '600',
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
