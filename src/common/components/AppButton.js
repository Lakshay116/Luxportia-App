import React from 'react';
import { TouchableOpacity, Text, StyleSheet, ActivityIndicator, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAppTheme } from '../../theme/ThemeContext';

/**
 * Central AppButton Primitive
 * Supports variants: 'primary', 'secondary', 'outline', 'danger', 'text'
 */
export default function AppButton({
  title,
  onPress,
  variant = 'primary',
  size = 'medium',
  loading = false,
  disabled = false,
  icon = null,
  style,
  textStyle,
  ...props
}) {
  const { colors, typography, isDark } = useAppTheme();

  const getContainerStyle = () => {
    switch (variant) {
      case 'primary':
        return {
          backgroundColor: disabled ? colors.borderSecondary : colors.primary,
          borderColor: 'transparent',
        };
      case 'secondary':
        return {
          backgroundColor: isDark ? colors.surfaceSecondary : colors.surfaceSecondary,
          borderColor: colors.border,
        };
      case 'outline':
        return {
          backgroundColor: 'transparent',
          borderColor: disabled ? colors.border : colors.primary,
          borderWidth: 1.2,
        };
      case 'danger':
        return {
          backgroundColor: disabled ? colors.borderSecondary : colors.error,
          borderColor: 'transparent',
        };
      case 'text':
        return {
          backgroundColor: 'transparent',
          borderColor: 'transparent',
        };
      default:
        return {
          backgroundColor: colors.primary,
        };
    }
  };

  const getTextColor = () => {
    if (disabled) return colors.textTertiary;
    switch (variant) {
      case 'primary':
      case 'danger':
        return '#ffffff';
      case 'outline':
      case 'text':
        return colors.primary;
      case 'secondary':
        return colors.text;
      default:
        return '#ffffff';
    }
  };

  const getSizeStyle = () => {
    switch (size) {
      case 'small':
        return { paddingVertical: 7, paddingHorizontal: 12, borderRadius: 8 };
      case 'large':
        return { paddingVertical: 14, paddingHorizontal: 20, borderRadius: 12 };
      case 'medium':
      default:
        return { paddingVertical: 11, paddingHorizontal: 16, borderRadius: 10 };
    }
  };

  const getFontSize = () => {
    switch (size) {
      case 'small':
        return 12;
      case 'large':
        return 16;
      case 'medium':
      default:
        return 14;
    }
  };

  return (
    <TouchableOpacity
      activeOpacity={0.75}
      onPress={onPress}
      disabled={disabled || loading}
      style={[
        styles.button,
        getSizeStyle(),
        getContainerStyle(),
        style,
      ]}
      {...props}
    >
      {loading ? (
        <ActivityIndicator size="small" color={getTextColor()} />
      ) : (
        <View style={styles.contentRow}>
          {icon && (
            <View style={styles.iconContainer}>
              {typeof icon === 'string' ? (
                <MaterialCommunityIcons name={icon} size={getFontSize() + 3} color={getTextColor()} />
              ) : (
                icon
              )}
            </View>
          )}
          <Text
            allowFontScaling={false}
            style={[
              styles.text,
              { color: getTextColor(), fontSize: getFontSize(), fontFamily: typography.semiBold },
              textStyle,
            ]}
          >
            {title}
          </Text>
        </View>
      )}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'transparent',
  },
  contentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconContainer: {
    marginRight: 8,
  },
  text: {
    fontWeight: '600',
    textAlign: 'center',
  },
});
