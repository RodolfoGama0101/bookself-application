import { DESIGN_TOKENS } from '@bookself/shared';
import type { ReactNode } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, View } from 'react-native';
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
        <View style={styles.sheetContainer}>
          <SafeAreaView
            accessibilityViewIsModal
            onAccessibilityEscape={onClose}
            edges={['bottom', 'left', 'right']}
            style={[styles.sheet, { backgroundColor: colors.card, borderColor: colors.border }]}
          >
            <View style={styles.handleRow} accessible={false}>
              <View style={[styles.handle, { backgroundColor: colors.border }]} />
            </View>
            {children}
          </SafeAreaView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const { spacing } = DESIGN_TOKENS;

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', alignItems: 'center' },
  sheetContainer: { width: '100%', maxWidth: 760, maxHeight: '90%' },
  sheet: {
    width: '100%',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.lg,
    paddingTop: 2,
  },
  handleRow: {
    alignItems: 'center',
    paddingTop: 8,
    paddingBottom: 10,
  },
  handle: {
    width: 36,
    height: 4,
    borderRadius: 2,
  },
});
