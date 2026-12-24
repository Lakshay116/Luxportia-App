import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAppTheme } from '../../theme/ThemeContext';
import AppCard from '../../common/components/AppCard';
import AppStatusBadge from '../../common/components/AppStatusBadge';

/**
 * Mobile Customer Payment Card
 * Compact, modern card matching Web ERP Customer Payments ledger 1:1.
 */
export default function CustomerPaymentCard({
  payment,
  onPress = () => {},
}) {
  const { colors, isDark } = useAppTheme();

  const customerName = payment?.Customer?.CustomerName || 'Unnamed Customer';
  const orderCode = payment?.OrderCode || (payment?.OrderId ? `SO-${payment.OrderId}` : '');
  const projectName = payment?.Order?.ProjectName || '';

  const rawAmount = Number(payment?.Amount || 0);
  const currencyCode = payment?.Currency || 'CNY';
  const currencySymbol =
    payment?.CurrencyMaster?.CurrencySymbol ||
    (currencyCode === 'CNY' ? '¥' : currencyCode === 'USD' ? '$' : '₹');

  const formattedAmount = `${currencySymbol} ${rawAmount.toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

  const mode = payment?.PaymentMode || 'Bank Transfer';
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
  const createdDate = formatDate(payment?.CreatedDate);

  return (
    <TouchableOpacity
      activeOpacity={0.88}
      onPress={() => onPress(payment)}
      style={styles.cardContainer}
    >
      <AppCard style={styles.card}>
        {/* Row 1: Customer Name + Order Subtitle & Status Badge */}
        <View style={styles.headerRow}>
          <View style={styles.headerLeft}>
            <Text style={[styles.customerText, { color: colors.text }]} numberOfLines={1}>
              {customerName}
            </Text>

            {orderCode ? (
              <Text style={[styles.orderSubtitle, { color: colors.textSecondary }]} numberOfLines={1}>
                Order: <Text style={{ color: colors.primary, fontFamily: 'Inter-SemiBold' }}>{orderCode}</Text>
                {projectName ? ` (${projectName})` : ''}
              </Text>
            ) : null}
          </View>

          <View style={styles.headerRight}>
            <AppStatusBadge label={status} type={statusType} />
          </View>
        </View>

        {/* Row 2: Amount & Mode Bar */}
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
            <Text style={[styles.amountLabel, { color: colors.textTertiary }]}>AMOUNT</Text>
            <View style={styles.amountRow}>
              <Text style={[styles.amountValue, { color: colors.text }]}>
                {formattedAmount}
              </Text>
              <Text style={[styles.currencyCode, { color: colors.textTertiary }]}>
                {currencyCode}
              </Text>
            </View>
          </View>

          <View
            style={[
              styles.modePill,
              {
                backgroundColor: isDark ? 'rgba(59, 130, 246, 0.15)' : '#eff6ff',
                borderColor: isDark ? 'rgba(59, 130, 246, 0.3)' : '#bfdbfe',
              },
            ]}
          >
            <MaterialCommunityIcons
              name="bank-outline"
              size={12}
              color={isDark ? '#60a5fa' : '#2563eb'}
              style={{ marginRight: 4 }}
            />
            <Text style={[styles.modeText, { color: isDark ? '#93c5fd' : '#1d4ed8' }]}>
              {mode}
            </Text>
          </View>
        </View>

        {/* Row 3: Detail Info (Payment Date, Created By) */}
        <View style={[styles.footerRow, { borderTopColor: colors.border }]}>
          <View style={styles.footerCol}>
            <View style={styles.metaRow}>
              <MaterialCommunityIcons name="calendar-blank-outline" size={13} color={colors.textTertiary} />
              <Text style={[styles.metaLabel, { color: colors.textTertiary }]}> Paid: </Text>
              <Text style={[styles.metaVal, { color: colors.textSecondary }]}>{paymentDate}</Text>
            </View>
          </View>

          <View style={styles.footerColRight}>
            <View style={styles.metaRow}>
              <Text style={[styles.metaLabel, { color: colors.textTertiary }]}>By: </Text>
              <Text style={[styles.metaVal, { color: colors.textSecondary }]} numberOfLines={1}>
                {createdBy}
              </Text>
            </View>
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
    gap: 9,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
  },
  headerLeft: {
    flex: 1,
  },
  customerRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  customerText: {
    fontSize: 14.5,
    fontFamily: 'Inter-Bold',
    flexShrink: 1,
  },
  orderSubtitle: {
    fontSize: 12,
    fontFamily: 'Inter-Regular',
    marginTop: 2,
  },
  headerRight: {
    alignItems: 'flex-end',
  },
  amountBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 9,
    paddingHorizontal: 12,
    borderRadius: 8,
    borderWidth: 1,
  },
  amountWrap: {
    gap: 1,
  },
  amountLabel: {
    fontSize: 9.5,
    fontFamily: 'Inter-Bold',
    letterSpacing: 0.5,
  },
  amountRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 4,
  },
  amountValue: {
    fontSize: 16,
    fontFamily: 'Inter-Bold',
    letterSpacing: -0.3,
  },
  currencyCode: {
    fontSize: 11,
    fontFamily: 'Inter-SemiBold',
  },
  modePill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    borderWidth: 1,
  },
  modeText: {
    fontSize: 11,
    fontFamily: 'Inter-SemiBold',
  },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  footerCol: {
    flex: 1,
  },
  footerColRight: {
    flex: 1,
    alignItems: 'flex-end',
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  metaLabel: {
    fontSize: 11,
    fontFamily: 'Inter-Regular',
  },
  metaVal: {
    fontSize: 11.5,
    fontFamily: 'Inter-Medium',
  },
});

