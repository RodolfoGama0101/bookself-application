import { Ionicons } from '@expo/vector-icons';
import { type ComponentProps, type ReactNode, useState } from 'react';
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
  onFocus,
  onBlur,
  ...props
}: InputFieldProps) {
  const { colors } = useMobileTheme();
  const [focused, setFocused] = useState(false);
  const borderColor = error ? colors.destructive : focused ? colors.ring : colors.input;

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
          backgroundColor: colors.card,
          borderColor,
          borderWidth: 1,
          borderRadius: 10,
          paddingHorizontal: 12,
          minHeight: 44,
        }}
      >
        {icon ? <Ionicons name={icon} size={16} color={colors.mutedForeground} /> : null}
        <TextInput
          placeholderTextColor={colors.mutedForeground}
          accessibilityLabel={accessibilityLabel ?? label ?? props.placeholder}
          onFocus={(event) => {
            setFocused(true);
            onFocus?.(event);
          }}
          onBlur={(event) => {
            setFocused(false);
            onBlur?.(event);
          }}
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
