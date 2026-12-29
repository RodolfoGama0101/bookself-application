import { Ionicons } from '@expo/vector-icons';
import {
  type ComponentProps,
  type ComponentRef,
  type ReactNode,
  type RefObject,
  useState,
} from 'react';
import { Platform, Text, TextInput, type TextInputProps, type TextStyle, View } from 'react-native';
import { useMobileTheme } from '../../lib/theme-provider';
import { Field, FieldLabel } from './field';

export interface InputFieldProps extends TextInputProps {
  label?: string;
  icon?: ComponentProps<typeof Ionicons>['name'];
  error?: string | null;
  helperText?: string;
  rightAdornment?: ReactNode;
  inputRef?: RefObject<ComponentRef<typeof TextInput> | null>;
}

export function InputField({
  label,
  icon,
  error,
  helperText,
  rightAdornment,
  inputRef,
  style,
  accessibilityLabel,
  onFocus,
  onBlur,
  ...props
}: InputFieldProps) {
  const { colors } = useMobileTheme();
  const [focused, setFocused] = useState(false);
  const borderColor = error ? colors.destructive : focused ? colors.ring : colors.border;

  return (
    <Field>
      {label ? <FieldLabel>{label}</FieldLabel> : null}
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: 8,
          backgroundColor: colors.surfaceSubtle,
          borderColor,
          borderWidth: focused || error ? 1.5 : 1,
          borderRadius: 12,
          paddingStart: 12,
          paddingEnd: rightAdornment ? 6 : 12,
          minHeight: 44,
        }}
      >
        {icon ? <Ionicons name={icon} size={17} color={colors.mutedForeground} /> : null}
        <TextInput
          ref={inputRef}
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
              minWidth: 0,
              color: colors.foreground,
              fontSize: 15,
              paddingVertical: 10,
              minHeight: props.multiline ? 88 : 44,
              textAlignVertical: props.multiline ? 'top' : 'center',
            },
            Platform.OS === 'web' ? ({ outlineStyle: 'none' } as unknown as TextStyle) : undefined,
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
          style={{ fontSize: 12, fontWeight: '600', color: colors.destructive }}
        >
          {error}
        </Text>
      ) : helperText ? (
        <Text style={{ fontSize: 12, color: colors.mutedForeground }}>{helperText}</Text>
      ) : null}
    </Field>
  );
}
