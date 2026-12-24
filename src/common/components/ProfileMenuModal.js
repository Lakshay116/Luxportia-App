import React from 'react';
import {
  Modal,
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TouchableWithoutFeedback,
  Platform,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAppTheme } from '../../theme/ThemeContext';

export default function ProfileMenuModal({
  visible = false,
  onClose = () => {},
  user = null,
  onLogout = () => {},
}) {
  const { colors, isDark } = useAppTheme();

  const userInitials = user?.fullName
    ? user.fullName
        .split(' ')
        .map((n) => n[0])
        .join('')
        .toUpperCase()
        .substring(0, 2)
    : 'SA';

  return (
    <Modal
      visible={visible}
      transparent={true}
      animationType="fade"
      onRequestClose={onClose}
    >
      <TouchableWithoutFeedback onPress={onClose}>
        <View style={styles.overlay}>
          <TouchableWithoutFeedback>
            <View
              style={[
                styles.menuCard,
                {
                  backgroundColor: isDark ? colors.card : colors.surface,
                  borderColor: colors.border,
                  shadowColor: isDark ? '#000000' : '#0f172a',
                },
              ]}
            >
              {/* User Info Header */}
              <View style={styles.userSection}>
                <View style={[styles.avatar, { backgroundColor: colors.primary }]}>
                  <Text style={styles.avatarText}>{userInitials}</Text>
                </View>
                <View style={styles.userDetails}>
                  <Text
                    style={[styles.userName, { color: colors.text }]}
                    numberOfLines={1}
                  >
                    {user?.fullName || 'System Administrator'}
                  </Text>
                  <Text
                    style={[styles.userEmail, { color: colors.textTertiary }]}
                    numberOfLines={1}
                  >
                    {user?.email || 'admin@furniture.com'}
                  </Text>
                  <View
                    style={[
                      styles.roleBadge,
                      {
                        backgroundColor: isDark
                          ? 'rgba(99, 102, 241, 0.2)'
                          : colors.primaryLight,
                      },
                    ]}
                  >
                    <Text style={[styles.roleText, { color: colors.primary }]}>
                      {user?.role || 'ADMIN'}
                    </Text>
                  </View>
                </View>
              </View>

              {/* Divider */}
              <View
                style={[styles.divider, { backgroundColor: colors.border }]}
              />

              {/* Sign Out Action */}
              <TouchableOpacity
                onPress={() => {
                  onClose();
                  onLogout();
                }}
                activeOpacity={0.7}
                style={[
                  styles.menuItem,
                  {
                    backgroundColor: isDark
                      ? 'rgba(239, 68, 68, 0.12)'
                      : '#fee2e2',
                  },
                ]}
              >
                <MaterialCommunityIcons
                  name="logout"
                  size={18}
                  color="#ef4444"
                  style={styles.menuItemIcon}
                />
                <Text style={styles.logoutText}>Sign Out</Text>
              </TouchableOpacity>
            </View>
          </TouchableWithoutFeedback>
        </View>
      </TouchableWithoutFeedback>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.25)',
    justifyContent: 'flex-start',
    alignItems: 'flex-end',
    paddingTop: Platform.OS === 'ios' ? 60 : 54,
    paddingRight: 16,
  },
  menuCard: {
    width: 250,
    borderRadius: 14,
    borderWidth: 1,
    padding: 14,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.18,
    shadowRadius: 12,
    elevation: 8,
  },
  userSection: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 10,
  },
  avatar: {
    width: 38,
    height: 38,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  avatarText: {
    color: '#ffffff',
    fontWeight: '700',
    fontSize: 13,
  },
  userDetails: {
    flex: 1,
  },
  userName: {
    fontSize: 13,
    fontWeight: '700',
    marginBottom: 2,
  },
  userEmail: {
    fontSize: 11,
    marginBottom: 4,
  },
  roleBadge: {
    alignSelf: 'flex-start',
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 4,
  },
  roleText: {
    fontSize: 9,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  divider: {
    height: 1,
    marginVertical: 10,
  },
  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 8,
  },
  menuItemIcon: {
    marginRight: 8,
  },
  logoutText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#ef4444',
  },
});
