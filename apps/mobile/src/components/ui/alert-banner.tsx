import { Ionicons } from '@expo/vector-icons';
import type { ComponentProps } from 'react';
import { Text, View } from 'react-native';
import { Button } from './button';
import { useMobileTheme } from '../../lib/theme-provider';

export type AlertBannerTone = 'info' | 'success' | 'warning' | 'error';

export interface AlertBannerProps {
  tone: AlertBannerTone;
  title?: string;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
  actionDisabled?: boolean;
  onDismiss?: () => void;
}

export function AlertBanner({
  tone,
  title,
  message,
  actionLabel,
  onAction,
  actionDisabled = false,
  onDismiss,
}: AlertBannerProps) {
  const { colors } = useMobileTheme();

  const palette: Record<
    AlertBannerTone,
    {
      bg: string;
      border: string;
      text: string;
      icon: ComponentProps<typeof Ionicons>['name'];
      iconColor: string;
    }
  > = {
    info: {
      bg: colors.infoSubtle,
      border: colors.border,
      text: colors.infoForeground,
      icon: 'information-circle-outline',
      iconColor: colors.info,
    },
    success: {
      bg: colors.successSubtle,
      border: colors.border,
      text: colors.successForeground,
      icon: 'checkmark-circle-outline',
      iconColor: colors.success,
    },
    warning: {
      bg: colors.warningSubtle,
      border: colors.warning,
      text: colors.warningForeground,
      icon: 'warning-outline',
      iconColor: colors.warning,
    },
    error: {
      bg: colors.destructiveSubtle,
      border: colors.destructive,
      text: colors.destructiveForeground,
      icon: 'alert-circle-outline',
      iconColor: colors.destructive,
    },
  };

  const selected = palette[tone];
  const isAlert = tone === 'error' || tone === 'warning';

  return (
    <View
      style={{
        borderRadius: 12,
        borderWidth: 1,
        borderColor: selected.border,
        backgroundColor: selected.bg,
        paddingHorizontal: 14,
        paddingVertical: 10,
        gap: 8,
      }}
    >
      <View
        style={{
          flexDirection: 'row',
          alignItems: title ? 'flex-start' : 'center',
          gap: 8,
        }}
      >
        <Ionicons
          name={selected.icon}
          size={18}
          color={selected.iconColor}
          style={title ? { marginTop: 1 } : undefined}
        />
        <View
          accessibilityRole={isAlert ? 'alert' : undefined}
          accessibilityLiveRegion={isAlert ? 'assertive' : 'polite'}
          style={{ flex: 1, gap: 2 }}
        >
          {title ? (
            <Text style={{ fontSize: 13, fontWeight: '700', color: selected.text }}>{title}</Text>
          ) : null}
          <Text style={{ fontSize: 12, lineHeight: 17, color: selected.text }}>{message}</Text>
        </View>
        {onDismiss ? (
          <Button
            accessibilityLabel="Fechar aviso"
            variant="ghost"
            size="icon"
            icon="close"
            onPress={onDismiss}
            style={{ marginRight: -6, marginVertical: -4 }}
          />
        ) : null}
      </View>

      {actionLabel && onAction ? (
        <View style={{ flexDirection: 'row', justifyContent: 'flex-start' }}>
          <Button
            label={actionLabel}
            variant="outline"
            size="sm"
            disabled={actionDisabled}
            onPress={onAction}
          />
        </View>
      ) : null}
    </View>
  );
}
