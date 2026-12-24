import React from 'react';
import { TouchableOpacity, Text, StyleSheet } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';

/**
 * Standard utility to extract 2-letter uppercase initials from user profile.
 * Guarantees consistent initials (e.g. "PA") across all screens.
 */
export const getUserInitials = (user) => {
  if (!user) return 'SA';
  const name = (user.fullName || user.name || user.username || user.email || '').trim();
  if (!name) return 'SA';

  const parts = name.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return (parts[0][0] + parts[1][0]).toUpperCase();
  }
  return name.substring(0, 2).toUpperCase();
};

/**
 * Centralized HeaderProfileButton Component
 * Consistent 32x32 circular profile menu button used across all Stack Headers.
 */
export default function HeaderProfileButton({ user, onPress, size = 32 }) {
  const { colors } = useAppTheme();
  const initials = getUserInitials(user);

  return (
    <TouchableOpacity
      onPress={onPress}
      style={[
        styles.avatarButton,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: colors.primary,
        },
      ]}
      activeOpacity={0.8}
      accessibilityRole="button"
      accessibilityLabel="User Profile Menu"
    >
      <Text style={styles.avatarText}>
        {initials}
      </Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  avatarButton: {
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.15,
    shadowRadius: 2,
    elevation: 2,
  },
  avatarText: {
    color: '#ffffff',
    fontSize: 12,
    fontFamily: 'Inter-Bold',
  },
});
