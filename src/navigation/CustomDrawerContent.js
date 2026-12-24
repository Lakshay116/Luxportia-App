import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Switch,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAppTheme } from '../theme/ThemeContext';
import { getFormPermissions } from '../utils/permissions';
import LuxportiaLogo from '../common/components/LuxportiaLogo';

export default function CustomDrawerContent({
  state,
  navigation,
  user,
  onLogout,
}) {
  const { colors, isDark, toggleTheme } = useAppTheme();
  const [reportsExpanded, setReportsExpanded] = useState(false);
  const [settingsExpanded, setSettingsExpanded] = useState(false);

  const currentRouteName = state?.routes[state.index]?.name;

  const navItems = [
    {
      name: 'Dashboard',
      icon: 'clock-time-four-outline',
      label: 'Dashboard',
      formKey: 'Dashboard',
    },
    {
      name: 'ItemLens',
      icon: 'camera-iris',
      label: 'Item Lens',
      formKey: 'ItemMaster',
    },
    {
      name: 'CatalogBOQ',
      icon: 'clipboard-text-outline',
      label: 'BOQ',
      formKey: 'CatalogBOQ',
    },
    {
      name: 'Orders',
      icon: 'shopping-outline',
      label: 'Orders',
      formKey: 'Orders',
    },
    {
      name: 'PackingList',
      icon: 'package-variant-closed',
      label: 'Packing Lists',
      formKey: 'PackingList',
    },
    {
      name: 'Containers',
      icon: 'compass-outline',
      label: 'Container',
      formKey: 'Containers',
    },
    {
      name: 'PIExtractor',
      icon: 'lightning-bolt',
      label: 'PI Extractor',
      formKey: 'PIExtractor',
    },
  ];

  const reportsItems = [
    // {
    //   name: 'CashFlowReport',
    //   label: 'Cash Flow',
    //   formKey: 'Dashboard',
    // },
    // {
    //   name: 'ForexReport',
    //   label: 'Forex Report',
    //   formKey: 'Dashboard',
    // },
  ];

  const settingsItems = [
    {
      name: 'CustomerMaster',
      label: 'Customers',
      formKey: 'CustomerMaster',
    },
    {
      name: 'ArchitectMaster',
      label: 'Architects',
      formKey: 'ArchitectMaster',
    },
    {
      name: 'FactoryMaster',
      label: 'Factory',
      formKey: 'FactoryMaster',
    },
    {
      name: 'ItemMaster',
      label: 'Item',
      formKey: 'ItemMaster',
    },
    {
      name: 'ColorMaster',
      label: 'Color',
      formKey: 'ColorMaster',
    },
    {
      name: 'CurrencyMaster',
      label: 'Currency',
      formKey: 'CurrencyMaster',
    },
  ];

  const filteredNavItems = navItems.filter((item) => getFormPermissions(user, item.formKey).hasAccess);
  const filteredReportsItems = reportsItems.filter((item) => getFormPermissions(user, item.formKey).hasAccess);
  const filteredSettingsItems = settingsItems.filter((item) => getFormPermissions(user, item.formKey).hasAccess);

  const isReportsActive = reportsItems.some((r) => r.name === currentRouteName);
  const isSettingsActive = settingsItems.some((s) => s.name === currentRouteName);

  const handleNavigate = (screenName) => {
    navigation.navigate(screenName);
  };

  return (
    <SafeAreaView
      edges={['top', 'bottom']}
      style={[styles.container, { backgroundColor: colors.drawerBg }]}
    >
      {/* 1. Header with App Brand */}
      <View style={[styles.brandHeader, { borderBottomColor: colors.border }]}>
        <LuxportiaLogo layout="horizontal" size="md" showSubtitle={true} />
      </View>

      {/* 2. Navigation Menu Items List */}
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.menuScroll}
      >
        {filteredNavItems.map((item) => {
          const isActive = currentRouteName === item.name;
          return (
            <TouchableOpacity
              key={item.name}
              onPress={() => handleNavigate(item.name)}
              activeOpacity={0.7}
              style={[
                styles.navItem,
                {
                  backgroundColor: isActive
                    ? (isDark ? colors.primary : '#0066a1')
                    : 'transparent',
                },
              ]}
            >
              <MaterialCommunityIcons
                name={item.icon}
                size={20}
                color={isActive ? '#ffffff' : colors.inactiveNavText}
                style={styles.navIcon}
              />
              <Text
                style={[
                  styles.navLabel,
                  {
                    color: isActive ? '#ffffff' : colors.text,
                    fontWeight: isActive ? '600' : '500',
                  },
                ]}
              >
                {item.label}
              </Text>
            </TouchableOpacity>
          );
        })}

        {/* Reports Collapsible Accordion */}
        {filteredReportsItems.length > 0 && (
          <View style={{ marginTop: 2 }}>
            <TouchableOpacity
              onPress={() => setReportsExpanded(!reportsExpanded)}
              activeOpacity={0.7}
              style={[
                styles.navItem,
                styles.parentNavItem,
                {
                  backgroundColor: 'transparent',
                },
              ]}
            >
              <View style={styles.rowCenter}>
                <MaterialCommunityIcons
                  name="chart-bar"
                  size={20}
                  color={isReportsActive ? (isDark ? colors.primary : '#0066a1') : colors.inactiveNavText}
                  style={styles.navIcon}
                />
                <Text
                  style={[
                    styles.navLabel,
                    {
                      color: isReportsActive ? (isDark ? colors.primary : '#0066a1') : colors.text,
                      fontWeight: isReportsActive ? '600' : '500',
                    },
                  ]}
                >
                  Reports
                </Text>
              </View>
              <MaterialCommunityIcons
                name={reportsExpanded ? 'chevron-up' : 'chevron-down'}
                size={18}
                color={colors.textTertiary}
              />
            </TouchableOpacity>

            {reportsExpanded && (
              <View style={styles.settingsSubContainer}>
                {filteredReportsItems.map((sub) => {
                  const isActive = currentRouteName === sub.name;
                  return (
                    <TouchableOpacity
                      key={sub.name}
                      onPress={() => handleNavigate(sub.name)}
                      activeOpacity={0.7}
                      style={[
                        styles.settingsSubItem,
                        {
                          backgroundColor: isActive
                            ? (isDark ? colors.primary : '#0066a1')
                            : 'transparent',
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.settingsSubLabel,
                          {
                            color: isActive ? '#ffffff' : colors.textSecondary,
                            fontWeight: isActive ? '600' : '500',
                          },
                        ]}
                      >
                        {sub.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            )}
          </View>
        )}

        {/* Settings Collapsible Accordion */}
        {filteredSettingsItems.length > 0 && (
          <View style={{ marginTop: 2 }}>
            <TouchableOpacity
              onPress={() => setSettingsExpanded(!settingsExpanded)}
              activeOpacity={0.7}
              style={[
                styles.navItem,
                styles.parentNavItem,
                {
                  backgroundColor: 'transparent',
                },
              ]}
            >
              <View style={styles.rowCenter}>
                <MaterialCommunityIcons
                  name="cog-outline"
                  size={20}
                  color={isSettingsActive ? (isDark ? colors.primary : '#0066a1') : colors.inactiveNavText}
                  style={styles.navIcon}
                />
                <Text
                  style={[
                    styles.navLabel,
                    {
                      color: isSettingsActive ? (isDark ? colors.primary : '#0066a1') : colors.text,
                      fontWeight: isSettingsActive ? '600' : '500',
                    },
                  ]}
                >
                  Settings
                </Text>
              </View>
              <MaterialCommunityIcons
                name={settingsExpanded ? 'chevron-up' : 'chevron-down'}
                size={18}
                color={colors.textTertiary}
              />
            </TouchableOpacity>

            {settingsExpanded && (
              <View style={styles.settingsSubContainer}>
                {filteredSettingsItems.map((sub) => {
                  const isActive = currentRouteName === sub.name;
                  return (
                    <TouchableOpacity
                      key={sub.name}
                      onPress={() => handleNavigate(sub.name)}
                      activeOpacity={0.7}
                      style={[
                        styles.settingsSubItem,
                        {
                          backgroundColor: isActive
                            ? (isDark ? colors.primary : '#0066a1')
                            : 'transparent',
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.settingsSubLabel,
                          {
                            color: isActive ? '#ffffff' : colors.textSecondary,
                            fontWeight: isActive ? '600' : '500',
                          },
                        ]}
                      >
                        {sub.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            )}
          </View>
        )}
      </ScrollView>

      {/* 4. Footer with Dark Mode Toggle & Sign Out */}
      <View style={[styles.footer, { borderTopColor: colors.border }]}>
        {/* Dark Mode Toggle Row */}
        <View
          style={[
            styles.themeToggleRow,
            {
              backgroundColor: isDark ? colors.card : colors.surfaceSecondary,
              borderColor: colors.border,
            },
          ]}
        >
          <View style={styles.themeToggleLeft}>
            <MaterialCommunityIcons
              name={isDark ? 'weather-night' : 'weather-sunny'}
              size={20}
              color={isDark ? '#818cf8' : '#f59e0b'}
            />
            <Text style={[styles.themeToggleLabel, { color: colors.text }]}>
              Dark Mode
            </Text>
          </View>
          <Switch
            value={isDark}
            onValueChange={toggleTheme}
            thumbColor={isDark ? colors.primary : '#ffffff'}
            trackColor={{
              false: '#cbd5e1',
              true: 'rgba(99, 102, 241, 0.5)',
            }}
          />
        </View>

        {/* Logged-in User Info Card (above Sign Out) */}
        {(() => {
          const displayName =
            user?.fullName || user?.FullName || user?.name || user?.username || user?.UserName || 'User';
          const userIdText =
            user?.username || user?.UserName || user?.email || user?.Email ||
            (user?.id || user?.UserId ? `ID: ${user.id || user.UserId}` : '');
          const initials = String(displayName)
            .trim()
            .split(/\s+/)
            .map((p) => p[0])
            .join('')
            .toUpperCase()
            .slice(0, 2) || 'U';
          return (
            <View
              style={[
                styles.userCard,
                {
                  backgroundColor: isDark ? colors.card : colors.surfaceSecondary,
                  borderColor: colors.border,
                },
              ]}
            >
              <View style={[styles.userAvatar, { backgroundColor: colors.primary }]}>
                <Text style={styles.userAvatarText}>{initials}</Text>
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text
                  style={[styles.userNameText, { color: colors.text }]}
                  numberOfLines={1}
                >
                  {displayName}
                </Text>
                {userIdText ? (
                  <Text
                    style={[styles.userIdText, { color: colors.textSecondary }]}
                    numberOfLines={1}
                  >
                    {userIdText}
                  </Text>
                ) : null}
              </View>
            </View>
          );
        })()}

        <TouchableOpacity
          onPress={onLogout}
          activeOpacity={0.7}
          style={[styles.logoutButton, { backgroundColor: isDark ? 'rgba(239, 68, 68, 0.15)' : '#fee2e2' }]}
        >
          <MaterialCommunityIcons name="logout" size={18} color="#ef4444" />
          <Text style={styles.logoutText}>Sign Out</Text>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  userCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 10,
  },
  userAvatar: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  userAvatarText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '700',
  },
  userNameText: {
    fontSize: 13.5,
    fontWeight: '600',
  },
  userIdText: {
    fontSize: 11.5,
    marginTop: 1,
  },
  brandHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
  },
  brandTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  brandEmoji: {
    fontSize: 24,
    marginRight: 10,
  },
  brandName: {
    fontSize: 16,
    fontWeight: '700',
  },
  brandSub: {
    fontSize: 10,
  },
  menuScroll: {
    paddingHorizontal: 12,
    paddingTop: 12,
    paddingBottom: 24,
  },
  navItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 8,
    marginVertical: 2,
  },
  parentNavItem: {
    justifyContent: 'space-between',
  },
  rowCenter: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  settingsSubContainer: {
    paddingLeft: 34,
    marginTop: 2,
  },
  settingsSubItem: {
    paddingVertical: 9,
    paddingHorizontal: 12,
    borderRadius: 8,
    marginVertical: 1,
  },
  settingsSubLabel: {
    fontSize: 14,
  },
  navIcon: {
    marginRight: 12,
  },
  navLabel: {
    fontSize: 14,
  },
  footer: {
    padding: 12,
    borderTopWidth: 1,
  },
  themeToggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    marginBottom: 10,
  },
  themeToggleLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  themeToggleLabel: {
    fontSize: 13,
    fontWeight: '600',
  },
  logoutButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
    borderRadius: 10,
    gap: 8,
  },
  logoutText: {
    color: '#ef4444',
    fontSize: 13,
    fontWeight: '700',
  },
});
