import * as Notifications from 'expo-notifications';
import { type Href, Stack, usePathname, useRouter, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef, useState } from 'react';
import { Platform, StatusBar as RNStatusBar, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SkeletonBox, StackHeader, type StackHeaderProps } from '../src/components/ui';
import { MobileAccountProfileProvider } from '../src/lib/account-profile-context';
import { MobileAuthProvider, useMobileAuth } from '../src/lib/auth-context';
import { resolveMobileAuthRouteDecision } from '../src/lib/auth-helpers';
import { BookselfProvider } from '../src/lib/bookself-context';
import { readOnboardingSeen, readSyncOnboardingSeen } from '../src/lib/onboarding';
import { resolveSafeTopInset } from '../src/lib/safe-area-helpers';
import { MobileThemeProvider, useMobileTheme } from '../src/lib/theme-provider';

const ALLOWED_NOTIFICATION_ROUTES = new Set(['/(tabs)/bible', '/(tabs)/books', '/achievements']);

function extractNotificationRoute(
  response: Notifications.NotificationResponse | null,
): string | null {
  const data = response?.notification.request.content.data;
  if (!data || typeof data !== 'object') return null;
  const record = data as Record<string, unknown>;
  const route = record.route;
  if (typeof route === 'string' && ALLOWED_NOTIFICATION_ROUTES.has(route)) {
    const bookId = record.bookId;
    if (route === '/(tabs)/books' && typeof bookId === 'string' && bookId.trim()) {
      return `/(tabs)/books?book=${encodeURIComponent(bookId.trim())}`;
    }
    return route;
  }
  return null;
}

function AuthNavigationGate() {
  const { authReady, user } = useMobileAuth();
  const { resolvedTheme, colors } = useMobileTheme();
  const insets = useSafeAreaInsets();
  const segments = useSegments();
  const pathname = usePathname();
  const router = useRouter();
  const pendingDeepLinkRef = useRef<string | null>(null);
  const [onboardingSeen, setOnboardingSeen] = useState<boolean | null>(() =>
    readSyncOnboardingSeen(),
  );

  useEffect(() => {
    let active = true;
    void readOnboardingSeen().then((seen) => {
      if (active) setOnboardingSeen(seen);
    });
    return () => {
      active = false;
    };
  }, []);

  const currentSegment = segments[0];
  const decision = resolveMobileAuthRouteDecision({
    authReady: authReady && onboardingSeen !== null,
    userUid: user?.uid ?? null,
    currentSegment,
    onboardingSeen: onboardingSeen ?? true,
  });

  useEffect(() => {
    if (decision === 'redirect_to_welcome') {
      router.replace('/welcome' as unknown as Href);
    } else if (decision === 'redirect_to_auth') {
      if (pathname && pathname !== '/auth' && pathname !== '/' && pathname !== '/welcome') {
        pendingDeepLinkRef.current = pathname;
      }
      router.replace('/auth' as unknown as Href);
    } else if (decision === 'redirect_to_tabs') {
      const pending = pendingDeepLinkRef.current;
      pendingDeepLinkRef.current = null;
      if (pending) {
        router.replace(pending as unknown as Href);
      } else {
        router.replace('/(tabs)' as unknown as Href);
      }
    }
  }, [decision, pathname, router]);

  useEffect(() => {
    if (Platform.OS === 'web' || !authReady || !user?.uid) return;

    const handleRoute = (route: string | null) => {
      if (!route) return;
      router.navigate(route as unknown as Href);
    };

    void Notifications.getLastNotificationResponseAsync()
      .then((res) => handleRoute(extractNotificationRoute(res)))
      .catch(() => {});

    const sub = Notifications.addNotificationResponseReceivedListener((res) => {
      handleRoute(extractNotificationRoute(res));
    });
    return () => {
      sub.remove();
    };
  }, [authReady, router, user?.uid]);

  if (decision === 'loading') {
    const loadingTopInset = resolveSafeTopInset({
      insetsTop: insets.top,
      platformOs: Platform.OS,
      statusBarHeight: RNStatusBar.currentHeight,
    });
    return (
      <View
        accessible
        accessibilityRole="progressbar"
        accessibilityLabel="Verificando sessão salva"
        style={{
          flex: 1,
          backgroundColor: colors.background,
          justifyContent: 'space-between',
        }}
      >
        <StatusBar style={resolvedTheme === 'dark' ? 'light' : 'dark'} />
        <View
          style={{
            paddingHorizontal: 16,
            paddingTop: Math.max(loadingTopInset + 16, 28),
            gap: 20,
          }}
        >
          <View style={{ gap: 8 }}>
            <SkeletonBox width={140} height={26} borderRadius={8} />
            <SkeletonBox width={220} height={14} borderRadius={6} />
          </View>

          <View
            style={{
              flexDirection: 'row',
              borderRadius: 12,
              borderWidth: 1,
              borderColor: colors.border,
              backgroundColor: colors.card,
              padding: 16,
              gap: 12,
            }}
          >
            {[0, 1, 2].map((idx) => (
              <View key={idx} style={{ flex: 1, gap: 8 }}>
                <SkeletonBox width="60%" height={12} borderRadius={6} />
                <SkeletonBox width="75%" height={24} borderRadius={6} />
                <SkeletonBox width="85%" height={10} borderRadius={6} />
              </View>
            ))}
          </View>

          <View
            style={{
              borderRadius: 12,
              borderWidth: 1,
              borderColor: colors.border,
              backgroundColor: colors.card,
              padding: 16,
              gap: 12,
            }}
          >
            <SkeletonBox width={160} height={18} borderRadius={6} />
            <SkeletonBox width="100%" height={8} borderRadius={999} />
            <SkeletonBox width={132} height={36} borderRadius={8} />
          </View>

          <View
            style={{
              borderRadius: 12,
              borderWidth: 1,
              borderColor: colors.border,
              backgroundColor: colors.card,
              padding: 16,
              gap: 14,
            }}
          >
            <SkeletonBox width={140} height={18} borderRadius={6} />
            {[0, 1].map((idx) => (
              <View key={idx} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <SkeletonBox width={52} height={76} borderRadius={8} />
                <View style={{ flex: 1, gap: 8 }}>
                  <SkeletonBox width="78%" height={14} borderRadius={6} />
                  <SkeletonBox width="48%" height={12} borderRadius={6} />
                  <SkeletonBox width="90%" height={6} borderRadius={999} />
                </View>
              </View>
            ))}
          </View>
        </View>

        <View
          style={{
            flexDirection: 'row',
            borderTopWidth: 1,
            borderTopColor: colors.border,
            backgroundColor: colors.tabBar,
            paddingTop: 10,
            paddingBottom: Math.max(insets.bottom + 8, 14),
            paddingHorizontal: 8,
            justifyContent: 'space-around',
          }}
        >
          {[0, 1, 2, 3, 4].map((idx) => (
            <View key={idx} style={{ alignItems: 'center', gap: 6 }}>
              <SkeletonBox width={20} height={20} borderRadius={6} />
              <SkeletonBox width={36} height={8} borderRadius={4} />
            </View>
          ))}
        </View>
      </View>
    );
  }

  const pushHeaderOptions = {
    headerShown: true,
    animation: 'slide_from_right' as const,
    header: (props: StackHeaderProps) => <StackHeader {...props} />,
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
        <Stack.Screen name="welcome" options={{ headerShown: false, animation: 'fade' }} />
        <Stack.Screen name="auth" options={{ headerShown: false }} />
        <Stack.Screen name="collections" options={{ ...pushHeaderOptions, title: 'Coleções' }} />
        <Stack.Screen name="collection/[id]" options={{ ...pushHeaderOptions, title: 'Coleção' }} />
        <Stack.Screen name="achievements" options={{ ...pushHeaderOptions, title: 'Conquistas' }} />
        <Stack.Screen name="family" options={{ ...pushHeaderOptions, title: 'Família' }} />
        <Stack.Screen name="vitrine" options={{ ...pushHeaderOptions, title: 'Vitrine pública' }} />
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
