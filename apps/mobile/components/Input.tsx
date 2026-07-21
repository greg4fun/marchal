import { forwardRef } from 'react';
import { View, TextInput, Text, StyleSheet, TextInputProps, ViewStyle } from 'react-native';
import { colors, radius, spacing, fontSize, fontWeight } from '@/lib/theme';

type Props = TextInputProps & {
  label?: string;
  error?: string;
  hint?: string;
  size?: 'sm' | 'md';
  containerStyle?: ViewStyle;
};

export const Input = forwardRef<TextInput, Props>(function Input(
  { label, error, hint, size = 'md', containerStyle, style, ...rest }, ref
) {
  return (
    <View style={[s.wrap, containerStyle]}>
      {label ? <Text style={s.label}>{label}</Text> : null}
      <TextInput
        ref={ref}
        placeholderTextColor={colors.textMuted}
        style={[
          s.input,
          size === 'sm' && s.inputSm,
          error ? s.inputError : null,
          style,
        ]}
        {...rest}
      />
      {error ? <Text style={s.error}>{error}</Text> : hint ? <Text style={s.hint}>{hint}</Text> : null}
    </View>
  );
});

const s = StyleSheet.create({
  wrap: { width: '100%' },
  label: {
    fontSize: fontSize.xs,
    color: colors.textSecondary,
    marginBottom: spacing.xs,
    fontWeight: fontWeight.medium,
  },
  input: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 2,
    fontSize: fontSize.md,
    color: colors.text,
    minHeight: 44,
  },
  inputSm: {
    paddingVertical: spacing.xs + 2,
    fontSize: fontSize.sm,
    minHeight: 36,
  },
  inputError: {
    borderColor: colors.red,
  },
  hint: {
    fontSize: fontSize.xs,
    color: colors.textMuted,
    marginTop: spacing.xs,
  },
  error: {
    fontSize: fontSize.xs,
    color: colors.red,
    marginTop: spacing.xs,
  },
});
