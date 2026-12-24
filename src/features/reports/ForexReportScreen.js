import React, { useState, useEffect, useLayoutEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  FlatList,
  TouchableOpacity,
  RefreshControl,
  ActivityIndicator,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAppTheme } from '../../theme/ThemeContext';
import AppTextInput from '../../common/components/AppTextInput';
import { showToast } from '../../common/components/AppToast';
import reportService from '../../api/reportService';

const AUTO_REFRESH_MS = 60 * 60 * 1000; // 1 hour

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

function formatINR(val, showZero = true) {
  const num = round2(val);
  if (num === 0 && !showZero) return '—';
  const isNeg = num < 0;
  const absVal = Math.abs(num);
  const formatted = `₹ ${absVal.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
  return isNeg ? `(${formatted})` : formatted;
}

function formatRMB(val, showZero = true) {
  const num = round2(val);
  if (num === 0 && !showZero) return '—';
  const isNeg = num < 0;
  const absVal = Math.abs(num);
  const formatted = `¥ ${absVal.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
  return isNeg ? `(${formatted})` : formatted;
}

function formatRate(val) {
  const num = Number(val || 0);
  if (!Number.isFinite(num) || num === 0) return '—';
  return num.toFixed(4);
}

function formatSignedRateDiff(val) {
  const num = Number(val || 0);
  if (!Number.isFinite(num) || Math.abs(num) < 0.00005) return '—';
  return `${num > 0 ? '+' : ''}${num.toFixed(4)}`;
}

function formatShortDate(dateStr) {
  if (!dateStr) return '—';
  try {
    const d = new Date(dateStr);
    if (Number.isNaN(d.getTime())) return String(dateStr);
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return `${String(d.getDate()).padStart(2, '0')}-${months[d.getMonth()]}-${d.getFullYear()}`;
  } catch (_) {
    return String(dateStr);
  }
}

function formatTimeShort(isoStr) {
  if (!isoStr) return '';
  try {
    return new Date(isoStr).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
  } catch (_) {
    return '';
  }
}

export default function ForexReportScreen({ navigation }) {
  const { colors, isDark } = useAppTheme();
  const insets = useSafeAreaInsets();

  // Master-Detail state: null = All Orders Summary, number = Selected Order Detail
  const [selectedOrderId, setSelectedOrderId] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');

  // Summary state
  const [summaryLoading, setSummaryLoading] = useState(true);
  const [summaryData, setSummaryData] = useState(null);

  // Detail state
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailData, setDetailData] = useState(null);

  const [refreshing, setRefreshing] = useState(false);
  const [exporting, setExporting] = useState(false);

  const getFxColor = useCallback(
    (val) => {
      const num = Number(val || 0);
      if (num < -0.00005) return isDark ? '#fb7185' : '#e11d48';
      if (num > 0.00005) return isDark ? '#34d399' : '#047857';
      return colors.text;
    },
    [isDark, colors.text]
  );

  const loadSummary = useCallback(async ({ silent = false, refreshRate = false } = {}) => {
    if (!silent) setSummaryLoading(true);
    try {
      const data = await reportService.getForexSummary({
        refreshRate: refreshRate ? 'true' : undefined,
      });
      setSummaryData(data);
    } catch (err) {
      showToast.error(err?.message || 'Failed to load Forex orders summary');
    } finally {
      setSummaryLoading(false);
      setRefreshing(false);
    }
  }, []);

  const loadOrderDetail = useCallback(async (orderId, { silent = false, refreshRate = false } = {}) => {
    if (!orderId) return;
    if (!silent) setDetailLoading(true);
    try {
      const data = await reportService.getForexReport({
        orderId,
        refreshRate: refreshRate ? 'true' : undefined,
      });
      setDetailData(data);
    } catch (err) {
      showToast.error(err?.message || 'Failed to load order Forex detail');
    } finally {
      setDetailLoading(false);
      setRefreshing(false);
    }
  }, []);

  // Toggle native app header: shown on Main Summary screen, replaced by single Detail header on Order Detail screen
  useLayoutEffect(() => {
    if (!navigation?.setOptions) return;
    navigation.setOptions({
      headerShown: selectedOrderId === null,
    });
  }, [navigation, selectedOrderId]);

  useEffect(() => {
    if (selectedOrderId === null) {
      loadSummary();
    } else {
      loadOrderDetail(selectedOrderId);
    }
  }, [selectedOrderId, loadSummary, loadOrderDetail]);

  // 1-hour auto refresh (1:1 Web parity)
  useEffect(() => {
    const timer = setInterval(() => {
      if (selectedOrderId === null) loadSummary({ silent: true, refreshRate: true });
      else loadOrderDetail(selectedOrderId, { silent: true, refreshRate: true });
    }, AUTO_REFRESH_MS);
    return () => clearInterval(timer);
  }, [selectedOrderId, loadSummary, loadOrderDetail]);

  const handlePullRefresh = () => {
    setRefreshing(true);
    if (selectedOrderId === null) loadSummary({ silent: true });
    else loadOrderDetail(selectedOrderId, { silent: true });
  };

  const handleExport = async () => {
    if (!selectedOrderId) return;
    setExporting(true);
    try {
      const res = await reportService.exportForexReport(selectedOrderId);
      if (res?.savedToDownloads) {
        showToast.success(`Forex Report saved to Downloads`);
      } else {
        showToast.success('Forex Report exported successfully');
      }
    } catch (err) {
      showToast.error(err?.message || 'Failed to export Forex Report');
    } finally {
      setExporting(false);
    }
  };

  const activeLiveRate = selectedOrderId ? detailData?.liveRate : summaryData?.liveRate;

  const filteredSummaryOrders = useMemo(() => {
    const list = summaryData?.orders || [];
    const q = searchQuery.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (o) =>
        String(o.OrderCode || '').toLowerCase().includes(q) ||
        String(o.CustomerName || '').toLowerCase().includes(q) ||
        String(o.ProjectName || '').toLowerCase().includes(q)
    );
  }, [summaryData?.orders, searchQuery]);

  const renderLiveRateBar = () => {
    if (!activeLiveRate?.rate || activeLiveRate.rate <= 0) return null;
    return (
      <View
        style={[
          styles.liveRatePill,
          {
            backgroundColor: isDark ? colors.surface : colors.card,
            borderColor: colors.border,
          },
        ]}
      >
        <View style={styles.liveRateLeft}>
          <View style={[styles.liveDot, { backgroundColor: isDark ? '#34d399' : '#059669' }]} />
          <Text style={[styles.liveRateLabel, { color: colors.textSecondary }]}>Live CNY → INR</Text>
        </View>
        <View style={styles.liveRateRight}>
          <Text style={[styles.liveRateValue, { color: colors.text }]}>
            ₹ {Number(activeLiveRate.rate).toFixed(4)}
          </Text>
          {activeLiveRate.updatedAt ? (
            <Text style={[styles.liveRateTime, { color: colors.textTertiary }]}>
              ({formatTimeShort(activeLiveRate.updatedAt)} • 1h auto)
            </Text>
          ) : null}
        </View>
      </View>
    );
  };

  // =========================================================================
  // VIEW 2: ORDER FOREX DETAIL SCREEN (Headline KPIs + Sheet 5 Engine)
  // =========================================================================
  if (selectedOrderId !== null) {
    const params = detailData?.parameters;
    const headline = detailData?.headline;
    const vendorPayments = detailData?.vendorPayments || [];
    const vendorTotals = detailData?.vendorTotals;
    const logisticsPayments = detailData?.logisticsPayments || [];
    const logisticsTotals = detailData?.logisticsTotals;
    const unrealisedRows = detailData?.unrealisedRows || (detailData?.unrealisedRow ? [detailData.unrealisedRow] : []);
    const projectFxPosition = detailData?.projectFxPosition || [];

    return (
      <View style={[styles.container, { backgroundColor: colors.background }]}>
        {/* Single Top Detail Header (replaces app header on inner screen) */}
        <View
          style={[
            styles.detailHeader,
            {
              backgroundColor: colors.surface,
              borderBottomColor: colors.border,
              paddingTop: Math.max(insets.top, 12) + 6,
            },
          ]}
        >
          <TouchableOpacity
            onPress={() => {
              setSelectedOrderId(null);
              setDetailData(null);
            }}
            style={[styles.iconSquareBtn, { borderColor: colors.border, backgroundColor: colors.card }]}
            activeOpacity={0.7}
          >
            <MaterialCommunityIcons name="arrow-left" size={20} color={colors.text} />
          </TouchableOpacity>

          <View style={styles.detailTitleWrap}>
            <Text style={[styles.detailTitle, { color: colors.text }]} numberOfLines={1}>
              {params ? `${params.OrderCode} — ${params.CustomerName}` : `Order #${selectedOrderId}`}
            </Text>
            <Text style={[styles.detailSubtitle, { color: colors.textSecondary }]} numberOfLines={1}>
              Headline FX Position & FX Engine
            </Text>
          </View>

          <TouchableOpacity
            onPress={handleExport}
            disabled={exporting || detailLoading}
            style={[
              styles.iconSquareBtn,
              {
                borderColor: colors.border,
                backgroundColor: colors.card,
                opacity: exporting || detailLoading ? 0.55 : 1,
              },
            ]}
            activeOpacity={0.7}
          >
            {exporting ? (
              <ActivityIndicator size="small" color={colors.primary} />
            ) : (
              <MaterialCommunityIcons name="download" size={20} color={colors.text} />
            )}
          </TouchableOpacity>
        </View>

        {detailLoading && !detailData ? (
          <View style={styles.centerLoader}>
            <ActivityIndicator size="large" color={colors.primary} />
            <Text style={[styles.loaderText, { color: colors.textSecondary }]}>
              Loading order FX Engine...
            </Text>
          </View>
        ) : !params ? (
          <View style={styles.centerLoader}>
            <Text style={[styles.loaderText, { color: colors.textSecondary }]}>
              Order Forex details unavailable.
            </Text>
          </View>
        ) : (
          <ScrollView
            style={styles.flex1}
            contentContainerStyle={styles.detailScrollContent}
            showsVerticalScrollIndicator={false}
            refreshControl={
              <RefreshControl refreshing={refreshing} onRefresh={handlePullRefresh} tintColor={colors.primary} />
            }
          >
            {renderLiveRateBar()}

            {/* 1. Headline 7-Metric KPI Grid */}
            <View style={styles.kpiGrid}>
              <View style={[styles.kpiCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                <Text style={[styles.kpiLabel, { color: colors.textSecondary }]}>TOTAL BILLED (INR)</Text>
                <Text style={[styles.kpiValue, { color: colors.text }]} numberOfLines={1} adjustsFontSizeToFit>
                  {formatINR(params.TotalBilledINR)}
                </Text>
                <Text style={[styles.kpiSub, { color: colors.textTertiary }]}>Order total in INR</Text>
              </View>

              <View style={[styles.kpiCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                <Text style={[styles.kpiLabel, { color: colors.textSecondary }]}>FACTORY COST OWED</Text>
                <Text style={[styles.kpiValue, { color: colors.text }]} numberOfLines={1} adjustsFontSizeToFit>
                  {formatRMB(params.FactoryCostRMB)}
                </Text>
                <Text style={[styles.kpiSub, { color: colors.textTertiary }]}>Factory RMB payable</Text>
              </View>

              <View style={[styles.kpiCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                <Text style={[styles.kpiLabel, { color: colors.textSecondary }]}>LOGISTIC OWED</Text>
                <Text style={[styles.kpiValue, { color: colors.text }]} numberOfLines={1} adjustsFontSizeToFit>
                  {formatRMB(params.LogisticsOwedRMB)}
                </Text>
                <Text style={[styles.kpiSub, { color: colors.textTertiary }]} numberOfLines={1}>
                  {params.PerCbmLogisticRate > 0
                    ? `${params.TotalEffectiveCBM} m³ × ¥${params.PerCbmLogisticRate}`
                    : 'Logistics RMB payable'}
                </Text>
              </View>

              <View style={[styles.kpiCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                <Text style={[styles.kpiLabel, { color: colors.textSecondary }]}>RATE AGREED</Text>
                <Text style={[styles.kpiValue, { color: colors.text }]}>
                  {formatRate(headline?.rateAgreed)}
                </Text>
                <Text style={[styles.kpiSub, { color: colors.textTertiary }]}>Fixed from PI</Text>
              </View>

              <View style={[styles.kpiCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                <Text style={[styles.kpiLabel, { color: colors.textSecondary }]}>AVG RATE PAID</Text>
                <Text style={[styles.kpiValue, { color: colors.text }]}>
                  {formatRate(headline?.weightedAvgRatePaid)}
                </Text>
                <Text style={[styles.kpiSub, { color: colors.textTertiary }]}>Weighted vendor rate</Text>
              </View>

              <View style={[styles.kpiCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                <Text style={[styles.kpiLabel, { color: colors.textSecondary }]}>GAP</Text>
                <Text style={[styles.kpiValue, { color: getFxColor(headline?.rateGap) }]}>
                  {(() => {
                    const g = Number(headline?.rateGap || 0);
                    if (!Number.isFinite(g) || Math.abs(g) < 0.00005) return '0';
                    return `${g > 0 ? '+' : ''}${g.toFixed(4)}`;
                  })()}
                </Text>
                <Text style={[styles.kpiSub, { color: colors.textTertiary }]}>Rate agreed − Avg paid</Text>
              </View>

              <View style={[styles.kpiCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                <Text style={[styles.kpiLabel, { color: colors.textSecondary }]}>REALISED FX</Text>
                <Text
                  style={[styles.kpiValue, { color: getFxColor(headline?.realisedFxINR) }]}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                >
                  {formatINR(headline?.realisedFxINR)}
                </Text>
                <Text style={[styles.kpiSub, { color: colors.textTertiary }]}>Vendor + Logistics</Text>
              </View>

              <View style={[styles.kpiCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                <Text style={[styles.kpiLabel, { color: colors.textSecondary }]}>UNREALISED FX</Text>
                <Text
                  style={[styles.kpiValue, { color: getFxColor(headline?.unrealisedFxINR) }]}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                >
                  {formatINR(headline?.unrealisedFxINR)}
                </Text>
                <Text style={[styles.kpiSub, { color: colors.textTertiary }]}>
                  Open RMB @ ₹{formatRate(params.CurrentMarketRate)}
                </Text>
              </View>
            </View>

            {/* Full-Width Total Project FX Hero Card */}
            <View style={[styles.heroCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
              <View style={styles.heroLeft}>
                <Text style={[styles.kpiLabel, { color: colors.textSecondary }]}>TOTAL PROJECT FX</Text>
                <Text style={[styles.kpiSub, { color: colors.textTertiary, marginTop: 2 }]}>
                  {headline?.settledPercent || 0}% of RMB book settled
                </Text>
              </View>
              <View style={styles.heroRight}>
                <Text style={[styles.heroValue, { color: getFxColor(headline?.totalProjectFxINR) }]}>
                  {formatINR(headline?.totalProjectFxINR)}
                </Text>
                <Text style={[styles.heroPct, { color: getFxColor(headline?.fxAsPercentOfBilling) }]}>
                  {headline?.fxAsPercentOfBilling > 0 ? '+' : ''}
                  {headline?.fxAsPercentOfBilling || 0}% of billing
                </Text>
              </View>
            </View>

            {/* 2. Realised FX — Vendor Payments */}
            <View style={[styles.sectionCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
              <View style={[styles.sectionHeader, { borderBottomColor: colors.border }]}>
                <Text style={[styles.sectionTitle, { color: colors.text }]}>Realised FX — Vendor Payments</Text>
                <View style={[styles.countPill, { backgroundColor: colors.card, borderColor: colors.border }]}>
                  <Text style={[styles.countPillText, { color: colors.textSecondary }]}>
                    {vendorPayments.length} {vendorPayments.length === 1 ? 'record' : 'records'}
                  </Text>
                </View>
              </View>

              {vendorPayments.length === 0 ? (
                <View style={styles.emptySection}>
                  <Text style={[styles.emptyText, { color: colors.textTertiary }]}>
                    No factory remittances recorded for this order yet.
                  </Text>
                </View>
              ) : (
                <View>
                  {vendorPayments.map((vp, idx) => (
                    <View
                      key={`vp_${vp.PaymentId || idx}`}
                      style={[
                        styles.paymentRow,
                        idx > 0 && { borderTopWidth: 1, borderTopColor: colors.border },
                      ]}
                    >
                      <View style={styles.rowBetween}>
                        <View style={styles.rowLeft}>
                          <Text style={[styles.paymentCode, { color: colors.text }]}>{vp.PaymentCode}</Text>
                          <Text style={[styles.paymentMeta, { color: colors.textSecondary }]}>
                            {formatShortDate(vp.PaymentDate)} • {vp.FactoryName}
                          </Text>
                        </View>
                        <Text style={[styles.fxAmountBold, { color: getFxColor(vp.FxGainLossINR) }]}>
                          {formatINR(vp.FxGainLossINR)}
                        </Text>
                      </View>

                      <View style={styles.miniMetricsGrid}>
                        <View style={styles.miniMetric}>
                          <Text style={[styles.miniLabel, { color: colors.textTertiary }]}>Amount (RMB)</Text>
                          <Text style={[styles.miniVal, { color: colors.text }]}>{formatRMB(vp.AmountRMB)}</Text>
                        </View>
                        <View style={styles.miniMetric}>
                          <Text style={[styles.miniLabel, { color: colors.textTertiary }]}>Agreed / Paid</Text>
                          <Text style={[styles.miniVal, { color: colors.text }]}>
                            {formatRate(vp.RateAgreed)} / {formatRate(vp.RatePaid)}
                          </Text>
                        </View>
                        <View style={[styles.miniMetric, { alignItems: 'flex-end' }]}>
                          <Text style={[styles.miniLabel, { color: colors.textTertiary }]}>Rate Diff</Text>
                          <Text style={[styles.miniValBold, { color: getFxColor(vp.RateDiff) }]}>
                            {formatSignedRateDiff(vp.RateDiff)}
                          </Text>
                        </View>
                      </View>

                      <View style={styles.inrCompareRow}>
                        <Text style={[styles.inrSubText, { color: colors.textSecondary }]}>
                          Agreed: {formatINR(vp.InrAtAgreed)}
                        </Text>
                        <Text style={[styles.inrSubText, { color: colors.textSecondary }]}>
                          Paid: {formatINR(vp.InrActuallyPaid)}
                        </Text>
                      </View>
                    </View>
                  ))}

                  {vendorTotals && (
                    <View
                      style={[
                        styles.totalFooterBox,
                        {
                          backgroundColor: isDark ? 'rgba(255,255,255,0.04)' : colors.card,
                          borderTopColor: colors.border,
                        },
                      ]}
                    >
                      <View style={styles.rowBetween}>
                        <View>
                          <Text style={[styles.totalLabel, { color: colors.text }]}>TOTAL</Text>
                          <Text style={[styles.paymentMeta, { color: colors.textSecondary }]}>
                            {formatRMB(vendorTotals.AmountRMB)} • Avg {formatRate(vendorTotals.RatePaid)}
                          </Text>
                        </View>
                        <View style={{ alignItems: 'flex-end' }}>
                          <Text style={[styles.fxAmountBold, { color: getFxColor(vendorTotals.FxGainLossINR) }]}>
                            {formatINR(vendorTotals.FxGainLossINR)}
                          </Text>
                          <Text style={[styles.miniValBold, { color: getFxColor(vendorTotals.RateDiff) }]}>
                            Diff {formatSignedRateDiff(vendorTotals.RateDiff)}
                          </Text>
                        </View>
                      </View>
                    </View>
                  )}
                </View>
              )}
            </View>

            {/* 2B. Realised FX — Logistics Payments */}
            <View style={[styles.sectionCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
              <View style={[styles.sectionHeader, { borderBottomColor: colors.border }]}>
                <Text style={[styles.sectionTitle, { color: colors.text }]}>Realised FX — Logistics Payments</Text>
                <View style={[styles.countPill, { backgroundColor: colors.card, borderColor: colors.border }]}>
                  <Text style={[styles.countPillText, { color: colors.textSecondary }]}>
                    {logisticsPayments.length} {logisticsPayments.length === 1 ? 'record' : 'records'}
                  </Text>
                </View>
              </View>

              {logisticsPayments.length === 0 ? (
                <View style={styles.emptySection}>
                  <Text style={[styles.emptyText, { color: colors.textTertiary }]}>
                    No logistics remittances recorded for this order yet.
                  </Text>
                </View>
              ) : (
                <View>
                  {logisticsPayments.map((lp, idx) => (
                    <View
                      key={`lp_${lp.PaymentId || idx}`}
                      style={[
                        styles.paymentRow,
                        idx > 0 && { borderTopWidth: 1, borderTopColor: colors.border },
                      ]}
                    >
                      <View style={styles.rowBetween}>
                        <View style={styles.rowLeft}>
                          <Text style={[styles.paymentCode, { color: colors.text }]}>{lp.PaymentCode}</Text>
                          <Text style={[styles.paymentMeta, { color: colors.textSecondary }]}>
                            {formatShortDate(lp.PaymentDate)} • {lp.LogisticsType || 'Logistic'}
                          </Text>
                        </View>
                        <Text style={[styles.fxAmountBold, { color: getFxColor(lp.FxGainLossINR) }]}>
                          {formatINR(lp.FxGainLossINR)}
                        </Text>
                      </View>

                      <View style={styles.miniMetricsGrid}>
                        <View style={styles.miniMetric}>
                          <Text style={[styles.miniLabel, { color: colors.textTertiary }]}>Amount (RMB)</Text>
                          <Text style={[styles.miniVal, { color: colors.text }]}>{formatRMB(lp.AmountRMB)}</Text>
                        </View>
                        <View style={styles.miniMetric}>
                          <Text style={[styles.miniLabel, { color: colors.textTertiary }]}>Agreed / Paid</Text>
                          <Text style={[styles.miniVal, { color: colors.text }]}>
                            {formatRate(lp.RateAgreed)} / {formatRate(lp.RatePaid)}
                          </Text>
                        </View>
                        <View style={[styles.miniMetric, { alignItems: 'flex-end' }]}>
                          <Text style={[styles.miniLabel, { color: colors.textTertiary }]}>Rate Diff</Text>
                          <Text style={[styles.miniValBold, { color: getFxColor(lp.RateDiff) }]}>
                            {formatSignedRateDiff(lp.RateDiff)}
                          </Text>
                        </View>
                      </View>

                      <View style={styles.inrCompareRow}>
                        <Text style={[styles.inrSubText, { color: colors.textSecondary }]}>
                          Agreed: {formatINR(lp.InrAtAgreed)}
                        </Text>
                        <Text style={[styles.inrSubText, { color: colors.textSecondary }]}>
                          Paid: {formatINR(lp.InrActuallyPaid)}
                        </Text>
                      </View>
                    </View>
                  ))}

                  {logisticsTotals && (
                    <View
                      style={[
                        styles.totalFooterBox,
                        {
                          backgroundColor: isDark ? 'rgba(255,255,255,0.04)' : colors.card,
                          borderTopColor: colors.border,
                        },
                      ]}
                    >
                      <View style={styles.rowBetween}>
                        <View>
                          <Text style={[styles.totalLabel, { color: colors.text }]}>TOTAL</Text>
                          <Text style={[styles.paymentMeta, { color: colors.textSecondary }]}>
                            {formatRMB(logisticsTotals.AmountRMB)} • Avg {formatRate(logisticsTotals.RatePaid)}
                          </Text>
                        </View>
                        <View style={{ alignItems: 'flex-end' }}>
                          <Text style={[styles.fxAmountBold, { color: getFxColor(logisticsTotals.FxGainLossINR) }]}>
                            {formatINR(logisticsTotals.FxGainLossINR)}
                          </Text>
                          <Text style={[styles.miniValBold, { color: getFxColor(logisticsTotals.RateDiff) }]}>
                            Diff {formatSignedRateDiff(logisticsTotals.RateDiff)}
                          </Text>
                        </View>
                      </View>
                    </View>
                  )}
                </View>
              )}
            </View>

            {/* 3. Unrealised FX — RMB Still to Pay (Factory Cost + Logistics + TOTAL OPEN) */}
            {unrealisedRows.length > 0 && (
              <View style={[styles.sectionCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                <View style={[styles.sectionHeader, { borderBottomColor: colors.border }]}>
                  <Text style={[styles.sectionTitle, { color: colors.text }]}>Unrealised FX — RMB Still to Pay</Text>
                </View>
                <View>
                  {unrealisedRows.map((uRow, idx) => (
                    <View
                      key={uRow.key || uRow.Component || idx}
                      style={[
                        styles.paymentRow,
                        idx > 0 && { borderTopWidth: 1, borderTopColor: colors.border },
                        uRow.isTotal && {
                          backgroundColor: isDark ? 'rgba(255,255,255,0.04)' : colors.card,
                        },
                      ]}
                    >
                      <View style={styles.rowBetween}>
                        <Text style={[uRow.isTotal ? styles.totalLabel : styles.paymentCode, { color: colors.text }]}>
                          {uRow.Component}
                        </Text>
                        <Text style={[styles.fxAmountBold, { color: getFxColor(uRow.UnrealisedFxINR) }]}>
                          {formatINR(uRow.UnrealisedFxINR)}
                        </Text>
                      </View>

                      <View style={styles.miniMetricsGrid}>
                        <View style={styles.miniMetric}>
                          <Text style={[styles.miniLabel, { color: colors.textTertiary }]}>RMB Owed</Text>
                          <Text style={[styles.miniVal, { color: colors.text }]}>{formatRMB(uRow.RmbOwed)}</Text>
                        </View>
                        <View style={styles.miniMetric}>
                          <Text style={[styles.miniLabel, { color: colors.textTertiary }]}>RMB Paid</Text>
                          <Text style={[styles.miniVal, { color: colors.text }]}>{formatRMB(uRow.RmbPaid)}</Text>
                        </View>
                        <View style={[styles.miniMetric, { alignItems: 'flex-end' }]}>
                          <Text style={[styles.miniLabel, { color: colors.textTertiary }]}>RMB Open</Text>
                          <Text style={[styles.miniValBold, { color: colors.text }]}>{formatRMB(uRow.RmbStillOpen)}</Text>
                        </View>
                      </View>

                      {!uRow.isTotal && (
                        <View style={styles.inrCompareRow}>
                          <Text style={[styles.inrSubText, { color: colors.textSecondary }]}>
                            Agreed / Current: {formatRate(uRow.RateAgreed)} / {formatRate(uRow.CurrentMarketRate)}
                          </Text>
                          <Text style={[styles.miniValBold, { color: getFxColor(uRow.RateDiff) }]}>
                            Diff {formatSignedRateDiff(uRow.RateDiff)}
                          </Text>
                        </View>
                      )}
                    </View>
                  ))}
                </View>
              </View>
            )}

            {/* 4. Project FX Position (Exact 5-Row Excel Spec + FX as % of Total Billed INR) */}
            <View style={[styles.sectionCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
              <View style={[styles.sectionHeader, { borderBottomColor: colors.border }]}>
                <Text style={[styles.sectionTitle, { color: colors.text }]}>Project FX Position</Text>
                <Text style={[styles.sectionSubBadge, { color: colors.textTertiary }]}>Vendor + Logistics + Open</Text>
              </View>
              <View>
                {projectFxPosition.map((row, idx) => (
                  <View
                    key={row.key || idx}
                    style={[
                      styles.positionRow,
                      idx > 0 && { borderTopWidth: 1, borderTopColor: colors.border },
                      (row.isTotal || row.isSubtotal) && {
                        backgroundColor: isDark ? 'rgba(255,255,255,0.04)' : colors.card,
                      },
                    ]}
                  >
                    <View style={styles.rowBetween}>
                      <View style={{ flex: 1, paddingRight: 10 }}>
                        <Text
                          style={[
                            row.isTotal || row.isSubtotal ? styles.totalLabel : styles.positionBucket,
                            { color: colors.text },
                          ]}
                        >
                          {row.Bucket}
                        </Text>
                        <Text style={[styles.positionStatus, { color: colors.textSecondary }]}>
                          {row.Status}
                        </Text>
                      </View>
                      <View style={{ alignItems: 'flex-end' }}>
                        <Text style={[styles.fxAmountBold, { color: getFxColor(row.FxINR) }]}>
                          {formatINR(row.FxINR)}
                        </Text>
                        <Text style={[styles.positionRmb, { color: colors.textSecondary }]}>
                          {formatRMB(row.RMB)}
                        </Text>
                      </View>
                    </View>
                  </View>
                ))}
                <View style={[styles.positionRow, { borderTopWidth: 1, borderTopColor: colors.border }]}>
                  <View style={styles.rowBetween}>
                    <Text style={[styles.totalLabel, { color: colors.text }]}>FX as % of total billed INR</Text>
                    <Text style={[styles.fxAmountBold, { color: getFxColor(headline?.fxAsPercentOfBilling) }]}>
                      {headline?.fxAsPercentOfBilling > 0 ? '+' : ''}
                      {Number(headline?.fxAsPercentOfBilling || 0).toFixed(2)}%
                    </Text>
                  </View>
                </View>
              </View>
            </View>
          </ScrollView>
        )}
      </View>
    );
  }

  // =========================================================================
  // VIEW 1: ALL ORDERS FOREX SUMMARY (Mobile Card List)
  // =========================================================================
  const renderOrderCard = ({ item }) => {
    const gapVal = Number(item.RateGap || 0);
    const hasAgreedRate = Number(item.RateAgreed || 0) > 0;

    return (
      <TouchableOpacity
        activeOpacity={0.75}
        onPress={() => setSelectedOrderId(item.OrderId)}
        style={[
          styles.orderCard,
          {
            backgroundColor: colors.surface,
            borderColor: colors.border,
          },
        ]}
      >
        {/* Top Row: Order Code & Customer + Total Project FX */}
        <View style={styles.orderCardTop}>
          <View style={styles.orderCardTitleBlock}>
            <View style={styles.orderCodeRow}>
              <Text style={[styles.orderCode, { color: colors.text }]}>{item.OrderCode}</Text>
              <Text style={[styles.orderCustomer, { color: colors.text }]} numberOfLines={1}>
                • {item.CustomerName}
              </Text>
            </View>
            {item.ProjectName && item.ProjectName !== item.CustomerName ? (
              <Text style={[styles.orderProject, { color: colors.textSecondary }]} numberOfLines={1}>
                {item.ProjectName}
              </Text>
            ) : null}
          </View>

          <View style={styles.orderFxRight}>
            <Text style={[styles.orderFxValue, { color: getFxColor(item.TotalProjectFxINR) }]}>
              {formatINR(item.TotalProjectFxINR)}
            </Text>
            <MaterialCommunityIcons name="chevron-right" size={18} color={colors.textTertiary} />
          </View>
        </View>

        {/* Billing & RMB Exposure Grid */}
        <View style={[styles.orderMetricsBlock, { borderTopColor: colors.border }]}>
          <View style={styles.orderMetricsRow}>
            <View style={styles.orderMetricCell}>
              <Text style={[styles.miniLabel, { color: colors.textTertiary }]}>Billed (INR)</Text>
              <Text style={[styles.miniVal, { color: colors.text }]} numberOfLines={1}>
                {formatINR(item.TotalBilledINR)}
              </Text>
            </View>
            <View style={[styles.orderMetricCell, { alignItems: 'flex-end' }]}>
              <Text style={[styles.miniLabel, { color: colors.textTertiary }]}>Received (INR)</Text>
              <Text style={[styles.miniVal, { color: colors.text }]} numberOfLines={1}>
                {formatINR(item.ReceivedToDateINR)}
              </Text>
            </View>
          </View>

          <View style={styles.orderMetricsRow}>
            <View style={styles.orderMetricCell}>
              <Text style={[styles.miniLabel, { color: colors.textTertiary }]}>Factory Owed</Text>
              <Text style={[styles.miniVal, { color: colors.text }]} numberOfLines={1}>
                {formatRMB(item.FactoryCostRMB)}
              </Text>
            </View>
            <View style={[styles.orderMetricCell, { alignItems: 'center' }]}>
              <Text style={[styles.miniLabel, { color: colors.textTertiary }]}>Remitted</Text>
              <Text style={[styles.miniVal, { color: colors.text }]} numberOfLines={1}>
                {formatRMB(item.RmbRemitted)}
              </Text>
            </View>
            <View style={[styles.orderMetricCell, { alignItems: 'flex-end' }]}>
              <Text style={[styles.miniLabel, { color: colors.textTertiary }]}>RMB Open</Text>
              <Text style={[styles.miniValBold, { color: colors.text }]} numberOfLines={1}>
                {formatRMB(item.RmbStillOpen)}
              </Text>
            </View>
          </View>
        </View>

        {/* Bottom Rate Comparison Strip: Agreed Rate | Current Rate | Gap */}
        <View
          style={[
            styles.rateStrip,
            {
              backgroundColor: isDark ? 'rgba(255,255,255,0.03)' : colors.card,
              borderTopColor: colors.border,
            },
          ]}
        >
          <View style={styles.rateStripItem}>
            <Text style={[styles.rateStripLabel, { color: colors.textTertiary }]}>Agreed</Text>
            <Text style={[styles.rateStripVal, { color: colors.text }]}>
              {hasAgreedRate ? `₹ ${formatRate(item.RateAgreed)}` : '—'}
            </Text>
          </View>
          <View style={[styles.rateStripItem, { alignItems: 'center' }]}>
            <Text style={[styles.rateStripLabel, { color: colors.textTertiary }]}>Current</Text>
            <Text style={[styles.rateStripVal, { color: colors.textSecondary }]}>
              ₹ {formatRate(item.CurrentMarketRate)}
            </Text>
          </View>
          <View style={[styles.rateStripItem, { alignItems: 'flex-end' }]}>
            <Text style={[styles.rateStripLabel, { color: colors.textTertiary }]}>Gap</Text>
            <Text style={[styles.rateStripValBold, { color: getFxColor(gapVal) }]}>
              {formatSignedRateDiff(gapVal)}
            </Text>
          </View>
        </View>
      </TouchableOpacity>
    );
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      {/* Top Search Bar */}
      <View style={styles.summaryTopControls}>
        <AppTextInput
          value={searchQuery}
          onChangeText={setSearchQuery}
          placeholder="Search order or customer..."
          leftIcon="magnify"
          containerStyle={{ marginBottom: 0 }}
        />
      </View>

      {summaryLoading && !summaryData ? (
        <View style={styles.centerLoader}>
          <ActivityIndicator size="large" color={colors.primary} />
          <Text style={[styles.loaderText, { color: colors.textSecondary }]}>
            Loading Forex summary...
          </Text>
        </View>
      ) : (
        <FlatList
          data={filteredSummaryOrders}
          keyExtractor={(item) => String(item.OrderId)}
          renderItem={renderOrderCard}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={handlePullRefresh} tintColor={colors.primary} />
          }
          ListEmptyComponent={
            <View style={styles.centerLoader}>
              <MaterialCommunityIcons name="currency-usd-off" size={36} color={colors.textTertiary} />
              <Text style={[styles.loaderText, { color: colors.textSecondary }]}>
                No orders found.
              </Text>
            </View>
          }
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  flex1: {
    flex: 1,
  },
  summaryTopControls: {
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 8,
    gap: 10,
  },
  liveRatePill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 10,
    borderWidth: 1,
  },
  liveRateLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  liveDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  liveRateLabel: {
    fontSize: 12,
    fontWeight: '600',
  },
  liveRateRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  liveRateValue: {
    fontSize: 13,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  liveRateTime: {
    fontSize: 11,
    fontWeight: '500',
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  summaryCountChip: {
    height: 46,
    minWidth: 46,
    paddingHorizontal: 10,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  summaryCountText: {
    fontSize: 13,
    fontWeight: '700',
  },
  listContent: {
    paddingHorizontal: 14,
    paddingTop: 4,
    paddingBottom: 28,
    gap: 12,
  },
  centerLoader: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 60,
    gap: 10,
  },
  loaderText: {
    fontSize: 13,
    fontWeight: '500',
  },

  // Order Summary Card
  orderCard: {
    borderRadius: 14,
    borderWidth: 1,
    overflow: 'hidden',
  },
  orderCardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 10,
  },
  orderCardTitleBlock: {
    flex: 1,
    minWidth: 0,
  },
  orderCodeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  orderCode: {
    fontSize: 14,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  orderCustomer: {
    fontSize: 13,
    fontWeight: '600',
    flexShrink: 1,
  },
  orderProject: {
    fontSize: 11,
    marginTop: 2,
  },
  orderFxRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    flexShrink: 0,
  },
  orderFxValue: {
    fontSize: 14,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  orderMetricsBlock: {
    borderTopWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 8,
  },
  orderMetricsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
  },
  orderMetricCell: {
    flex: 1,
  },
  rateStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  rateStripItem: {
    flex: 1,
  },
  rateStripLabel: {
    fontSize: 10,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  rateStripVal: {
    fontSize: 12,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
    marginTop: 1,
  },
  rateStripValBold: {
    fontSize: 12,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
    marginTop: 1,
  },

  // Detail View
  detailHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
    gap: 10,
  },
  iconSquareBtn: {
    width: 40,
    height: 40,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  detailTitleWrap: {
    flex: 1,
    minWidth: 0,
  },
  detailTitle: {
    fontSize: 15,
    fontWeight: '800',
  },
  detailSubtitle: {
    fontSize: 11,
    marginTop: 1,
  },
  detailScrollContent: {
    padding: 14,
    paddingBottom: 32,
    gap: 12,
  },
  kpiGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  kpiCard: {
    width: '48.3%',
    borderRadius: 12,
    borderWidth: 1,
    padding: 12,
  },
  kpiLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 4,
  },
  kpiLabel: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  kpiBadgeText: {
    fontSize: 10,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  kpiValue: {
    fontSize: 15,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
    marginTop: 6,
  },
  kpiSub: {
    fontSize: 10,
    marginTop: 4,
  },
  heroCard: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  heroLeft: {
    flex: 1,
    paddingRight: 10,
  },
  heroRight: {
    alignItems: 'flex-end',
  },
  heroValue: {
    fontSize: 17,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  heroPct: {
    fontSize: 11,
    fontWeight: '700',
    marginTop: 2,
    fontVariant: ['tabular-nums'],
  },

  // Sections
  sectionCard: {
    borderRadius: 14,
    borderWidth: 1,
    overflow: 'hidden',
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderBottomWidth: 1,
  },
  sectionTitle: {
    fontSize: 13,
    fontWeight: '800',
  },
  sectionSubBadge: {
    fontSize: 11,
    fontWeight: '600',
  },
  countPill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 10,
    borderWidth: 1,
  },
  countPillText: {
    fontSize: 11,
    fontWeight: '600',
  },
  emptySection: {
    padding: 20,
    alignItems: 'center',
  },
  emptyText: {
    fontSize: 12,
  },
  paymentRow: {
    paddingHorizontal: 14,
    paddingVertical: 11,
    gap: 8,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  rowLeft: {
    flex: 1,
    paddingRight: 10,
  },
  paymentCode: {
    fontSize: 13,
    fontWeight: '800',
  },
  paymentMeta: {
    fontSize: 11,
    marginTop: 1,
  },
  fxAmountBold: {
    fontSize: 13,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  fxAmountLg: {
    fontSize: 15,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
    marginTop: 2,
  },
  miniMetricsGrid: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
  },
  miniMetric: {
    flex: 1,
  },
  miniLabel: {
    fontSize: 10,
    fontWeight: '600',
  },
  miniVal: {
    fontSize: 12,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
    marginTop: 2,
  },
  miniValBold: {
    fontSize: 12,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
    marginTop: 2,
  },
  inrCompareRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  inrSubText: {
    fontSize: 11,
    fontVariant: ['tabular-nums'],
  },
  totalFooterBox: {
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderTopWidth: 1,
  },
  totalLabel: {
    fontSize: 13,
    fontWeight: '800',
  },
  sectionBody: {
    padding: 14,
    gap: 12,
  },
  kvGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  kvCell: {
    width: '47.5%',
  },
  kvVal: {
    fontSize: 13,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
    marginTop: 2,
  },
  kvValBold: {
    fontSize: 13,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
    marginTop: 2,
  },
  unrealisedResultBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    paddingTop: 10,
  },
  positionRow: {
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  positionBucket: {
    fontSize: 13,
    fontWeight: '600',
  },
  positionStatus: {
    fontSize: 11,
    marginTop: 2,
  },
  positionRmb: {
    fontSize: 11,
    fontVariant: ['tabular-nums'],
    marginTop: 2,
  },
});
