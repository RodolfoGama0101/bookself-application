import '../global.css';
import { type Href, Stack, useRouter, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { MobileAccountProfileProvider } from '../src/lib/account-profile-context';
import { MobileAuthProvider, useMobileAuth } from '../src/lib/auth-context';
import { resolveMobileAuthRouteDecision } from '../src/lib/auth-helpers';
import { BookselfProvider } from '../src/lib/bookself-context';
import { MobileThemeProvider, useMobileTheme } from '../src/lib/theme-provider';

function AuthNavigationGate() {
  const { authReady, user } = useMobileAuth();
  const { resolvedTheme, colors } = useMobileTheme();
  const segments = useSegments();
  const router = useRouter();

  const currentSegment = segments[0];
  const decision = resolveMobileAuthRouteDecision({
    authReady,
    userUid: user?.uid ?? null,
    currentSegment,
  });

  useEffect(() => {
    if (decision === 'redirect_to_auth') {
      router.replace('/auth' as unknown as Href);
    } else if (decision === 'redirect_to_tabs') {
      router.replace('/(tabs)' as unknown as Href);
    }
  }, [decision, router]);

  if (decision === 'loading') {
    return (
      <View
        accessible
        accessibilityRole="progressbar"
        accessibilityLabel="Verificando sessão salva"
        style={{
          flex: 1,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: colors.background,
          padding: 24,
          gap: 12,
        }}
      >
        <StatusBar style={resolvedTheme === 'dark' ? 'light' : 'dark'} />
        <ActivityIndicator size="large" color={colors.primary} />
        <Text style={{ fontSize: 15, fontWeight: '600', color: colors.foreground }}>
          Verificando sessão salva…
        </Text>
        <Text style={{ fontSize: 12, textAlign: 'center', color: colors.mutedForeground }}>
          Restaurando sua conta e preferências no aparelho.
        </Text>
      </View>
    );
  }

  const pushHeaderOptions = {
    headerShown: true,
    headerBackTitle: 'Voltar',
    animation: 'slide_from_right' as const,
    headerStyle: {
      backgroundColor: colors.background,
    },
    headerShadowVisible: false,
    headerTintColor: colors.foreground,
    headerTitleStyle: {
      fontWeight: '600' as const,
      fontSize: 17,
      letterSpacing: -0.3,
    },
  };

  return (
    <>
      <StatusBar style={resolvedTheme === 'dark' ? 'light' : 'dark'} />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: colors.background },
        }}
      >
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="auth" options={{ headerShown: false }} />
        <Stack.Screen name="collections" options={{ ...pushHeaderOptions, title: 'Coleções' }} />
        <Stack.Screen name="collection/[id]" options={{ ...pushHeaderOptions, title: 'Coleção' }} />
        <Stack.Screen name="reading" options={{ ...pushHeaderOptions, title: 'Leitura & Metas' }} />
        <Stack.Screen name="family" options={{ ...pushHeaderOptions, title: 'Família' }} />
      </Stack>
    </>
  );
}

export default function RootLayout() {
  return (
    <MobileThemeProvider>
      <MobileAuthProvider>
        <MobileAccountProfileProvider>
          <BookselfProvider>
            <AuthNavigationGate />
          </BookselfProvider>
        </MobileAccountProfileProvider>
      </MobileAuthProvider>
    </MobileThemeProvider>
  );
}
