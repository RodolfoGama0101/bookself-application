import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { Text, View } from 'react-native';
import {
  ScreenScrollView,
  SegmentedControl,
  AlertBanner,
  Badge,
  Button,
  Card,
  InputField,
  PageHeader,
  ThemeToggle,
} from '../src/components/ui';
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
    sendPasswordReset,
    enterDemoMode,
    clearSessionNotice,
  } = useMobileAuth();
  const { colors } = useMobileTheme();

  const [mode, setMode] = useState<'sign_in' | 'sign_up' | 'reset'>('sign_in');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<AuthValidationErrors>({});
  const [submitError, setSubmitError] = useState<{ title: string; message: string } | null>(null);
  const [submitSuccess, setSubmitSuccess] = useState<string | null>(null);

  function switchMode(nextMode: 'sign_in' | 'sign_up' | 'reset') {
    setMode(nextMode);
    setFieldErrors({});
    setSubmitError(null);
    setSubmitSuccess(null);
  }

  async function handleSubmit() {
    clearSessionNotice();
    setSubmitError(null);
    setSubmitSuccess(null);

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

  return (
    <ScreenScrollView standalone avoidKeyboard showsVerticalScrollIndicator={false}>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
        }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <View
            style={{
              width: 40,
              height: 40,
              borderRadius: 12,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: colors.feature,
            }}
          >
            <Ionicons name="library-outline" size={20} color={colors.featureAccent} />
          </View>
          <Text style={{ fontSize: 19, fontWeight: '700', color: colors.foreground }}>
            Bookself
          </Text>
        </View>
        <ThemeToggle />
      </View>
      <PageHeader
        title={
          mode === 'sign_in'
            ? 'Entrar na sua estante'
            : mode === 'sign_up'
              ? 'Criar conta'
              : 'Recuperar acesso'
        }
        description="Use a mesma conta da Web para sincronizar livros, mídias e planos de leitura."
      />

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

        <SegmentedControl
          role="tab"
          label="Modo de autenticação"
          value={mode}
          options={[
            { value: 'sign_in', label: 'Entrar' },
            { value: 'sign_up', label: 'Criar conta' },
            { value: 'reset', label: 'Recuperar' },
          ]}
          onValueChange={switchMode}
        />

        {submitError ? (
          <AlertBanner tone="error" title={submitError.title} message={submitError.message} />
        ) : null}

        {submitSuccess ? <AlertBanner tone="success" message={submitSuccess} /> : null}

        <InputField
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
          editable={!submitting && firebaseConfigured}
          error={fieldErrors.email}
        />

        {mode !== 'reset' ? (
          <InputField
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
            editable={!submitting && firebaseConfigured}
            error={fieldErrors.password}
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
        ) : (
          <Text style={{ fontSize: 12, lineHeight: 18, color: colors.mutedForeground }}>
            Informe o e-mail cadastrado para receber o link de redefinição de senha.
          </Text>
        )}

        {mode === 'sign_up' ? (
          <InputField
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
            editable={!submitting && firebaseConfigured}
            error={fieldErrors.confirmPassword}
          />
        ) : null}

        {mode === 'sign_in' ? (
          <Button
            label="Esqueci minha senha"
            onPress={() => switchMode('reset')}
            variant="link"
            style={{ alignSelf: 'flex-end' }}
          />
        ) : null}

        <Button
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
          Explore o aplicativo com dados de exemplo salvos apenas neste aparelho. Alterações no modo
          demonstração não são enviadas para nenhuma conta na nuvem.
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
    </ScreenScrollView>
  );
}
