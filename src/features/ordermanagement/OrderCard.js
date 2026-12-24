import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAppTheme } from '../../theme/ThemeContext';
import AppCard from '../../common/components/AppCard';
import AppStatusBadge from '../../common/components/AppStatusBadge';
import { getCurrencySymbol, getCurrencyIcon } from '../../utils/currencyHelper';

export default function OrderCard({
  order,
  onPress = () => { },
  onEdit = () => { },
  onDelete = () => { },
}) {
  const { colors, isDark } = useAppTheme();

  const orderCode = order?.OrderCode || `SO-${String(order?.OrderId || '000').padStart(3, '0')}`;
  const rawProject = String(order?.ProjectName || '').trim();
  const projectName = rawProject && rawProject.toLowerCase() !== 'untitled project' ? rawProject : '';
  const customerName = order?.Customer?.CustomerName || '—';
  const architectName = String(order?.Architect?.Name || order?.Architect?.FirmName || '').trim();
  const status = order?.OrderStatus || 'Draft';
  const createdBy = order?.CreatedBy || 'Admin';

  // 1. Resolve Currency & Exchange Rate
  const orderCurrency =
    order?.Currency ||
    order?.OrderItems?.[0]?.Factory?.Currency ||
    order?.OrderItems?.[0]?.Item?.Factory?.Currency ||
    order?.Payments?.[0]?.Currency ||
    'CNY';

  const curSym = getCurrencySymbol(orderCurrency);
  const curIcon = getCurrencyIcon(orderCurrency);
  const exchangeRate = Number(order?.ExchangeRate || 0);

  // 2. Resolve Service Charge & Logistic Charge percentages
  const serviceChargePercent = Number(order?.ServiceChargePercent ?? 5);
  const logisticChargePercent = Number(order?.LogisticChargePercent ?? 25);

  // 3. Compute Owner Total & Complete Customer Total (with Charges)
  const items = Array.isArray(order?.OrderItems) ? order.OrderItems : [];

  let ownerTotal = 0;
  let customerTotal = 0;

  if (items.length > 0) {
    let ownerSum = 0;
    let custBaseSum = 0;
    for (const item of items) {
      if (item.IsDeleted) continue;
      const qty = Number(item.Quantity || 1);
      const rate = Number(item.Rate || 0);
      const factoryDisc = Number(item.FactoryDiscountPercent || 0);
      const ownerPrice = rate * (1 - factoryDisc / 100);
      const itemOwnerTotal = Number(
        item.TotalPrice !== undefined ? item.TotalPrice : ownerPrice * qty
      );
      const custPrice = Number(
        item.CustomerPrice !== undefined
          ? item.CustomerPrice
          : rate * (1 - Number(item.CustomerDiscountPercent || 0) / 100)
      );
      ownerSum += itemOwnerTotal;
      custBaseSum += custPrice * qty;
    }
    const serviceCharge = custBaseSum * (serviceChargePercent / 100);
    const logisticCharge = custBaseSum * (logisticChargePercent / 100);

    ownerTotal = ownerSum;
    customerTotal = custBaseSum + serviceCharge + logisticCharge;
  } else {
    ownerTotal = Number(order?.TotalOwnerAmount || 0);
    if (order?.TotalCustomerBaseAmount !== undefined && order?.TotalCustomerBaseAmount !== null) {
      const base = Number(order.TotalCustomerBaseAmount);
      const serviceCharge = base * (serviceChargePercent / 100);
      const logisticCharge = base * (logisticChargePercent / 100);
      customerTotal = base + serviceCharge + logisticCharge;
    } else {
      customerTotal = Number(order?.TotalCustomerAmount || 0);
    }
  }

  ownerTotal = Math.round(ownerTotal * 100) / 100;
  customerTotal = Math.round(customerTotal * 100) / 100;

  // 4. Secondary INR Conversions (when exchangeRate > 0 and currency != INR)
  const ownerTotalInr = exchangeRate > 0 ? ownerTotal * exchangeRate : 0;
  const customerTotalInr = exchangeRate > 0 ? customerTotal * exchangeRate : 0;

  const formattedOwner = `${curSym} ${ownerTotal.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
  const formattedCustomer = `${curSym} ${customerTotal.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

  const formattedOwnerInr = `₹ ${ownerTotalInr.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
  const formattedCustomerInr = `₹ ${customerTotalInr.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

  const formattedDate = order?.CreatedDate
    ? new Date(order.CreatedDate).toLocaleDateString('en-GB', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    })
    : null;

  // Status mapping for badge
  const getStatusBadgeConfig = (st) => {
    switch (st) {
      case 'In Progress':
        return { label: 'Extracting PI', type: 'info' };
      case 'Finalized':
        return { label: 'In Production', type: 'info' };
      case 'QCApproved':
        return { label: 'QC Approved', type: 'success' };
      case 'Packed':
        return { label: 'Packed', type: 'info' };
      case 'Containerized':
        return { label: 'Containerized', type: 'teal' };
      case 'Shipped':
        return { label: 'Shipped', type: 'primary' };
      case 'Closed':
        return { label: 'Closed', type: 'default' };
      case 'Draft':
      default:
        return { label: 'Draft', type: 'warning' };
    }
  };

  const statusConfig = getStatusBadgeConfig(status);

  return (
    <TouchableOpacity
      activeOpacity={0.92}
      onPress={() => onPress(order)}
      style={{ marginBottom: 10 }}
    >
      <AppCard style={styles.card}>
        {/* 1. Header Row: Order Code (+ Project Name if present) on Left, Status Badge on Right */}
        <View style={styles.headerTopRow}>
          <View style={styles.titleCluster}>
            <Text style={[styles.codeText, { color: colors.text }]} numberOfLines={1}>
              {orderCode}
            </Text>
            {projectName ? (
              <>
                <Text style={[styles.titleDot, { color: colors.textTertiary }]}>·</Text>
                <Text style={[styles.projectNameText, { color: colors.textSecondary }]} numberOfLines={1}>
                  {projectName}
                </Text>
              </>
            ) : null}
          </View>
          <AppStatusBadge label={statusConfig.label} type={statusConfig.type} />
        </View>

        {/* 2. Compact Metadata Row: Customer (& Architect when present) */}
        <View style={styles.metaRow}>
          <View style={styles.metaCol}>
            <Text style={[styles.metaLabel, { color: colors.textTertiary }]}>CUSTOMER</Text>
            <Text style={[styles.metaValue, { color: colors.text }]} numberOfLines={1}>
              {customerName}
            </Text>
          </View>
          {architectName ? (
            <View style={[styles.metaCol, { alignItems: 'flex-end' }]}>
              <Text style={[styles.metaLabel, { color: colors.textTertiary }]}>ARCHITECT</Text>
              <Text style={[styles.metaValue, { color: colors.text }]} numberOfLines={1}>
                {architectName}
              </Text>
            </View>
          ) : null}
        </View>

        {/* 3. Compact Commercial Totals Strip */}
        <View
          style={[
            styles.totalsBar,
            {
              backgroundColor: colors.surfaceSecondary,
              borderColor: colors.border,
            },
          ]}
        >
          <View style={styles.totalCol}>
            <Text style={[styles.totalLabel, { color: colors.textTertiary }]}>FACTORY PAYABLE</Text>
            <Text
              style={[styles.ownerAmountText, { color: colors.primary }]}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.8}
            >
              {formattedOwner}
            </Text>
            {exchangeRate > 0 && orderCurrency !== 'INR' ? (
              <Text style={[styles.subInrText, { color: colors.textTertiary }]} numberOfLines={1}>
                {formattedOwnerInr}
              </Text>
            ) : null}
          </View>

          <View style={[styles.totalDivider, { backgroundColor: colors.border }]} />

          <View style={styles.totalColRight}>
            <Text style={[styles.totalLabel, { color: colors.textTertiary }]}>ORDER TOTAL</Text>
            <Text
              style={[styles.customerAmountText, { color: colors.success }]}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.8}
            >
              {formattedCustomer}
            </Text>
            {exchangeRate > 0 && orderCurrency !== 'INR' ? (
              <Text style={[styles.subInrText, { color: colors.textTertiary }]} numberOfLines={1}>
                {formattedCustomerInr}
              </Text>
            ) : null}
          </View>
        </View>

        {/* 4. Compact Footer Row */}
        <View style={[styles.footerRow, { borderTopColor: colors.border }]}>
          <Text style={[styles.footerText, { color: colors.textTertiary }]} numberOfLines={1}>
            Created By <Text style={{ color: colors.textSecondary, fontFamily: 'Inter-SemiBold' }}>{createdBy}</Text>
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
    paddingBottom: 8,
  },
  headerTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  titleCluster: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minWidth: 0,
  },
  codeText: {
    fontSize: 13.5,
    fontFamily: 'Inter-Bold',
    letterSpacing: -0.2,
    flexShrink: 0,
  },
  titleDot: {
    fontSize: 13,
    fontFamily: 'Inter-Bold',
  },
  projectNameText: {
    flex: 1,
    fontSize: 12.5,
    fontFamily: 'Inter-Medium',
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 12,
    marginTop: 8,
  },
  metaCol: {
    flex: 1,
    minWidth: 0,
  },
  metaLabel: {
    fontSize: 9.5,
    fontFamily: 'Inter-SemiBold',
    letterSpacing: 0.5,
    textTransform: 'uppercase',
  },
  metaValue: {
    fontSize: 12.5,
    fontFamily: 'Inter-SemiBold',
    marginTop: 1,
  },
  totalsBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    paddingVertical: 7,
    paddingHorizontal: 10,
    marginTop: 8,
  },
  totalCol: {
    flex: 1,
    minWidth: 0,
  },
  totalColRight: {
    flex: 1,
    alignItems: 'flex-end',
    minWidth: 0,
  },
  totalDivider: {
    width: StyleSheet.hairlineWidth,
    height: 28,
    marginHorizontal: 10,
  },
  totalLabel: {
    fontSize: 9.5,
    fontFamily: 'Inter-SemiBold',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  ownerAmountText: {
    fontSize: 13,
    fontFamily: 'Inter-Bold',
    marginTop: 2,
  },
  customerAmountText: {
    fontSize: 13,
    fontFamily: 'Inter-Bold',
    marginTop: 2,
  },
  subInrText: {
    fontSize: 10,
    fontFamily: 'Inter-Medium',
    marginTop: 1,
  },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderTopWidth: StyleSheet.hairlineWidth,
    marginTop: 8,
    paddingTop: 6,
    gap: 8,
  },
  footerText: {
    fontSize: 10.5,
    fontFamily: 'Inter-Regular',
  },
});

