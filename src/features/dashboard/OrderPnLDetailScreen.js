import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  RefreshControl,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAppTheme } from '../../theme/ThemeContext';
import AppStatusBadge from '../../common/components/AppStatusBadge';
import { showToast } from '../../common/components/AppToast';
import dashboardService from '../../api/dashboardService';

const formatCurrency = (val, sym = '¥') => {
  const num = Number(val || 0);
  const exact = Math.round(num * 100) / 100;
  const hasDecimals = Math.abs(exact % 1) > 0;
  return `${sym} ${exact.toLocaleString('en-US', {
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: 2,
  })}`;
};

const formatINR = (val) => {
  const num = Number(val || 0);
  const exact = Math.round(num * 100) / 100;
  const hasDecimals = Math.abs(exact % 1) > 0;
  return `₹ ${exact.toLocaleString('en-IN', {
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: 2,
  })}`;
};

const COST_PALETTE = [
  '#3b82f6',
  '#10b981',
  '#f59e0b',
  '#ec4899',
  '#8b5cf6',
  '#06b6d4',
  '#ef4444',
  '#14b8a6',
  '#6366f1',
];

const getFactoryPaymentStatus = (f) => {
  const cost = f.FactoryCost_RMB || 0;
  const paid = f.PaidToDate_RMB || 0;
  const advDue = f.AdvanceDue_RMB || 0;

  if (paid >= cost && cost > 0) return { label: 'Fully paid', type: 'success' };
  if (paid >= advDue && advDue > 0) return { label: 'Advance paid', type: 'teal' };
  if (paid > 0) return { label: 'Partly paid', type: 'warning' };
  return { label: 'Advance pending', type: 'error' };
};

export default function OrderPnLDetailScreen({ route, navigation }) {
  const { colors, isDark } = useAppTheme();
  const orderCode = route.params?.orderCode || route.params?.initialOrder?.OrderCode;
  const initialOrder = route.params?.initialOrder || null;

  const [order, setOrder] = useState(initialOrder);
  const [loading, setLoading] = useState(!initialOrder?.Factories);
  const [refreshing, setRefreshing] = useState(false);
  const [currency, setCurrency] = useState('RMB');
  const [exporting, setExporting] = useState(false);
  const [expandedFactories, setExpandedFactories] = useState({});
  const [activeChartTab, setActiveChartTab] = useState('profit'); // 'profit' | 'cost' | 'payment'
  const [showAllChartRows, setShowAllChartRows] = useState(false);

  const fetchOrderPnL = useCallback(
    async (silent = false) => {
      if (!orderCode) return;
      if (!silent) setLoading(true);
      try {
        const res = await dashboardService.getOrderPnL(orderCode);
        const orderData = res?.order || res;
        if (orderData) setOrder(orderData);
      } catch (err) {
        console.warn('[OrderPnLDetailScreen] Failed to load order P&L:', err.message);
        showToast.error(`Failed to load P&L for ${orderCode}`);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [orderCode]
  );

  useEffect(() => {
    fetchOrderPnL();
  }, [fetchOrderPnL]);

  const onRefresh = () => {
    setRefreshing(true);
    fetchOrderPnL(true);
  };

  const handleExport = useCallback(async () => {
    if (!orderCode || exporting) return;
    setExporting(true);
    try {
      await dashboardService.exportOrderPnL(orderCode);
      showToast.success(`P&L report for ${orderCode} exported!`);
    } catch (err) {
      showToast.error(err.message || `Failed to export P&L for ${orderCode}`);
    } finally {
      setExporting(false);
    }
  }, [orderCode, exporting]);

  useEffect(() => {
    const titleText = order?.OrderCode
      ? `${order.OrderCode}${order.CustomerName ? ` · ${order.CustomerName}` : ''}`
      : (orderCode || 'Order P&L');
    const hasExRate = Boolean(order?.HasExchangeRate && order?.ExchangeRate);

    navigation.setOptions({
      headerTitle: () => (
        <View style={{ maxWidth: 185 }}>
          <Text
            style={{ fontFamily: 'Inter-Bold', fontSize: 15, color: colors.text }}
            numberOfLines={1}
          >
            {titleText}
          </Text>
          {hasExRate ? (
            <View
              style={{
                alignSelf: 'flex-start',
                marginTop: 2,
                paddingHorizontal: 6,
                paddingVertical: 1,
                borderRadius: 6,
                backgroundColor: isDark ? 'rgba(59, 130, 246, 0.18)' : '#eff6ff',
                borderWidth: 1,
                borderColor: isDark ? 'rgba(59, 130, 246, 0.35)' : '#bfdbfe',
              }}
            >
              <Text style={{ fontSize: 10, fontWeight: '700', color: colors.primary }}>
                1 RMB = ₹{order.ExchangeRate}
              </Text>
            </View>
          ) : null}
        </View>
      ),
      headerRight: () => (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <View
            style={{
              flexDirection: 'row',
              borderRadius: 8,
              borderWidth: 1,
              borderColor: colors.border,
              backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : '#f1f5f9',
              padding: 2,
            }}
          >
            {['RMB', 'INR'].map((mode) => {
              const active = currency === mode;
              const disabled = mode === 'INR' && !order?.HasExchangeRate;
              return (
                <TouchableOpacity
                  key={mode}
                  disabled={disabled}
                  onPress={() => setCurrency(mode)}
                  activeOpacity={0.8}
                  style={{
                    paddingHorizontal: 7,
                    paddingVertical: 4,
                    borderRadius: 6,
                    backgroundColor: active ? (isDark ? colors.surface : '#ffffff') : 'transparent',
                    opacity: disabled ? 0.35 : 1,
                  }}
                >
                  <Text
                    style={{
                      fontSize: 11,
                      fontWeight: '700',
                      color: active ? colors.text : colors.textSecondary,
                    }}
                  >
                    {mode === 'RMB' ? '¥' : '₹'} {mode}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <TouchableOpacity
            onPress={handleExport}
            disabled={exporting}
            activeOpacity={0.75}
            style={{
              width: 32,
              height: 32,
              borderRadius: 8,
              borderWidth: 1,
              borderColor: colors.border,
              backgroundColor: isDark ? colors.surface : '#ffffff',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            {exporting ? (
              <ActivityIndicator size="small" color={colors.primary} />
            ) : (
              <MaterialCommunityIcons name="download-outline" size={17} color={colors.text} />
            )}
          </TouchableOpacity>
        </View>
      ),
    });
  }, [
    navigation,
    order?.OrderCode,
    order?.CustomerName,
    order?.HasExchangeRate,
    order?.ExchangeRate,
    orderCode,
    currency,
    exporting,
    handleExport,
    colors,
    isDark,
  ]);

  const metrics = useMemo(() => {
    if (!order) return null;
    const isINR = currency === 'INR' && Boolean(order.HasExchangeRate);
    const fmt = (val) => (isINR ? formatINR(val) : formatCurrency(val, '¥'));
    const factories = Array.isArray(order.Factories) ? order.Factories : [];

    const totalPI = isINR ? order.TotalPI_INR || 0 : order.TotalPI_RMB || 0;
    const basePI = isINR ? order.BasePI_INR || 0 : order.BasePI_RMB || 0;
    const sc = isINR ? order.ServiceCharge_INR || 0 : order.ServiceCharge_RMB || 0;
    const log = isINR ? order.Logistics_INR || 0 : order.Logistics_RMB || 0;
    const totalProfit = isINR ? order.GrossProfit_INR || 0 : order.GrossProfit_RMB || 0;
    const totalCost = isINR ? order.FactoryCost_INR || 0 : order.FactoryCost_RMB || 0;
    const totalReceived = isINR ? order.MoneyReceived_INR || 0 : order.MoneyReceived_RMB || 0;
    const totalStillToReceive = isINR ? order.TotalStillToReceive_INR || 0 : order.TotalStillToReceive_RMB || 0;
    const receivedPercent = Number(order.ReceivedPercent || 0);
    const profitPercent = Number(order.ProfitPercent || 0);

    const totalAdvDue = factories.reduce(
      (s, f) => s + (isINR ? f.AdvanceDue_INR || 0 : f.AdvanceDue_RMB || 0),
      0
    );
    const totalPaidToDate = factories.reduce(
      (s, f) => s + (isINR ? f.PaidToDate_INR || 0 : f.PaidToDate_RMB || 0),
      0
    );
    const totalAdvStillPay = factories.reduce(
      (s, f) => s + (isINR ? f.AdvanceStillToPay_INR || 0 : f.AdvanceStillToPay_RMB || 0),
      0
    );
    const totalPostAdvPay = factories.reduce(
      (s, f) => s + (isINR ? f.PostAdvanceStillToPay_INR || 0 : f.PostAdvanceStillToPay_RMB || 0),
      0
    );
    const totalStillToPayFactories = factories.reduce(
      (s, f) => s + (isINR ? f.TotalStillToPay_INR || 0 : f.TotalStillToPay_RMB || 0),
      0
    );

    const maxFactoryProfit = Math.max(
      ...factories.map((f) => Math.max(0, isINR ? f.GrossProfit_INR || 0 : f.GrossProfit_RMB || 0)),
      1
    );

    const sortedByProfit = [...factories].sort((a, b) => {
      const aP = isINR ? a.GrossProfit_INR || 0 : a.GrossProfit_RMB || 0;
      const bP = isINR ? b.GrossProfit_INR || 0 : b.GrossProfit_RMB || 0;
      return bP - aP;
    });

    const sortedByCost = [...factories].sort((a, b) => {
      const aC = isINR ? a.FactoryCost_INR || 0 : a.FactoryCost_RMB || 0;
      const bC = isINR ? b.FactoryCost_INR || 0 : b.FactoryCost_RMB || 0;
      return bC - aC;
    });

    const costSlices = sortedByCost.map((f, i) => {
      const fCost = isINR ? f.FactoryCost_INR || 0 : f.FactoryCost_RMB || 0;
      const pct = totalCost > 0 ? (fCost / totalCost) * 100 : 0;
      return {
        FactoryId: f.FactoryId,
        FactoryName: f.FactoryName,
        cost: fCost,
        percent: Number(pct.toFixed(1)),
        color: COST_PALETTE[i % COST_PALETTE.length],
      };
    });

    return {
      isINR,
      fmt,
      factories,
      basePI,
      sc,
      log,
      totalPI,
      totalProfit,
      totalCost,
      totalReceived,
      totalStillToReceive,
      receivedPercent,
      profitPercent,
      totalAdvDue,
      totalPaidToDate,
      totalAdvStillPay,
      totalPostAdvPay,
      totalStillToPayFactories,
      maxFactoryProfit,
      sortedByProfit,
      sortedByCost,
      costSlices,
    };
  }, [order, currency]);

  const toggleExpand = (key) => {
    setExpandedFactories((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  if (loading && !metrics) {
    return (
      <View style={[styles.centerContainer, { backgroundColor: colors.background }]}>
        <ActivityIndicator size="large" color={colors.primary} />
        <Text style={[styles.loadingText, { color: colors.textSecondary }]}>
          Loading order financial breakdown...
        </Text>
      </View>
    );
  }

  if (!order || !metrics) {
    return (
      <View style={[styles.centerContainer, { backgroundColor: colors.background, padding: 24 }]}>
        <MaterialCommunityIcons name="file-alert-outline" size={44} color={colors.textTertiary} />
        <Text style={[styles.emptyTitle, { color: colors.text }]}>Order Not Found</Text>
        <Text style={[styles.emptySub, { color: colors.textSecondary }]}>
          Could not load P&L details for {orderCode}.
        </Text>
      </View>
    );
  }

  const cardBg = isDark ? colors.surface : '#ffffff';
  const { fmt, isINR } = metrics;

  const renderMetricPair = (label, value, bold = false, valueColor = null) => (
    <View style={styles.detailRow}>
      <Text style={[styles.detailLabel, { color: colors.textSecondary }]}>{label}</Text>
      <Text
        style={[
          styles.detailValue,
          { color: valueColor || colors.text, fontWeight: bold ? '800' : '600' },
        ]}
      >
        {value}
      </Text>
    </View>
  );

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: colors.background }]}
      contentContainerStyle={styles.scrollContent}
      showsVerticalScrollIndicator={false}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={onRefresh}
          colors={[colors.primary]}
          tintColor={colors.primary}
        />
      }
    >
      {/* 1. Top 6 KPI Cards */}
      <View style={styles.kpiGrid}>
        <View style={[styles.kpiCard, { backgroundColor: cardBg, borderColor: colors.border }]}>
          <View style={styles.kpiTopRow}>
            <Text style={[styles.kpiLabel, { color: colors.textSecondary }]}>TOTAL PI</Text>
            <Text style={[styles.kpiHint, { color: colors.textTertiary }]}>incl. SC & log</Text>
          </View>
          <Text style={[styles.kpiValue, { color: colors.text }]} numberOfLines={1} adjustsFontSizeToFit>
            {fmt(metrics.totalPI)}
          </Text>
        </View>

        <View style={[styles.kpiCard, { backgroundColor: cardBg, borderColor: colors.border }]}>
          <View style={styles.kpiTopRow}>
            <Text style={[styles.kpiLabel, { color: colors.textSecondary }]}>PROFIT</Text>
            <AppStatusBadge
              label={`${metrics.profitPercent.toFixed(1)}%`}
              type={metrics.totalProfit >= 0 ? 'success' : 'error'}
              style={{ paddingHorizontal: 6, paddingVertical: 1 }}
              textStyle={{ fontSize: 10 }}
            />
          </View>
          <Text
            style={[
              styles.kpiValue,
              { color: metrics.totalProfit >= 0 ? '#059669' : '#dc2626' },
            ]}
            numberOfLines={1}
            adjustsFontSizeToFit
          >
            {fmt(metrics.totalProfit)}
          </Text>
        </View>

        <View style={[styles.kpiCard, { backgroundColor: cardBg, borderColor: colors.border }]}>
          <Text style={[styles.kpiLabel, { color: colors.textSecondary, marginBottom: 6 }]}>FACTORY COST</Text>
          <Text style={[styles.kpiValue, { color: colors.text }]} numberOfLines={1} adjustsFontSizeToFit>
            {fmt(metrics.totalCost)}
          </Text>
        </View>

        <View style={[styles.kpiCard, { backgroundColor: cardBg, borderColor: colors.border }]}>
          <View style={styles.kpiTopRow}>
            <Text style={[styles.kpiLabel, { color: colors.textSecondary }]}>RECEIVED</Text>
            <Text style={[styles.kpiHint, { color: colors.primary, fontWeight: '700' }]}>
              {metrics.receivedPercent.toFixed(1)}%
            </Text>
          </View>
          <Text style={[styles.kpiValue, { color: colors.text }]} numberOfLines={1} adjustsFontSizeToFit>
            {fmt(metrics.totalReceived)}
          </Text>
        </View>

        <View style={[styles.kpiCard, { backgroundColor: cardBg, borderColor: colors.border }]}>
          <Text style={[styles.kpiLabel, { color: colors.textSecondary, marginBottom: 6 }]}>STILL TO RECEIVE</Text>
          <Text style={[styles.kpiValue, { color: colors.text }]} numberOfLines={1} adjustsFontSizeToFit>
            {fmt(metrics.totalStillToReceive)}
          </Text>
        </View>

        <View style={[styles.kpiCard, { backgroundColor: cardBg, borderColor: colors.border }]}>
          <Text style={[styles.kpiLabel, { color: colors.textSecondary, marginBottom: 6 }]}>STILL TO PAY FACTORIES</Text>
          <Text style={[styles.kpiValue, { color: colors.text }]} numberOfLines={1} adjustsFontSizeToFit>
            {fmt(metrics.totalStillToPayFactories)}
          </Text>
        </View>
      </View>

      {/* 3. Compact Tabbed Visual Analytics Card (Profit | Cost Share | Payments) */}
      {metrics.factories.length > 0 && (() => {
        const CHART_LIMIT = 5;
        const totalRows = metrics.factories.length;
        const activeList =
          activeChartTab === 'profit'
            ? metrics.sortedByProfit
            : activeChartTab === 'cost'
              ? metrics.costSlices
              : metrics.sortedByCost;
        const displayedRows = showAllChartRows ? activeList : activeList.slice(0, CHART_LIMIT);

        return (
          <View style={[styles.visualCard, { backgroundColor: cardBg, borderColor: colors.border, marginTop: 14 }]}>
            {/* Segmented Tab Switcher */}
            <View
              style={[
                styles.chartTabsWrap,
                {
                  backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : '#f1f5f9',
                  borderColor: colors.border,
                },
              ]}
            >
              {[
                { key: 'profit', label: 'Profit' },
                { key: 'cost', label: 'Cost Share' },
                { key: 'payment', label: 'Payments' },
              ].map((t) => {
                const isActive = activeChartTab === t.key;
                return (
                  <TouchableOpacity
                    key={t.key}
                    onPress={() => setActiveChartTab(t.key)}
                    activeOpacity={0.8}
                    style={[
                      styles.chartTabBtn,
                      isActive && {
                        backgroundColor: cardBg,
                        shadowColor: '#000',
                        shadowOpacity: 0.08,
                        shadowRadius: 3,
                        elevation: 2,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.chartTabText,
                        { color: isActive ? colors.primary : colors.textSecondary },
                      ]}
                    >
                      {t.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {/* Legend for Payment Status tab */}
            {activeChartTab === 'payment' && (
              <View style={[styles.legendInline, { justifyContent: 'flex-end', marginBottom: 8 }]}>
                <View style={styles.legendItem}>
                  <View style={[styles.legendDot, { backgroundColor: '#10b981' }]} />
                  <Text style={[styles.legendText, { color: colors.textTertiary }]}>Paid</Text>
                </View>
                <View style={styles.legendItem}>
                  <View style={[styles.legendDot, { backgroundColor: '#f59e0b' }]} />
                  <Text style={[styles.legendText, { color: colors.textTertiary }]}>Adv</Text>
                </View>
                <View style={styles.legendItem}>
                  <View style={[styles.legendDot, { backgroundColor: '#ef4444' }]} />
                  <Text style={[styles.legendText, { color: colors.textTertiary }]}>Post</Text>
                </View>
              </View>
            )}

            {/* Bars List (Capped scrollable area when expanded so page never stretches excessively) */}
            <ScrollView
              nestedScrollEnabled={true}
              showsVerticalScrollIndicator={showAllChartRows}
              style={showAllChartRows ? { maxHeight: 260 } : undefined}
              contentContainerStyle={styles.barsList}
            >
              {activeChartTab === 'profit' &&
                displayedRows.map((f, idx) => {
                  const fProfit = isINR ? f.GrossProfit_INR || 0 : f.GrossProfit_RMB || 0;
                  const widthPct = Math.min(
                    100,
                    Math.max(2, (Math.max(0, fProfit) / metrics.maxFactoryProfit) * 100)
                  );
                  return (
                    <View key={f.FactoryId || idx} style={styles.barRow}>
                      <Text style={[styles.barLabel, { color: colors.text }]} numberOfLines={1}>
                        {f.FactoryName}
                      </Text>
                      <View
                        style={[
                          styles.barTrack,
                          { backgroundColor: isDark ? 'rgba(255,255,255,0.07)' : '#f1f5f9' },
                        ]}
                      >
                        <View
                          style={[
                            styles.barFill,
                            {
                              width: `${fProfit > 0 ? widthPct : 0}%`,
                              backgroundColor: '#8b5cf6',
                            },
                          ]}
                        />
                      </View>
                      <Text
                        style={[
                          styles.barValue,
                          { color: fProfit < 0 ? '#dc2626' : colors.text },
                        ]}
                        numberOfLines={1}
                      >
                        {fmt(fProfit)}
                      </Text>
                    </View>
                  );
                })}

              {activeChartTab === 'cost' &&
                displayedRows.map((s, idx) => (
                  <View key={s.FactoryId || idx} style={styles.barRow}>
                    <View style={styles.costLabelWrap}>
                      <View style={[styles.colorDot, { backgroundColor: s.color }]} />
                      <Text style={[styles.barLabel, { color: colors.text, width: 78 }]} numberOfLines={1}>
                        {s.FactoryName}
                      </Text>
                    </View>
                    <View
                      style={[
                        styles.barTrack,
                        { backgroundColor: isDark ? 'rgba(255,255,255,0.07)' : '#f1f5f9' },
                      ]}
                    >
                      <View
                        style={[
                          styles.barFill,
                          {
                            width: `${Math.min(100, Math.max(2, s.percent))}%`,
                            backgroundColor: s.color,
                          },
                        ]}
                      />
                    </View>
                    <Text style={[styles.barValue, { color: colors.text, width: 46 }]}>
                      {s.percent}%
                    </Text>
                  </View>
                ))}

              {activeChartTab === 'payment' &&
                displayedRows.map((f, idx) => {
                  const fCost = isINR ? f.FactoryCost_INR || 0 : f.FactoryCost_RMB || 0;
                  const paid = isINR ? f.PaidToDate_INR || 0 : f.PaidToDate_RMB || 0;
                  const adv = isINR ? f.AdvanceStillToPay_INR || 0 : f.AdvanceStillToPay_RMB || 0;
                  const paidPct = fCost > 0 ? Math.min(100, (paid / fCost) * 100) : 0;
                  const advPct = fCost > 0 ? Math.min(100 - paidPct, (adv / fCost) * 100) : 0;
                  const postPct = Math.max(0, 100 - paidPct - advPct);

                  return (
                    <View key={f.FactoryId || idx} style={styles.barRow}>
                      <Text style={[styles.barLabel, { color: colors.text }]} numberOfLines={1}>
                        {f.FactoryName}
                      </Text>
                      <View
                        style={[
                          styles.stackedBarTrack,
                          { backgroundColor: isDark ? 'rgba(255,255,255,0.07)' : '#f1f5f9' },
                        ]}
                      >
                        {paidPct > 0 && (
                          <View style={{ width: `${paidPct}%`, height: '100%', backgroundColor: '#10b981' }} />
                        )}
                        {advPct > 0 && (
                          <View style={{ width: `${advPct}%`, height: '100%', backgroundColor: '#f59e0b' }} />
                        )}
                        {fCost > 0 && postPct > 0 && (
                          <View style={{ width: `${postPct}%`, height: '100%', backgroundColor: '#ef4444' }} />
                        )}
                      </View>
                      <Text style={[styles.barValue, { color: colors.text }]} numberOfLines={1}>
                        {fmt(fCost)}
                      </Text>
                    </View>
                  );
                })}
            </ScrollView>

            {/* Show All / Show Top 5 Footer Toggle */}
            {totalRows > CHART_LIMIT && (
              <TouchableOpacity
                onPress={() => setShowAllChartRows((prev) => !prev)}
                activeOpacity={0.7}
                style={[styles.showMoreChartBtn, { borderTopColor: colors.border }]}
              >
                <Text style={[styles.showMoreChartText, { color: colors.primary }]}>
                  {showAllChartRows
                    ? `Show Top ${CHART_LIMIT}`
                    : `Show all ${totalRows} factories`}
                </Text>
                <MaterialCommunityIcons
                  name={showAllChartRows ? 'chevron-up' : 'chevron-down'}
                  size={16}
                  color={colors.primary}
                />
              </TouchableOpacity>
            )}
          </View>
        );
      })()}

      {/* 4. Factories Breakdown List */}
      <View style={styles.sectionHeaderRow}>
        <Text style={[styles.sectionTitle, { color: colors.text }]}>
          Factories ({metrics.factories.length})
        </Text>
        <Text style={[styles.sectionHint, { color: colors.textTertiary }]}>
          Tap card for full breakdown
        </Text>
      </View>

      {metrics.factories.map((f, idx) => {
        const key = String(f.FactoryId || idx);
        const expanded = Boolean(expandedFactories[key]);
        const payStatus = getFactoryPaymentStatus(f);

        const fBase = isINR ? f.BasePI_INR || 0 : f.BasePI_RMB || 0;
        const fSC = isINR ? f.ServiceCharge_INR || 0 : f.ServiceCharge_RMB || 0;
        const fLog = isINR ? f.Logistics_INR || 0 : f.Logistics_RMB || 0;
        const fTotalPI = isINR ? f.TotalPI_INR || 0 : f.TotalPI_RMB || 0;
        const fRecv = isINR ? f.MoneyReceived_INR || 0 : f.MoneyReceived_RMB || 0;
        const fAppldPI = isINR ? f.AppliedToPI_INR || 0 : f.AppliedToPI_RMB || 0;
        const fAppldSC = isINR ? f.AppliedToServiceCharge_INR || 0 : f.AppliedToServiceCharge_RMB || 0;
        const fAppldLog = isINR ? f.AppliedToLogistics_INR || 0 : f.AppliedToLogistics_RMB || 0;
        const fExcess = isINR ? f.Excess_INR || 0 : f.Excess_RMB || 0;
        const fStillPI = isINR ? f.StillToReceive_PI_INR || 0 : f.StillToReceive_PI_RMB || 0;
        const fStillSC = isINR ? f.StillToReceive_SC_INR || 0 : f.StillToReceive_SC_RMB || 0;
        const fStillLog = isINR ? f.StillToReceive_Logistics_INR || 0 : f.StillToReceive_Logistics_RMB || 0;
        const fStillRecv = isINR ? f.TotalStillToReceive_INR || 0 : f.TotalStillToReceive_RMB || 0;
        const fCost = isINR ? f.FactoryCost_INR || 0 : f.FactoryCost_RMB || 0;
        const fProfit = isINR ? f.GrossProfit_INR || 0 : f.GrossProfit_RMB || 0;
        const fProfitPct = Number(f.ProfitPercent || 0);
        const fAdvDue = isINR ? f.AdvanceDue_INR || 0 : f.AdvanceDue_RMB || 0;
        const fPaid = isINR ? f.PaidToDate_INR || 0 : f.PaidToDate_RMB || 0;
        const fAdvPay = isINR ? f.AdvanceStillToPay_INR || 0 : f.AdvanceStillToPay_RMB || 0;
        const fPostPay = isINR ? f.PostAdvanceStillToPay_INR || 0 : f.PostAdvanceStillToPay_RMB || 0;
        const fTotalPay = isINR ? f.TotalStillToPay_INR || 0 : f.TotalStillToPay_RMB || 0;

        return (
          <TouchableOpacity
            key={key}
            activeOpacity={0.85}
            onPress={() => toggleExpand(key)}
            style={[styles.factoryCard, { backgroundColor: cardBg, borderColor: colors.border }]}
          >
            {/* Card Header */}
            <View style={styles.factoryHeader}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.factoryName, { color: colors.text }]}>
                  {idx + 1}. {f.FactoryName}
                </Text>
              </View>
              <View style={styles.factoryHeaderRight}>
                <AppStatusBadge
                  label={payStatus.label}
                  type={payStatus.type}
                  style={{ paddingHorizontal: 8, paddingVertical: 2 }}
                  textStyle={{ fontSize: 10 }}
                />
                <MaterialCommunityIcons
                  name={expanded ? 'chevron-up' : 'chevron-down'}
                  size={20}
                  color={colors.textTertiary}
                />
              </View>
            </View>

            {/* Primary 3-Column Strip */}
            <View style={[styles.factoryPrimaryRow, { borderColor: colors.border }]}>
              <View style={styles.metricCol}>
                <Text style={[styles.metricLabel, { color: colors.textTertiary }]}>TOTAL PI</Text>
                <Text style={[styles.metricVal, { color: colors.text }]} numberOfLines={1} adjustsFontSizeToFit>
                  {fmt(fTotalPI)}
                </Text>
              </View>
              <View style={[styles.metricDivider, { backgroundColor: colors.border }]} />
              <View style={styles.metricCol}>
                <Text style={[styles.metricLabel, { color: colors.textTertiary }]}>PROFIT ({fProfitPct.toFixed(1)}%)</Text>
                <Text
                  style={[styles.metricVal, { color: fProfit >= 0 ? '#059669' : '#dc2626' }]}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                >
                  {fmt(fProfit)}
                </Text>
              </View>
              <View style={[styles.metricDivider, { backgroundColor: colors.border }]} />
              <View style={[styles.metricCol, { alignItems: 'flex-end' }]}>
                <Text style={[styles.metricLabel, { color: colors.textTertiary }]}>TO PAY</Text>
                <Text style={[styles.metricVal, { color: colors.text }]} numberOfLines={1} adjustsFontSizeToFit>
                  {fmt(fTotalPay)}
                </Text>
              </View>
            </View>

            {/* Expanded Complete 25-Column Parity Breakdown */}
            {expanded && (
              <View style={styles.expandedBody}>
                <Text style={[styles.groupHeading, { color: colors.primary }]}>PI VALUE</Text>
                {renderMetricPair('PI Value', fmt(fBase))}
                {renderMetricPair('Service Charge', fmt(fSC))}
                {renderMetricPair('Logistics', fmt(fLog))}
                {renderMetricPair('Total PI', fmt(fTotalPI), true)}

                <Text style={[styles.groupHeading, { color: colors.primary, marginTop: 10 }]}>RECEIPTS</Text>
                {renderMetricPair('Received', fmt(fRecv), true)}
                {renderMetricPair('Applied to PI', fmt(fAppldPI))}
                {renderMetricPair('Applied to SC', fmt(fAppldSC))}
                {renderMetricPair('Applied to Logistics', fmt(fAppldLog))}
                {fExcess > 0 ? renderMetricPair('Excess', fmt(fExcess)) : null}

                <Text style={[styles.groupHeading, { color: colors.primary, marginTop: 10 }]}>STILL TO RECEIVE</Text>
                {renderMetricPair('Out of PI', fmt(fStillPI))}
                {renderMetricPair('Out of SC', fmt(fStillSC))}
                {renderMetricPair('Out of Logistics', fmt(fStillLog))}
                {renderMetricPair('Total To Receive', fmt(fStillRecv), true)}
                {renderMetricPair('% Received', `${Number(f.ReceivedPercent || 0).toFixed(1)}%`)}

                <Text style={[styles.groupHeading, { color: colors.primary, marginTop: 10 }]}>PROFITABILITY & FACTORY PAYMENTS</Text>
                {renderMetricPair('Factory Cost', fmt(fCost))}
                {renderMetricPair('Gross Profit', `${fmt(fProfit)} (${fProfitPct.toFixed(1)}%)`, true, fProfit >= 0 ? '#059669' : '#dc2626')}
                {renderMetricPair(`Advance Due (${f.AdvancePercentage ?? 40}%)`, fmt(fAdvDue))}
                {renderMetricPair('Paid to Date', fmt(fPaid), true)}
                {renderMetricPair('Advance to Pay', fmt(fAdvPay))}
                {renderMetricPair('Post Advance', fmt(fPostPay))}
                {renderMetricPair('Total to Pay Factory', fmt(fTotalPay), true)}
              </View>
            )}
          </TouchableOpacity>
        );
      })}

      {/* 5. Bottom TOTAL Summary Card (1:1 Parity with Web Bottom Total Row) */}
      {metrics.factories.length > 0 && (
        <View
          style={[
            styles.totalSummaryCard,
            {
              backgroundColor: isDark ? 'rgba(59, 130, 246, 0.1)' : '#f8fafc',
              borderColor: colors.primary,
            },
          ]}
        >
          <View style={styles.totalCardHeader}>
            <Text style={[styles.totalCardTitle, { color: colors.text }]}>
              TOTAL ({metrics.factories.length} {metrics.factories.length === 1 ? 'FACTORY' : 'FACTORIES'})
            </Text>
            <AppStatusBadge
              label={`${metrics.receivedPercent.toFixed(1)}% Recvd`}
              type="info"
              style={{ paddingHorizontal: 8, paddingVertical: 2 }}
              textStyle={{ fontSize: 10 }}
            />
          </View>

          {renderMetricPair('Base PI', fmt(metrics.basePI))}
          {renderMetricPair('Service Charge', fmt(metrics.sc))}
          {renderMetricPair('Logistics', fmt(metrics.log))}
          {renderMetricPair('Total PI', fmt(metrics.totalPI), true)}
          <View style={[styles.totalDivider, { backgroundColor: colors.border }]} />
          {renderMetricPair('Money Received', fmt(metrics.totalReceived), true)}
          {renderMetricPair('Still to Receive', fmt(metrics.totalStillToReceive), true)}
          <View style={[styles.totalDivider, { backgroundColor: colors.border }]} />
          {renderMetricPair('Factory Cost', fmt(metrics.totalCost), true)}
          {renderMetricPair(
            'Gross Profit',
            `${fmt(metrics.totalProfit)} (${metrics.profitPercent.toFixed(1)}%)`,
            true,
            metrics.totalProfit >= 0 ? '#059669' : '#dc2626'
          )}
          <View style={[styles.totalDivider, { backgroundColor: colors.border }]} />
          {renderMetricPair('Advance Due', fmt(metrics.totalAdvDue))}
          {renderMetricPair('Paid to Date', fmt(metrics.totalPaidToDate), true)}
          {renderMetricPair('Advance to Pay', fmt(metrics.totalAdvStillPay))}
          {renderMetricPair('Post Advance', fmt(metrics.totalPostAdvPay))}
          {renderMetricPair('Total to Pay Factories', fmt(metrics.totalStillToPayFactories), true)}
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  scrollContent: {
    padding: 14,
    paddingBottom: 36,
  },
  centerContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  loadingText: {
    marginTop: 12,
    fontSize: 13,
    fontWeight: '500',
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '700',
    marginTop: 10,
  },
  emptySub: {
    fontSize: 12,
    marginTop: 4,
    textAlign: 'center',
  },
  topActionBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
    gap: 8,
  },
  rateTagWrap: {
    flexShrink: 1,
  },
  topControlsRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  segmentedWrap: {
    flexDirection: 'row',
    borderRadius: 9,
    borderWidth: 1,
    padding: 2,
  },
  segmentedBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 7,
  },
  segmentedText: {
    fontSize: 12,
    fontWeight: '700',
  },
  exportBtn: {
    width: 36,
    height: 36,
    borderRadius: 9,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  kpiGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    rowGap: 10,
  },
  kpiCard: {
    width: '48.6%',
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    justifyContent: 'space-between',
  },
  kpiTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 4,
    marginBottom: 6,
  },
  kpiLabel: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.4,
  },
  kpiHint: {
    fontSize: 9,
  },
  kpiValue: {
    fontSize: 16,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  visualsWrap: {
    marginTop: 14,
    gap: 10,
  },
  visualCard: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 13,
  },
  chartTabsWrap: {
    flexDirection: 'row',
    borderRadius: 9,
    borderWidth: 1,
    padding: 3,
    marginBottom: 12,
  },
  chartTabBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 6,
    borderRadius: 7,
  },
  chartTabText: {
    fontSize: 12,
    fontWeight: '700',
  },
  showMoreChartBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1,
  },
  showMoreChartText: {
    fontSize: 12,
    fontWeight: '700',
  },
  visualHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  visualTitle: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.5,
    marginBottom: 10,
  },
  legendInline: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 10,
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  legendDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  legendText: {
    fontSize: 10,
    fontWeight: '600',
  },
  barsList: {
    gap: 9,
  },
  barRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  costLabelWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    width: 92,
  },
  colorDot: {
    width: 8,
    height: 8,
    borderRadius: 2,
  },
  barLabel: {
    fontSize: 12,
    fontWeight: '600',
    width: 92,
  },
  barTrack: {
    flex: 1,
    height: 8,
    borderRadius: 4,
    overflow: 'hidden',
  },
  stackedBarTrack: {
    flex: 1,
    height: 8,
    borderRadius: 4,
    overflow: 'hidden',
    flexDirection: 'row',
  },
  barFill: {
    height: '100%',
    borderRadius: 4,
  },
  barValue: {
    fontSize: 11,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
    width: 76,
    textAlign: 'right',
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 18,
    marginBottom: 10,
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: '800',
  },
  sectionHint: {
    fontSize: 11,
  },
  factoryCard: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 13,
    marginBottom: 10,
  },
  factoryHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
    gap: 8,
  },
  factoryName: {
    fontSize: 14,
    fontWeight: '800',
  },
  factoryHeaderRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  factoryPrimaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingTop: 8,
    borderTopWidth: 1,
  },
  metricCol: {
    flex: 1,
  },
  metricDivider: {
    width: 1,
    height: 26,
    marginHorizontal: 8,
  },
  metricLabel: {
    fontSize: 9,
    fontWeight: '700',
    letterSpacing: 0.4,
    marginBottom: 2,
  },
  metricVal: {
    fontSize: 13,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  expandedBody: {
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: 'rgba(148,163,184,0.2)',
    gap: 4,
  },
  groupHeading: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.6,
    marginBottom: 3,
  },
  detailRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 2,
  },
  detailLabel: {
    fontSize: 12,
  },
  detailValue: {
    fontSize: 12,
    fontVariant: ['tabular-nums'],
  },
  totalSummaryCard: {
    borderRadius: 14,
    borderWidth: 1.5,
    padding: 14,
    marginTop: 6,
    gap: 4,
  },
  totalCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  totalCardTitle: {
    fontSize: 14,
    fontWeight: '900',
    letterSpacing: 0.5,
  },
  totalDivider: {
    height: 1,
    marginVertical: 5,
    opacity: 0.6,
  },
});
