import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  RefreshControl,
  ActivityIndicator,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAppTheme } from '../../theme/ThemeContext';
import AppTextInput from '../../common/components/AppTextInput';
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

const PAGE_SIZE = 10;

export default function DashboardPnLScreen({ navigation }) {
  const { colors, isDark } = useAppTheme();

  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [currency, setCurrency] = useState('RMB'); // 'RMB' | 'INR'
  const [searchQuery, setSearchQuery] = useState('');
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  const fetchPnL = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await dashboardService.getDetailedPnL();
      const list = Array.isArray(res?.orders)
        ? res.orders
        : Array.isArray(res)
          ? res
          : [];
      setOrders(list);
    } catch (err) {
      console.warn('[DashboardPnLScreen] Failed to fetch P&L:', err.message);
      showToast.error('Failed to load P&L Ledger');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    fetchPnL();
  }, [fetchPnL]);

  useEffect(() => {
    const unsub = navigation.addListener('focus', () => {
      fetchPnL(true);
    });
    return unsub;
  }, [navigation, fetchPnL]);

  const onRefresh = () => {
    setRefreshing(true);
    setVisibleCount(PAGE_SIZE);
    fetchPnL(true);
  };

  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [searchQuery]);

  const filteredOrders = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    if (!q) return orders;
    return orders.filter((o) => {
      return (
        (o.OrderCode || '').toLowerCase().includes(q) ||
        (o.CustomerName || '').toLowerCase().includes(q) ||
        (o.ProjectName || '').toLowerCase().includes(q) ||
        (o.ArchitectName || '').toLowerCase().includes(q)
      );
    });
  }, [orders, searchQuery]);

  const visibleOrders = useMemo(
    () => filteredOrders.slice(0, visibleCount),
    [filteredOrders, visibleCount]
  );

  const hasMoreOrders = visibleCount < filteredOrders.length;

  const handleLoadMore = useCallback(() => {
    if (visibleCount < filteredOrders.length) {
      setVisibleCount((prev) => Math.min(prev + PAGE_SIZE, filteredOrders.length));
    }
  }, [visibleCount, filteredOrders.length]);

  // Top 6 KPIs strictly aggregated in RMB (not all orders have an exchange rate — 1:1 Web parity)
  const activeKpis = useMemo(() => {
    const kpi = {
      totalBasePI: 0,
      totalPI: 0,
      totalReceived: 0,
      totalStillToReceive: 0,
      totalCost: 0,
      totalProfit: 0,
      marginPercent: 0,
      receivedPercent: 0,
    };

    filteredOrders.forEach((o) => {
      kpi.totalBasePI += o.BasePI_RMB || 0;
      kpi.totalPI += o.TotalPI_RMB || 0;
      kpi.totalReceived += o.MoneyReceived_RMB || 0;
      kpi.totalStillToReceive += o.TotalStillToReceive_RMB || 0;
      kpi.totalCost += o.FactoryCost_RMB || 0;
      kpi.totalProfit += o.GrossProfit_RMB || 0;
    });

    kpi.marginPercent =
      kpi.totalBasePI > 0 ? Number(((kpi.totalProfit / kpi.totalBasePI) * 100).toFixed(1)) : 0;
    kpi.receivedPercent =
      kpi.totalPI > 0 ? Number(((kpi.totalReceived / kpi.totalPI) * 100).toFixed(1)) : 0;

    return kpi;
  }, [filteredOrders]);

  const handleExport = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      await dashboardService.exportDetailedPnL();
      showToast.success('Order-Wise P&L report exported!');
    } catch (err) {
      showToast.error(err.message || 'Failed to export P&L report');
    } finally {
      setExporting(false);
    }
  };

  const formatRowMoney = (record, rmbVal, inrVal) => {
    const useINR = currency === 'INR' && Boolean(record?.HasExchangeRate && inrVal !== null && inrVal !== undefined);
    return useINR ? formatINR(inrVal) : formatCurrency(rmbVal, '¥');
  };

  const cardBg = isDark ? colors.surface : '#ffffff';

  const headerElement = (
    <View style={styles.headerSection}>
      {/* Top 6 KPI Cards (2x3 Grid — Strictly in RMB) */}
      <View style={styles.kpiGrid}>
        {/* 1. TOTAL PI */}
        <View style={[styles.kpiCard, { backgroundColor: cardBg, borderColor: colors.border }]}>
          <View style={styles.kpiTopRow}>
            <Text style={[styles.kpiLabel, { color: colors.textSecondary }]}>TOTAL PI</Text>
            <Text style={[styles.kpiHint, { color: colors.textTertiary }]}>incl. SC & log</Text>
          </View>
          <Text style={[styles.kpiValue, { color: colors.text }]} numberOfLines={1} adjustsFontSizeToFit>
            {formatCurrency(activeKpis.totalPI, '¥')}
          </Text>
        </View>

        {/* 2. TOTAL PROFIT */}
        <View style={[styles.kpiCard, { backgroundColor: cardBg, borderColor: colors.border }]}>
          <View style={styles.kpiTopRow}>
            <Text style={[styles.kpiLabel, { color: colors.textSecondary }]}>TOTAL PROFIT</Text>
            <Text
              style={[
                styles.kpiPercent,
                { color: activeKpis.totalProfit >= 0 ? '#059669' : '#dc2626' },
              ]}
            >
              {activeKpis.marginPercent}%
            </Text>
          </View>
          <Text
            style={[
              styles.kpiValue,
              { color: activeKpis.totalProfit >= 0 ? '#059669' : '#dc2626' },
            ]}
            numberOfLines={1}
            adjustsFontSizeToFit
          >
            {formatCurrency(activeKpis.totalProfit, '¥')}
          </Text>
        </View>

        {/* 3. FACTORY COST */}
        <View style={[styles.kpiCard, { backgroundColor: cardBg, borderColor: colors.border }]}>
          <View style={styles.kpiTopRow}>
            <Text style={[styles.kpiLabel, { color: colors.textSecondary }]}>FACTORY COST</Text>
          </View>
          <Text style={[styles.kpiValue, { color: colors.text }]} numberOfLines={1} adjustsFontSizeToFit>
            {formatCurrency(activeKpis.totalCost, '¥')}
          </Text>
        </View>

        {/* 4. MONEY RECEIVED */}
        <View style={[styles.kpiCard, { backgroundColor: cardBg, borderColor: colors.border }]}>
          <View style={styles.kpiTopRow}>
            <Text style={[styles.kpiLabel, { color: colors.textSecondary }]}>MONEY RECEIVED</Text>
          </View>
          <Text style={[styles.kpiValue, { color: colors.text }]} numberOfLines={1} adjustsFontSizeToFit>
            {formatCurrency(activeKpis.totalReceived, '¥')}
          </Text>
        </View>

        {/* 5. STILL TO RECEIVE */}
        <View style={[styles.kpiCard, { backgroundColor: cardBg, borderColor: colors.border }]}>
          <View style={styles.kpiTopRow}>
            <Text style={[styles.kpiLabel, { color: colors.textSecondary }]}>STILL TO RECEIVE</Text>
          </View>
          <Text style={[styles.kpiValue, { color: colors.text }]} numberOfLines={1} adjustsFontSizeToFit>
            {formatCurrency(activeKpis.totalStillToReceive, '¥')}
          </Text>
        </View>

        {/* 6. % RECEIVED */}
        <View style={[styles.kpiCard, { backgroundColor: cardBg, borderColor: colors.border }]}>
          <View style={styles.kpiTopRow}>
            <Text style={[styles.kpiLabel, { color: colors.textSecondary }]}>% RECEIVED</Text>
          </View>
          <Text style={[styles.kpiValue, { color: colors.text }]}>
            {activeKpis.receivedPercent}%
          </Text>
          <View style={[styles.progressTrack, { backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : '#e2e8f0' }]}>
            <View
              style={[
                styles.progressFill,
                {
                  width: `${Math.min(100, Math.max(0, activeKpis.receivedPercent))}%`,
                  backgroundColor: colors.primary,
                },
              ]}
            />
          </View>
        </View>
      </View>

      {/* Ledger Header + Currency Toggle + Export */}
      <View style={styles.ledgerToolbar}>
        <View style={styles.ledgerTitleRow}>
          <Text style={[styles.ledgerTitle, { color: colors.text }]}>
            Order-Wise P&L Ledger
          </Text>
          <View style={[styles.countChip, { backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : '#f1f5f9' }]}>
            <Text style={[styles.countChipText, { color: colors.textSecondary }]}>
              {filteredOrders.length} {filteredOrders.length === 1 ? 'record' : 'records'}
            </Text>
          </View>
        </View>

        <View style={styles.controlsRow}>
          {/* Search Input */}
          <View style={styles.searchWrap}>
            <AppTextInput
              placeholder="Search order..."
              icon="magnify"
              value={searchQuery}
              onChangeText={setSearchQuery}
              style={{ marginBottom: 0 }}
            />
          </View>

          {/* Segmented RMB / INR Toggle */}
          <View
            style={[
              styles.segmentedWrap,
              {
                backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : '#f1f5f9',
                borderColor: colors.border,
              },
            ]}
          >
            {['RMB', 'INR'].map((mode) => {
              const active = currency === mode;
              return (
                <TouchableOpacity
                  key={mode}
                  onPress={() => setCurrency(mode)}
                  activeOpacity={0.8}
                  style={[
                    styles.segmentedBtn,
                    active && {
                      backgroundColor: isDark ? colors.surface : '#ffffff',
                      shadowColor: '#000',
                      shadowOpacity: 0.08,
                      shadowRadius: 3,
                      elevation: 2,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.segmentedText,
                      { color: active ? colors.text : colors.textSecondary },
                    ]}
                  >
                    {mode === 'RMB' ? '¥ RMB' : '₹ INR'}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {/* Export Icon Button */}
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
              <MaterialCommunityIcons name="download-outline" size={18} color={colors.text} />
            )}
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );

  const renderOrderCard = ({ item }) => {
    const isINR = currency === 'INR' && item.HasExchangeRate;
    const profitVal = isINR ? (item.GrossProfit_INR || 0) : (item.GrossProfit_RMB || 0);
    const isProfitPositive = profitVal >= 0;
    const recvdPct = Number(item.ReceivedPercent || 0);
    const profitPct = Number(item.ProfitPercent || 0);

    return (
      <TouchableOpacity
        activeOpacity={0.8}
        onPress={() =>
          navigation.navigate('OrderPnLDetail', {
            orderCode: item.OrderCode,
            initialOrder: item,
          })
        }
        style={[
          styles.orderCard,
          {
            backgroundColor: cardBg,
            borderColor: colors.border,
          },
        ]}
      >
        {/* Top Row: Order Code + Customer + Exchange Rate + Chevron */}
        <View style={styles.orderCardTop}>
          <View style={{ flex: 1 }}>
            <View style={styles.orderTitleLine}>
              <Text style={[styles.orderCode, { color: colors.text }]}>
                {item.OrderCode}
              </Text>
              <Text style={[styles.customerName, { color: colors.textSecondary }]} numberOfLines={1}>
                · {item.CustomerName || '—'}
              </Text>
            </View>
            {item.ProjectName && item.ProjectName !== '—' ? (
              <Text style={[styles.projectName, { color: colors.textTertiary }]} numberOfLines={1}>
                {item.ProjectName}
              </Text>
            ) : null}
          </View>

          <View style={styles.orderTopRight}>
            {item.HasExchangeRate && item.ExchangeRate ? (
              <AppStatusBadge
                label={`1¥ = ₹${item.ExchangeRate}`}
                type="neutral"
                style={{ paddingHorizontal: 6, paddingVertical: 1 }}
                textStyle={{ fontSize: 10 }}
              />
            ) : null}
            <MaterialCommunityIcons name="chevron-right" size={20} color={colors.textTertiary} />
          </View>
        </View>

        {/* Primary 3-Column Metrics */}
        <View style={[styles.metricsRow, { borderColor: colors.border }]}>
          <View style={styles.metricCol}>
            <Text style={[styles.metricLabel, { color: colors.textTertiary }]}>TOTAL PI</Text>
            <Text style={[styles.metricVal, { color: colors.text }]} numberOfLines={1} adjustsFontSizeToFit>
              {formatRowMoney(item, item.TotalPI_RMB, item.TotalPI_INR)}
            </Text>
            <Text style={[styles.metricSub, { color: colors.textTertiary }]} numberOfLines={1}>
              PI {formatRowMoney(item, item.BasePI_RMB, item.BasePI_INR)}
            </Text>
          </View>

          <View style={[styles.metricDivider, { backgroundColor: colors.border }]} />

          <View style={styles.metricCol}>
            <Text style={[styles.metricLabel, { color: colors.textTertiary }]}>RECEIVED</Text>
            <Text style={[styles.metricVal, { color: colors.text }]} numberOfLines={1} adjustsFontSizeToFit>
              {formatRowMoney(item, item.MoneyReceived_RMB, item.MoneyReceived_INR)}
            </Text>
            <Text style={[styles.metricSub, { color: colors.textTertiary }]} numberOfLines={1}>
              {recvdPct.toFixed(1)}% · Bal {formatRowMoney(item, item.TotalStillToReceive_RMB, item.TotalStillToReceive_INR)}
            </Text>
          </View>

          <View style={[styles.metricDivider, { backgroundColor: colors.border }]} />

          <View style={[styles.metricCol, { alignItems: 'flex-end' }]}>
            <Text style={[styles.metricLabel, { color: colors.textTertiary }]}>PROFIT</Text>
            <Text
              style={[
                styles.metricVal,
                { color: isProfitPositive ? '#059669' : '#dc2626' },
              ]}
              numberOfLines={1}
              adjustsFontSizeToFit
            >
              {formatRowMoney(item, item.GrossProfit_RMB, item.GrossProfit_INR)}
            </Text>
            <Text
              style={[
                styles.metricSub,
                { color: isProfitPositive ? '#059669' : '#dc2626', fontWeight: '700' },
              ]}
            >
              {profitPct.toFixed(1)}% margin
            </Text>
          </View>
        </View>

        {/* Collection Progress Bar */}
        <View style={[styles.cardProgressTrack, { backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : '#f1f5f9' }]}>
          <View
            style={[
              styles.cardProgressFill,
              {
                width: `${Math.min(100, Math.max(0, recvdPct))}%`,
                backgroundColor: recvdPct >= 100 ? '#10b981' : colors.primary,
              },
            ]}
          />
        </View>

        {/* Compact Secondary Footer Strip */}
        <View style={styles.cardFooter}>
          <Text style={[styles.footerText, { color: colors.textSecondary }]} numberOfLines={1}>
            SC {formatRowMoney(item, item.ServiceCharge_RMB, item.ServiceCharge_INR)} · Log{' '}
            {formatRowMoney(item, item.Logistics_RMB, item.Logistics_INR)} · Cost{' '}
            {formatRowMoney(item, item.FactoryCost_RMB, item.FactoryCost_INR)}
          </Text>
        </View>
      </TouchableOpacity>
    );
  };

  if (loading && orders.length === 0) {
    return (
      <View style={[styles.centerContainer, { backgroundColor: colors.background }]}>
        <ActivityIndicator size="large" color={colors.primary} />
        <Text style={[styles.loadingText, { color: colors.textSecondary }]}>
          Loading P&L Dashboard...
        </Text>
      </View>
    );
  }

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <FlatList
        data={visibleOrders}
        keyExtractor={(item) => String(item.OrderId || item.OrderCode)}
        renderItem={renderOrderCard}
        ListHeaderComponent={headerElement}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.listContent}
        showsVerticalScrollIndicator={false}
        onEndReached={handleLoadMore}
        onEndReachedThreshold={0.3}
        ListFooterComponent={
          hasMoreOrders ? (
            <View style={styles.footerLoader}>
              <ActivityIndicator size="small" color={colors.primary} />
              <Text style={[styles.footerText, { color: colors.textSecondary }]}>
                Loading more orders ({visibleOrders.length} of {filteredOrders.length})...
              </Text>
            </View>
          ) : filteredOrders.length > PAGE_SIZE ? (
            <View style={styles.footerEnd}>
              <Text style={[styles.footerEndText, { color: colors.textTertiary }]}>
                All {filteredOrders.length} orders loaded
              </Text>
            </View>
          ) : null
        }
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            colors={[colors.primary]}
            tintColor={colors.primary}
          />
        }
        ListEmptyComponent={
          <View style={styles.emptyBox}>
            <MaterialCommunityIcons name="chart-line" size={48} color={colors.textTertiary} />
            <Text style={[styles.emptyTitle, { color: colors.text }]}>No P&L Records Found</Text>
            <Text style={[styles.emptySub, { color: colors.textSecondary }]}>
              {searchQuery ? 'Try adjusting your search query.' : 'Orders with financial data will appear here.'}
            </Text>
          </View>
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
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
  listContent: {
    padding: 14,
    paddingBottom: 32,
  },
  headerSection: {
    marginBottom: 12,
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
  kpiPercent: {
    fontSize: 11,
    fontWeight: '800',
  },
  kpiValue: {
    fontSize: 16,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  progressTrack: {
    height: 4,
    borderRadius: 2,
    overflow: 'hidden',
    marginTop: 6,
  },
  progressFill: {
    height: '100%',
    borderRadius: 2,
  },
  ledgerToolbar: {
    marginTop: 16,
  },
  ledgerTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 10,
  },
  ledgerTitle: {
    fontSize: 15,
    fontWeight: '700',
  },
  countChip: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 10,
  },
  countChipText: {
    fontSize: 11,
    fontWeight: '600',
  },
  controlsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  searchWrap: {
    flex: 1,
    minWidth: 0,
  },
  segmentedWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 10,
    borderWidth: 1,
    padding: 3,
    height: 48,
  },
  segmentedBtn: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
    height: '100%',
    borderRadius: 7,
  },
  segmentedText: {
    fontSize: 11,
    fontWeight: '700',
  },
  exportBtn: {
    alignItems: 'center',
    justifyContent: 'center',
    width: 44,
    height: 48,
    borderRadius: 10,
    borderWidth: 1,
  },
  orderCard: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 13,
    marginBottom: 10,
  },
  orderCardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  orderTitleLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  orderCode: {
    fontSize: 14,
    fontWeight: '800',
  },
  customerName: {
    fontSize: 13,
    fontWeight: '600',
    flexShrink: 1,
  },
  projectName: {
    fontSize: 11,
    marginTop: 2,
  },
  orderTopRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  metricsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    borderTopWidth: 1,
    borderBottomWidth: 1,
  },
  metricCol: {
    flex: 1,
  },
  metricDivider: {
    width: 1,
    height: 30,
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
  metricSub: {
    fontSize: 10,
    marginTop: 2,
    fontVariant: ['tabular-nums'],
  },
  cardProgressTrack: {
    height: 3,
    borderRadius: 2,
    overflow: 'hidden',
    marginTop: 8,
  },
  cardProgressFill: {
    height: '100%',
    borderRadius: 2,
  },
  cardFooter: {
    marginTop: 7,
  },
  footerText: {
    fontSize: 11,
    fontVariant: ['tabular-nums'],
  },
  emptyBox: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 50,
    gap: 8,
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: '700',
  },
  emptySub: {
    fontSize: 12,
    textAlign: 'center',
  },
  footerLoader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
    gap: 8,
  },
  footerText: {
    fontSize: 12,
    fontWeight: '500',
  },
  footerEnd: {
    alignItems: 'center',
    paddingVertical: 12,
  },
  footerEndText: {
    fontSize: 11,
    fontStyle: 'italic',
  },
});
