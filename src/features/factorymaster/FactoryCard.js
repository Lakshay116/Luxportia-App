import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Linking } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAppTheme } from '../../theme/ThemeContext';
import AppCard from '../../common/components/AppCard';
import AppStatusBadge from '../../common/components/AppStatusBadge';

export default function FactoryCard({
  factory,
  onEdit = () => {},
}) {
  const { colors, isDark } = useAppTheme();

  const factoryCode = `FAC-${String(factory?.FactoryId || '000').padStart(4, '0')}`;
  const factoryName = factory?.FactoryName || 'Unnamed Factory';
  const contactPerson = factory?.ContactPerson || '—';
  const phone = factory?.Phone || '';
  const email = factory?.Email || '';
  const currency = factory?.Currency || 'CNY';
  const discount = Number(factory?.FactoryDiscountPercent ?? factory?.DiscountPercentage) || 0;
  const custDiscount = Number(factory?.CustomerDiscountPercent) || 0;
  const advance = Number(factory?.AdvancePercentage) || 0;
  const createdBy = factory?.CreatedByName || factory?.CreatedBy || 'Admin';

  const formattedDate = factory?.CreatedDate
    ? new Date(factory.CreatedDate).toLocaleDateString('en-GB', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      })
    : null;

  const handlePhonePress = () => {
    if (phone) {
      const cleanPhone = phone.replace(/[^\d+]/g, '');
      Linking.openURL(`tel:${cleanPhone}`).catch(() => {});
    }
  };

  const handleEmailPress = () => {
    if (email) {
      Linking.openURL(`mailto:${email}`).catch(() => {});
    }
  };

  return (
    <TouchableOpacity
      activeOpacity={0.92}
      onPress={() => onEdit(factory)}
      style={{ marginBottom: 10 }}
    >
      <AppCard style={styles.card}>
        {/* 1. Header: Code, Name, Email + Top-Right Currency & Discount Pills */}
        <View style={styles.headerRow}>
          {/* Left Column: Code, Name, Email */}
          <View style={styles.headerLeft}>
            <Text style={[styles.codeText, { color: colors.text }]} numberOfLines={1}>
              {factoryCode}
            </Text>
            <Text style={[styles.nameText, { color: colors.text }]} numberOfLines={1}>
              {factoryName}
            </Text>
            {email ? (
              <Text style={[styles.emailText, { color: colors.textSecondary }]} numberOfLines={1}>
                {email}
              </Text>
            ) : null}
          </View>

          {/* Right Column: Currency Pill on Top, Policy / Discount Badge Stacked Below */}
          <View style={styles.headerRight}>
            <View style={styles.currencyBadgeContainer}>
              <AppStatusBadge label={currency} type="info" />
            </View>
            <View style={styles.discountBadgeContainer}>
              <AppStatusBadge
                label={
                  factory?.PricePolicy === 'Net Price'
                    ? `${Number(factory?.MarginPercent || 0)}% Margin`
                    : `${discount}% Off`
                }
                type={factory?.PricePolicy === 'Net Price' ? 'info' : 'warning'}
              />
            </View>
          </View>
        </View>

        {/* 2. Structured Data Grid */}
        <View style={styles.dataGrid}>
          {/* Row 1: Contact Person & Phone / WeChat */}
          <View style={styles.gridRow}>
            <View style={styles.col}>
              <Text style={[styles.labelText, { color: colors.textTertiary }]}>Contact: </Text>
              <Text style={[styles.valueText, { color: colors.textSecondary }]} numberOfLines={1}>
                {contactPerson}
              </Text>
            </View>

            {phone ? (
              <View style={styles.colRight}>
                <Text style={[styles.labelText, { color: colors.textTertiary }]}>Phone: </Text>
                <Text
                  style={[styles.valueText, { color: colors.textSecondary }]}
                  numberOfLines={1}
                >
                  {phone}
                </Text>
              </View>
            ) : null}
          </View>

          {/* Row 2: Advance Deposit & Customer Discount / Lead Time */}
          <View style={[styles.gridRow, { marginTop: 4 }]}>
            <View style={styles.col}>
              <Text style={[styles.labelText, { color: colors.textTertiary }]}>Advance: </Text>
              <Text style={[styles.valueText, { color: colors.textSecondary }]} numberOfLines={1}>
                {advance}% Deposit
              </Text>
            </View>

            {factory?.PricePolicy === 'Net Price' ? (
              factory?.OrderCompletionDays ? (
                <View style={styles.colRight}>
                  <Text style={[styles.labelText, { color: colors.textTertiary }]}>Lead Time: </Text>
                  <Text style={[styles.valueText, { color: colors.textSecondary }]} numberOfLines={1}>
                    {factory.OrderCompletionDays} days
                  </Text>
                </View>
              ) : null
            ) : custDiscount > 0 ? (
              <View style={styles.colRight}>
                <Text style={[styles.labelText, { color: colors.textTertiary }]}>Cust. Disc: </Text>
                <Text style={[styles.valueText, { color: colors.textSecondary }]} numberOfLines={1}>
                  {custDiscount}%
                </Text>
              </View>
            ) : factory?.OrderCompletionDays ? (
              <View style={styles.colRight}>
                <Text style={[styles.labelText, { color: colors.textTertiary }]}>Lead Time: </Text>
                <Text style={[styles.valueText, { color: colors.textSecondary }]} numberOfLines={1}>
                  {factory.OrderCompletionDays} days
                </Text>
              </View>
            ) : null}
          </View>
        </View>

        {/* 3. Dedicated Creator Footer Row */}
        <View style={[styles.footerRow, { borderTopColor: colors.border }]}>
          <Text style={[styles.footerText, { color: colors.textSecondary }]}>
            Created by: <Text style={{ color: colors.text, fontWeight: '600' }}>{createdBy}</Text>
          </Text>
          {formattedDate ? (
            <Text style={[styles.footerText, { color: colors.textTertiary }]}>
              {formattedDate}
            </Text>
          ) : null}
        </View>
      </AppCard>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingTop: 10,
    paddingBottom: 6,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
  },
  headerLeft: {
    flex: 1,
    marginRight: 8,
  },
  codeText: {
    fontSize: 15,
    fontWeight: '800',
    letterSpacing: -0.2,
  },
  nameText: {
    fontSize: 13,
    fontWeight: '700',
    marginTop: 2,
    letterSpacing: -0.1,
  },
  emailText: {
    fontSize: 11,
    marginTop: 1,
  },
  headerRight: {
    alignItems: 'flex-end',
    justifyContent: 'flex-start',
    gap: 4,
  },
  currencyBadgeContainer: {
    alignSelf: 'flex-end',
  },
  discountBadgeContainer: {
    alignSelf: 'flex-end',
  },
  dataGrid: {
    marginTop: 8,
  },
  gridRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  col: {
    flex: 1.2,
    flexDirection: 'row',
    alignItems: 'center',
  },
  colRight: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
  labelText: {
    fontSize: 11,
    fontWeight: '600',
  },
  valueText: {
    fontSize: 12,
    flexShrink: 1,
  },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    marginTop: 7,
    paddingTop: 5,
    paddingBottom: 2,
  },
  footerText: {
    fontSize: 10,
  },
});
