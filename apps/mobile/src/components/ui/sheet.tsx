import { DESIGN_TOKENS } from '@bookself/shared';
import type { ReactNode } from 'react';
import { Modal, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useMobileTheme } from '../../lib/theme-provider';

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
  return (
    <Modal visible={open} animationType="slide" transparent onRequestClose={onClose}>
      <View style={[styles.backdrop, { backgroundColor: colors.overlay }]}>
        <SafeAreaView
          accessibilityViewIsModal
          onAccessibilityEscape={onClose}
          edges={['bottom', 'left', 'right']}
          style={[styles.sheet, { backgroundColor: colors.card, borderColor: colors.border }]}
        >
          {children}
        </SafeAreaView>
      </View>
    </Modal>
  );
}

const { spacing, radius } = DESIGN_TOKENS;

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', alignItems: 'center' },
  sheet: {
    width: '100%',
    maxWidth: 760,
    maxHeight: '86%',
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    borderTopWidth: 1,
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.lg,
    paddingTop: spacing.md,
  },
});
