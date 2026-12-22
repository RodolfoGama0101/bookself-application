import { Ionicons } from '@expo/vector-icons';
import type { ComponentProps } from 'react';
import { Text, View } from 'react-native';
import { useMobileTheme } from '../../lib/theme-provider';
import { Button } from './button';

export interface EmptyStateProps {
  icon: ComponentProps<typeof Ionicons>['name'];
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}

export function EmptyState({ icon, title, description, actionLabel, onAction }: EmptyStateProps) {
  const { colors } = useMobileTheme();

  return (
    <View
      style={{
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: 12,
        borderWidth: 1,
        borderStyle: 'dashed',
        borderColor: colors.border,
        backgroundColor: colors.card,
        paddingHorizontal: 24,
        paddingVertical: 32,
        gap: 8,
      }}
    >
      <View
        style={{
          height: 44,
          width: 44,
          borderRadius: 10,
          borderWidth: 1,
          borderColor: colors.border,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: colors.surfaceSubtle,
          marginBottom: 4,
        }}
      >
        <Ionicons name={icon} size={20} color={colors.mutedForeground} />
      </View>
      <Text
        style={{
          fontSize: 15,
          fontWeight: '700',
          color: colors.foreground,
          textAlign: 'center',
        }}
      >
        {title}
      </Text>
      <Text
        style={{
          fontSize: 12,
          lineHeight: 18,
          color: colors.mutedForeground,
          textAlign: 'center',
          maxWidth: 280,
        }}
      >
        {description}
      </Text>
      {actionLabel && onAction ? (
        <Button
          label={actionLabel}
          onPress={onAction}
          variant="secondary"
          style={{ marginTop: 8 }}
        />
      ) : null}
    </View>
  );
}
