import { DESIGN_TOKENS } from '@bookself/shared';
import { Ionicons } from '@expo/vector-icons';
import { type Href, useRouter } from 'expo-router';
import type { ReactNode } from 'react';
import { Platform, Pressable, StatusBar, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { resolveSafeTopInset } from '../../lib/safe-area-helpers';
import { useMobileTheme } from '../../lib/theme-provider';

export interface StackHeaderProps {
  back?: { title?: string };
  options: {
    title?: string;
    headerRight?: (props: { tintColor?: string; canGoBack?: boolean }) => ReactNode;
  };
  route: { name: string };
  navigation: {
    canGoBack: () => boolean;
    goBack: () => void;
  };
}

export function StackHeader({ back, options, route, navigation }: StackHeaderProps) {
  const { colors } = useMobileTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const topInset = resolveSafeTopInset({
    insetsTop: insets.top,
    platformOs: Platform.OS,
    statusBarHeight: StatusBar.currentHeight,
  });

  return (
    <View
      style={{
        backgroundColor: colors.background,
        paddingTop: topInset,
        paddingLeft: insets.left,
        paddingRight: insets.right,
        borderBottomWidth: 1,
        borderBottomColor: colors.border,
      }}
    >
      <View
        style={{
          width: '100%',
          maxWidth: DESIGN_TOKENS.layout.maxContentWidth,
          alignSelf: 'center',
          minHeight: 56,
          flexDirection: 'row',
          alignItems: 'center',
          paddingHorizontal: DESIGN_TOKENS.spacing.md,
          gap: DESIGN_TOKENS.spacing.sm,
        }}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Voltar"
          hitSlop={6}
          onPress={() => {
            if (navigation.canGoBack()) {
              navigation.goBack();
            } else {
              router.replace('/(tabs)' as unknown as Href);
            }
          }}
          style={({ pressed }) => ({
            width: 40,
            height: 40,
            borderRadius: 9999,
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
            opacity: pressed ? 0.65 : 1,
          })}
        >
          <Ionicons name="chevron-back" size={22} color={colors.foreground} accessible={false} />
        </Pressable>

        <Text
          accessibilityRole="header"
          numberOfLines={1}
          style={{
            flex: 1,
            minWidth: 0,
            fontSize: 18,
            fontWeight: '700',
            letterSpacing: -0.3,
            color: colors.foreground,
          }}
        >
          {options.title ?? route.name}
        </Text>

        {options.headerRight ? (
          <View style={{ flexShrink: 0, flexDirection: 'row', alignItems: 'center' }}>
            {options.headerRight({ tintColor: colors.foreground, canGoBack: Boolean(back) })}
          </View>
        ) : null}
      </View>
    </View>
  );
}
