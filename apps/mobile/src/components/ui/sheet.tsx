import { DESIGN_TOKENS } from '@bookself/shared';
import type { ReactNode } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StatusBar,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { resolveSafeTopInset } from '../../lib/safe-area-helpers';
import { useMobileTheme } from '../../lib/theme-provider';
import { Button } from './button';

export function Sheet({
  open,
  onClose,
  children,
}: {
  open: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  const { colors } = useMobileTheme();
  const { height: windowHeight } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const topInset = resolveSafeTopInset({
    insetsTop: insets.top,
    platformOs: Platform.OS,
    statusBarHeight: StatusBar.currentHeight,
  });
  const maxSheetHeight = Math.max(
    320,
    Math.min(Math.round(windowHeight * 0.88), Math.max(320, windowHeight - topInset - 16)),
  );

  return (
    <Modal visible={open} animationType="slide" transparent onRequestClose={onClose}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={[styles.backdrop, { backgroundColor: colors.overlay }]}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Fechar painel"
          style={StyleSheet.absoluteFill}
          onPress={onClose}
        />
        <View style={[styles.sheetContainer, { maxHeight: maxSheetHeight }]}>
          <View
            accessibilityViewIsModal
            onAccessibilityEscape={onClose}
            style={[
              styles.sheet,
              {
                maxHeight: maxSheetHeight,
                paddingBottom: Math.max(insets.bottom + spacing.sm, spacing.xl),
                backgroundColor: colors.card,
                borderColor: colors.border,
              },
            ]}
          >
            <View style={styles.handleRow} accessible={false}>
              <View style={[styles.handle, { backgroundColor: colors.input, opacity: 0.55 }]} />
            </View>
            <View style={styles.body}>{children}</View>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

export function SheetHeader({
  title,
  subtitle,
  onClose,
  closeLabel = 'Fechar',
  closeDisabled = false,
}: {
  title: string;
  subtitle?: string;
  onClose: () => void;
  closeLabel?: string;
  closeDisabled?: boolean;
}) {
  const { colors } = useMobileTheme();
  return (
    <View style={styles.headerRow}>
      <View style={styles.headerText}>
        <Text
          accessibilityRole="header"
          numberOfLines={1}
          style={[styles.headerTitle, { color: colors.foreground }]}
        >
          {title}
        </Text>
        {subtitle ? (
          <Text style={[styles.headerSubtitle, { color: colors.mutedForeground }]}>{subtitle}</Text>
        ) : null}
      </View>
      <Button
        accessibilityLabel={closeLabel}
        variant="ghost"
        size="icon"
        icon="close"
        disabled={closeDisabled}
        onPress={onClose}
        style={{ marginRight: -6 }}
      />
    </View>
  );
}

const { spacing } = DESIGN_TOKENS;

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', alignItems: 'center' },
  sheetContainer: { width: '100%', maxWidth: 760, flexShrink: 1 },
  sheet: {
    width: '100%',
    flexShrink: 1,
    overflow: 'hidden',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: 1,
    paddingHorizontal: spacing.lg,
    paddingTop: 4,
  },
  handleRow: {
    flexShrink: 0,
    alignItems: 'center',
    paddingTop: 8,
    paddingBottom: 10,
  },
  handle: {
    width: 36,
    height: 4,
    borderRadius: 2,
  },
  body: {
    flexShrink: 1,
    minHeight: 0,
    width: '100%',
  },
  headerRow: {
    flexShrink: 0,
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
  },
  headerText: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '700',
  },
  headerSubtitle: {
    fontSize: 12,
    lineHeight: 17,
  },
});
