import { Ionicons } from '@expo/vector-icons';
import type { ComponentProps, ReactNode } from 'react';
import { Text, TextInput, type TextInputProps, View } from 'react-native';
import { useMobileTheme } from '../../lib/theme-provider';

export interface InputFieldProps extends TextInputProps {
  label?: string;
  icon?: ComponentProps<typeof Ionicons>['name'];
  error?: string | null;
  helperText?: string;
  rightAdornment?: ReactNode;
}

export function InputField({
  label,
  icon,
  error,
  helperText,
  rightAdornment,
  style,
  accessibilityLabel,
  ...props
}: InputFieldProps) {
  const { colors } = useMobileTheme();

  return (
    <View style={{ gap: 6 }}>
      {label ? (
        <Text style={{ fontSize: 12, fontWeight: '600', color: colors.foreground }}>{label}</Text>
      ) : null}
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: 8,
          backgroundColor: colors.background,
          borderColor: error ? colors.destructive : colors.input,
          borderWidth: 1,
          borderRadius: 10,
          paddingHorizontal: 12,
          minHeight: 42,
        }}
      >
        {icon ? <Ionicons name={icon} size={16} color={colors.mutedForeground} /> : null}
        <TextInput
          placeholderTextColor={colors.mutedForeground}
          accessibilityLabel={accessibilityLabel ?? label}
          style={[
            {
              flex: 1,
              color: colors.foreground,
              fontSize: 14,
              paddingVertical: 8,
            },
            style,
          ]}
          {...props}
        />
        {rightAdornment}
      </View>
      {error ? (
        <Text
          accessibilityRole="alert"
          accessibilityLiveRegion="polite"
          style={{ fontSize: 11, fontWeight: '600', color: colors.destructive }}
        >
          {error}
        </Text>
      ) : helperText ? (
        <Text style={{ fontSize: 11, color: colors.mutedForeground }}>{helperText}</Text>
      ) : null}
    </View>
  );
}
