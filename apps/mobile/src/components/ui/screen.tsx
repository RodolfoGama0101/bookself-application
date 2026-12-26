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
  StyleSheet,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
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
  content: { paddingTop: spacing.md, paddingBottom: spacing['3xl'] },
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
  return (
    <SafeAreaView
      edges={
        pushed
          ? ['bottom', 'left', 'right']
          : standalone
            ? ['top', 'bottom', 'left', 'right']
            : ['top', 'left', 'right']
      }
      style={[styles.screen, { backgroundColor: colors.background }]}
    >
      <View style={styles.frame}>{children}</View>
    </SafeAreaView>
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
      contentContainerStyle={[styles.content, { gap: spacing.lg }, contentContainerStyle]}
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
  refreshing = false,
  onRefresh,
  refreshControl,
  showsVerticalScrollIndicator = false,
  ...props
}: FlatListProps<T> & {
  refreshing?: boolean;
  onRefresh?: () => void;
}) {
  const { colors } = useMobileTheme();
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
      contentContainerStyle={[styles.content, contentContainerStyle]}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={showsVerticalScrollIndicator}
      refreshControl={effectiveRefreshControl}
      {...props}
    />
  );
}
