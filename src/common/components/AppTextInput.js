import React, { useState } from 'react';
import { View, TextInput, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAppTheme } from '../../theme/ThemeContext';

/**
 * Central AppTextInput Primitive
 * Features: Themed styling, icon prefix, password visibility toggle, error state, and floating label
 */
export default function AppTextInput({
  label,
  value,
  onChangeText,
  placeholder,
  icon,
  error,
  secureTextEntry = false,
  keyboardType = 'default',
  autoCapitalize = 'none',
  style,
  inputStyle,
  disabled = false,
  editable,
  compact = false,
  rightAccessory = null,
  ...props
}) {
  const { colors, typography, isDark } = useAppTheme();
  const [isFocused, setIsFocused] = useState(false);
  const [isPasswordVisible, setIsPasswordVisible] = useState(!secureTextEntry);

  const isDisabled = Boolean(disabled || editable === false);

  const getBorderColor = () => {
    if (error) return colors.error;
    if (isDisabled) return colors.inputDisabledBorder || colors.border;
    if (isFocused) return colors.primary;
    return colors.border;
  };

  const inputBgColor = isDisabled
    ? (colors.inputDisabledBg || colors.surfaceSecondary)
    : (colors.inputBg || colors.surface);

  const textColor = isDisabled
    ? (colors.inputDisabledText || colors.textSecondary)
    : colors.text;

  return (
    <View style={[styles.container, compact && styles.containerCompact, style]}>
      {label ? (
        <Text
          allowFontScaling={false}
          style={[
            styles.label,
            compact && styles.labelCompact,
            { color: error ? colors.error : colors.textSecondary, fontFamily: typography.semiBold },
          ]}
        >
          {label}
        </Text>
      ) : null}

      <View
        style={[
          styles.inputContainer,
          compact && styles.inputContainerCompact,
          {
            backgroundColor: inputBgColor,
            borderColor: getBorderColor(),
            opacity: isDisabled ? 0.85 : 1,
          },
        ]}
      >
        {icon ? (
          <View style={[styles.iconContainer, compact && styles.iconContainerCompact]}>
            <MaterialCommunityIcons
              name={icon}
              size={compact ? 18 : 20}
              color={
                isDisabled
                  ? (colors.inputDisabledText || colors.textTertiary)
                  : (isFocused ? colors.primary : colors.textTertiary)
              }
            />
          </View>
        ) : null}

        <TextInput
          allowFontScaling={false}
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor={colors.textTertiary}
          secureTextEntry={secureTextEntry && !isPasswordVisible}
          keyboardType={keyboardType}
          autoCapitalize={autoCapitalize}
          editable={!isDisabled}
          onFocus={() => setIsFocused(true)}
          onBlur={() => setIsFocused(false)}
          style={[
            styles.input,
            compact && styles.inputCompact,
            { color: textColor, fontFamily: typography.regular },
            inputStyle,
          ]}
          {...props}
        />

        {secureTextEntry ? (
          <TouchableOpacity
            onPress={() => setIsPasswordVisible(!isPasswordVisible)}
            style={styles.eyeButton}
            activeOpacity={0.7}
            disabled={isDisabled}
          >
            <MaterialCommunityIcons
              name={isPasswordVisible ? 'eye-off-outline' : 'eye-outline'}
              size={20}
              color={colors.textTertiary}
            />
          </TouchableOpacity>
        ) : null}
        {rightAccessory}
      </View>

      {error ? (
        <Text
          allowFontScaling={false}
          style={[styles.errorText, { color: colors.error, fontFamily: typography.medium }]}
        >
          {error}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    marginBottom: 16,
    width: '100%',
  },
  containerCompact: {
    marginBottom: 0,
  },
  label: {
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 6,
    letterSpacing: 0.2,
  },
  labelCompact: {
    marginBottom: 4,
  },
  inputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1.2,
    borderRadius: 10,
    paddingHorizontal: 12,
    height: 48,
  },
  inputContainerCompact: {
    height: 36,
    borderRadius: 8,
    paddingHorizontal: 10,
  },
  iconContainer: {
    marginRight: 10,
  },
  iconContainerCompact: {
    marginRight: 6,
  },
  input: {
    flex: 1,
    fontSize: 14,
    height: '100%',
  },
  inputCompact: {
    fontSize: 13,
  },
  eyeButton: {
    padding: 4,
  },
  errorText: {
    fontSize: 11,
    marginTop: 4,
    fontWeight: '500',
  },
});
