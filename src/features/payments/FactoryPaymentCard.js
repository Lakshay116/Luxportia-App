import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAppTheme } from '../../theme/ThemeContext';
import AppCard from '../../common/components/AppCard';
import AppStatusBadge from '../../common/components/AppStatusBadge';
import { formatAmountWithCurrency } from '../../utils/currencyHelper';

/**
 * Mobile Factory Payment & Forex Card
 * Compact, modern card matching Web ERP Factory Payments ledger 1:1.
 */
export default function FactoryPaymentCard({
  payment,
  onPress = () => {},
}) {
  const { colors, isDark } = useAppTheme();

  const factoryName = payment?.Factory?.FactoryName || 'Unnamed Factory';
  const customerName = payment?.Customer?.CustomerName || '';
  const orderCode = payment?.OrderCode || (payment?.OrderId ? `SO-${payment.OrderId}` : '');
  const projectName = payment?.Order?.ProjectName || '';

  const rawAmount = Number(payment?.Amount || 0);
  const currencyCode = payment?.Currency || 'CNY';
  const exchangeRate = parseFloat(payment?.ExchangeRate) || 1.0;

  const hasForex = currencyCode !== 'INR' && exchangeRate > 0 && exchangeRate !== 1.0;
  const inrDisbursed = rawAmount * exchangeRate;

  const mode = payment?.PaymentMode || 'Bank Remittance / TT';
  const status = payment?.PaymentStatus || 'Success';
  const statusType =
    status === 'Success' || status === 'Completed'
      ? 'success'
      : status === 'Failed'
      ? 'error'
      : 'warning';

  const createdBy = payment?.CreatedByName || payment?.CreatedBy || 'Admin';

  const formatDate = (dateStr) => {
    if (!dateStr) return '—';
    try {
      const d = new Date(dateStr);
      if (isNaN(d.getTime())) return String(dateStr);
      return d.toLocaleDateString('en-GB', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      });
    } catch {
      return String(dateStr);
    }
  };

  const paymentDate = formatDate(payment?.PaymentDate);

  return (
    <TouchableOpacity
      activeOpacity={0.88}
      onPress={() => onPress(payment)}
      style={styles.cardContainer}
    >
      <AppCard style={styles.card}>
        {/* Row 1: Factory Name + Status Badge */}
        <View style={styles.headerRow}>
          <View style={styles.headerLeft}>
            <View style={styles.factoryNameRow}>
              <MaterialCommunityIcons
                name="factory"
                size={16}
                color={colors.primary}
                style={{ marginRight: 6 }}
              />
              <Text style={[styles.factoryText, { color: colors.text }]} numberOfLines={1}>
                {factoryName}
              </Text>
            </View>

            {orderCode ? (
              <Text style={[styles.orderSubtitle, { color: colors.textSecondary }]} numberOfLines={1}>
                Order: <Text style={{ color: colors.primary, fontFamily: 'Inter-SemiBold' }}>{orderCode}</Text>
                {customerName ? ` | ${customerName}` : ''}
                {projectName ? ` (${projectName})` : ''}
              </Text>
            ) : null}
          </View>

          <View style={styles.headerRight}>
            <AppStatusBadge label={status} type={statusType} />
          </View>
        </View>

        {/* Row 2: Amount & Forex Bar */}
        <View
          style={[
            styles.amountBar,
            {
              backgroundColor: isDark ? 'rgba(255, 255, 255, 0.04)' : '#f8fafc',
              borderColor: colors.border,
            },
          ]}
        >
          <View style={styles.amountWrap}>
            <Text style={[styles.amountLabel, { color: colors.textTertiary }]}>REMITTED AMOUNT</Text>
            <View style={styles.amountRow}>
              <Text style={[styles.amountValue, { color: colors.text }]}>
                {formatAmountWithCurrency(rawAmount, currencyCode)}
              </Text>
              <Text style={[styles.currencyCode, { color: colors.textTertiary }]}>
                {currencyCode}
              </Text>
            </View>

            {hasForex && (
              <View style={styles.forexRow}>
                <Text style={[styles.forexVal, { color: colors.textSecondary }]}>
                  ≈ {formatAmountWithCurrency(inrDisbursed, 'INR')}
                </Text>
                <View
                  style={[
                    styles.ratePill,
                    {
                      backgroundColor: isDark ? 'rgba(99, 102, 241, 0.15)' : '#e0e7ff',
                    },
                  ]}
                >
                  <Text style={[styles.ratePillText, { color: colors.primary }]}>
                    @ {exchangeRate.toFixed(2)}
                  </Text>
                </View>
              </View>
            )}
          </View>

          <View
            style={[
              styles.modePill,
              {
                backgroundColor: isDark ? 'rgba(147, 51, 234, 0.15)' : '#faf5ff',
                borderColor: isDark ? 'rgba(147, 51, 234, 0.3)' : '#e9d5ff',
              },
            ]}
          >
            <MaterialCommunityIcons
              name="bank-transfer"
              size={13}
              color={isDark ? '#c084fc' : '#7e22ce'}
              style={{ marginRight: 4 }}
            />
            <Text
              style={[
                styles.modePillText,
                { color: isDark ? '#c084fc' : '#7e22ce' },
              ]}
              numberOfLines={1}
            >
              {mode}
            </Text>
          </View>
        </View>

        {/* Row 3: Card Footer with Reference and Payment Date */}
        <View style={[styles.footerRow, { borderTopColor: colors.border }]}>
          <View style={styles.footerCol}>
            <MaterialCommunityIcons
              name="tag-outline"
              size={12}
              color={colors.textTertiary}
              style={{ marginRight: 4 }}
            />
            <Text style={[styles.footerText, { color: colors.textSecondary }]} numberOfLines={1}>
              {payment?.PaymentReference ? `Ref: ${payment.PaymentReference}` : 'Ref: Direct'}
            </Text>
          </View>

          <View style={styles.footerCol}>
            <MaterialCommunityIcons
              name="calendar-clock-outline"
              size={12}
              color={colors.textTertiary}
              style={{ marginRight: 4 }}
            />
            <Text style={[styles.footerText, { color: colors.textTertiary }]}>
              {paymentDate}
            </Text>
          </View>
        </View>
      </AppCard>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  cardContainer: {
    marginBottom: 10,
  },
  card: {
    borderRadius: 12,
    padding: 13,
    gap: 10,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 8,
  },
  headerLeft: {
    flex: 1,
  },
  headerRight: {
    alignItems: 'flex-end',
  },
  factoryNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  factoryText: {
    fontSize: 14.5,
    fontFamily: 'Inter-Bold',
    flex: 1,
  },
  orderSubtitle: {
    fontSize: 11.5,
    fontFamily: 'Inter-Regular',
    marginTop: 2,
  },
  amountBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 9,
    paddingHorizontal: 12,
    borderRadius: 8,
    borderWidth: 1,
    gap: 8,
  },
  amountWrap: {
    flex: 1,
  },
  amountLabel: {
    fontSize: 9.5,
    fontFamily: 'Inter-Bold',
    letterSpacing: 0.4,
  },
  amountRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 5,
    marginTop: 1,
  },
  amountValue: {
    fontSize: 16.5,
    fontFamily: 'Inter-Bold',
  },
  currencyCode: {
    fontSize: 11,
    fontFamily: 'Inter-SemiBold',
  },
  forexRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 3,
  },
  forexVal: {
    fontSize: 11.5,
    fontFamily: 'Inter-Medium',
  },
  ratePill: {
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 5,
  },
  ratePillText: {
    fontSize: 10,
    fontFamily: 'Inter-Bold',
  },
  modePill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 4.5,
    borderRadius: 6,
    borderWidth: 1,
  },
  modePillText: {
    fontSize: 11,
    fontFamily: 'Inter-SemiBold',
    maxWidth: 130,
  },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: 8,
  },
  footerCol: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 1,
  },
  footerText: {
    fontSize: 11,
    fontFamily: 'Inter-Regular',
  },
});
