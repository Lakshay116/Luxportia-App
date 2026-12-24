import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  RefreshControl,
  ActivityIndicator,
  Modal,
  Linking,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAppTheme } from '../../theme/ThemeContext';
import AppDropdownInput from '../../common/components/AppDropdownInput';
import AppTextInput from '../../common/components/AppTextInput';
import { showToast } from '../../common/components/AppToast';
import reportService from '../../api/reportService';
import { API_BASE_URL } from '../../api/apiClient';

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const PERIOD_OPTIONS = [
  { label: 'This Year', value: 'THIS_YEAR' },
  { label: 'Previous Year', value: 'PREV_YEAR' },
  { label: 'This Quarter', value: 'THIS_QUARTER' },
  { label: 'Previous Quarter', value: 'PREV_QUARTER' },
  { label: 'This Month', value: 'THIS_MONTH' },
  { label: 'Previous Month', value: 'PREV_MONTH' },
  { label: 'Custom Range', value: 'CUSTOM' },
];

const EMPTY_ROLL_FORWARD = {
  openingBank: {},
  openingCash: {},
  openingTotal: {},
  totalReceipts: {},
  totalPayments: {},
  netCashFlow: {},
  closingBank: {},
  closingCash: {},
  closingTotal: {},
  totals: {
    openingBank: 0,
    openingCash: 0,
    openingTotal: 0,
    totalReceipts: 0,
    totalPayments: 0,
    netCashFlow: 0,
    closingBank: 0,
    closingCash: 0,
    closingTotal: 0,
  },
};

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

function pad2(n) {
  return String(n).padStart(2, '0');
}

function lastDayOfMonth(year, month1Indexed) {
  return new Date(year, month1Indexed, 0).getDate();
}

function formatYMD(year, month1Indexed, day) {
  return `${year}-${pad2(month1Indexed)}-${pad2(day)}`;
}

function ymToIndex(ym) {
  const [y, m] = ym.split('-').map(Number);
  return y * 12 + (m - 1);
}

function formatYmLabel(ym) {
  if (!ym || !/^\d{4}-\d{2}$/.test(ym)) return '';
  const [y, m] = ym.split('-').map(Number);
  return `${MONTH_SHORT[m - 1]} ${y}`;
}

function resolvePeriodDates(periodKey, customMonths = null) {
  const now = new Date();
  const year = now.getFullYear();
  const monthIdx = now.getMonth(); // 0-indexed (3 = Apr)
  const fyStartYear = monthIdx >= 3 ? year : year - 1;

  switch (periodKey) {
    case 'THIS_YEAR':
      return {
        startDate: `${fyStartYear}-04-01`,
        endDate: `${fyStartYear + 1}-03-31`,
        fyKey: `${fyStartYear}-${String(fyStartYear + 1).slice(-2)}`,
      };
    case 'PREV_YEAR':
      return {
        startDate: `${fyStartYear - 1}-04-01`,
        endDate: `${fyStartYear}-03-31`,
        fyKey: `${fyStartYear - 1}-${String(fyStartYear).slice(-2)}`,
      };
    case 'THIS_QUARTER': {
      const qStartMonth = Math.floor(monthIdx / 3) * 3 + 1;
      const qEndMonth = qStartMonth + 2;
      const fyS = qStartMonth >= 4 ? year : year - 1;
      return {
        startDate: formatYMD(year, qStartMonth, 1),
        endDate: formatYMD(year, qEndMonth, lastDayOfMonth(year, qEndMonth)),
        fyKey: `${fyS}-${String(fyS + 1).slice(-2)}`,
      };
    }
    case 'PREV_QUARTER': {
      let qStartMonth = Math.floor(monthIdx / 3) * 3 + 1 - 3;
      let qYear = year;
      if (qStartMonth <= 0) {
        qStartMonth += 12;
        qYear -= 1;
      }
      const qEndMonth = qStartMonth + 2;
      const fyS = qStartMonth >= 4 ? qYear : qYear - 1;
      return {
        startDate: formatYMD(qYear, qStartMonth, 1),
        endDate: formatYMD(qYear, qEndMonth, lastDayOfMonth(qYear, qEndMonth)),
        fyKey: `${fyS}-${String(fyS + 1).slice(-2)}`,
      };
    }
    case 'THIS_MONTH': {
      const m = monthIdx + 1;
      return {
        startDate: formatYMD(year, m, 1),
        endDate: formatYMD(year, m, lastDayOfMonth(year, m)),
        fyKey: `${fyStartYear}-${String(fyStartYear + 1).slice(-2)}`,
      };
    }
    case 'PREV_MONTH': {
      let m = monthIdx; // 0-indexed previous month
      let y = year;
      if (m === 0) {
        m = 12;
        y -= 1;
      }
      const fyS = m >= 4 ? y : y - 1;
      return {
        startDate: formatYMD(y, m, 1),
        endDate: formatYMD(y, m, lastDayOfMonth(y, m)),
        fyKey: `${fyS}-${String(fyS + 1).slice(-2)}`,
      };
    }
    case 'CUSTOM': {
      if (customMonths?.start && customMonths?.end) {
        const [sy, sm] = customMonths.start.split('-').map(Number);
        const [ey, em] = customMonths.end.split('-').map(Number);
        const fyS = sm >= 4 ? sy : sy - 1;
        return {
          startDate: formatYMD(sy, sm, 1),
          endDate: formatYMD(ey, em, lastDayOfMonth(ey, em)),
          fyKey: `${fyS}-${String(fyS + 1).slice(-2)}`,
        };
      }
      return { startDate: null, endDate: null, fyKey: `${fyStartYear}-${String(fyStartYear + 1).slice(-2)}` };
    }
    default:
      return {
        startDate: `${fyStartYear}-04-01`,
        endDate: `${fyStartYear + 1}-03-31`,
        fyKey: `${fyStartYear}-${String(fyStartYear + 1).slice(-2)}`,
      };
  }
}

function formatINR(val, showZero = false) {
  const num = round2(val);
  if (num === 0 && !showZero) return '—';
  const isNeg = num < 0;
  const absVal = Math.abs(num);
  const hasDec = Math.abs(absVal % 1) > 0;
  const formatted = `₹ ${absVal.toLocaleString('en-IN', {
    minimumFractionDigits: hasDec ? 2 : 0,
    maximumFractionDigits: 2,
  })}`;
  return isNeg ? `(${formatted})` : formatted;
}

function formatCompactINR(val) {
  const num = Number(val || 0);
  const sign = num < 0 ? '-' : '';
  const abs = Math.abs(num);
  if (abs >= 10000000) return `${sign}₹${(abs / 10000000).toFixed(2)}Cr`;
  if (abs >= 100000) return `${sign}₹${(abs / 100000).toFixed(2)}L`;
  if (abs >= 1000) return `${sign}₹${(abs / 1000).toFixed(1)}K`;
  return `${sign}₹${abs.toFixed(0)}`;
}

function formatRMB(val) {
  const num = round2(val);
  const isNeg = num < 0;
  const absVal = Math.abs(num);
  const hasDec = Math.abs(absVal % 1) > 0;
  const formatted = `¥ ${absVal.toLocaleString('en-US', {
    minimumFractionDigits: hasDec ? 2 : 0,
    maximumFractionDigits: 2,
  })}`;
  return isNeg ? `(${formatted})` : formatted;
}

function formatDisplayDate(dateStr) {
  if (!dateStr) return '—';
  const match = String(dateStr).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return String(dateStr);
  const [, y, m, d] = match;
  return `${d}-${MONTH_SHORT[Number(m) - 1]}-${y}`;
}

function resolveFileUrl(url) {
  if (!url) return null;
  if (/^https?:\/\//i.test(url)) return url;
  const base = API_BASE_URL.replace(/\/api\/?$/, '');
  return `${base}${url.startsWith('/') ? '' : '/'}${url}`;
}

export default function CashFlowReportScreen({ navigation }) {
  const { colors, isDark } = useAppTheme();

  const currentMonthKey = useMemo(() => {
    const now = new Date();
    return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}`;
  }, []);

  const [period, setPeriod] = useState('THIS_YEAR');
  const [customMonths, setCustomMonths] = useState(null); // { start: 'YYYY-MM', end: 'YYYY-MM' }
  const [monthPickerVisible, setMonthPickerVisible] = useState(false);
  const [pickerYear, setPickerYear] = useState(new Date().getFullYear());
  const [draftStart, setDraftStart] = useState(null);
  const [draftEnd, setDraftEnd] = useState(null);

  const [customerId, setCustomerId] = useState('');
  const [selectedMonth, setSelectedMonth] = useState('ALL'); // 'ALL' | 'YYYY-MM'
  const [searchQuery, setSearchQuery] = useState('');

  const [expandedSections, setExpandedSections] = useState({
    opening: false,
    receipts: true,
    payments: true,
    closing: false,
  });
  const [expandedParties, setExpandedParties] = useState({});

  const [drilldown, setDrilldown] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [reportData, setReportData] = useState(null);

  const resolvedDates = useMemo(
    () => resolvePeriodDates(period, customMonths),
    [period, customMonths]
  );

  const fetchCashFlow = useCallback(
    async (silent = false) => {
      if (period === 'CUSTOM' && (!resolvedDates.startDate || !resolvedDates.endDate)) {
        return;
      }
      if (!silent) setLoading(true);
      try {
        const data = await reportService.getCashFlow({
          startDate: resolvedDates.startDate,
          endDate: resolvedDates.endDate,
          fyKey: resolvedDates.fyKey,
          customerId: customerId || undefined,
        });
        setReportData(data);
      } catch (err) {
        console.warn('[CashFlowReportScreen] Fetch error:', err.message);
        showToast.error(err?.message || 'Failed to load Cash Flow report');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [period, resolvedDates.startDate, resolvedDates.endDate, resolvedDates.fyKey, customerId]
  );

  useEffect(() => {
    fetchCashFlow();
  }, [fetchCashFlow]);

  useEffect(() => {
    const unsub = navigation.addListener('focus', () => {
      fetchCashFlow(true);
    });
    return unsub;
  }, [navigation, fetchCashFlow]);

  // Reset month pill to ALL when period changes
  useEffect(() => {
    setSelectedMonth('ALL');
  }, [period, customMonths]);

  const onRefresh = () => {
    setRefreshing(true);
    fetchCashFlow(true);
  };

  const handleExport = async () => {
    if (exporting) return;
    if (period === 'CUSTOM' && (!resolvedDates.startDate || !resolvedDates.endDate)) {
      showToast.warning('Please select a month range first');
      return;
    }
    setExporting(true);
    try {
      await reportService.exportCashFlow({
        startDate: resolvedDates.startDate,
        endDate: resolvedDates.endDate,
        fyKey: resolvedDates.fyKey,
        customerId: customerId || undefined,
      });
      showToast.success('Cash Flow Excel exported!');
    } catch (err) {
      showToast.error(err?.message || 'Failed to export Cash Flow Excel');
    } finally {
      setExporting(false);
    }
  };

  const openMonthRangePicker = () => {
    const baseYear = customMonths?.start
      ? Number(customMonths.start.split('-')[0])
      : new Date().getFullYear();
    setPickerYear(baseYear);
    setDraftStart(customMonths?.start || null);
    setDraftEnd(customMonths?.end || null);
    setMonthPickerVisible(true);
  };

  const handleMonthTap = (ym) => {
    if (!draftStart || (draftStart && draftEnd)) {
      setDraftStart(ym);
      setDraftEnd(null);
      return;
    }
    const startIdx = ymToIndex(draftStart);
    const tapIdx = ymToIndex(ym);
    const lo = tapIdx < startIdx ? ym : draftStart;
    const hi = tapIdx < startIdx ? draftStart : ym;
    if (ymToIndex(hi) - ymToIndex(lo) > 11) {
      showToast.warning('Custom range cannot exceed 12 months');
      return;
    }
    setDraftStart(lo);
    setDraftEnd(hi);
  };

  const applyCustomMonthRange = () => {
    if (!draftStart) {
      showToast.warning('Please pick at least one month');
      return;
    }
    const finalEnd = draftEnd || draftStart;
    setCustomMonths({ start: draftStart, end: finalEnd });
    setMonthPickerVisible(false);
  };

  const months = reportData?.months || [];
  const rollForward = reportData?.rollForwardINR || EMPTY_ROLL_FORWARD;
  const isCustomerFiltered = Boolean(customerId);
  const isAllMonths = selectedMonth === 'ALL';

  const customerOptions = useMemo(() => {
    return [
      { label: 'All Customers', value: '' },
      ...(reportData?.customers || []).map((c) => ({
        label: c.CustomerName,
        value: String(c.CustomerId),
      })),
    ];
  }, [reportData?.customers]);

  // Active metrics for either full period ('ALL') or a single tapped month ('YYYY-MM')
  const activeMetrics = useMemo(() => {
    if (isAllMonths) {
      return {
        ...rollForward.totals,
        factoryPaymentsTotal: reportData?.factoryTotals?.total ?? rollForward.totals.totalPayments,
        logisticsPaymentsTotal: reportData?.logisticsTotals?.total ?? 0,
      };
    }
    return {
      openingBank: rollForward.openingBank?.[selectedMonth] || 0,
      openingCash: rollForward.openingCash?.[selectedMonth] || 0,
      openingTotal: rollForward.openingTotal?.[selectedMonth] || 0,
      totalReceipts: rollForward.totalReceipts?.[selectedMonth] || 0,
      totalPayments: rollForward.totalPayments?.[selectedMonth] || 0,
      factoryPaymentsTotal: reportData?.factoryTotals?.monthly?.[selectedMonth] ?? (rollForward.totalPayments?.[selectedMonth] || 0),
      logisticsPaymentsTotal: reportData?.logisticsTotals?.monthly?.[selectedMonth] || 0,
      netCashFlow: rollForward.netCashFlow?.[selectedMonth] || 0,
      closingBank: rollForward.closingBank?.[selectedMonth] || 0,
      closingCash: rollForward.closingCash?.[selectedMonth] || 0,
      closingTotal: rollForward.closingTotal?.[selectedMonth] || 0,
    };
  }, [isAllMonths, selectedMonth, rollForward, reportData?.factoryTotals, reportData?.logisticsTotals]);

  const getBucketAmount = useCallback(
    (bucket) => (isAllMonths ? round2(bucket?.totalINR) : round2(bucket?.monthlyINR?.[selectedMonth] || 0)),
    [isAllMonths, selectedMonth]
  );

  // Filter customer -> order trees by search query & active month
  const { receiptGroups, paymentGroups, logisticsGroups } = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const matches = (...vals) => !q || vals.some((v) => String(v || '').toLowerCase().includes(q));

    const filterTree = (list = []) =>
      list
        .map((cg) => {
          const matchingOrders = (cg.orders || [])
            .map((ord) => ({ ...ord, activeAmount: getBucketAmount(ord) }))
            .filter((ord) => ord.activeAmount > 0 && matches(cg.CustomerName, ord.OrderCode));

          const groupAmt = getBucketAmount(cg);
          if (groupAmt <= 0) return null;
          if (!matches(cg.CustomerName) && matchingOrders.length === 0) return null;

          return {
            ...cg,
            activeAmount: groupAmt,
            orders: matchingOrders,
          };
        })
        .filter(Boolean);

    return {
      receiptGroups: filterTree(reportData?.receiptsByCustomer || []),
      paymentGroups: filterTree(reportData?.paymentsByCustomer || []),
      logisticsGroups: filterTree(reportData?.logisticsPaymentsByCustomer || []),
    };
  }, [reportData?.receiptsByCustomer, reportData?.paymentsByCustomer, reportData?.logisticsPaymentsByCustomer, searchQuery, getBucketAmount]);

  const openDrilldown = useCallback(
    ({ title, paymentType, customerId: cId = null, orderId = null }) => {
      const allTxns = reportData?.transactions || [];
      const matched = allTxns.filter((t) => {
        if (String(t.PaymentType || '').toUpperCase() !== paymentType) return false;
        if (!isAllMonths && t.Month !== selectedMonth) return false;
        if (orderId && String(t.OrderId) !== String(orderId)) return false;
        if (cId && String(t.CustomerId) !== String(cId)) return false;
        return true;
      });
      if (matched.length === 0) return;

      const activeMonthObj = months.find((m) => m.key === selectedMonth);
      setDrilldown({
        title,
        paymentType,
        periodLabel: isAllMonths
          ? `FY ${reportData?.fyKey || resolvedDates.fyKey}`
          : activeMonthObj?.label || selectedMonth,
        transactions: matched,
      });
    },
    [reportData?.transactions, reportData?.fyKey, resolvedDates.fyKey, isAllMonths, selectedMonth, months]
  );

  const toggleSection = (key) => {
    setExpandedSections((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const toggleParty = (key) => {
    setExpandedParties((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const greenColor = isDark ? '#34d399' : '#047857';
  const redColor = isDark ? '#f87171' : '#e11d48';
  const getAmountColor = (val, isOutflow = false) => {
    const num = round2(val);
    if (num < 0 || (isOutflow && num > 0)) return redColor;
    if (num > 0) return greenColor;
    return colors.text;
  };

  const cardBg = isDark ? colors.card : '#ffffff';

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={colors.primary}
            colors={[colors.primary]}
          />
        }
      >
        {/* 1. Filter Controls */}
        <View style={styles.filterRow}>
          <View style={styles.filterCol}>
            <AppDropdownInput
              value={period}
              options={PERIOD_OPTIONS}
              placeholder="Period"
              searchable={false}
              style={{ marginBottom: 0 }}
              onSelect={(val) => {
                setPeriod(val);
                if (val === 'CUSTOM') {
                  openMonthRangePicker();
                } else {
                  setCustomMonths(null);
                }
              }}
            />
          </View>

          <View style={styles.filterCol}>
            <AppDropdownInput
              value={customerId}
              options={customerOptions}
              placeholder="All Customers"
              searchable={true}
              style={{ marginBottom: 0 }}
              onSelect={(val) => setCustomerId(val)}
            />
          </View>

          <TouchableOpacity
            onPress={handleExport}
            disabled={exporting}
            activeOpacity={0.75}
            style={[
              styles.exportBtn,
              {
                backgroundColor: cardBg,
                borderColor: colors.border,
              },
            ]}
          >
            {exporting ? (
              <ActivityIndicator size="small" color={colors.primary} />
            ) : (
              <MaterialCommunityIcons name="download-outline" size={20} color={colors.text} />
            )}
          </TouchableOpacity>
        </View>

        {/* Custom Month Range Chip when CUSTOM period is active */}
        {period === 'CUSTOM' && (
          <TouchableOpacity
            onPress={openMonthRangePicker}
            activeOpacity={0.75}
            style={[
              styles.customRangeBar,
              { backgroundColor: cardBg, borderColor: colors.primary },
            ]}
          >
            <MaterialCommunityIcons name="calendar-month-outline" size={18} color={colors.primary} />
            <Text style={[styles.customRangeText, { color: colors.text }]}>
              {customMonths?.start && customMonths?.end
                ? `${formatYmLabel(customMonths.start)}  →  ${formatYmLabel(customMonths.end)}`
                : 'Tap to select Start & End Month (max 12 mo)'}
            </Text>
            <MaterialCommunityIcons name="pencil-outline" size={16} color={colors.textSecondary} />
          </TouchableOpacity>
        )}

        {/* 2. Horizontal Month Pill Strip */}
        {months.length > 0 && (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.monthStrip}
          >
            <TouchableOpacity
              onPress={() => setSelectedMonth('ALL')}
              activeOpacity={0.75}
              style={[
                styles.monthPill,
                {
                  backgroundColor: isAllMonths ? colors.primary : cardBg,
                  borderColor: isAllMonths ? colors.primary : colors.border,
                },
              ]}
            >
              <Text
                style={[
                  styles.monthPillText,
                  { color: isAllMonths ? '#ffffff' : colors.text },
                ]}
              >
                All ({months.length}m)
              </Text>
            </TouchableOpacity>

            {months.map((m) => {
              const active = selectedMonth === m.key;
              const isCur = m.key === currentMonthKey;
              return (
                <TouchableOpacity
                  key={m.key}
                  onPress={() => setSelectedMonth(m.key)}
                  activeOpacity={0.75}
                  style={[
                    styles.monthPill,
                    {
                      backgroundColor: active ? colors.primary : cardBg,
                      borderColor: active
                        ? colors.primary
                        : isCur
                          ? colors.primary
                          : colors.border,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.monthPillText,
                      {
                        color: active
                          ? '#ffffff'
                          : isCur
                            ? colors.primary
                            : colors.text,
                      },
                    ]}
                  >
                    {m.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        )}

        {loading && !reportData ? (
          <View style={styles.loaderBox}>
            <ActivityIndicator size="large" color={colors.primary} />
            <Text style={[styles.loaderText, { color: colors.textSecondary }]}>
              Loading Cash Flow Ledger...
            </Text>
          </View>
        ) : (
          <>
            {/* 3. Summary KPI Grid (INR ₹ Only, Strictly Green / Red) */}
            <View style={styles.kpiGrid}>
              {!isCustomerFiltered && (
                <View style={[styles.kpiCard, { backgroundColor: cardBg, borderColor: colors.border }]}>
                  <Text style={[styles.kpiLabel, { color: colors.textSecondary }]}>
                    OPENING BALANCE
                  </Text>
                  <Text
                    style={[
                      styles.kpiValue,
                      { color: getAmountColor(activeMetrics.openingTotal) },
                    ]}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                  >
                    {formatINR(activeMetrics.openingTotal, true)}
                  </Text>
                  <Text style={[styles.kpiSub, { color: colors.textSecondary }]} numberOfLines={1}>
                    Bank {formatCompactINR(activeMetrics.openingBank)} • Cash{' '}
                    {formatCompactINR(activeMetrics.openingCash)}
                  </Text>
                </View>
              )}

              {!isCustomerFiltered && (
                <View style={[styles.kpiCard, { backgroundColor: cardBg, borderColor: colors.border }]}>
                  <Text style={[styles.kpiLabel, { color: colors.textSecondary }]}>
                    CLOSING BALANCE
                  </Text>
                  <Text
                    style={[
                      styles.kpiValue,
                      { color: getAmountColor(activeMetrics.closingTotal) },
                    ]}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                  >
                    {formatINR(activeMetrics.closingTotal, true)}
                  </Text>
                  <Text style={[styles.kpiSub, { color: colors.textSecondary }]} numberOfLines={1}>
                    Bank {formatCompactINR(activeMetrics.closingBank)} • Cash{' '}
                    {formatCompactINR(activeMetrics.closingCash)}
                  </Text>
                </View>
              )}

              <View style={[styles.kpiCard, { backgroundColor: cardBg, borderColor: colors.border }]}>
                <View style={styles.kpiTopRow}>
                  <Text style={[styles.kpiLabel, { color: colors.textSecondary }]}>
                    RECEIPTS
                  </Text>
                  <Text style={[styles.kpiBadge, { color: greenColor }]}>
                    {reportData?.counts?.receiptPayments || 0} txns
                  </Text>
                </View>
                <Text
                  style={[styles.kpiValue, { color: getAmountColor(activeMetrics.totalReceipts) }]}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                >
                  {formatINR(activeMetrics.totalReceipts, true)}
                </Text>
                <Text style={[styles.kpiSub, { color: colors.textSecondary }]} numberOfLines={1}>
                  {reportData?.counts?.receiptCustomers || 0} customers •{' '}
                  {reportData?.counts?.receiptOrders || 0} orders
                </Text>
              </View>

              <View style={[styles.kpiCard, { backgroundColor: cardBg, borderColor: colors.border }]}>
                <View style={styles.kpiTopRow}>
                  <Text style={[styles.kpiLabel, { color: colors.textSecondary }]}>
                    FACTORY PAYMENTS
                  </Text>
                  <Text style={[styles.kpiBadge, { color: redColor }]}>
                    {reportData?.counts?.factoryPayments || 0} txns
                  </Text>
                </View>
                <Text
                  style={[
                    styles.kpiValue,
                    { color: getAmountColor(activeMetrics.factoryPaymentsTotal, true) },
                  ]}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                >
                  {formatINR(activeMetrics.factoryPaymentsTotal, true)}
                </Text>
                <Text style={[styles.kpiSub, { color: colors.textSecondary }]} numberOfLines={1}>
                  {reportData?.counts?.paymentCustomers || 0} customers •{' '}
                  {reportData?.counts?.paymentOrders || 0} orders
                </Text>
              </View>

              <View style={[styles.kpiCard, { backgroundColor: cardBg, borderColor: colors.border }]}>
                <View style={styles.kpiTopRow}>
                  <Text style={[styles.kpiLabel, { color: colors.textSecondary }]}>
                    LOGISTIC PAYMENTS
                  </Text>
                  <Text style={[styles.kpiBadge, { color: redColor }]}>
                    {reportData?.counts?.logisticsPayments || 0} txns
                  </Text>
                </View>
                <Text
                  style={[
                    styles.kpiValue,
                    { color: getAmountColor(activeMetrics.logisticsPaymentsTotal, true) },
                  ]}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                >
                  {formatINR(activeMetrics.logisticsPaymentsTotal, true)}
                </Text>
                <Text style={[styles.kpiSub, { color: colors.textSecondary }]} numberOfLines={1}>
                  {reportData?.counts?.logisticsCustomers || 0} customers •{' '}
                  {reportData?.counts?.logisticsOrders || 0} orders
                </Text>
              </View>

              {/* Full-width Net Cash Flow Card */}
              <View
                style={[
                  styles.kpiCardFull,
                  { backgroundColor: cardBg, borderColor: colors.border },
                ]}
              >
                <View>
                  <Text style={[styles.kpiLabel, { color: colors.textSecondary }]}>
                    NET CASH FLOW
                  </Text>
                  <Text style={[styles.kpiSub, { color: colors.textTertiary, marginTop: 2 }]}>
                    Receipts minus Factory & Logistic Payments
                  </Text>
                </View>
                <Text
                  style={[
                    styles.kpiValueLarge,
                    { color: getAmountColor(activeMetrics.netCashFlow) },
                  ]}
                >
                  {activeMetrics.netCashFlow > 0 ? '+' : ''}
                  {formatINR(activeMetrics.netCashFlow, true)}
                </Text>
              </View>
            </View>

            {/* 4. Search Input */}
            <View style={styles.searchWrap}>
              <AppTextInput
                value={searchQuery}
                onChangeText={setSearchQuery}
                placeholder="Search customer or order..."
                icon="magnify"
              />
            </View>

            {/* 5. Collapsible Cash Flow Statement Cards */}
            <View style={[styles.statementCard, { backgroundColor: cardBg, borderColor: colors.border }]}>
              {/* Opening Balance Section */}
              {!isCustomerFiltered && (
                <View style={[styles.sectionBlock, { borderBottomColor: colors.border }]}>
                  <TouchableOpacity
                    onPress={() => toggleSection('opening')}
                    activeOpacity={0.7}
                    style={[
                      styles.sectionHeader,
                      { backgroundColor: colors.surfaceSecondary },
                    ]}
                  >
                    <View style={styles.sectionTitleRow}>
                      <MaterialCommunityIcons
                        name={expandedSections.opening ? 'chevron-down' : 'chevron-right'}
                        size={18}
                        color={colors.textSecondary}
                      />
                      <Text style={[styles.sectionTitle, { color: colors.text }]}>
                        Opening Balance
                      </Text>
                    </View>
                    <Text
                      style={[
                        styles.sectionAmount,
                        { color: getAmountColor(activeMetrics.openingTotal) },
                      ]}
                    >
                      {formatINR(activeMetrics.openingTotal, true)}
                    </Text>
                  </TouchableOpacity>

                  {expandedSections.opening && (
                    <View style={styles.sectionBody}>
                      <View style={[styles.leafRow, { borderTopColor: colors.border }]}>
                        <Text style={[styles.leafLabel, { color: colors.textSecondary }]}>
                          Bank Account
                        </Text>
                        <Text
                          style={[
                            styles.leafAmount,
                            { color: getAmountColor(activeMetrics.openingBank) },
                          ]}
                        >
                          {formatINR(activeMetrics.openingBank, true)}
                        </Text>
                      </View>
                      <View style={[styles.leafRow, { borderTopColor: colors.border }]}>
                        <Text style={[styles.leafLabel, { color: colors.textSecondary }]}>
                          Cash in Hand
                        </Text>
                        <Text
                          style={[
                            styles.leafAmount,
                            { color: getAmountColor(activeMetrics.openingCash) },
                          ]}
                        >
                          {formatINR(activeMetrics.openingCash, true)}
                        </Text>
                      </View>
                    </View>
                  )}
                </View>
              )}

              {/* Customer Receipts Section */}
              <View style={[styles.sectionBlock, { borderBottomColor: colors.border }]}>
                <TouchableOpacity
                  onPress={() => toggleSection('receipts')}
                  activeOpacity={0.7}
                  style={[
                    styles.sectionHeader,
                    { backgroundColor: colors.surfaceSecondary },
                  ]}
                >
                  <View style={styles.sectionTitleRow}>
                    <MaterialCommunityIcons
                      name={expandedSections.receipts ? 'chevron-down' : 'chevron-right'}
                      size={18}
                      color={colors.textSecondary}
                    />
                    <Text style={[styles.sectionTitle, { color: colors.text }]}>
                      Customer Receipts
                    </Text>
                  </View>
                  <Text
                    style={[
                      styles.sectionAmount,
                      { color: getAmountColor(activeMetrics.totalReceipts) },
                    ]}
                  >
                    {formatINR(activeMetrics.totalReceipts, true)}
                  </Text>
                </TouchableOpacity>

                {expandedSections.receipts && (
                  <View style={styles.sectionBody}>
                    {receiptGroups.length === 0 ? (
                      <Text style={[styles.emptyRowText, { color: colors.textTertiary }]}>
                        No receipts in this period
                      </Text>
                    ) : (
                      receiptGroups.map((cg) => {
                        const partyKey = `rec_${cg.CustomerId}`;
                        const isOpen = Boolean(expandedParties[partyKey]);
                        return (
                          <View key={partyKey}>
                            <TouchableOpacity
                              onPress={() => toggleParty(partyKey)}
                              activeOpacity={0.7}
                              style={[styles.partyRow, { borderTopColor: colors.border }]}
                            >
                              <View style={styles.partyLeft}>
                                <MaterialCommunityIcons
                                  name={isOpen ? 'chevron-down' : 'chevron-right'}
                                  size={16}
                                  color={colors.textTertiary}
                                />
                                <Text
                                  style={[styles.partyName, { color: colors.text }]}
                                  numberOfLines={1}
                                >
                                  {cg.CustomerName}
                                </Text>
                              </View>
                              <TouchableOpacity
                                onPress={() =>
                                  openDrilldown({
                                    title: cg.CustomerName,
                                    paymentType: 'CUSTOMER',
                                    customerId: cg.CustomerId,
                                  })
                                }
                              >
                                <Text
                                  style={[
                                    styles.partyAmount,
                                    { color: getAmountColor(cg.activeAmount) },
                                  ]}
                                >
                                  {formatINR(cg.activeAmount)}
                                </Text>
                              </TouchableOpacity>
                            </TouchableOpacity>

                            {isOpen &&
                              cg.orders.map((ord) => (
                                <TouchableOpacity
                                  key={`rec_ord_${ord.OrderId}`}
                                  onPress={() =>
                                    openDrilldown({
                                      title: `${ord.OrderCode} • ${cg.CustomerName}`,
                                      paymentType: 'CUSTOMER',
                                      customerId: cg.CustomerId,
                                      orderId: ord.OrderId,
                                    })
                                  }
                                  activeOpacity={0.7}
                                  style={[styles.orderRow, { borderTopColor: colors.border }]}
                                >
                                  <Text style={[styles.orderCode, { color: colors.textSecondary }]}>
                                    {ord.OrderCode}
                                  </Text>
                                  <View style={styles.orderRight}>
                                    <Text
                                      style={[
                                        styles.leafAmount,
                                        { color: getAmountColor(ord.activeAmount) },
                                      ]}
                                    >
                                      {formatINR(ord.activeAmount)}
                                    </Text>
                                    <MaterialCommunityIcons
                                      name="chevron-right"
                                      size={14}
                                      color={colors.textTertiary}
                                    />
                                  </View>
                                </TouchableOpacity>
                              ))}
                          </View>
                        );
                      })
                    )}
                  </View>
                )}
              </View>

              {/* Factory Payments Section */}
              <View style={[styles.sectionBlock, { borderBottomColor: colors.border }]}>
                <TouchableOpacity
                  onPress={() => toggleSection('payments')}
                  activeOpacity={0.7}
                  style={[
                    styles.sectionHeader,
                    { backgroundColor: colors.surfaceSecondary },
                  ]}
                >
                  <View style={styles.sectionTitleRow}>
                    <MaterialCommunityIcons
                      name={expandedSections.payments ? 'chevron-down' : 'chevron-right'}
                      size={18}
                      color={colors.textSecondary}
                    />
                    <Text style={[styles.sectionTitle, { color: colors.text }]}>
                      Factory Payments
                    </Text>
                  </View>
                  <Text
                    style={[
                      styles.sectionAmount,
                      { color: getAmountColor(activeMetrics.factoryPaymentsTotal, true) },
                    ]}
                  >
                    {formatINR(activeMetrics.factoryPaymentsTotal, true)}
                  </Text>
                </TouchableOpacity>

                {expandedSections.payments && (
                  <View style={styles.sectionBody}>
                    {paymentGroups.length === 0 ? (
                      <Text style={[styles.emptyRowText, { color: colors.textTertiary }]}>
                        No factory payments in this period
                      </Text>
                    ) : (
                      paymentGroups.map((cg) => {
                        const partyKey = `pay_${cg.CustomerId}`;
                        const isOpen = Boolean(expandedParties[partyKey]);
                        return (
                          <View key={partyKey}>
                            <TouchableOpacity
                              onPress={() => toggleParty(partyKey)}
                              activeOpacity={0.7}
                              style={[styles.partyRow, { borderTopColor: colors.border }]}
                            >
                              <View style={styles.partyLeft}>
                                <MaterialCommunityIcons
                                  name={isOpen ? 'chevron-down' : 'chevron-right'}
                                  size={16}
                                  color={colors.textTertiary}
                                />
                                <Text
                                  style={[styles.partyName, { color: colors.text }]}
                                  numberOfLines={1}
                                >
                                  {cg.CustomerName}
                                </Text>
                              </View>
                              <TouchableOpacity
                                onPress={() =>
                                  openDrilldown({
                                    title: cg.CustomerName,
                                    paymentType: 'FACTORY',
                                    customerId: cg.CustomerId,
                                  })
                                }
                              >
                                <Text
                                  style={[
                                    styles.partyAmount,
                                    { color: getAmountColor(cg.activeAmount, true) },
                                  ]}
                                >
                                  {formatINR(cg.activeAmount)}
                                </Text>
                              </TouchableOpacity>
                            </TouchableOpacity>

                            {isOpen &&
                              cg.orders.map((ord) => (
                                <TouchableOpacity
                                  key={`pay_ord_${ord.OrderId}`}
                                  onPress={() =>
                                    openDrilldown({
                                      title: `${ord.OrderCode} • ${cg.CustomerName}`,
                                      paymentType: 'FACTORY',
                                      customerId: cg.CustomerId,
                                      orderId: ord.OrderId,
                                    })
                                  }
                                  activeOpacity={0.7}
                                  style={[styles.orderRow, { borderTopColor: colors.border }]}
                                >
                                  <Text style={[styles.orderCode, { color: colors.textSecondary }]}>
                                    {ord.OrderCode}
                                  </Text>
                                  <View style={styles.orderRight}>
                                    <Text
                                      style={[
                                        styles.leafAmount,
                                        { color: getAmountColor(ord.activeAmount, true) },
                                      ]}
                                    >
                                      {formatINR(ord.activeAmount)}
                                    </Text>
                                    <MaterialCommunityIcons
                                      name="chevron-right"
                                      size={14}
                                      color={colors.textTertiary}
                                    />
                                  </View>
                                </TouchableOpacity>
                              ))}
                          </View>
                        );
                      })
                    )}
                  </View>
                )}
              </View>

              {/* Logistic Payments Section */}
              <View style={[styles.sectionBlock, { borderBottomColor: colors.border }]}>
                <TouchableOpacity
                  onPress={() => toggleSection('logistics')}
                  activeOpacity={0.7}
                  style={[
                    styles.sectionHeader,
                    { backgroundColor: colors.surfaceSecondary },
                  ]}
                >
                  <View style={styles.sectionTitleRow}>
                    <MaterialCommunityIcons
                      name={expandedSections.logistics ? 'chevron-down' : 'chevron-right'}
                      size={18}
                      color={colors.textSecondary}
                    />
                    <Text style={[styles.sectionTitle, { color: colors.text }]}>
                      Logistic Payments
                    </Text>
                  </View>
                  <Text
                    style={[
                      styles.sectionAmount,
                      { color: getAmountColor(activeMetrics.logisticsPaymentsTotal, true) },
                    ]}
                  >
                    {formatINR(activeMetrics.logisticsPaymentsTotal, true)}
                  </Text>
                </TouchableOpacity>

                {expandedSections.logistics && (
                  <View style={styles.sectionBody}>
                    {logisticsGroups.length === 0 ? (
                      <Text style={[styles.emptyRowText, { color: colors.textTertiary }]}>
                        No logistic payments in this period
                      </Text>
                    ) : (
                      logisticsGroups.map((cg) => {
                        const partyKey = `log_${cg.CustomerId}`;
                        const isOpen = Boolean(expandedParties[partyKey]);
                        return (
                          <View key={partyKey}>
                            <TouchableOpacity
                              onPress={() => toggleParty(partyKey)}
                              activeOpacity={0.7}
                              style={[styles.partyRow, { borderTopColor: colors.border }]}
                            >
                              <View style={styles.partyLeft}>
                                <MaterialCommunityIcons
                                  name={isOpen ? 'chevron-down' : 'chevron-right'}
                                  size={16}
                                  color={colors.textTertiary}
                                />
                                <Text
                                  style={[styles.partyName, { color: colors.text }]}
                                  numberOfLines={1}
                                >
                                  {cg.CustomerName}
                                </Text>
                              </View>
                              <TouchableOpacity
                                onPress={() =>
                                  openDrilldown({
                                    title: cg.CustomerName,
                                    paymentType: 'LOGISTICS',
                                    customerId: cg.CustomerId,
                                  })
                                }
                              >
                                <Text
                                  style={[
                                    styles.partyAmount,
                                    { color: getAmountColor(cg.activeAmount, true) },
                                  ]}
                                >
                                  {formatINR(cg.activeAmount)}
                                </Text>
                              </TouchableOpacity>
                            </TouchableOpacity>

                            {isOpen &&
                              cg.orders.map((ord) => (
                                <TouchableOpacity
                                  key={`log_ord_${ord.OrderId}`}
                                  onPress={() =>
                                    openDrilldown({
                                      title: `${ord.OrderCode} • ${cg.CustomerName}`,
                                      paymentType: 'LOGISTICS',
                                      customerId: cg.CustomerId,
                                      orderId: ord.OrderId,
                                    })
                                  }
                                  activeOpacity={0.7}
                                  style={[styles.orderRow, { borderTopColor: colors.border }]}
                                >
                                  <Text style={[styles.orderCode, { color: colors.textSecondary }]}>
                                    {ord.OrderCode}
                                  </Text>
                                  <View style={styles.orderRight}>
                                    <Text
                                      style={[
                                        styles.leafAmount,
                                        { color: getAmountColor(ord.activeAmount, true) },
                                      ]}
                                    >
                                      {formatINR(ord.activeAmount)}
                                    </Text>
                                    <MaterialCommunityIcons
                                      name="chevron-right"
                                      size={14}
                                      color={colors.textTertiary}
                                    />
                                  </View>
                                </TouchableOpacity>
                              ))}
                          </View>
                        );
                      })
                    )}
                  </View>
                )}
              </View>

              {/* Net Cash Flow Row */}
              <View
                style={[
                  styles.sectionHeader,
                  {
                    backgroundColor: colors.surfaceSecondary,
                    borderBottomWidth: !isCustomerFiltered ? 1 : 0,
                    borderBottomColor: colors.border,
                  },
                ]}
              >
                <Text style={[styles.sectionTitle, { color: colors.text, marginLeft: 4 }]}>
                  Net Cash Flow
                </Text>
                <Text
                  style={[
                    styles.sectionAmount,
                    { color: getAmountColor(activeMetrics.netCashFlow) },
                  ]}
                >
                  {formatINR(activeMetrics.netCashFlow, true)}
                </Text>
              </View>

              {/* Closing Balance Section */}
              {!isCustomerFiltered && (
                <View style={styles.sectionBlockLast}>
                  <TouchableOpacity
                    onPress={() => toggleSection('closing')}
                    activeOpacity={0.7}
                    style={[
                      styles.sectionHeader,
                      { backgroundColor: isDark ? 'rgba(245, 158, 11, 0.14)' : '#fffbeb' },
                    ]}
                  >
                    <View style={styles.sectionTitleRow}>
                      <MaterialCommunityIcons
                        name={expandedSections.closing ? 'chevron-down' : 'chevron-right'}
                        size={18}
                        color={colors.textSecondary}
                      />
                      <Text style={[styles.sectionTitle, { color: colors.text }]}>
                        Closing Balance
                      </Text>
                    </View>
                    <Text
                      style={[
                        styles.sectionAmount,
                        { color: getAmountColor(activeMetrics.closingTotal) },
                      ]}
                    >
                      {formatINR(activeMetrics.closingTotal, true)}
                    </Text>
                  </TouchableOpacity>

                  {expandedSections.closing && (
                    <View style={styles.sectionBody}>
                      <View style={[styles.leafRow, { borderTopColor: colors.border }]}>
                        <Text style={[styles.leafLabel, { color: colors.textSecondary }]}>
                          Closing Bank Balance
                        </Text>
                        <Text
                          style={[
                            styles.leafAmount,
                            { color: getAmountColor(activeMetrics.closingBank) },
                          ]}
                        >
                          {formatINR(activeMetrics.closingBank, true)}
                        </Text>
                      </View>
                      <View style={[styles.leafRow, { borderTopColor: colors.border }]}>
                        <Text style={[styles.leafLabel, { color: colors.textSecondary }]}>
                          Closing Cash Balance
                        </Text>
                        <Text
                          style={[
                            styles.leafAmount,
                            { color: getAmountColor(activeMetrics.closingCash) },
                          ]}
                        >
                          {formatINR(activeMetrics.closingCash, true)}
                        </Text>
                      </View>
                    </View>
                  )}
                </View>
              )}
            </View>
          </>
        )}
      </ScrollView>

      {/* Custom Month Range Picker Modal */}
      <Modal
        visible={monthPickerVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setMonthPickerVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.modalCard, { backgroundColor: cardBg, borderColor: colors.border }]}>
            <View style={[styles.modalHeader, { borderBottomColor: colors.border }]}>
              <Text style={[styles.modalTitle, { color: colors.text }]}>
                Select Month Range (Max 12 mo)
              </Text>
              <TouchableOpacity onPress={() => setMonthPickerVisible(false)}>
                <MaterialCommunityIcons name="close" size={22} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            <View style={styles.yearNav}>
              <TouchableOpacity
                onPress={() => setPickerYear((y) => y - 1)}
                style={[styles.yearBtn, { borderColor: colors.border }]}
              >
                <MaterialCommunityIcons name="chevron-left" size={22} color={colors.text} />
              </TouchableOpacity>
              <Text style={[styles.yearLabel, { color: colors.text }]}>{pickerYear}</Text>
              <TouchableOpacity
                onPress={() => setPickerYear((y) => y + 1)}
                style={[styles.yearBtn, { borderColor: colors.border }]}
              >
                <MaterialCommunityIcons name="chevron-right" size={22} color={colors.text} />
              </TouchableOpacity>
            </View>

            <View style={styles.monthGrid}>
              {MONTH_SHORT.map((mName, idx) => {
                const ym = `${pickerYear}-${pad2(idx + 1)}`;
                const isStart = draftStart === ym;
                const isEnd = draftEnd === ym;
                const inRange =
                  draftStart &&
                  draftEnd &&
                  ymToIndex(ym) > ymToIndex(draftStart) &&
                  ymToIndex(ym) < ymToIndex(draftEnd);

                return (
                  <TouchableOpacity
                    key={ym}
                    onPress={() => handleMonthTap(ym)}
                    activeOpacity={0.75}
                    style={[
                      styles.monthCell,
                      {
                        backgroundColor:
                          isStart || isEnd
                            ? colors.primary
                            : inRange
                              ? colors.primaryLight
                              : colors.surfaceSecondary,
                        borderColor: isStart || isEnd ? colors.primary : colors.border,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.monthCellText,
                        {
                          color:
                            isStart || isEnd
                              ? '#ffffff'
                              : inRange
                                ? colors.primary
                                : colors.text,
                        },
                      ]}
                    >
                      {mName}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <Text style={[styles.rangeSummaryText, { color: colors.textSecondary }]}>
              {draftStart
                ? `${formatYmLabel(draftStart)}  →  ${formatYmLabel(draftEnd || draftStart)}`
                : 'Tap start month, then end month'}
            </Text>

            <View style={styles.modalActions}>
              <TouchableOpacity
                onPress={() => setMonthPickerVisible(false)}
                style={[styles.modalBtnSecondary, { borderColor: colors.border }]}
              >
                <Text style={[styles.modalBtnSecondaryText, { color: colors.text }]}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={applyCustomMonthRange}
                style={[styles.modalBtnPrimary, { backgroundColor: colors.primary }]}
              >
                <Text style={styles.modalBtnPrimaryText}>Apply Range</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Transaction Drill-Down Bottom Sheet Modal */}
      <Modal
        visible={Boolean(drilldown)}
        transparent
        animationType="slide"
        onRequestClose={() => setDrilldown(null)}
      >
        <View style={styles.sheetOverlay}>
          <View style={[styles.sheetCard, { backgroundColor: cardBg, borderColor: colors.border }]}>
            <View style={[styles.modalHeader, { borderBottomColor: colors.border }]}>
              <View style={{ flex: 1, paddingRight: 12 }}>
                <Text style={[styles.modalTitle, { color: colors.text }]} numberOfLines={1}>
                  {drilldown?.title || 'Transactions'}
                </Text>
                <Text style={[styles.sheetSub, { color: colors.textSecondary }]}>
                  {drilldown?.paymentType === 'CUSTOMER'
                    ? 'Customer Receipts'
                    : drilldown?.paymentType === 'LOGISTICS'
                      ? 'Logistic Payments'
                      : 'Factory Payments'} •{' '}
                  {drilldown?.periodLabel} ({drilldown?.transactions?.length || 0})
                </Text>
              </View>
              <TouchableOpacity onPress={() => setDrilldown(null)}>
                <MaterialCommunityIcons name="close" size={22} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            <ScrollView style={styles.sheetScroll} showsVerticalScrollIndicator={false}>
              {(drilldown?.transactions || []).map((t) => {
                const pType = String(t.PaymentType || '').toUpperCase();
                const isCustomer = pType === 'CUSTOMER';
                const prefix = isCustomer ? 'CP' : (pType === 'LOGISTICS' ? 'LP' : 'FP');
                const receiptLink = resolveFileUrl(t.ReceiptURL);

                return (
                  <View
                    key={t.PaymentId}
                    style={[styles.txnCard, { borderColor: colors.border, backgroundColor: colors.background }]}
                  >
                    <View style={styles.txnTopRow}>
                      <View style={styles.txnLeft}>
                        <Text style={[styles.txnRef, { color: colors.text }]}>
                          {prefix}-{String(t.PaymentId).padStart(2, '0')} • {t.OrderCode}
                        </Text>
                        <Text style={[styles.txnMeta, { color: colors.textSecondary }]}>
                          {formatDisplayDate(t.PaymentDate)} • {t.PaymentMode || 'Bank Transfer'}
                          {t.AccountType ? ` (${t.AccountType})` : ''}
                        </Text>
                        {!isCustomer && t.FactoryName ? (
                          <Text style={[styles.txnMeta, { color: colors.textTertiary }]}>
                            Factory: {t.FactoryName}
                          </Text>
                        ) : null}
                      </View>

                      <View style={styles.txnRight}>
                        <Text
                          style={[
                            styles.txnAmountINR,
                            { color: isCustomer ? greenColor : redColor },
                          ]}
                        >
                          {formatINR(t.AmountINR, true)}
                        </Text>
                        <Text style={[styles.txnAmountRMB, { color: colors.textSecondary }]}>
                          {formatRMB(t.AmountRMB)}
                        </Text>
                      </View>
                    </View>

                    {receiptLink && (
                      <TouchableOpacity
                        onPress={() => Linking.openURL(receiptLink)}
                        style={styles.receiptLinkBtn}
                      >
                        <MaterialCommunityIcons
                          name="file-document-outline"
                          size={14}
                          color={colors.primary}
                        />
                        <Text style={[styles.receiptLinkText, { color: colors.primary }]}>
                          View Receipt
                        </Text>
                      </TouchableOpacity>
                    )}
                  </View>
                );
              })}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  scrollContent: {
    padding: 12,
    paddingBottom: 28,
    gap: 12,
  },
  filterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  filterCol: {
    flex: 1,
  },
  exportBtn: {
    width: 48,
    height: 48,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  customRangeBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
    gap: 8,
  },
  customRangeText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '600',
  },
  monthStrip: {
    gap: 8,
    paddingVertical: 2,
  },
  monthPill: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 20,
    borderWidth: 1,
  },
  monthPillText: {
    fontSize: 12,
    fontWeight: '700',
  },
  loaderBox: {
    paddingVertical: 64,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  loaderText: {
    fontSize: 13,
    fontWeight: '600',
  },
  kpiGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  kpiCard: {
    width: '48.4%',
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    gap: 4,
  },
  kpiCardFull: {
    width: '100%',
    padding: 14,
    borderRadius: 12,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  kpiTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  kpiLabel: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.6,
  },
  kpiBadge: {
    fontSize: 10,
    fontWeight: '700',
  },
  kpiValue: {
    fontSize: 17,
    fontWeight: '800',
    marginTop: 2,
  },
  kpiValueLarge: {
    fontSize: 18,
    fontWeight: '800',
  },
  kpiSub: {
    fontSize: 11,
    fontWeight: '500',
  },
  searchWrap: {
    marginTop: 2,
  },
  statementCard: {
    borderRadius: 12,
    borderWidth: 1,
    overflow: 'hidden',
  },
  sectionBlock: {
    borderBottomWidth: 1,
  },
  sectionBlockLast: {},
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 12,
  },
  sectionTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  sectionTitle: {
    fontSize: 14,
    fontWeight: '700',
  },
  sectionAmount: {
    fontSize: 14,
    fontWeight: '800',
  },
  sectionBody: {},
  leafRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingLeft: 34,
    paddingRight: 14,
    paddingVertical: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  leafLabel: {
    fontSize: 13,
    fontWeight: '500',
  },
  leafAmount: {
    fontSize: 13,
    fontWeight: '700',
  },
  partyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingLeft: 20,
    paddingRight: 14,
    paddingVertical: 11,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  partyLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flex: 1,
    paddingRight: 8,
  },
  partyName: {
    fontSize: 13,
    fontWeight: '600',
    flex: 1,
  },
  partyAmount: {
    fontSize: 13,
    fontWeight: '700',
  },
  orderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingLeft: 44,
    paddingRight: 12,
    paddingVertical: 9,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  orderCode: {
    fontSize: 12.5,
    fontWeight: '600',
  },
  orderRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  emptyRowText: {
    fontSize: 12.5,
    textAlign: 'center',
    paddingVertical: 14,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  modalCard: {
    width: '100%',
    borderRadius: 16,
    borderWidth: 1,
    overflow: 'hidden',
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
  },
  modalTitle: {
    fontSize: 15,
    fontWeight: '700',
  },
  yearNav: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingTop: 14,
    paddingBottom: 10,
  },
  yearBtn: {
    width: 34,
    height: 34,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  yearLabel: {
    fontSize: 16,
    fontWeight: '800',
  },
  monthGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingHorizontal: 14,
    gap: 8,
    justifyContent: 'space-between',
  },
  monthCell: {
    width: '23%',
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
  },
  monthCellText: {
    fontSize: 13,
    fontWeight: '700',
  },
  rangeSummaryText: {
    textAlign: 'center',
    fontSize: 12.5,
    fontWeight: '600',
    marginTop: 14,
    marginBottom: 8,
  },
  modalActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
    padding: 14,
  },
  modalBtnSecondary: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
  },
  modalBtnSecondaryText: {
    fontSize: 13,
    fontWeight: '600',
  },
  modalBtnPrimary: {
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 10,
  },
  modalBtnPrimaryText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '700',
  },
  sheetOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'flex-end',
  },
  sheetCard: {
    maxHeight: '78%',
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    borderWidth: 1,
  },
  sheetSub: {
    fontSize: 12,
    marginTop: 2,
  },
  sheetScroll: {
    padding: 14,
  },
  txnCard: {
    padding: 12,
    borderRadius: 10,
    borderWidth: 1,
    marginBottom: 10,
  },
  txnTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 10,
  },
  txnLeft: {
    flex: 1,
    gap: 2,
  },
  txnRight: {
    alignItems: 'flex-end',
    gap: 2,
  },
  txnRef: {
    fontSize: 13,
    fontWeight: '700',
  },
  txnMeta: {
    fontSize: 11.5,
  },
  txnAmountINR: {
    fontSize: 14,
    fontWeight: '800',
  },
  txnAmountRMB: {
    fontSize: 11.5,
    fontWeight: '600',
  },
  receiptLinkBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 8,
    alignSelf: 'flex-start',
  },
  receiptLinkText: {
    fontSize: 12,
    fontWeight: '600',
  },
});
