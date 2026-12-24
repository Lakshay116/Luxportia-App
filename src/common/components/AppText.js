import React from 'react';
import { Text, StyleSheet } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';

/**
 * Enterprise Central Typography Component
 * Binds strictly to Inter font family, preventing Android OEM system font overrides.
 */
export default function AppText({
  variant = 'body',
  color,
  style,
  children,
  numberOfLines,
  ellipsizeMode,
  ...props
}) {
  const { colors, typography } = useAppTheme();

  const variantStyles = {
    h1: {
      fontFamily: typography.bold,
      fontSize: 20,
      lineHeight: 26,
    },
    h2: {
      fontFamily: typography.semiBold,
      fontSize: 17,
      lineHeight: 22,
    },
    h3: {
      fontFamily: typography.semiBold,
      fontSize: 15,
      lineHeight: 20,
    },
    body: {
      fontFamily: typography.regular,
      fontSize: 13,
      lineHeight: 18,
    },
    bodyMedium: {
      fontFamily: typography.medium,
      fontSize: 13,
      lineHeight: 18,
    },
    caption: {
      fontFamily: typography.regular,
      fontSize: 11,
      lineHeight: 15,
    },
    captionMedium: {
      fontFamily: typography.medium,
      fontSize: 11,
      lineHeight: 15,
    },
    kpi: {
      fontFamily: typography.bold,
      fontSize: 24,
      lineHeight: 30,
    },
  };

  const selectedVariant = variantStyles[variant] || variantStyles.body;
  const textColor = color || colors.text;

  return (
    <Text
      allowFontScaling={false}
      numberOfLines={numberOfLines}
      ellipsizeMode={ellipsizeMode}
      style={[
        styles.base,
        selectedVariant,
        { color: textColor },
        style,
      ]}
      {...props}
    >
      {children}
    </Text>
  );
}

const styles = StyleSheet.create({
  base: {
    includeFontPadding: false,
    textAlignVertical: 'center',
  },
});
