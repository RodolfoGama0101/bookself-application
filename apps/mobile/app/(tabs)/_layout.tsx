import { DESIGN_TOKENS } from '@bookself/shared';
import { Ionicons } from '@expo/vector-icons';
import { Tabs } from 'expo-router';
import { Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ThemeToggle } from '../../src/components/ui';
import { useMobileTheme } from '../../src/lib/theme-provider';

export default function TabsLayout() {
  const { colors } = useMobileTheme();
  const { bottom } = useSafeAreaInsets();
  const minTouch = DESIGN_TOKENS.layout.minTouchTarget;

  return (
    <Tabs
      screenOptions={{
        headerStyle: {
          backgroundColor: colors.card,
          borderBottomColor: colors.border,
          borderBottomWidth: 1,
        },
        headerShadowVisible: false,
        headerTintColor: colors.foreground,
        headerTitle: 'Bookself',
        headerTitleStyle: {
          fontFamily: Platform.select({ ios: 'Georgia', android: 'serif', default: 'Georgia' }),
          fontWeight: '700',
          fontSize: 22,
          letterSpacing: -0.4,
        },
        headerRight: () => <ThemeToggle />,
        tabBarStyle: {
          backgroundColor: colors.tabBar,
          borderTopColor: colors.border,
          borderTopWidth: 1,
          height: 70 + bottom,
          paddingTop: 6,
          paddingBottom: 6 + bottom,
          paddingHorizontal: 6,
        },
        tabBarLabelPosition: 'below-icon',
        tabBarActiveBackgroundColor: colors.secondary,
        tabBarItemStyle: {
          minHeight: minTouch,
          minWidth: minTouch,
          borderRadius: DESIGN_TOKENS.radius.lg,
          marginHorizontal: 2,
          paddingVertical: 2,
        },
        tabBarLabelStyle: {
          fontSize: 11,
          lineHeight: 14,
          fontWeight: '600',
        },
        tabBarActiveTintColor: colors.secondaryForeground,
        tabBarInactiveTintColor: colors.mutedForeground,
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Início',
          tabBarButtonTestID: 'nav-home',
          tabBarAccessibilityLabel: 'Início',
          tabBarIcon: ({ color, size, focused }) => (
            <Ionicons name={focused ? 'home' : 'home-outline'} size={size - 2} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="bible"
        options={{
          title: 'Bíblia',
          tabBarButtonTestID: 'nav-bible',
          tabBarAccessibilityLabel: 'Bíblia',
          tabBarIcon: ({ color, size, focused }) => (
            <Ionicons name={focused ? 'book' : 'book-outline'} size={size - 2} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="books"
        options={{
          title: 'Livros',
          tabBarButtonTestID: 'nav-books',
          tabBarAccessibilityLabel: 'Livros',
          tabBarIcon: ({ color, size, focused }) => (
            <Ionicons
              name={focused ? 'library' : 'library-outline'}
              size={size - 2}
              color={color}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="media"
        options={{
          title: 'Mídias',
          tabBarButtonTestID: 'nav-media',
          tabBarAccessibilityLabel: 'Mídias',
          tabBarIcon: ({ color, size, focused }) => (
            <Ionicons name={focused ? 'film' : 'film-outline'} size={size - 2} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="account"
        options={{
          title: 'Conta',
          tabBarButtonTestID: 'nav-account',
          tabBarAccessibilityLabel: 'Conta',
          tabBarIcon: ({ color, size, focused }) => (
            <Ionicons name={focused ? 'person' : 'person-outline'} size={size - 2} color={color} />
          ),
        }}
      />
    </Tabs>
  );
}
