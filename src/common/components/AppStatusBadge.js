import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';

/**
 * Standard Status Badge Primitive (Matches 12px uniform typography rule)
 * Status types: 'success', 'warning', 'error', 'info', 'neutral'
 */
export default function AppStatusBadge({
  label,
  type = 'neutral',
  icon = null,
  style,
  textStyle,
}) {
  const { colors, typography, isDark } = useAppTheme();

  const getColors = () => {
    switch (type) {
      case 'success':
        return {
          bg: isDark ? 'rgba(16, 185, 129, 0.15)' : colors.successLight,
          text: colors.success,
          border: isDark ? 'rgba(16, 185, 129, 0.3)' : '#bbf7d0',
        };
      case 'warning':
        return {
          bg: isDark ? 'rgba(245, 158, 11, 0.15)' : colors.warningLight,
          text: colors.warning,
          border: isDark ? 'rgba(245, 158, 11, 0.3)' : '#fde68a',
        };
      case 'error':
        return {
          bg: isDark ? 'rgba(239, 68, 68, 0.15)' : colors.errorLight,
          text: colors.error,
          border: isDark ? 'rgba(239, 68, 68, 0.3)' : '#fecaca',
        };
      case 'info':
        return {
          bg: isDark ? 'rgba(59, 130, 246, 0.15)' : colors.infoLight,
          text: colors.info,
          border: isDark ? 'rgba(59, 130, 246, 0.3)' : '#bfdbfe',
        };
      case 'purple':
        return {
          bg: isDark ? 'rgba(168, 85, 247, 0.15)' : '#f3e8ff',
          text: isDark ? '#c084fc' : '#9333ea',
          border: isDark ? 'rgba(168, 85, 247, 0.3)' : '#e9d5ff',
        };
      case 'teal':
      case 'cyan':
        return {
          bg: isDark ? 'rgba(20, 184, 166, 0.15)' : '#ccfbf1',
          text: isDark ? '#2dd4bf' : '#0f766e',
          border: isDark ? 'rgba(20, 184, 166, 0.3)' : '#99f6e4',
        };
      case 'neutral':
      default:
        return {
          bg: isDark ? colors.surfaceSecondary : colors.surfaceSecondary,
          text: colors.textSecondary,
          border: colors.border,
        };
    }
  };

  const scheme = getColors();

  return (
    <View
      style={[
        styles.badge,
        {
          backgroundColor: scheme.bg,
          borderColor: scheme.border,
        },
        style,
      ]}
    >
      {icon && <View style={styles.icon}>{icon}</View>}
      <Text
        allowFontScaling={false}
        style={[
          styles.text,
          { color: scheme.text, fontFamily: typography.medium },
          textStyle,
        ]}
      >
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
    borderWidth: 1,
  },
  icon: {
    marginRight: 4,
  },
  text: {
    fontSize: 12, // Standardized 12px across entire system
    fontWeight: '500',
  },
});
