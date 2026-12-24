import React, { useState, useMemo, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  LayoutAnimation,
  Platform,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAppTheme } from '../../theme/ThemeContext';
import AppCard from '../../common/components/AppCard';
import AppStatusBadge from '../../common/components/AppStatusBadge';
import AppButton from '../../common/components/AppButton';
import ImagePreviewModal from '../../common/components/ImagePreviewModal';
import OrderPaymentModal from './OrderPaymentModal';
import OrderLogisticsPaymentModal from './OrderLogisticsPaymentModal';
import OrderPaymentMilestonesTab from './OrderPaymentMilestonesTab';
import paymentService from '../../api/paymentService';
import { getCurrencySymbol } from '../../utils/currencyHelper';


/**
 * Mobile Order Payments Workspace
 * 1:1 Parity with Web ERP (OrderCustomerPayment, OrderFactoryPayment & Breakdown)
 */
export default function OrderPaymentsWorkspace({
  order = null,
  factories = [],
  onRefresh = () => { },
}) {
  const { colors, isDark } = useAppTheme();

  // Sub-tabs: 'customer' | 'factory' | 'logistics' | 'breakdown' | 'milestones'
  const [subTab, setSubTab] = useState('customer');
  const [customerMilestones, setCustomerMilestones] = useState([]);

  useEffect(() => {
    const oId = order?.OrderId;
    if (!oId) {
      setCustomerMilestones([]);
      return;
    }
    let mounted = true;
    paymentService
      .getMilestones({ OrderId: oId, PaymentType: 'CUSTOMER' })
      .then((list) => {
        if (mounted && Array.isArray(list)) {
          setCustomerMilestones(list);
        }
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, [order?.OrderId]);

  // Accordion state for breakdown
  const [expandedFactoryIds, setExpandedFactoryIds] = useState(new Set());

  // Payment Modal State
  const [paymentModalState, setPaymentModalState] = useState({
    visible: false,
    paymentType: 'CUSTOMER',
    defaultFactoryId: null,
  });

  // Receipt Preview Modal
  const [previewReceiptUrl, setPreviewReceiptUrl] = useState(null);

  // Logistics Payment Modal State (New / View)
  const [logisticsModalVisible, setLogisticsModalVisible] = useState(false);
  const [selectedViewLogisticsPayment, setSelectedViewLogisticsPayment] = useState(null);

  // View-Only Saved Payment Detail Bottom Sheet
  const [selectedViewPayment, setSelectedViewPayment] = useState(null);

  // Active items in order
  const orderItems = useMemo(() => {
    return Array.isArray(order?.OrderItems)
      ? order.OrderItems.filter((oi) => !oi.IsDeleted && oi.ContainerStatus !== 'Deleted' && oi.Status !== 'Deleted')
      : [];
  }, [order?.OrderItems]);

  // Active payments in order
  const payments = useMemo(() => {
    return Array.isArray(order?.Payments)
      ? order.Payments.filter((p) => !p.IsDeleted)
      : [];
  }, [order?.Payments]);

  const customerPayments = useMemo(() => {
    return payments.filter((p) => String(p.PaymentType || '').toUpperCase() === 'CUSTOMER');
  }, [payments]);

  const factoryPayments = useMemo(() => {
    return payments.filter((p) => String(p.PaymentType || '').toUpperCase() === 'FACTORY');
  }, [payments]);

  const logisticsPayments = useMemo(() => {
    return payments.filter((p) => String(p.PaymentType || '').toUpperCase() === 'LOGISTICS');
  }, [payments]);

  const logisticsTotals = useMemo(() => {
    let totalRmb = 0;
    let totalInr = 0;
    for (const p of logisticsPayments) {
      const amt = Number(p.Amount || 0);
      const ex = Number(p.ExchangeRate || 0);
      totalRmb += amt;
      totalInr += ex > 0 ? amt * ex : 0;
    }
    return {
      totalRmb: Math.round(totalRmb * 100) / 100,
      totalInr: Math.round(totalInr * 100) / 100,
      count: logisticsPayments.length,
    };
  }, [logisticsPayments]);

  // Order Currency
  const orderCurrency = useMemo(() => {
    for (const oi of orderItems) {
      if (oi.Factory?.Currency) return oi.Factory.Currency;
      if (oi.FactoryId && Array.isArray(factories)) {
        const f = factories.find((fac) => String(fac.FactoryId) === String(oi.FactoryId));
        if (f?.Currency) return f.Currency;
      }
    }
    if (order?.Currency && order?.Currency !== 'INR') return order.Currency;
    return 'RMB';
  }, [orderItems, factories, order]);

  const currencySymbol = useMemo(() => getCurrencySymbol(orderCurrency), [orderCurrency]);

  const getFactoryName = (fid) => {
    if (!fid) return '—';
    const cleanId = String(fid);
    const masterFac = Array.isArray(factories) ? factories.find((f) => String(f.FactoryId) === cleanId) : null;
    if (masterFac?.FactoryName) return masterFac.FactoryName;
    const itemFac = Array.isArray(orderItems) ? orderItems.find((oi) => String(oi.FactoryId || oi.Item?.FactoryId) === cleanId) : null;
    if (itemFac?.Factory?.FactoryName) return itemFac.Factory.FactoryName;
    if (itemFac?.Item?.Factory?.FactoryName) return itemFac.Item.Factory.FactoryName;
    return `Factory #${cleanId}`;
  };

  // -------------------------------------------------------------
  // 1. Authoritative Customer Calculations (Matches Web 1:1)
  // -------------------------------------------------------------
  const customerFinancials = useMemo(() => {
    let piValue = 0;
    for (const oi of orderItems) {
      const qty = Number(oi.Quantity || 1);
      const mrp = oi.MRP !== undefined && oi.MRP !== null ? Number(oi.MRP) : Number(oi.Rate || 0);
      const custDisc = Number(oi.CustomerDiscountPercent || 0);
      const custPrice = Number(
        oi.CustomerPrice !== undefined && oi.CustomerPrice !== null
          ? oi.CustomerPrice
          : mrp * (1 - custDisc / 100)
      );
      piValue += custPrice * qty;
    }
    piValue = Math.round(piValue * 100) / 100;

    const sPercent = Number(order?.ServiceChargePercent ?? 5);
    const lPercent = Number(order?.LogisticChargePercent ?? 25);
    const serviceCharge = Math.round(piValue * (sPercent / 100) * 100) / 100;
    const logisticCharge = Math.round(piValue * (lPercent / 100) * 100) / 100;
    const totalCustomerPayable = Math.round((piValue + serviceCharge + logisticCharge) * 100) / 100;

    const advance50Target = Math.round(piValue * 0.5 * 100) / 100;
    const totalPaid = customerPayments.reduce((acc, p) => acc + Number(p.Amount || 0), 0);
    const roundedPaid = Math.round(totalPaid * 100) / 100;
    const balancePending = Math.max(0, Math.round((totalCustomerPayable - roundedPaid) * 100) / 100);

    const percentPaid = totalCustomerPayable > 0 ? Math.min(100, Math.round((roundedPaid / totalCustomerPayable) * 100)) : 0;

    return {
      piValue,
      serviceCharge,
      sPercent,
      logisticCharge,
      lPercent,
      totalCustomerPayable,
      advance50Target,
      totalPaid: roundedPaid,
      balancePending,
      percentPaid,
    };
  }, [orderItems, order, customerPayments]);

  const customerMilestone = useMemo(() => {
    const paid = customerFinancials.totalPaid;
    const total = customerFinancials.totalCustomerPayable;

    if (total > 0 && paid >= total - 0.01) {
      return {
        description: 'Customer Payment Completed',
        isComplete: true,
      };
    }

    // Dynamic milestone coverage when milestones are configured (1:1 Web OrderCustomerPayment parity)
    if (Array.isArray(customerMilestones) && customerMilestones.length > 0 && total > 0) {
      let pool = paid;
      for (const m of customerMilestones) {
        const pct = Number(m.TriggerPercentage || 0);
        const expected = Math.round(total * (pct / 100) * 100) / 100;
        const covered = Math.min(expected, Math.max(0, pool));
        pool = Math.max(0, Math.round((pool - covered) * 100) / 100);
        if (expected > 0 && covered < expected - 0.01) {
          const remaining = Math.round((expected - covered) * 100) / 100;
          return {
            description: `${m.Description || 'Milestone'} (${pct}%) pending · ${currencySymbol}${remaining.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
            isComplete: false,
          };
        }
      }
      return {
        description: 'All Configured Payment Milestones Covered',
        isComplete: true,
      };
    }

    const stage2 = Math.round((customerFinancials.piValue + customerFinancials.logisticCharge) * 100) / 100;
    const adv50 = customerFinancials.advance50Target;
    if (stage2 > 0 && paid >= stage2 - 0.01) {
      return {
        description: 'Service Charge Pending',
        isComplete: false,
      };
    }
    if (adv50 > 0 && paid >= adv50 - 0.01) {
      return {
        description: 'Remaining 50% PI Value and Logistics Pending',
        isComplete: false,
      };
    }
    return {
      description: 'Pending 50% advance (PI value) from customer',
      isComplete: false,
    };
  }, [customerFinancials, customerMilestones, currencySymbol]);

  // -------------------------------------------------------------
  // 2. Authoritative Factory Calculations & Breakdown (Matches Web 1:1)
  // -------------------------------------------------------------
  const factoryRows = useMemo(() => {
    const map = new Map();

    for (const oi of orderItems) {
      const fid = String(oi.FactoryId || oi.Item?.FactoryId || 'unknown');
      if (!map.has(fid)) {
        const factoryObj =
          (Array.isArray(factories) && factories.find((f) => String(f.FactoryId) === String(fid))) ||
          oi.Factory ||
          oi.Item?.Factory ||
          {};

        map.set(fid, {
          FactoryId: fid,
          FactoryName: factoryObj.FactoryName || oi.FactoryName || `Factory #${fid}`,
          Currency: factoryObj.Currency || oi.Currency || 'RMB',
          AdvancePercentage: Number(factoryObj.AdvancePercentage ?? 30),
          OrderCompletionDays:
            factoryObj.OrderCompletionDays !== undefined && factoryObj.OrderCompletionDays !== null
              ? Number(factoryObj.OrderCompletionDays)
              : null,
          piValue: 0,
          factoryValue: 0,
        });
      }

      const row = map.get(fid);
      const qty = Number(oi.Quantity || 1);
      const rate = Number(oi.Rate || 0);

      const custDisc = Number(oi.CustomerDiscountPercent || 0);
      const custPrice = Number(
        oi.CustomerPrice !== undefined && oi.CustomerPrice !== null
          ? oi.CustomerPrice
          : rate * (1 - custDisc / 100)
      );
      row.piValue += custPrice * qty;

      const facDisc = Number(
        oi.FactoryDiscountPercent ??
        oi.Factory?.FactoryDiscountPercent ??
        oi.Factory?.DiscountPercentage ??
        0
      );
      const factoryUnitPrice = rate * (1 - facDisc / 100);
      const factoryLineTotal =
        oi.TotalPrice !== undefined && oi.TotalPrice !== null && Number(oi.TotalPrice) > 0
          ? Number(oi.TotalPrice)
          : factoryUnitPrice * qty;
      row.factoryValue += factoryLineTotal;
    }

    for (const fp of factoryPayments) {
      if (!fp.FactoryId) continue;
      const fid = String(fp.FactoryId);
      if (!map.has(fid)) {
        const factoryObj =
          (Array.isArray(factories) && factories.find((f) => String(f.FactoryId) === fid)) ||
          fp.Factory ||
          {};

        map.set(fid, {
          FactoryId: fid,
          FactoryName: factoryObj.FactoryName || fp.FactoryName || `Factory #${fid}`,
          Currency: factoryObj.Currency || fp.Currency || 'RMB',
          AdvancePercentage: Number(factoryObj.AdvancePercentage ?? 30),
          OrderCompletionDays:
            factoryObj.OrderCompletionDays !== undefined && factoryObj.OrderCompletionDays !== null
              ? Number(factoryObj.OrderCompletionDays)
              : null,
          piValue: 0,
          factoryValue: 0,
        });
      }
    }

    const paymentsPerFactory = new Map();
    const tokenPaymentsPerFactory = new Map();
    for (const fp of factoryPayments) {
      const fid = fp.FactoryId ? String(fp.FactoryId) : 'unknown';
      const amt = Number(fp.Amount || 0);
      paymentsPerFactory.set(fid, (paymentsPerFactory.get(fid) || 0) + amt);
      const rawType = String(fp.FactoryPaymentType || fp.factoryPaymentType || '').toLowerCase().trim();
      const isOrderFactory = fp.FactoryId && Array.isArray(orderItems) && orderItems.some((oi) => String(oi.FactoryId || oi.Item?.FactoryId) === String(fp.FactoryId));
      const isTokenPayment = rawType === 'token' || (Array.isArray(orderItems) && orderItems.length === 0) || (fp.FactoryId && !isOrderFactory);
      if (isTokenPayment) {
        tokenPaymentsPerFactory.set(fid, (tokenPaymentsPerFactory.get(fid) || 0) + amt);
      }
    }

    return Array.from(map.values()).map((r) => {
      const piVal = Math.round(r.piValue * 100) / 100;
      const facVal = Math.round(r.factoryValue * 100) / 100;
      const margin = Math.round((piVal - facVal) * 100) / 100;
      const marginPercent = piVal > 0 ? Math.round((margin / piVal) * 10000) / 100 : 0;

      const advancePercent = r.AdvancePercentage;
      const pendingAdvance = Math.round(facVal * (advancePercent / 100) * 100) / 100;

      const paid = Math.round((paymentsPerFactory.get(String(r.FactoryId)) || 0) * 100) / 100;
      const tokenPaid = Math.round((tokenPaymentsPerFactory.get(String(r.FactoryId)) || 0) * 100) / 100;
      const balance = Math.max(0, Math.round((facVal - paid) * 100) / 100);

      let status = 'Open';
      if (facVal > 0 && paid >= facVal - 0.01) {
        status = 'Paid';
      } else if (paid > 0) {
        status = 'Partially Paid';
      }

      // Expected Completion Date calculation
      const vouchers = factoryPayments.filter(
        (fp) => String(fp.FactoryId) === String(r.FactoryId) && Number(fp.Amount || 0) > 0
      );
      let expectedCompletionDate = null;
      if (vouchers.length > 0 && r.OrderCompletionDays && r.OrderCompletionDays > 0) {
        vouchers.sort((a, b) => {
          const dateA = new Date(a.PaymentDate || a.CreatedDate || a.createdAt || 0).getTime();
          const dateB = new Date(b.PaymentDate || b.CreatedDate || b.createdAt || 0).getTime();
          return dateA - dateB;
        });
        const firstPayment = vouchers[0];
        const rawDate = firstPayment.PaymentDate || firstPayment.CreatedDate || firstPayment.createdAt;
        if (rawDate) {
          const firstDate = new Date(rawDate);
          if (!isNaN(firstDate.getTime())) {
            expectedCompletionDate = new Date(firstDate.getTime() + r.OrderCompletionDays * 24 * 60 * 60 * 1000);
          }
        }
      }

      return {
        FactoryId: r.FactoryId,
        FactoryName: r.FactoryName,
        Currency: r.Currency,
        piValue: piVal,
        factoryValue: facVal,
        margin,
        marginPercent,
        advancePercent,
        pendingAdvance,
        paid,
        tokenPaid,
        balance,
        status,
        expectedCompletionDate,
      };
    });
  }, [orderItems, factories, factoryPayments]);

  // Initialize first factory expanded by default
  React.useEffect(() => {
    if (factoryRows.length > 0 && expandedFactoryIds.size === 0) {
      setExpandedFactoryIds(new Set([String(factoryRows[0].FactoryId)]));
    }
  }, [factoryRows]);

  const factoryTotals = useMemo(() => {
    let totalPi = 0;
    let totalFac = 0;
    let totalPaid = 0;
    let totalBal = 0;
    let totalAdvance = 0;

    for (const r of factoryRows) {
      totalPi += r.piValue;
      totalFac += r.factoryValue;
      totalPaid += r.paid;
      totalBal += r.balance;
      totalAdvance += r.pendingAdvance || 0;
    }

    totalPi = Math.round(totalPi * 100) / 100;
    totalFac = Math.round(totalFac * 100) / 100;
    totalPaid = Math.round(totalPaid * 100) / 100;
    totalBal = Math.round(totalBal * 100) / 100;
    totalAdvance = Math.round(totalAdvance * 100) / 100;

    const percentPaid = totalFac > 0 ? Math.min(100, Math.round((totalPaid / totalFac) * 100)) : 0;

    return {
      totalPi,
      totalFac,
      totalPaid,
      totalBal,
      totalAdvance,
      percentPaid,
    };
  }, [factoryRows]);

  const factoryMilestone = useMemo(() => {
    const paid = factoryTotals.totalPaid;
    const total = factoryTotals.totalFac;
    const adv = factoryTotals.totalAdvance;

    if (total > 0 && paid >= total - 0.01) {
      return {
        description: 'Factory Payments Completed',
        isComplete: true,
      };
    }
    if (adv > 0 && paid >= adv - 0.01) {
      return {
        description: 'Factory Balance Pending',
        isComplete: false,
      };
    }
    return {
      description: 'Factory advance payments pending',
      isComplete: false,
    };
  }, [factoryTotals]);

  // Toggle Accordion in Breakdown
  const toggleFactoryAccordion = (factoryId) => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setExpandedFactoryIds((prev) => {
      const next = new Set(prev);
      const strId = String(factoryId);
      if (next.has(strId)) {
        next.delete(strId);
      } else {
        next.add(strId);
      }
      return next;
    });
  };

  const handleOpenAddPayment = (type, targetFactoryId = null) => {
    setPaymentModalState({
      visible: true,
      paymentType: type,
      defaultFactoryId: targetFactoryId,
    });
  };

  return (
    <View style={styles.container}>
      {/* 1. Sub-Segmented Pill Switcher (Customer | Factory | Logistics | Breakdown | Milestones) */}
      <View
        style={[
          styles.subTabPillContainer,
          {
            backgroundColor: isDark ? 'rgba(255, 255, 255, 0.06)' : '#f1f5f9',
            borderColor: colors.border,
          },
        ]}
      >
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}
        >
          {[
            { key: 'customer', label: 'Customer' },
            { key: 'factory', label: 'Factory' },
            { key: 'logistics', label: 'Logistics' },
            { key: 'breakdown', label: 'Breakdown' },
            { key: 'milestones', label: 'Milestones' },
          ].map((tab) => (
            <TouchableOpacity
              key={tab.key}
              onPress={() => setSubTab(tab.key)}
              activeOpacity={0.8}
              style={[
                styles.subTabPill,
                { paddingHorizontal: 13, flex: 0 },
                subTab === tab.key && [
                  styles.subTabPillActive,
                  { backgroundColor: isDark ? colors.card : '#ffffff' },
                ],
              ]}
            >
              <Text
                style={[
                  styles.subTabPillText,
                  { color: subTab === tab.key ? colors.primary : colors.textSecondary },
                  subTab === tab.key && { fontWeight: '700' },
                ]}
              >
                {tab.label}
              </Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      </View>

      {/* 2. Scrollable View Content based on Sub-Tab */}
      <ScrollView
        style={styles.scrollArea}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* ========================================================= */}
        {/* SUB-TAB 1: CUSTOMER PAYMENT VIEW                          */}
        {/* ========================================================= */}
        {subTab === 'customer' && (
          <>
            {/* Top Financial Stats Card */}
            <AppCard style={styles.statsCard}>
              <View style={styles.statsRow}>
                <View style={[styles.statCol, styles.statColLeft]}>
                  <Text style={[styles.statColLabel, styles.statColTextLeft, { color: colors.textSecondary }]}>TOTAL</Text>
                  <Text
                    style={[styles.statColVal, styles.statColTextLeft, { color: colors.text }]}
                    numberOfLines={1}
                    adjustsFontSizeToFit={true}
                    minimumFontScale={0.75}
                  >
                    {`${currencySymbol}${customerFinancials.totalCustomerPayable.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
                  </Text>
                </View>

                <View style={[styles.statCol, styles.statColCenter]}>
                  <Text style={[styles.statColLabel, styles.statColTextCenter, { color: colors.textSecondary }]}>RECEIVED</Text>
                  <Text
                    style={[styles.statColVal, styles.statColTextCenter, { color: colors.text }]}
                    numberOfLines={1}
                    adjustsFontSizeToFit={true}
                    minimumFontScale={0.75}
                  >
                    {`${currencySymbol}${customerFinancials.totalPaid.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
                  </Text>
                </View>

                <View style={[styles.statCol, styles.statColRight]}>
                  <Text style={[styles.statColLabel, styles.statColTextRight, { color: colors.textSecondary }]}>BALANCE</Text>
                  <Text
                    style={[styles.statColVal, styles.statColTextRight, { color: '#d97706' }]}
                    numberOfLines={1}
                    adjustsFontSizeToFit={true}
                    minimumFontScale={0.75}
                  >
                    {`${currencySymbol}${customerFinancials.balancePending.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
                  </Text>
                </View>
              </View>

              <View style={styles.progressContainer}>
                <View
                  style={[
                    styles.progressBarTrack,
                    { backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : '#e2e8f0' },
                  ]}
                >
                  <View
                    style={[
                      styles.progressBarFill,
                      {
                        width: `${customerFinancials.percentPaid}%`,
                        backgroundColor: customerFinancials.percentPaid >= 100 ? '#10b981' : colors.primary,
                      },
                    ]}
                  />
                </View>
                <Text style={[styles.progressText, { color: colors.textSecondary }]}>
                  {`${customerFinancials.percentPaid}% paid`}
                </Text>
              </View>
            </AppCard>

            {/* Milestone Alert Banner */}
            <View
              style={[
                styles.milestoneBanner,
                {
                  backgroundColor: customerMilestone.isComplete
                    ? isDark ? 'rgba(16, 185, 129, 0.15)' : '#ecfdf5'
                    : isDark ? 'rgba(245, 158, 11, 0.15)' : '#fef3c7',
                  borderColor: customerMilestone.isComplete ? '#10b981' : '#f59e0b',
                },
              ]}
            >
              <MaterialCommunityIcons
                name={customerMilestone.isComplete ? 'check-circle' : 'alert-circle'}
                size={16}
                color={customerMilestone.isComplete ? '#10b981' : '#d97706'}
                style={{ marginRight: 6 }}
              />
              <Text
                style={[
                  styles.milestoneText,
                  { color: customerMilestone.isComplete ? (isDark ? '#6ee7b7' : '#047857') : (isDark ? '#fcd34d' : '#92400e') },
                ]}
              >
                {customerMilestone.description}
              </Text>
            </View>

            {/* Customer Amount Breakdown Card */}
            <AppCard style={styles.breakdownCard}>
              <Text style={[styles.cardTitle, { color: colors.text }]}>Customer amount</Text>

              <View style={styles.amountLine}>
                <Text style={[styles.amountLineLabel, { color: colors.textSecondary }]}>PI value</Text>
                <Text style={[styles.amountLineVal, { color: colors.text }]}>
                  {`${currencySymbol}${customerFinancials.piValue.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
                </Text>
              </View>

              <View style={styles.amountLine}>
                <Text style={[styles.amountLineLabel, { color: colors.textSecondary }]}>
                  {`Logistics (${customerFinancials.lPercent}%)`}
                </Text>
                <Text style={[styles.amountLineVal, { color: colors.text }]}>
                  {`${currencySymbol}${customerFinancials.logisticCharge.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
                </Text>
              </View>

              <View style={styles.amountLine}>
                <Text style={[styles.amountLineLabel, { color: colors.textSecondary }]}>
                  {`Service charge (${customerFinancials.sPercent}%)`}
                </Text>
                <Text style={[styles.amountLineVal, { color: colors.text }]}>
                  {`${currencySymbol}${customerFinancials.serviceCharge.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
                </Text>
              </View>
            </AppCard>

            {/* Payment Records List */}
            <View style={styles.recordsSection}>
              <View style={styles.recordsHeaderRow}>
                <Text style={[styles.sectionHeading, { color: colors.text }]}>Payment records</Text>
                <Text style={[styles.recordsCountBadge, { color: colors.textSecondary }]}>
                  {`${customerPayments.length} RECORDS`}
                </Text>
              </View>

              {customerPayments.length === 0 ? (
                <View style={[styles.emptyRecordsBox, { borderColor: colors.border }]}>
                  <Text style={[styles.emptyRecordsText, { color: colors.textSecondary }]}>
                    No customer payments recorded yet.
                  </Text>
                </View>
              ) : (
                customerPayments.map((p, idx) => (
                  <TouchableOpacity
                    key={p.PaymentId || `cp_${idx}`}
                    onPress={() => setSelectedViewPayment(p)}
                    activeOpacity={0.7}
                    style={[
                      styles.recordCard,
                      {
                        backgroundColor: isDark ? colors.card : '#ffffff',
                        borderColor: colors.border,
                      },
                    ]}
                  >
                    <View style={styles.recordTopRow}>
                      <Text style={[styles.recordCode, { color: colors.primary }]}>
                        {p.PaymentCode || (p.PaymentId ? `CP-${p.PaymentId}` : `CP-${idx + 1}`)}
                      </Text>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                        <AppStatusBadge label={p.PaymentMode || 'Direct'} type="neutral" />
                      </View>
                    </View>

                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 4, marginBottom: 4 }}>
                      <Text style={[styles.recordSubText, { color: colors.textSecondary, flex: 1, marginRight: 8 }]} numberOfLines={1}>
                        {order?.Customer?.CustomerName || order?.CustomerName || 'Customer'}
                      </Text>
                      <Text style={[styles.recordAmount, { color: colors.text }]}>
                        {`${currencySymbol}${Number(p.Amount || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
                      </Text>
                    </View>

                    <View style={styles.recordMetaRow}>
                      <Text style={[styles.recordDate, { color: colors.textSecondary }]}>
                        {p.PaymentDate ? new Date(p.PaymentDate).toLocaleDateString() : '—'}
                      </Text>

                      {p.ReceiptURL ? (
                        <TouchableOpacity
                          onPress={() => setPreviewReceiptUrl(p.ReceiptURL)}
                          style={styles.receiptLink}
                          activeOpacity={0.7}
                        >
                          <MaterialCommunityIcons name="file-document-outline" size={14} color={colors.primary} />
                          <Text style={[styles.receiptLinkText, { color: colors.primary }]}>View Receipt</Text>
                        </TouchableOpacity>
                      ) : null}
                    </View>
                  </TouchableOpacity>
                ))
              )}
            </View>
          </>
        )}

        {/* ========================================================= */}
        {/* SUB-TAB 2: FACTORY PAYMENT VIEW                            */}
        {/* ========================================================= */}
        {subTab === 'factory' && (
          <>
            {/* Top Financial Stats Card */}
            <AppCard style={styles.statsCard}>
              <View style={styles.statsRow}>
                <View style={[styles.statCol, styles.statColLeft]}>
                  <Text style={[styles.statColLabelFac, styles.statColTextLeft, { color: colors.textSecondary }]}>TOTAL</Text>
                  <Text
                    style={[styles.statColValFac, styles.statColTextLeft, { color: colors.text }]}
                    numberOfLines={1}
                    adjustsFontSizeToFit={true}
                    minimumFontScale={0.7}
                  >
                    {`${currencySymbol}${factoryTotals.totalFac.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
                  </Text>
                </View>

                <View style={[styles.statCol, styles.statColCenter]}>
                  <Text style={[styles.statColLabelFac, styles.statColTextCenter, { color: colors.textSecondary }]}>ADVANCE</Text>
                  <Text
                    style={[styles.statColValFac, styles.statColTextCenter, { color: colors.text }]}
                    numberOfLines={1}
                    adjustsFontSizeToFit={true}
                    minimumFontScale={0.7}
                  >
                    {`${currencySymbol}${factoryTotals.totalAdvance.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
                  </Text>
                </View>

                <View style={[styles.statCol, styles.statColCenter]}>
                  <Text style={[styles.statColLabelFac, styles.statColTextCenter, { color: colors.textSecondary }]}>PAID</Text>
                  <Text
                    style={[styles.statColValFac, styles.statColTextCenter, { color: colors.text }]}
                    numberOfLines={1}
                    adjustsFontSizeToFit={true}
                    minimumFontScale={0.7}
                  >
                    {`${currencySymbol}${factoryTotals.totalPaid.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
                  </Text>
                </View>

                <View style={[styles.statCol, styles.statColRight]}>
                  <Text style={[styles.statColLabelFac, styles.statColTextRight, { color: colors.textSecondary }]}>BALANCE</Text>
                  <Text
                    style={[styles.statColValFac, styles.statColTextRight, { color: '#d97706' }]}
                    numberOfLines={1}
                    adjustsFontSizeToFit={true}
                    minimumFontScale={0.7}
                  >
                    {`${currencySymbol}${factoryTotals.totalBal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
                  </Text>
                </View>
              </View>

              <View style={styles.progressContainer}>
                <View
                  style={[
                    styles.progressBarTrack,
                    { backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : '#e2e8f0' },
                  ]}
                >
                  <View
                    style={[
                      styles.progressBarFill,
                      {
                        width: `${factoryTotals.percentPaid}%`,
                        backgroundColor: factoryTotals.percentPaid >= 100 ? '#10b981' : colors.primary,
                      },
                    ]}
                  />
                </View>
                <Text style={[styles.progressText, { color: colors.textSecondary }]}>
                  {`${factoryTotals.percentPaid}% paid`}
                </Text>
              </View>
            </AppCard>

            {/* Milestone Alert Banner */}
            <View
              style={[
                styles.milestoneBanner,
                {
                  backgroundColor: factoryMilestone.isComplete
                    ? isDark ? 'rgba(16, 185, 129, 0.15)' : '#ecfdf5'
                    : isDark ? 'rgba(245, 158, 11, 0.15)' : '#fef3c7',
                  borderColor: factoryMilestone.isComplete ? '#10b981' : '#f59e0b',
                },
              ]}
            >
              <MaterialCommunityIcons
                name={factoryMilestone.isComplete ? 'check-circle' : 'alert-circle'}
                size={16}
                color={factoryMilestone.isComplete ? '#10b981' : '#d97706'}
                style={{ marginRight: 6 }}
              />
              <Text
                style={[
                  styles.milestoneText,
                  { color: factoryMilestone.isComplete ? (isDark ? '#6ee7b7' : '#047857') : (isDark ? '#fcd34d' : '#92400e') },
                ]}
              >
                {factoryMilestone.description}
              </Text>
            </View>

            {/* Factory Payment Records */}
            <View style={styles.recordsSection}>
              <View style={styles.recordsHeaderRow}>
                <Text style={[styles.sectionHeading, { color: colors.text }]}>Payment records</Text>
                <Text style={[styles.recordsCountBadge, { color: colors.textSecondary }]}>
                  {`${factoryPayments.length} RECORDS`}
                </Text>
              </View>

              {factoryPayments.length === 0 ? (
                <View style={[styles.emptyRecordsBox, { borderColor: colors.border }]}>
                  <Text style={[styles.emptyRecordsText, { color: colors.textSecondary }]}>
                    No factory payments recorded yet.
                  </Text>
                </View>
              ) : (
                factoryPayments.map((p, idx) => {
                  const rawType = String(p.FactoryPaymentType || p.factoryPaymentType || '').toLowerCase().trim();
                  const isOrderFactory = p.FactoryId && Array.isArray(orderItems) && orderItems.some((oi) => String(oi.FactoryId || oi.Item?.FactoryId) === String(p.FactoryId));
                  const isToken = rawType === 'token' || (Array.isArray(orderItems) && orderItems.length === 0) || (p.FactoryId && !isOrderFactory);
                  return (
                    <TouchableOpacity
                      key={p.PaymentId || `fp_${idx}`}
                      onPress={() => setSelectedViewPayment(p)}
                      activeOpacity={0.7}
                      style={[
                        styles.recordCard,
                        {
                          backgroundColor: isDark ? colors.card : '#ffffff',
                          borderColor: colors.border,
                        },
                      ]}
                    >
                      <View style={styles.recordTopRow}>
                        <Text style={[styles.recordCode, { color: colors.primary }]}>
                          {p.PaymentCode || (p.PaymentId ? `FP-${p.PaymentId}` : `FP-${idx + 1}`)}
                        </Text>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                          <AppStatusBadge
                            label={isToken ? 'Token' : 'Order'}
                            type={isToken ? 'purple' : 'neutral'}
                          />
                          <AppStatusBadge label={p.PaymentMode || 'Remittance'} type="neutral" />
                        </View>
                      </View>

                      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 4, marginBottom: 4 }}>
                        <Text style={[styles.recordSubText, { color: colors.textSecondary, flex: 1, marginRight: 8 }]} numberOfLines={1}>
                          {p.Factory?.FactoryName || getFactoryName(p.FactoryId)}
                        </Text>
                        <Text style={[styles.recordAmount, { color: colors.text }]}>
                          {`${currencySymbol}${Number(p.Amount || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
                        </Text>
                      </View>

                    <View style={styles.recordMetaRow}>
                      <Text style={[styles.recordDate, { color: colors.textSecondary }]}>
                        {p.PaymentDate ? new Date(p.PaymentDate).toLocaleDateString() : '—'}
                      </Text>

                      {p.ReceiptURL ? (
                        <TouchableOpacity
                          onPress={() => setPreviewReceiptUrl(p.ReceiptURL)}
                          style={styles.receiptLink}
                          activeOpacity={0.7}
                        >
                          <MaterialCommunityIcons name="file-document-outline" size={14} color={colors.primary} />
                          <Text style={[styles.receiptLinkText, { color: colors.primary }]}>View Receipt</Text>
                        </TouchableOpacity>
                      ) : null}
                    </View>
                  </TouchableOpacity>
                );
              })
            )}
            </View>
          </>
        )}

        {/* ========================================================= */}
        {/* SUB-TAB 3: LOGISTIC PAYMENT VIEW                          */}
        {/* ========================================================= */}
        {subTab === 'logistics' && (
          <>
            <AppCard style={styles.statsCard}>
              <View style={styles.statsRow}>
                <View style={[styles.statCol, styles.statColLeft]}>
                  <Text style={[styles.statColLabel, styles.statColTextLeft, { color: colors.textSecondary }]}>PAID (CNY)</Text>
                  <Text
                    style={[styles.statColVal, styles.statColTextLeft, { color: colors.text }]}
                    numberOfLines={1}
                    adjustsFontSizeToFit={true}
                    minimumFontScale={0.75}
                  >
                    {`¥${logisticsTotals.totalRmb.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
                  </Text>
                </View>

                <View style={[styles.statCol, styles.statColCenter]}>
                  <Text style={[styles.statColLabel, styles.statColTextCenter, { color: colors.textSecondary }]}>PAID (INR)</Text>
                  <Text
                    style={[styles.statColVal, styles.statColTextCenter, { color: '#059669' }]}
                    numberOfLines={1}
                    adjustsFontSizeToFit={true}
                    minimumFontScale={0.75}
                  >
                    {`₹${logisticsTotals.totalInr.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
                  </Text>
                </View>

                <View style={[styles.statCol, styles.statColRight]}>
                  <Text style={[styles.statColLabel, styles.statColTextRight, { color: colors.textSecondary }]}>PAYMENTS</Text>
                  <Text style={[styles.statColVal, styles.statColTextRight, { color: colors.primary }]}>
                    {logisticsTotals.count}
                  </Text>
                </View>
              </View>
            </AppCard>

            <View style={{ marginTop: 14 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
                <Text style={[styles.cardTitle, { color: colors.text, marginBottom: 0 }]}>
                  {`Logistic Payments (${logisticsPayments.length})`}
                </Text>
              </View>

              {logisticsPayments.length === 0 ? (
                <View style={[styles.emptyRecordsBox, { borderColor: colors.border }]}>
                  <Text style={[styles.emptyRecordsText, { color: colors.textSecondary }]}>
                    No logistics payments recorded yet. Tap + to add one.
                  </Text>
                </View>
              ) : (
                logisticsPayments.map((p) => {
                  const amt = Number(p.Amount || 0);
                  const ex = Number(p.ExchangeRate || 0);
                  const inrVal = ex > 0 ? amt * ex : 0;
                  return (
                    <TouchableOpacity
                      key={String(p.PaymentId)}
                      activeOpacity={0.75}
                      onPress={() => setSelectedViewLogisticsPayment(p)}
                      style={[
                        styles.recordCard,
                        {
                          backgroundColor: isDark ? colors.card : '#ffffff',
                          borderColor: colors.border,
                        },
                      ]}
                    >
                      <View style={styles.recordTopRow}>
                        <View style={{ flex: 1, marginRight: 8 }}>
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                            <Text style={[styles.recordCode, { color: colors.text }]}>
                              {`LP-${p.PaymentId}`}
                            </Text>
                            <AppStatusBadge label="Logistics" type="info" />
                          </View>
                          <Text style={[styles.recordMode, { color: colors.textSecondary, marginTop: 4 }]}>
                            {`${p.PaymentMode || 'Bank Transfer'} · ${p.AccountType || 'Bank'}`}
                          </Text>
                        </View>

                        <View style={{ alignItems: 'flex-end' }}>
                          <Text style={[styles.recordAmount, { color: colors.text }]}>
                            {`¥${amt.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
                          </Text>
                          {inrVal > 0 ? (
                            <Text style={[styles.recordDate, { color: colors.textSecondary, marginTop: 2 }]}>
                              {`₹${inrVal.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
                            </Text>
                          ) : null}
                        </View>
                      </View>

                      <View style={[styles.recordMetaRow, { marginTop: 8, paddingTop: 8, borderTopWidth: 1, borderTopColor: isDark ? 'rgba(255,255,255,0.06)' : '#f1f5f9' }]}>
                        <Text style={[styles.recordDate, { color: colors.textSecondary }]}>
                          {p.PaymentDate ? new Date(p.PaymentDate).toLocaleDateString() : '—'}
                        </Text>

                        {p.ReceiptURL ? (
                          <TouchableOpacity
                            onPress={(e) => {
                              e.stopPropagation();
                              setPreviewReceiptUrl(p.ReceiptURL);
                            }}
                            style={styles.receiptLink}
                            activeOpacity={0.7}
                          >
                            <MaterialCommunityIcons name="file-document-outline" size={14} color={colors.primary} />
                            <Text style={[styles.receiptLinkText, { color: colors.primary }]}>View Receipt</Text>
                          </TouchableOpacity>
                        ) : null}
                      </View>
                    </TouchableOpacity>
                  );
                })
              )}
            </View>
          </>
        )}

        {/* ========================================================= */}
        {/* SUB-TAB 4: FACTORY BREAKDOWN VIEW (ACCORDIONS)            */}
        {/* ========================================================= */}
        {subTab === 'breakdown' && (
          <>
            {factoryRows.length === 0 ? (
              <View style={[styles.emptyRecordsBox, { borderColor: colors.border, marginTop: 12 }]}>
                <Text style={[styles.emptyRecordsText, { color: colors.textSecondary }]}>
                  No factories found in this order.
                </Text>
              </View>
            ) : (
              factoryRows.map((row) => {
                const isExpanded = expandedFactoryIds.has(String(row.FactoryId));
                return (
                  <View
                    key={String(row.FactoryId)}
                    style={[
                      styles.accordionCard,
                      {
                        backgroundColor: isDark ? colors.card : '#ffffff',
                        borderColor: colors.border,
                      },
                    ]}
                  >
                    {/* Accordion Header */}
                    <TouchableOpacity
                      onPress={() => toggleFactoryAccordion(row.FactoryId)}
                      activeOpacity={0.7}
                      style={styles.accordionHeader}
                    >
                      <View style={{ flex: 1, marginRight: 8 }}>
                        <Text style={[styles.accordionTitle, { color: colors.text }]}>
                          {row.FactoryName}
                        </Text>
                        <Text style={[styles.accordionSubtitle, { color: colors.textSecondary }]}>
                          {`Balance due ${currencySymbol}${row.balance.toLocaleString()}`}
                        </Text>
                      </View>

                      <View style={styles.accordionHeaderRight}>
                        <View
                          style={[
                            styles.statusPill,
                            {
                              backgroundColor:
                                row.status === 'Paid'
                                  ? isDark ? 'rgba(16, 185, 129, 0.2)' : '#ecfdf5'
                                  : row.status === 'Partially Paid'
                                    ? isDark ? 'rgba(245, 158, 11, 0.2)' : '#fef3c7'
                                    : isDark ? 'rgba(255, 255, 255, 0.08)' : '#f1f5f9',
                            },
                          ]}
                        >
                          <Text
                            style={[
                              styles.statusPillText,
                              {
                                color:
                                  row.status === 'Paid'
                                    ? '#10b981'
                                    : row.status === 'Partially Paid'
                                      ? '#d97706'
                                      : colors.textSecondary,
                              },
                            ]}
                          >
                            {row.status}
                          </Text>
                        </View>

                        <MaterialCommunityIcons
                          name={isExpanded ? 'chevron-up' : 'chevron-down'}
                          size={20}
                          color={colors.textSecondary}
                        />
                      </View>
                    </TouchableOpacity>

                    {/* Accordion Body */}
                    {isExpanded && (
                      <View style={[styles.accordionBody, { borderTopColor: colors.border }]}>
                        <View style={styles.breakdownRow}>
                          <Text style={[styles.breakdownLabel, { color: colors.textSecondary }]}>PI value</Text>
                          <Text style={[styles.breakdownVal, { color: colors.text }]}>
                            {`${currencySymbol}${row.piValue.toLocaleString()}`}
                          </Text>
                        </View>

                        <View style={styles.breakdownRow}>
                          <Text style={[styles.breakdownLabel, { color: colors.textSecondary }]}>Factory price</Text>
                          <Text style={[styles.breakdownVal, { color: colors.text }]}>
                            {`${currencySymbol}${row.factoryValue.toLocaleString()}`}
                          </Text>
                        </View>

                        <View style={styles.breakdownRow}>
                          <Text style={[styles.breakdownLabel, { color: colors.textSecondary }]}>Margin</Text>
                          <Text style={[styles.breakdownVal, { color: colors.text }]}>
                            {`${currencySymbol}${row.margin.toLocaleString()} · ${row.marginPercent.toFixed(2)}%`}
                          </Text>
                        </View>

                        <View style={styles.breakdownRow}>
                          <Text style={[styles.breakdownLabel, { color: colors.textSecondary }]}>
                            {`Advance (${row.advancePercent}%)`}
                          </Text>
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                            {row.paid >= row.pendingAdvance && row.pendingAdvance > 0 ? (
                              <MaterialCommunityIcons name="check-circle" size={14} color="#10b981" />
                            ) : null}
                            <Text
                              style={[
                                styles.breakdownVal,
                                {
                                  color: row.paid >= row.pendingAdvance && row.pendingAdvance > 0 ? '#10b981' : '#ef4444',
                                  fontWeight: '700',
                                },
                              ]}
                            >
                              {`${currencySymbol}${row.pendingAdvance.toLocaleString()}`}
                            </Text>
                          </View>
                        </View>

                        <View style={styles.breakdownRow}>
                          <Text style={[styles.breakdownLabel, { color: colors.textSecondary }]}>Payment made</Text>
                          <Text style={[styles.breakdownVal, { color: colors.text }]}>
                            {row.paid > 0 ? `${currencySymbol}${row.paid.toLocaleString()}` : '—'}
                          </Text>
                        </View>

                        <View style={styles.breakdownRow}>
                          <Text style={[styles.breakdownLabel, { color: colors.textSecondary }]}>Expected completion</Text>
                          <Text style={[styles.breakdownVal, { color: colors.text }]}>
                            {row.expectedCompletionDate ? new Date(row.expectedCompletionDate).toLocaleDateString() : '—'}
                          </Text>
                        </View>
                      </View>
                    )}
                  </View>
                );
              })
            )}
          </>
        )}

        {/* ========================================================= */}
        {/* SUB-TAB 5: PAYMENT MILESTONES (CARD VIEW — 1:1 WEB PARITY)*/}
        {/* ========================================================= */}
        {subTab === 'milestones' && (
          <OrderPaymentMilestonesTab
            order={order}
            customerTotal={customerFinancials.totalCustomerPayable}
            customerReceived={customerFinancials.totalPaid}
            onMilestonesChange={(list) => setCustomerMilestones(Array.isArray(list) ? list : [])}
          />
        )}
      </ScrollView>

      {/* 3. Breakdown Sticky Totals Strip */}
      {subTab === 'breakdown' && (
        <View
          style={[
            styles.breakdownTotalsStrip,
            {
              backgroundColor: isDark ? 'rgba(245, 158, 11, 0.18)' : '#fef9c3',
              borderTopColor: isDark ? 'rgba(245, 158, 11, 0.3)' : '#fde047',
            },
          ]}
        >
          <View style={styles.breakdownTotalCol}>
            <Text style={[styles.breakdownTotalLabel, { color: isDark ? '#fcd34d' : '#854d0e' }]}>PI TOTAL</Text>
            <Text style={[styles.breakdownTotalVal, { color: isDark ? '#fef08a' : '#713f12' }]}>
              {`${currencySymbol}${factoryTotals.totalPi.toLocaleString()}`}
            </Text>
          </View>

          <View style={styles.breakdownTotalCol}>
            <Text style={[styles.breakdownTotalLabel, { color: isDark ? '#fcd34d' : '#854d0e' }]}>PAID</Text>
            <Text style={[styles.breakdownTotalVal, { color: isDark ? '#fef08a' : '#713f12' }]}>
              {`${currencySymbol}${factoryTotals.totalPaid.toLocaleString()}`}
            </Text>
          </View>

          <View style={styles.breakdownTotalCol}>
            <Text style={[styles.breakdownTotalLabel, { color: isDark ? '#fcd34d' : '#854d0e' }]}>BALANCE</Text>
            <Text style={[styles.breakdownTotalVal, { color: isDark ? '#fef08a' : '#713f12' }]}>
              {`${currencySymbol}${factoryTotals.totalBal.toLocaleString()}`}
            </Text>
          </View>
        </View>
      )}

      {/* 4. Unified Payment Modal */}
      {paymentModalState.visible && (
        <OrderPaymentModal
          visible={paymentModalState.visible}
          onClose={() => setPaymentModalState({ visible: false, paymentType: 'CUSTOMER', defaultFactoryId: null })}
          paymentType={paymentModalState.paymentType}
          order={order}
          factories={factories}
          factoryRows={factoryRows}
          defaultFactoryId={paymentModalState.defaultFactoryId}
          customerFinancials={customerFinancials}
          orderCurrency={orderCurrency}
          onSuccess={onRefresh}
        />
      )}

      {/* 5. One-Tap Receipt Full-Screen Preview */}
      {previewReceiptUrl && (
        <ImagePreviewModal
          visible={Boolean(previewReceiptUrl)}
          onClose={() => setPreviewReceiptUrl(null)}
          imageUrl={previewReceiptUrl}
          title="Payment Receipt"
          subtitle={order?.OrderCode || 'Receipt Document'}
        />
      )}

      {/* 6. View-Only Saved Payment Detail Modal with Delete Action */}
      {selectedViewPayment && (
        <OrderPaymentModal
          visible={Boolean(selectedViewPayment)}
          onClose={() => setSelectedViewPayment(null)}
          paymentType={String(selectedViewPayment.PaymentType || 'FACTORY').toUpperCase()}
          order={order}
          factories={factories}
          factoryRows={factoryRows}
          defaultFactoryId={selectedViewPayment.FactoryId}
          customerFinancials={customerFinancials}
          orderCurrency={orderCurrency}
          initialPayment={selectedViewPayment}
          isViewOnly={true}
          onSuccess={() => {
            setSelectedViewPayment(null);
            onRefresh();
          }}
          onDeleteSuccess={() => {
            setSelectedViewPayment(null);
            onRefresh();
          }}
        />
      )}

      {/* 6b. Logistics Payment Modal (New & View/Delete) */}
      {(logisticsModalVisible || selectedViewLogisticsPayment) && (
        <OrderLogisticsPaymentModal
          visible={Boolean(logisticsModalVisible || selectedViewLogisticsPayment)}
          onClose={() => {
            setLogisticsModalVisible(false);
            setSelectedViewLogisticsPayment(null);
          }}
          order={order}
          initialPayment={selectedViewLogisticsPayment}
          isViewOnly={Boolean(selectedViewLogisticsPayment)}
          onSuccess={() => {
            setLogisticsModalVisible(false);
            setSelectedViewLogisticsPayment(null);
            onRefresh();
          }}
          onDeleteSuccess={() => {
            setLogisticsModalVisible(false);
            setSelectedViewLogisticsPayment(null);
            onRefresh();
          }}
        />
      )}

      {/* 7. Floating Action Button (FAB) at Bottom-Right for Customer, Factory & Logistics Tabs */}
      {(subTab === 'customer' || subTab === 'factory' || subTab === 'logistics') &&
        !paymentModalState.visible &&
        !selectedViewPayment &&
        !logisticsModalVisible &&
        !selectedViewLogisticsPayment && (
          <TouchableOpacity
            style={[styles.fab, { backgroundColor: colors.primary, shadowColor: colors.primary }]}
            onPress={() => {
              if (subTab === 'logistics') {
                setLogisticsModalVisible(true);
              } else {
                handleOpenAddPayment(subTab === 'customer' ? 'CUSTOMER' : 'FACTORY');
              }
            }}
            activeOpacity={0.85}
          >
            <MaterialCommunityIcons name="plus" size={30} color="#ffffff" />
          </TouchableOpacity>
        )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  subTabPillContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: 16,
    marginVertical: 12,
    padding: 4,
    borderRadius: 12,
    borderWidth: 1,
  },
  subTabPill: {
    flex: 1,
    paddingVertical: 8,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 8,
  },
  subTabPillActive: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 4,
    elevation: 2,
  },
  subTabPillText: {
    fontSize: 13,
    fontWeight: '500',
  },
  scrollArea: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingBottom: 84,
  },
  statsCard: {
    padding: 14,
    marginBottom: 10,
    borderRadius: 14,
  },
  statsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  statCol: {
    flex: 1,
    minWidth: 0,
    paddingHorizontal: 2,
  },
  statColLeft: {
    alignItems: 'flex-start',
  },
  statColCenter: {
    alignItems: 'center',
  },
  statColRight: {
    alignItems: 'flex-end',
  },
  statColTextLeft: {
    textAlign: 'left',
  },
  statColTextCenter: {
    textAlign: 'center',
  },
  statColTextRight: {
    textAlign: 'right',
  },
  statColLabel: {
    fontSize: 10,
    fontWeight: '700',
    marginBottom: 4,
    letterSpacing: 0.5,
  },
  statColVal: {
    fontSize: 14,
    fontWeight: '700',
    letterSpacing: -0.2,
  },
  statColLabelFac: {
    fontSize: 9.5,
    fontWeight: '700',
    marginBottom: 4,
    letterSpacing: 0.3,
  },
  statColValFac: {
    fontSize: 12.5,
    fontWeight: '700',
    letterSpacing: -0.2,
  },
  progressContainer: {
    marginTop: 12,
  },
  progressBarTrack: {
    height: 6,
    borderRadius: 3,
    overflow: 'hidden',
  },
  progressBarFill: {
    height: '100%',
    borderRadius: 3,
  },
  progressText: {
    fontSize: 11,
    marginTop: 4,
    fontWeight: '500',
  },
  milestoneBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: 1,
    marginBottom: 12,
  },
  milestoneText: {
    fontSize: 12,
    fontWeight: '600',
    flex: 1,
  },
  breakdownCard: {
    padding: 14,
    borderRadius: 14,
    marginBottom: 14,
  },
  cardTitle: {
    fontSize: 14,
    fontWeight: '700',
    marginBottom: 10,
  },
  amountLine: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 6,
  },
  amountLineLabel: {
    fontSize: 13,
  },
  amountLineVal: {
    fontSize: 13,
    fontWeight: '700',
  },
  recordsSection: {
    marginBottom: 16,
  },
  recordsHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  sectionHeading: {
    fontSize: 14,
    fontWeight: '700',
  },
  recordsCountBadge: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  emptyRecordsBox: {
    borderWidth: 1,
    borderStyle: 'dashed',
    borderRadius: 10,
    paddingVertical: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyRecordsText: {
    fontSize: 13,
  },
  recordCard: {
    borderRadius: 10,
    borderWidth: 1,
    padding: 12,
    marginBottom: 8,
  },
  recordTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  recordCode: {
    fontSize: 13,
    fontWeight: '700',
  },
  recordAmount: {
    fontSize: 14,
    fontWeight: '800',
  },
  recordSubText: {
    fontSize: 11,
    marginTop: 2,
  },
  recordMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  recordDate: {
    fontSize: 11,
  },
  receiptLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  receiptLinkText: {
    fontSize: 12,
    fontWeight: '600',
  },
  accordionCard: {
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 10,
    overflow: 'hidden',
  },
  accordionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 14,
  },
  accordionTitle: {
    fontSize: 14,
    fontWeight: '700',
  },
  accordionSubtitle: {
    fontSize: 12,
    marginTop: 2,
  },
  accordionHeaderRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  statusPill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  statusPillText: {
    fontSize: 11,
    fontWeight: '700',
  },
  accordionBody: {
    paddingHorizontal: 14,
    paddingBottom: 14,
    paddingTop: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  breakdownRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 5,
  },
  breakdownLabel: {
    fontSize: 12.5,
  },
  breakdownVal: {
    fontSize: 12.5,
    fontWeight: '600',
  },
  breakdownTotalsStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderTopWidth: 1,
  },
  breakdownTotalCol: {
    alignItems: 'center',
  },
  breakdownTotalLabel: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.5,
    marginBottom: 2,
  },
  breakdownTotalVal: {
    fontSize: 14,
    fontWeight: '800',
  },
  fab: {
    position: 'absolute',
    bottom: 20,
    right: 20,
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 6,
    elevation: 8,
    zIndex: 9999,
  },
});
