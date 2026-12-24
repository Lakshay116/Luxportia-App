import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAppTheme } from '../../theme/ThemeContext';
import AppCard from '../../common/components/AppCard';
import AppStatusBadge from '../../common/components/AppStatusBadge';

export default function CurrencyCard({ currency, onEdit = () => {} }) {
  const { colors, isDark } = useAppTheme();

  const code = currency?.CurrencyCode || '—';
  const name = currency?.CurrencyName || 'Unnamed Currency';
  const symbol = currency?.CurrencySymbol || '';
  const locale = currency?.CurrencyFormat || 'en-US';
  const decimals = currency?.DecimalPlaces !== undefined ? currency.DecimalPlaces : 2;
  const isDefault = Boolean(currency?.IsDefault);
  const isActive = Boolean(currency?.IsActive);

  return (
    <TouchableOpacity
      activeOpacity={0.92}
      onPress={() => onEdit(currency)}
      style={{ marginBottom: 10 }}
    >
      <AppCard style={styles.card}>
        {/* Header Row: Code, Name, Base Badge */}
        <View style={styles.headerRow}>
          <View style={styles.headerLeft}>
            <View style={styles.titleWithIcon}>
              <View
                style={[
                  styles.currencyIconContainer,
                  { backgroundColor: isDark ? 'rgba(99, 102, 241, 0.2)' : 'rgba(99, 102, 241, 0.1)' },
                ]}
              >
                <Text style={[styles.symbolIconText, { color: colors.primary }]}>
                  {symbol || '$'}
                </Text>
              </View>

              <View style={{ flex: 1 }}>
                <View style={styles.codeRow}>
                  <Text style={[styles.codeText, { color: colors.text }]}>{code}</Text>
                </View>
                <Text style={[styles.nameText, { color: colors.textSecondary }]} numberOfLines={1}>
                  {name}
                </Text>
              </View>
            </View>
          </View>

          <AppStatusBadge
            label={isActive ? 'Active' : 'Inactive'}
            type={isActive ? 'success' : 'neutral'}
          />
        </View>

        {/* Data Grid: Format Locale & Decimal Places */}
        <View style={styles.dataGrid}>
          <View style={styles.gridRow}>
            <View style={styles.col}>
              <Text style={[styles.labelText, { color: colors.textTertiary }]}>Locale: </Text>
              <Text style={[styles.valueText, { color: colors.textSecondary }]}>
                {locale}
              </Text>
            </View>

            <View style={styles.colRight}>
              <Text style={[styles.labelText, { color: colors.textTertiary }]}>Decimals: </Text>
              <Text style={[styles.valueText, { color: colors.textSecondary }]}>
                {decimals}
              </Text>
            </View>
          </View>
        </View>
      </AppCard>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 12,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  headerLeft: {
    flex: 1,
    marginRight: 8,
  },
  titleWithIcon: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  currencyIconContainer: {
    width: 32,
    height: 32,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  symbolIconText: {
    fontSize: 16,
    fontWeight: '800',
  },
  codeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  codeText: {
    fontSize: 15,
    fontWeight: '700',
  },
  defaultBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  defaultBadgeText: {
    fontSize: 10,
    fontWeight: '700',
  },
  nameText: {
    fontSize: 12,
    marginTop: 1,
  },
  dataGrid: {
    borderTopWidth: 1,
    borderTopColor: 'rgba(150, 150, 150, 0.1)',
    paddingTop: 8,
  },
  gridRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  col: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  colRight: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  labelText: {
    fontSize: 12,
    fontWeight: '500',
  },
  valueText: {
    fontSize: 12,
    fontWeight: '600',
  },
});
