import type { ActionImpactCopy } from '@bookself/shared';
import { Alert } from 'react-native';

export function showAlertDialog(copy: ActionImpactCopy, onConfirm: () => void) {
  const message = [copy.description, copy.details.join('\n')].filter(Boolean).join('\n\n');
  Alert.alert(copy.title, message, [
    { text: copy.cancelLabel, style: 'cancel' },
    {
      text: copy.confirmLabel,
      style: copy.tone === 'destructive' ? 'destructive' : 'default',
      onPress: onConfirm,
    },
  ]);
}
