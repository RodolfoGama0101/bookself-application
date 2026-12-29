import { DESIGN_TOKENS } from '@bookself/shared';
import { Ionicons } from '@expo/vector-icons';
import { Tabs } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useMobileTheme } from '../../src/lib/theme-provider';

export default function TabsLayout() {
  const { colors } = useMobileTheme();
  const { bottom } = useSafeAreaInsets();
  const minTouch = DESIGN_TOKENS.layout.minTouchTarget;
  const bottomInset = Math.max(bottom, 10);

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarStyle: {
          backgroundColor: colors.tabBar,
          borderTopColor: colors.border,
          borderTopWidth: StyleSheet.hairlineWidth,
          height: 64 + bottomInset,
          paddingTop: 8,
          paddingBottom: bottomInset,
          paddingHorizontal: 8,
          elevation: 0,
        },
        tabBarLabelPosition: 'below-icon',
        tabBarActiveBackgroundColor: 'transparent',
        tabBarIconStyle: {
          flexGrow: 0,
          flexShrink: 0,
          width: 48,
          height: 28,
          marginBottom: 4,
        },
        tabBarItemStyle: {
          minHeight: minTouch,
          minWidth: minTouch,
          borderRadius: DESIGN_TOKENS.radius.md,
          marginHorizontal: 2,
          paddingVertical: 2,
          justifyContent: 'center',
          alignItems: 'center',
        },
        tabBarLabelStyle: {
          fontSize: 11,
          lineHeight: 14,
          fontWeight: '600',
          marginTop: 0,
          marginBottom: 0,
        },
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.mutedForeground,
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Início',
          tabBarButtonTestID: 'nav-home',
          tabBarAccessibilityLabel: 'Início',
          tabBarIcon: ({ color, focused }) => (
            <View
              style={{
                width: 48,
                height: 28,
                alignItems: 'center',
                justifyContent: 'center',
                borderRadius: 14,
                backgroundColor: focused ? colors.secondary : 'transparent',
              }}
            >
              <Ionicons name={focused ? 'home' : 'home-outline'} size={20} color={color} />
            </View>
          ),
        }}
      />
      <Tabs.Screen
        name="bible"
        options={{
          title: 'Bíblia',
          tabBarButtonTestID: 'nav-bible',
          tabBarAccessibilityLabel: 'Bíblia',
          tabBarIcon: ({ color, focused }) => (
            <View
              style={{
                width: 48,
                height: 28,
                alignItems: 'center',
                justifyContent: 'center',
                borderRadius: 14,
                backgroundColor: focused ? colors.secondary : 'transparent',
              }}
            >
              <Ionicons name={focused ? 'book' : 'book-outline'} size={20} color={color} />
            </View>
          ),
        }}
      />
      <Tabs.Screen
        name="books"
        options={{
          title: 'Livros',
          tabBarButtonTestID: 'nav-books',
          tabBarAccessibilityLabel: 'Livros',
          tabBarIcon: ({ color, focused }) => (
            <View
              style={{
                width: 48,
                height: 28,
                alignItems: 'center',
                justifyContent: 'center',
                borderRadius: 14,
                backgroundColor: focused ? colors.secondary : 'transparent',
              }}
            >
              <Ionicons name={focused ? 'library' : 'library-outline'} size={20} color={color} />
            </View>
          ),
        }}
      />
      <Tabs.Screen
        name="media"
        options={{
          title: 'Mídias',
          tabBarButtonTestID: 'nav-media',
          tabBarAccessibilityLabel: 'Mídias',
          tabBarIcon: ({ color, focused }) => (
            <View
              style={{
                width: 48,
                height: 28,
                alignItems: 'center',
                justifyContent: 'center',
                borderRadius: 14,
                backgroundColor: focused ? colors.secondary : 'transparent',
              }}
            >
              <Ionicons name={focused ? 'film' : 'film-outline'} size={20} color={color} />
            </View>
          ),
        }}
      />
      <Tabs.Screen
        name="account"
        options={{
          title: 'Conta',
          tabBarButtonTestID: 'nav-account',
          tabBarAccessibilityLabel: 'Conta',
          tabBarIcon: ({ color, focused }) => (
            <View
              style={{
                width: 48,
                height: 28,
                alignItems: 'center',
                justifyContent: 'center',
                borderRadius: 14,
                backgroundColor: focused ? colors.secondary : 'transparent',
              }}
            >
              <Ionicons name={focused ? 'person' : 'person-outline'} size={20} color={color} />
            </View>
          ),
        }}
      />
    </Tabs>
  );
}
