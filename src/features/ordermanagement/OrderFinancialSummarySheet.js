import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TouchableOpacity,
  ScrollView,
  Switch,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme } from '../../theme/ThemeContext';
import AppButton from '../../common/components/AppButton';

export default function OrderFinancialSummarySheet({
  visible,
  onClose,
  totals,
  isRoundOff = true,
  onToggleRoundOff = () => {},
  currencySymbol = '₹',
}) {
  const { colors, isDark } = useAppTheme();
  const insets = useSafeAreaInsets();

  if (!visible) return null;

  const exchangeRate = Number(totals?.exchangeRate || 0);

  const formatMoney = (val) => {
    const num = Number(val || 0);
    return `${currencySymbol} ${num.toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;
  };

  const renderDual = (val, isNegative = false, customColor = null, isBold = false) => {
    const num = Math.abs(Number(val || 0));
    const sign = isNegative ? '- ' : '';
    const baseFormatted = `${sign}${currencySymbol} ${num.toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;

    if (!exchangeRate || exchangeRate <= 0 || num === 0) {
      return (
        <Text
          style={[
            styles.rowValue,
            {
              color: customColor || colors.text,
              fontWeight: isBold ? '700' : '600',
            },
          ]}
        >
          {baseFormatted}
        </Text>
      );
    }

    const inrVal = num * exchangeRate;
    return (
      <View style={{ alignItems: 'flex-end' }}>
        <Text
          style={[
            styles.rowValue,
            {
              color: customColor || colors.text,
              fontWeight: isBold ? '700' : '600',
            },
          ]}
        >
          {baseFormatted}
        </Text>
        <Text style={{ fontSize: 11, color: colors.textSecondary, marginTop: 1, fontWeight: '500' }}>
          ({sign}₹ {inrVal.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })})
        </Text>
      </View>
    );
  };

  const customerPayableFinal = isRoundOff
    ? totals?.grandTotalCustomer ?? Math.round((totals?.totalCustomerPrice || 0) + (totals?.totalServiceCharge || 0) + (totals?.totalLogisticCharge || 0))
    : (totals?.totalCustomerPrice || 0) + (totals?.totalServiceCharge || 0) + (totals?.totalLogisticCharge || 0);

  const factoryPayableFinal = isRoundOff
    ? totals?.grandTotalFactory ?? Math.round(totals?.totalFactoryPrice || 0)
    : (totals?.totalFactoryPrice || 0);

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      statusBarTranslucent={true}
      onRequestClose={onClose}
    >
      <View style={styles.overlay}>
        <TouchableOpacity
          style={StyleSheet.absoluteFillObject}
          activeOpacity={1}
          onPress={onClose}
        />

        <View
          style={[
            styles.sheetContainer,
            {
              backgroundColor: isDark ? colors.surface : '#ffffff',
              borderTopColor: colors.border,
              paddingBottom: Math.max(insets.bottom, 24),
            },
          ]}
        >
          {/* Drag Handle Indicator */}
          <View style={styles.handleContainer}>
            <View style={[styles.handleBar, { backgroundColor: colors.border }]} />
          </View>

          {/* Header */}
          <View style={[styles.headerRow, { borderBottomColor: colors.border }]}>
            <View style={styles.headerTitleRow}>
              <MaterialCommunityIcons
                name="calculator-variant-outline"
                size={22}
                color={colors.primary}
              />
              <Text style={[styles.headerTitle, { color: colors.text }]}>
                Order Commercial Summary
              </Text>
            </View>
            <TouchableOpacity onPress={onClose} style={styles.closeButton}>
              <MaterialCommunityIcons name="close" size={20} color={colors.textSecondary} />
            </TouchableOpacity>
          </View>

          <ScrollView
            contentContainerStyle={styles.scrollContent}
            showsVerticalScrollIndicator={false}
          >
            {/* Commercial Breakdown Items */}
            <View style={[styles.tableCard, { borderColor: colors.border, backgroundColor: isDark ? 'rgba(255, 255, 255, 0.02)' : '#f8fafc' }]}>
              {/* 1. Subtotal (MRP) */}
              <View style={styles.breakdownRow}>
                <Text style={[styles.rowLabel, { color: colors.textSecondary }]}>
                  Subtotal (MRP)
                </Text>
                {renderDual(totals?.subtotalBase)}
              </View>

              {/* 2. Customer Discount */}
              {Number(totals?.totalCustomerDiscount || 0) > 0 && (
                <View style={styles.breakdownRow}>
                  <Text style={[styles.rowLabel, { color: colors.textSecondary }]}>
                    Customer Discount
                  </Text>
                  {renderDual(totals?.totalCustomerDiscount, true, isDark ? '#34d399' : '#059669')}
                </View>
              )}

              {/* 2b. Customer Margin (Net Price Policy Parity) */}
              {Number(totals?.totalCustomerMargin || 0) > 0 && (
                <View style={styles.breakdownRow}>
                  <Text style={[styles.rowLabel, { color: colors.textSecondary }]}>
                    Customer Margin
                  </Text>
                  {renderDual(totals?.totalCustomerMargin, false, isDark ? '#34d399' : '#059669')}
                </View>
              )}

              {/* 3. Customer Price */}
              <View style={styles.breakdownRow}>
                <Text style={[styles.rowLabel, { color: colors.text, fontWeight: '600' }]}>
                  Customer Price
                </Text>
                {renderDual(totals?.totalCustomerPrice, false, null, true)}
              </View>

              {/* 4. Service Charge */}
              <View style={styles.breakdownRow}>
                <Text style={[styles.rowLabel, { color: colors.textSecondary }]}>
                  Service Charge ({totals?.serviceChargePercent ?? 5}%)
                </Text>
                {renderDual(totals?.totalServiceCharge)}
              </View>

              {/* 5. Factory Discount */}
              {Number(totals?.totalFactoryDiscount || 0) > 0 && (
                <View style={styles.breakdownRow}>
                  <Text style={[styles.rowLabel, { color: colors.textSecondary }]}>
                    Factory Discount
                  </Text>
                  {renderDual(totals?.totalFactoryDiscount, true, isDark ? '#818cf8' : '#4f46e5')}
                </View>
              )}
            </View>

            {/* Logistics & Variance Section */}
            <View
              style={[
                styles.logisticsBox,
                {
                  borderColor: colors.border,
                  backgroundColor: isDark ? 'rgba(255, 255, 255, 0.02)' : '#f8fafc',
                },
              ]}
            >
              <View style={[styles.logisticsHeaderRow, { borderBottomColor: colors.border }]}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <MaterialCommunityIcons name="truck-delivery-outline" size={18} color="#6366f1" />
                  <Text style={[styles.logisticsHeaderTitle, { color: colors.text }]}>Logistics</Text>
                </View>
                <View style={[styles.cbmBadge, { backgroundColor: isDark ? colors.surface : '#ffffff', borderColor: colors.border }]}>
                  <Text style={[styles.cbmBadgeText, { color: colors.text }]}>
                    {Number(totals?.totalCBM || 0).toFixed(3)} m³
                  </Text>
                </View>
              </View>

              {/* Customer Logistic Charge */}
              <View style={styles.breakdownRow}>
                <Text style={[styles.rowLabel, { color: colors.textSecondary }]}>
                  Customer ({totals?.logisticChargePercent ?? 25}%)
                </Text>
                {renderDual(totals?.totalLogisticCharge)}
              </View>

              {/* Factory / Carrier Cost */}
              <View style={[styles.breakdownRow, { borderTopWidth: 1, borderTopColor: isDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.04)', paddingTop: 8 }]}>
                <Text style={[styles.rowLabel, { color: colors.textSecondary }]}>
                  Factory {totals?.perCbmLogisticRate > 0 ? `(${currencySymbol}${totals.perCbmLogisticRate}/m³)` : '(Cost)'}
                </Text>
                {totals?.perCbmLogisticRate > 0 ? (
                  renderDual(totals?.totalFactoryLogisticCost)
                ) : (
                  <Text style={{ fontSize: 12, color: colors.textTertiary, fontStyle: 'italic' }}>Rate not set</Text>
                )}
              </View>

              {/* Logistic Variance Card (Profit or Deficit) */}
              {totals?.perCbmLogisticRate > 0 && (
                <View
                  style={[
                    styles.varianceCard,
                    {
                      backgroundColor: totals.logisticVariance >= 0
                        ? (isDark ? 'rgba(5, 150, 105, 0.15)' : '#ecfdf5')
                        : (isDark ? 'rgba(225, 29, 72, 0.15)' : '#fff1f2'),
                      borderColor: totals.logisticVariance >= 0
                        ? (isDark ? 'rgba(5, 150, 105, 0.35)' : '#a7f3d0')
                        : (isDark ? 'rgba(225, 29, 72, 0.35)' : '#fecdd3'),
                    },
                  ]}
                >
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <MaterialCommunityIcons
                      name={totals.logisticVariance >= 0 ? 'trending-up' : 'trending-down'}
                      size={18}
                      color={totals.logisticVariance >= 0 ? (isDark ? '#34d399' : '#059669') : (isDark ? '#fb7185' : '#e11d48')}
                    />
                    <Text
                      style={[
                        styles.varianceLabel,
                        { color: totals.logisticVariance >= 0 ? (isDark ? '#34d399' : '#065f46') : (isDark ? '#fb7185' : '#9f1239') },
                      ]}
                    >
                      {totals.logisticVariance >= 0 ? 'Variance (Profit)' : 'Variance (Deficit)'}
                    </Text>
                  </View>

                  <View style={{ alignItems: 'flex-end' }}>
                    <Text
                      style={[
                        styles.varianceAmount,
                        { color: totals.logisticVariance >= 0 ? (isDark ? '#34d399' : '#059669') : (isDark ? '#fb7185' : '#e11d48') },
                      ]}
                    >
                      {totals.logisticVariance >= 0 ? '+' : ''}{currencySymbol} {totals.logisticVariance.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </Text>
                    {exchangeRate > 0 && (
                      <Text style={{ fontSize: 10, color: colors.textSecondary, marginTop: 1, fontWeight: '600' }}>
                        ({totals.logisticVariance >= 0 ? '+' : ''}₹ {(totals.logisticVariance * exchangeRate).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })})
                      </Text>
                    )}
                  </View>
                </View>
              )}
            </View>

            {/* Round off Toggle */}
            <View style={[styles.roundOffCard, { borderColor: colors.border, backgroundColor: isDark ? 'rgba(255, 255, 255, 0.02)' : '#f8fafc' }]}>
              <View style={styles.roundOffLeft}>
                <Switch
                  value={isRoundOff}
                  onValueChange={onToggleRoundOff}
                  trackColor={{ false: '#cbd5e1', true: colors.primary }}
                  thumbColor="#ffffff"
                />
                <Text style={[styles.roundOffLabel, { color: colors.text }]}>
                  Round off
                </Text>
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <Text style={[styles.roundOffValue, { color: colors.textSecondary }]}>
                  {isRoundOff ? `${totals?.roundOffDiff >= 0 ? '+' : ''}${formatMoney(totals?.roundOffDiff)}` : `${currencySymbol} 0.00`}
                </Text>
                {isRoundOff && exchangeRate > 0 && (
                  <Text style={{ fontSize: 10, color: colors.textTertiary, marginTop: 1 }}>
                    ({totals?.roundOffDiff >= 0 ? '+' : ''}₹ {Math.round((totals?.roundOffDiff || 0) * exchangeRate).toLocaleString('en-IN')})
                  </Text>
                )}
              </View>
            </View>

            {/* Customer Payable Card (Big Highlight) */}
            <View
              style={[
                styles.highlightCard,
                {
                  backgroundColor: isDark ? 'rgba(5, 150, 105, 0.15)' : '#ecfdf5',
                  borderColor: isDark ? 'rgba(5, 150, 105, 0.35)' : '#a7f3d0',
                },
              ]}
            >
              <View style={{ flex: 1, paddingRight: 8 }}>
                <Text style={[styles.highlightTitle, { color: isDark ? '#34d399' : '#059669' }]}>
                  Customer Payable
                </Text>
                <Text style={[styles.highlightSub, { color: isDark ? '#a7f3d0' : '#065f46' }]}>
                  Price + {totals?.serviceChargePercent ?? 5}% service + {totals?.logisticChargePercent ?? 25}% logistic
                </Text>
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <Text style={[styles.highlightAmount, { color: isDark ? '#34d399' : '#059669' }]}>
                  {formatMoney(customerPayableFinal)}
                </Text>
                {exchangeRate > 0 && (
                  <Text style={{ fontSize: 12, color: isDark ? '#a7f3d0' : '#065f46', fontWeight: '600', marginTop: 2 }}>
                    (₹ {Math.round(customerPayableFinal * exchangeRate).toLocaleString('en-IN')})
                  </Text>
                )}
              </View>
            </View>

            {/* Factory Payable Card */}
            <View
              style={[
                styles.highlightCard,
                {
                  backgroundColor: isDark ? 'rgba(99, 102, 241, 0.15)' : '#eef2ff',
                  borderColor: isDark ? 'rgba(99, 102, 241, 0.35)' : '#c7d2fe',
                },
              ]}
            >
              <View style={{ flex: 1, paddingRight: 8 }}>
                <Text style={[styles.highlightTitle, { color: isDark ? '#818cf8' : '#4f46e5' }]}>
                  Factory Payable
                </Text>
                <Text style={[styles.highlightSub, { color: isDark ? '#c7d2fe' : '#3730a3' }]}>
                  Total factory procurement cost
                </Text>
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <Text style={[styles.highlightAmount, { color: isDark ? '#818cf8' : '#4f46e5' }]}>
                  {formatMoney(factoryPayableFinal)}
                </Text>
                {exchangeRate > 0 && (
                  <Text style={{ fontSize: 12, color: isDark ? '#c7d2fe' : '#3730a3', fontWeight: '600', marginTop: 2 }}>
                    (₹ {Math.round(factoryPayableFinal * exchangeRate).toLocaleString('en-IN')})
                  </Text>
                )}
              </View>
            </View>

            {/* Close Button */}
            <AppButton
              title="Done"
              onPress={onClose}
              size="medium"
              style={{ marginTop: 8 }}
            />
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
  },
  backdrop: {
    flex: 1,
  },
  sheetContainer: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: 1,
    maxHeight: '82%',
    paddingBottom: 24,
  },
  handleContainer: {
    alignItems: 'center',
    paddingVertical: 10,
  },
  handleBar: {
    width: 44,
    height: 5,
    borderRadius: 3,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingBottom: 14,
    borderBottomWidth: 1,
  },
  headerTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  headerTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  closeButton: {
    padding: 4,
  },
  scrollContent: {
    padding: 20,
    gap: 12,
  },
  tableCard: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 14,
    gap: 10,
  },
  breakdownRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  rowLabel: {
    fontSize: 13,
  },
  rowValue: {
    fontSize: 13,
    fontWeight: '600',
  },
  roundOffRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: 10,
    marginTop: 4,
    borderTopWidth: 1,
  },
  roundOffLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  roundOffLabel: {
    fontSize: 13,
    fontWeight: '600',
  },
  roundOffValue: {
    fontSize: 13,
    fontWeight: '600',
  },
  highlightCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
  },
  highlightTitle: {
    fontSize: 14,
    fontWeight: '700',
  },
  highlightSub: {
    fontSize: 11,
    marginTop: 2,
  },
  highlightAmount: {
    fontSize: 18,
    fontWeight: '800',
  },
  logisticsBox: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 14,
    gap: 10,
  },
  logisticsHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 8,
    borderBottomWidth: 1,
  },
  logisticsHeaderTitle: {
    fontSize: 13,
    fontWeight: '700',
  },
  cbmBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
    borderWidth: 1,
  },
  cbmBadgeText: {
    fontSize: 11,
    fontWeight: '700',
  },
  varianceCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1,
    marginTop: 4,
  },
  varianceLabel: {
    fontSize: 12,
    fontWeight: '700',
  },
  varianceAmount: {
    fontSize: 13,
    fontWeight: '800',
  },
  roundOffCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
});
