import { DESIGN_TOKENS } from '@bookself/shared';
import { Ionicons } from '@expo/vector-icons';
import {
  type ComponentProps,
  type ComponentRef,
  type ReactNode,
  type RefObject,
  useState,
} from 'react';
import { Text, TextInput, type TextInputProps, View } from 'react-native';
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
  const borderColor = error ? colors.destructive : focused ? colors.ring : colors.input;

  return (
    <Field>
      {label ? <FieldLabel>{label}</FieldLabel> : null}
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: 8,
          backgroundColor: colors.card,
          borderColor,
          borderWidth: 1,
          borderRadius: DESIGN_TOKENS.radius.md,
          paddingStart: 12,
          paddingEnd: rightAdornment ? 4 : 12,
          minHeight: DESIGN_TOKENS.layout.minTouchTarget,
        }}
      >
        {icon ? <Ionicons name={icon} size={16} color={colors.mutedForeground} /> : null}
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
              fontSize: 16,
              paddingVertical: 10,
              minHeight: props.multiline ? 88 : DESIGN_TOKENS.layout.minTouchTarget,
              textAlignVertical: props.multiline ? 'top' : 'center',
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
    </Field>
  );
}
