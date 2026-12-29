import { DESIGN_TOKENS } from '@bookself/shared';
import type { ReactNode } from 'react';
import {
  FlatList,
  type FlatListProps,
  KeyboardAvoidingView,
  Platform,
  RefreshControl,
  ScrollView,
  type ScrollViewProps,
  StatusBar,
  StyleSheet,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { resolveSafeTopInset } from '../../lib/safe-area-helpers';
import { useMobileTheme } from '../../lib/theme-provider';

const { spacing } = DESIGN_TOKENS;

const styles = StyleSheet.create({
  screen: { flex: 1 },
  frame: {
    flex: 1,
    width: '100%',
    maxWidth: DESIGN_TOKENS.layout.maxContentWidth,
    alignSelf: 'center',
    paddingHorizontal: spacing.lg,
  },
  content: { paddingTop: spacing.lg, paddingBottom: 40 },
});

export function Screen({
  children,
  standalone = false,
  pushed = false,
}: {
  children: ReactNode;
  standalone?: boolean;
  pushed?: boolean;
}) {
  const { colors } = useMobileTheme();
  const insets = useSafeAreaInsets();
  const topInset = pushed
    ? 0
    : resolveSafeTopInset({
        insetsTop: insets.top,
        platformOs: Platform.OS,
        statusBarHeight: StatusBar.currentHeight,
      });

  return (
    <View
      style={[
        styles.screen,
        {
          backgroundColor: colors.background,
          paddingTop: topInset,
          paddingBottom: pushed || standalone ? insets.bottom : 0,
          paddingLeft: insets.left,
          paddingRight: insets.right,
        },
      ]}
    >
      <View style={styles.frame}>{children}</View>
    </View>
  );
}

export function ScreenScrollView({
  contentContainerStyle,
  style,
  standalone,
  pushed,
  avoidKeyboard = false,
  refreshing = false,
  onRefresh,
  refreshControl,
  showsVerticalScrollIndicator = false,
  ...props
}: ScrollViewProps & {
  standalone?: boolean;
  pushed?: boolean;
  avoidKeyboard?: boolean;
  refreshing?: boolean;
  onRefresh?: () => void;
}) {
  const { colors } = useMobileTheme();
  const insets = useSafeAreaInsets();
  const resolvedTop = resolveSafeTopInset({
    insetsTop: insets.top,
    platformOs: Platform.OS,
    statusBarHeight: StatusBar.currentHeight,
  });
  const topPadding = !pushed && !standalone && resolvedTop === 0 ? spacing.xl : spacing.lg;
  const effectiveRefreshControl =
    refreshControl ??
    (onRefresh ? (
      <RefreshControl
        refreshing={refreshing}
        onRefresh={onRefresh}
        tintColor={colors.foreground}
        colors={[colors.primary]}
        progressBackgroundColor={colors.card}
      />
    ) : undefined);

  const scrollView = (
    <ScrollView
      style={[styles.screen, style]}
      showsVerticalScrollIndicator={showsVerticalScrollIndicator}
      contentContainerStyle={[
        styles.content,
        { paddingTop: topPadding, gap: spacing.lg },
        contentContainerStyle,
      ]}
      keyboardShouldPersistTaps="handled"
      refreshControl={effectiveRefreshControl}
      {...props}
    />
  );
  return (
    <Screen standalone={standalone} pushed={pushed}>
      {avoidKeyboard && Platform.OS === 'ios' ? (
        <KeyboardAvoidingView style={styles.screen} behavior="padding">
          {scrollView}
        </KeyboardAvoidingView>
      ) : (
        scrollView
      )}
    </Screen>
  );
}

export function ScreenList<T>({
  contentContainerStyle,
  standalone,
  pushed,
  refreshing = false,
  onRefresh,
  refreshControl,
  showsVerticalScrollIndicator = false,
  ...props
}: FlatListProps<T> & {
  standalone?: boolean;
  pushed?: boolean;
  refreshing?: boolean;
  onRefresh?: () => void;
}) {
  const { colors } = useMobileTheme();
  const insets = useSafeAreaInsets();
  const resolvedTop = resolveSafeTopInset({
    insetsTop: insets.top,
    platformOs: Platform.OS,
    statusBarHeight: StatusBar.currentHeight,
  });
  const topPadding = !pushed && !standalone && resolvedTop === 0 ? spacing.xl : spacing.lg;
  const effectiveRefreshControl =
    refreshControl ??
    (onRefresh ? (
      <RefreshControl
        refreshing={refreshing}
        onRefresh={onRefresh}
        tintColor={colors.foreground}
        colors={[colors.primary]}
        progressBackgroundColor={colors.card}
      />
    ) : undefined);

  return (
    <FlatList
      contentContainerStyle={[styles.content, { paddingTop: topPadding }, contentContainerStyle]}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={showsVerticalScrollIndicator}
      refreshControl={effectiveRefreshControl}
      {...props}
    />
  );
}
