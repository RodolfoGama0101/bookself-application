import { Ionicons } from '@expo/vector-icons';
import type { ComponentProps } from 'react';
import { Text, View } from 'react-native';
import { useMobileTheme } from '../../lib/theme-provider';
import { Button, type ButtonVariant } from './button';

export interface EmptyStateProps {
  icon: ComponentProps<typeof Ionicons>['name'];
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
  actionVariant?: ButtonVariant;
}

export function EmptyState({
  icon,
  title,
  description,
  actionLabel,
  onAction,
  actionVariant = 'secondary',
}: EmptyStateProps) {
  const { colors } = useMobileTheme();

  return (
    <View
      style={{
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: 24,
        paddingVertical: 36,
        gap: 10,
      }}
    >
      <View
        style={{
          height: 56,
          width: 56,
          borderRadius: 9999,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: colors.surfaceSubtle,
          marginBottom: 2,
        }}
      >
        <Ionicons name={icon} size={24} color={colors.mutedForeground} />
      </View>
      <Text
        style={{
          fontSize: 16,
          fontWeight: '600',
          color: colors.foreground,
          textAlign: 'center',
        }}
      >
        {title}
      </Text>
      <Text
        style={{
          fontSize: 13,
          lineHeight: 19,
          color: colors.mutedForeground,
          textAlign: 'center',
          maxWidth: 270,
        }}
      >
        {description}
      </Text>
      {actionLabel && onAction ? (
        <Button
          label={actionLabel}
          onPress={onAction}
          variant={actionVariant}
          style={{ marginTop: 6 }}
        />
      ) : null}
    </View>
  );
}
