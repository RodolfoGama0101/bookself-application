import { DESIGN_TOKENS } from '@bookself/shared';
import { Ionicons } from '@expo/vector-icons';
import { type Href, Tabs, useRouter } from 'expo-router';
import type { ComponentProps } from 'react';
import { Image, Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import BOOKSELF_ICON from '../../assets/icon.png';
import { useMobileTheme } from '../../src/lib/theme-provider';

function HeaderShortcut({
  icon,
  label,
  href,
  color,
  pressedBg,
}: {
  icon: ComponentProps<typeof Ionicons>['name'];
  label: string;
  href: Href;
  color: string;
  pressedBg: string;
}) {
  const router = useRouter();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={() => router.push(href)}
      hitSlop={4}
      style={({ pressed }) => ({
        width: 38,
        height: 38,
        borderRadius: DESIGN_TOKENS.radius.md,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: pressed ? pressedBg : 'transparent',
      })}
    >
      <Ionicons name={icon} size={19} color={color} />
    </Pressable>
  );
}

export default function TabsLayout() {
  const { colors } = useMobileTheme();
  const { bottom } = useSafeAreaInsets();
  const minTouch = DESIGN_TOKENS.layout.minTouchTarget;

  return (
    <Tabs
      screenOptions={{
        headerStyle: {
          backgroundColor: colors.background,
          borderBottomColor: colors.border,
          borderBottomWidth: 1,
        },
        headerShadowVisible: false,
        headerTintColor: colors.foreground,
        headerTitleAlign: 'left',
        headerTitle: () => (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9 }}>
            <Image
              source={BOOKSELF_ICON}
              style={{
                width: 24,
                height: 24,
                borderRadius: 6,
              }}
              accessibilityIgnoresInvertColors
            />
            <Text
              style={{
                fontWeight: '600',
                fontSize: 17,
                letterSpacing: -0.3,
                color: colors.foreground,
              }}
            >
              Bookself
            </Text>
          </View>
        ),
        headerRight: () => (
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 2,
              paddingRight: 10,
            }}
          >
            <HeaderShortcut
              icon="albums-outline"
              label="Abrir Coleções"
              href={'/collections' as Href}
              color={colors.mutedForeground}
              pressedBg={colors.surfaceSubtle}
            />
            <HeaderShortcut
              icon="timer-outline"
              label="Abrir Leitura"
              href={'/reading' as Href}
              color={colors.mutedForeground}
              pressedBg={colors.surfaceSubtle}
            />
            <HeaderShortcut
              icon="people-outline"
              label="Abrir Família"
              href={'/family' as Href}
              color={colors.mutedForeground}
              pressedBg={colors.surfaceSubtle}
            />
          </View>
        ),
        tabBarStyle: {
          backgroundColor: colors.tabBar,
          borderTopColor: colors.border,
          borderTopWidth: 1,
          height: 60 + bottom,
          paddingTop: 6,
          paddingBottom: 6 + bottom,
          paddingHorizontal: 4,
        },
        tabBarLabelPosition: 'below-icon',
        tabBarActiveBackgroundColor: 'transparent',
        tabBarItemStyle: {
          minHeight: minTouch,
          minWidth: minTouch,
          borderRadius: DESIGN_TOKENS.radius.md,
          marginHorizontal: 2,
          paddingVertical: 2,
        },
        tabBarLabelStyle: {
          fontSize: 11,
          lineHeight: 14,
          fontWeight: '600',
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
          tabBarIcon: ({ color, size, focused }) => (
            <View style={{ alignItems: 'center', gap: 2 }}>
              <Ionicons name={focused ? 'home' : 'home-outline'} size={size - 2} color={color} />
              {focused ? (
                <View
                  style={{
                    width: 14,
                    height: 2,
                    borderRadius: 99,
                    backgroundColor: colors.primary,
                  }}
                />
              ) : null}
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
          tabBarIcon: ({ color, size, focused }) => (
            <View style={{ alignItems: 'center', gap: 2 }}>
              <Ionicons name={focused ? 'book' : 'book-outline'} size={size - 2} color={color} />
              {focused ? (
                <View
                  style={{
                    width: 14,
                    height: 2,
                    borderRadius: 99,
                    backgroundColor: colors.primary,
                  }}
                />
              ) : null}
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
          tabBarIcon: ({ color, size, focused }) => (
            <View style={{ alignItems: 'center', gap: 2 }}>
              <Ionicons
                name={focused ? 'library' : 'library-outline'}
                size={size - 2}
                color={color}
              />
              {focused ? (
                <View
                  style={{
                    width: 14,
                    height: 2,
                    borderRadius: 99,
                    backgroundColor: colors.primary,
                  }}
                />
              ) : null}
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
          tabBarIcon: ({ color, size, focused }) => (
            <View style={{ alignItems: 'center', gap: 2 }}>
              <Ionicons name={focused ? 'film' : 'film-outline'} size={size - 2} color={color} />
              {focused ? (
                <View
                  style={{
                    width: 14,
                    height: 2,
                    borderRadius: 99,
                    backgroundColor: colors.primary,
                  }}
                />
              ) : null}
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
          tabBarIcon: ({ color, size, focused }) => (
            <View style={{ alignItems: 'center', gap: 2 }}>
              <Ionicons
                name={focused ? 'person' : 'person-outline'}
                size={size - 2}
                color={color}
              />
              {focused ? (
                <View
                  style={{
                    width: 14,
                    height: 2,
                    borderRadius: 99,
                    backgroundColor: colors.primary,
                  }}
                />
              ) : null}
            </View>
          ),
        }}
      />
    </Tabs>
  );
}
