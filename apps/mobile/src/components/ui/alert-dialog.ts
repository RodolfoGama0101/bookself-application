import type { ActionImpactCopy } from '@bookself/shared';
import { Alert, Platform } from 'react-native';

export function showAlertDialog(copy: ActionImpactCopy, onConfirm: () => void) {
  const message = [copy.description, copy.details.join('\n')].filter(Boolean).join('\n\n');
  if (Platform.OS === 'web') {
    const confirmFn = (globalThis as { confirm?: (text?: string) => boolean }).confirm;
    if (typeof confirmFn === 'function') {
      const promptText = [copy.title, message].filter(Boolean).join('\n\n');
      if (confirmFn(promptText)) {
        onConfirm();
      }
      return;
    }
  }
  Alert.alert(copy.title, message, [
    { text: copy.cancelLabel, style: 'cancel' },
    {
      text: copy.confirmLabel,
      style: copy.tone === 'destructive' ? 'destructive' : 'default',
      onPress: onConfirm,
    },
  ]);
}
