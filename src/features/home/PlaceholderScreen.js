import React from 'react';
import { View, Text, StyleSheet, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAppTheme } from '../../theme/ThemeContext';
import AppCard from '../../common/components/AppCard';
import AppStatusBadge from '../../common/components/AppStatusBadge';

export default function PlaceholderScreen({
  title,
  icon = 'folder-outline',
  description,
  badgeText = 'Module Connected',
}) {
  const { colors, isDark } = useAppTheme();

  return (
    <SafeAreaView edges={['bottom']} style={[styles.container, { backgroundColor: colors.background }]}>
      <ScrollView contentContainerStyle={styles.scrollContent}>
        {/* Module Header Card */}
        <AppCard style={styles.headerCard}>
          <View style={styles.titleRow}>
            <View
              style={[
                styles.iconBadge,
                {
                  backgroundColor: isDark ? 'rgba(99, 102, 241, 0.15)' : colors.primaryLight,
                  borderColor: isDark ? 'rgba(99, 102, 241, 0.3)' : '#c7d2fe',
                },
              ]}
            >
              <MaterialCommunityIcons name={icon} size={28} color={colors.primary} />
            </View>
            <View style={styles.titleInfo}>
              <Text style={[styles.title, { color: colors.text }]}>{title}</Text>
              <AppStatusBadge label={badgeText} type="success" />
            </View>
          </View>
          {description ? (
            <Text style={[styles.description, { color: colors.textSecondary }]}>
              {description}
            </Text>
          ) : null}
        </AppCard>

        {/* Info Box */}
        <AppCard style={styles.contentCard}>
          <View style={styles.centerBox}>
            <MaterialCommunityIcons
              name="check-decagram-outline"
              size={48}
              color={colors.primary}
              style={{ marginBottom: 12 }}
            />
            <Text style={[styles.readyTitle, { color: colors.text }]}>
              {title} Ready
            </Text>
            <Text style={[styles.readyText, { color: colors.textSecondary }]}>
              Connected with enterprise backend API and theme tokens. Ready to display real-time records.
            </Text>
          </View>
        </AppCard>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  scrollContent: {
    padding: 16,
    gap: 16,
  },
  headerCard: {
    padding: 18,
    borderRadius: 16,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
  },
  iconBadge: {
    width: 52,
    height: 52,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 14,
  },
  titleInfo: {
    flex: 1,
    gap: 4,
  },
  title: {
    fontSize: 18,
    fontWeight: '700',
  },
  description: {
    fontSize: 13,
    lineHeight: 18,
    marginTop: 6,
  },
  contentCard: {
    padding: 24,
    borderRadius: 16,
    minHeight: 220,
    justifyContent: 'center',
  },
  centerBox: {
    alignItems: 'center',
    justifyContent: 'center',
    textAlign: 'center',
  },
  readyTitle: {
    fontSize: 16,
    fontWeight: '600',
    marginBottom: 6,
  },
  readyText: {
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 18,
    maxWidth: 280,
  },
});
