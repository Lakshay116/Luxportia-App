import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  ActivityIndicator,
  RefreshControl,
  Platform,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme } from '../../theme/ThemeContext';
import AppTextInput from '../../common/components/AppTextInput';
import AppCard from '../../common/components/AppCard';
import AppStatusBadge from '../../common/components/AppStatusBadge';
import showToast from '../../common/components/AppToast';
import paymentService from '../../api/paymentService';
import { formatAmountWithCurrency } from '../../utils/currencyHelper';

/**
 * Mobile Select Customer Order Screen
 * Matches Web ERP SelectOrderForPaymentView 1:1.
 */
export default function SelectCustomerOrderScreen({ navigation }) {
  const { colors, isDark } = useAppTheme();
  const insets = useSafeAreaInsets();

  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL'); // 'ALL' | 'OPEN' | 'PARTLY_PAID'
  const [selectedOrders, setSelectedOrders] = useState([]);

  // 1. Fetch Open Customer Orders
  const fetchOpenOrders = useCallback(async (isSilent = false) => {
    if (!isSilent && !refreshing) {
      setLoading(true);
    }
    try {
      const data = await paymentService.getOpenOrders('CUSTOMER');
      const list = Array.isArray(data) ? data : data?.data || [];
      setOrders(list);
    } catch (err) {
      if (!isSilent) {
        console.warn('Failed to load open orders:', err);
        showToast.error(err.message || 'Failed to load open orders');
      }
    } finally {
      setLoading(false);
    }
  }, [refreshing]);

  useEffect(() => {
    fetchOpenOrders();
  }, [fetchOpenOrders]);

  const onRefresh = async () => {
    setRefreshing(true);
    await fetchOpenOrders(true);
    setRefreshing(false);
  };

  // 2. Filter Orders (excludes fully paid, applies search and status tab)
  const filteredOrders = useMemo(() => {
    return (orders || []).filter((ord) => {
      const rawBal =
        ord.RemainingPayable !== undefined && ord.RemainingPayable !== null
          ? Number(ord.RemainingPayable)
          : Number(ord.TotalAmount || 0);
      const isPaid = rawBal <= 0.01 || ord.Status === 'Paid';
      if (isPaid) return false;

      const q = searchQuery.toLowerCase().trim();
      const matchesSearch =
        !q ||
        (ord.OrderCode && ord.OrderCode.toLowerCase().includes(q)) ||
        (ord.CustomerName && ord.CustomerName.toLowerCase().includes(q)) ||
        (ord.ProjectName && ord.ProjectName.toLowerCase().includes(q));

      const isPartlyPaid = ord.Status === 'Partly Paid';
      const isOpen = ord.Status === 'Open';

      if (statusFilter === 'OPEN') return matchesSearch && isOpen;
      if (statusFilter === 'PARTLY_PAID') return matchesSearch && isPartlyPaid;
      return matchesSearch;
    });
  }, [orders, searchQuery, statusFilter]);

  // Active customer constraint: all selected orders must belong to the same customer
  const activeCustomerId = selectedOrders[0]?.CustomerId;
  const activeCustomerName = selectedOrders[0]?.CustomerName;

  // Toggle Order Selection
  const handleToggleOrder = (order) => {
    const rawBal =
      order.RemainingPayable !== undefined && order.RemainingPayable !== null
        ? Number(order.RemainingPayable)
        : Number(order.TotalAmount || 0);
    if (rawBal <= 0.01) return;

    const isDifferentCustomer =
      selectedOrders.length > 0 &&
      (activeCustomerId
        ? order.CustomerId !== activeCustomerId
        : order.CustomerName !== activeCustomerName);

    if (isDifferentCustomer) {
      showToast.warning(`All selected orders must belong to the same customer: ${activeCustomerName}`);
      return;
    }

    const orderKey = order.OrderId || order.id;
    const isAlreadySelected = selectedOrders.some((o) => (o.OrderId || o.id) === orderKey);

    if (isAlreadySelected) {
      setSelectedOrders((prev) => prev.filter((o) => (o.OrderId || o.id) !== orderKey));
    } else {
      setSelectedOrders((prev) => [...prev, order]);
    }
  };

  // Total payable for selected orders
  const totalSelectedPayable = useMemo(() => {
    return selectedOrders.reduce((sum, r) => {
      const bal =
        r.RemainingPayable !== undefined && r.RemainingPayable !== null
          ? Number(r.RemainingPayable)
          : Number(r.TotalAmount || 0);
      return sum + Math.max(0, bal);
    }, 0);
  }, [selectedOrders]);

  const currencySymbol =
    selectedOrders[0]?.CurrencySymbol || orders[0]?.CurrencySymbol || '¥';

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

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      {/* 1. Subtitle Banner */}
      <View style={[styles.subtitleBanner, { backgroundColor: isDark ? colors.surface : '#ffffff', borderBottomColor: colors.border }]}>
        <Text style={[styles.subtitleText, { color: colors.textSecondary }]}>
          Choose one or more open orders to record customer payment vouchers.
        </Text>
      </View>

      {/* 2. Search & Filter Bar */}
      <View style={[styles.filterBar, { backgroundColor: isDark ? colors.surface : '#ffffff', borderBottomColor: colors.border }]}>
        <AppTextInput
          placeholder="Search project, customer, factory, code..."
          icon="magnify"
          value={searchQuery}
          onChangeText={setSearchQuery}
          style={{ marginBottom: 8 }}
        />

        <View style={styles.tabsRow}>
          <View style={styles.countWrap}>
            <Text style={[styles.openOrdersLabel, { color: colors.text }]}>Open Orders</Text>
            <View style={[styles.countBadge, { backgroundColor: isDark ? 'rgba(99, 102, 241, 0.18)' : '#e0e7ff' }]}>
              <Text style={[styles.countBadgeText, { color: colors.primary }]}>
                {filteredOrders.length} {filteredOrders.length === 1 ? 'record' : 'records'}
              </Text>
            </View>
          </View>

          <View style={[styles.filterChips, { backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : '#f1f5f9', borderColor: colors.border }]}>
            {['ALL', 'OPEN', 'PARTLY_PAID'].map((st) => {
              const isActive = statusFilter === st;
              const label = st === 'ALL' ? 'All' : st === 'OPEN' ? 'Open' : 'Partly Paid';
              return (
                <TouchableOpacity
                  key={st}
                  onPress={() => setStatusFilter(st)}
                  style={[
                    styles.chipBtn,
                    isActive && {
                      backgroundColor: isDark ? colors.surface : '#ffffff',
                      shadowColor: '#000',
                      shadowOffset: { width: 0, height: 1 },
                      shadowOpacity: 0.1,
                      shadowRadius: 2,
                      elevation: 1,
                    },
                  ]}
                  activeOpacity={0.8}
                >
                  <Text
                    style={[
                      styles.chipText,
                      {
                        color: isActive ? colors.primary : colors.textSecondary,
                        fontFamily: isActive ? 'Inter-Bold' : 'Inter-Medium',
                      },
                    ]}
                  >
                    {label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>
      </View>

      {/* 3. Open Orders List */}
      {loading && !refreshing && orders.length === 0 ? (
        <View style={styles.centerContainer}>
          <ActivityIndicator size="large" color={colors.primary} />
          <Text style={[styles.loadingText, { color: colors.textSecondary }]}>
            Loading Open Orders...
          </Text>
        </View>
      ) : (
        <FlatList
          data={filteredOrders}
          keyExtractor={(item) => String(item.OrderId || item.id)}
          contentContainerStyle={[
            styles.listContent,
            selectedOrders.length > 0 && { paddingBottom: 110 },
          ]}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              colors={[colors.primary]}
              tintColor={colors.primary}
            />
          }
          renderItem={({ item }) => {
            const rawBal =
              item.RemainingPayable !== undefined && item.RemainingPayable !== null
                ? Number(item.RemainingPayable)
                : Number(item.TotalAmount || 0);
            const balDue = Math.max(0, rawBal);
            const totalAmt = Number(item.TotalAmount || 0);
            const isSelected = selectedOrders.some((o) => (o.OrderId || o.id) === (item.OrderId || item.id));

            const isDifferentCustomer =
              selectedOrders.length > 0 &&
              (activeCustomerId
                ? item.CustomerId !== activeCustomerId
                : item.CustomerName !== activeCustomerName);

            const isItemDisabled = balDue <= 0.01 || isDifferentCustomer;
            const sym = item.CurrencySymbol || currencySymbol;

            const handleCardPress = () => {
              if (isItemDisabled) {
                if (isDifferentCustomer) {
                  showToast.info(`Orders must be for the same customer (${activeCustomerName})`);
                } else if (balDue <= 0.01) {
                  showToast.info('This order is already fully paid');
                }
                return;
              }
              handleToggleOrder(item);
            };

            return (
              <TouchableOpacity
                activeOpacity={isItemDisabled ? 0.95 : 0.88}
                onPress={handleCardPress}
                style={styles.cardContainer}
              >
                <AppCard
                  style={[
                    styles.card,
                    isSelected && {
                      borderColor: '#10b981',
                      borderWidth: 1.5,
                    },
                  ]}
                >
                  <View style={styles.cardHeaderRow}>
                    <TouchableOpacity
                      onPress={handleCardPress}
                      style={[
                        styles.checkboxBtn,
                        {
                          borderColor: isSelected ? '#10b981' : colors.border,
                          backgroundColor: isSelected
                            ? '#10b981'
                            : isItemDisabled
                            ? isDark
                              ? 'rgba(255, 255, 255, 0.03)'
                              : '#f1f5f9'
                            : isDark
                            ? 'rgba(255, 255, 255, 0.05)'
                            : '#ffffff',
                          opacity: isItemDisabled ? 0.45 : 1,
                        },
                      ]}
                      activeOpacity={0.7}
                    >
                      {isSelected ? (
                        <MaterialCommunityIcons name="check" size={13} color="#ffffff" />
                      ) : null}
                    </TouchableOpacity>

                    <View style={styles.orderCodeWrap}>
                      <Text style={[styles.orderCodeText, { color: colors.text }]}>
                        {item.OrderCode || `SO-${item.OrderId}`}
                      </Text>
                      {item.ProjectName ? (
                        <Text style={[styles.projectSubtitle, { color: colors.textSecondary }]} numberOfLines={1}>
                          {item.ProjectName}
                        </Text>
                      ) : null}
                    </View>

                    <AppStatusBadge
                      label={item.Status || 'Open'}
                      type={item.Status === 'Partly Paid' ? 'warning' : 'info'}
                    />
                  </View>

                  {/* Customer info */}
                  <View style={styles.customerRow}>
                    <Text style={[styles.customerLabel, { color: colors.textTertiary }]}>Customer: </Text>
                    <Text style={[styles.customerVal, { color: colors.text }]} numberOfLines={1}>
                      {item.CustomerName || '—'}
                    </Text>
                  </View>

                  {/* KPI Numbers Row */}
                  <View
                    style={[
                      styles.kpiBar,
                      {
                        backgroundColor: isDark ? 'rgba(255, 255, 255, 0.04)' : '#f8fafc',
                        borderColor: colors.border,
                      },
                    ]}
                  >
                    <View style={styles.kpiCol}>
                      <Text style={[styles.kpiLabel, { color: colors.textTertiary }]}>TOTAL AMOUNT</Text>
                      <Text style={[styles.kpiVal, { color: colors.text }]}>
                        {formatAmountWithCurrency(totalAmt, item.Currency || 'CNY')}
                      </Text>
                    </View>

                    <View style={[styles.kpiDivider, { backgroundColor: colors.border }]} />

                    <View style={styles.kpiCol}>
                      <Text style={[styles.kpiLabel, { color: colors.textTertiary }]}>BALANCE</Text>
                      <Text style={[styles.kpiValBold, { color: balDue > 0 ? '#ef4444' : '#10b981' }]}>
                        {formatAmountWithCurrency(balDue, item.Currency || 'CNY')}
                      </Text>
                    </View>
                  </View>

                  {/* Footer date */}
                  <View style={[styles.cardFooter, { borderTopColor: colors.border }]}>
                    <Text style={[styles.createdDateText, { color: colors.textTertiary }]}>
                      Created {formatDate(item.CreatedDate)}
                    </Text>
                  </View>
                </AppCard>
              </TouchableOpacity>
            );
          }}
          ListEmptyComponent={
            <View style={styles.emptyContainer}>
              <MaterialCommunityIcons
                name="clipboard-check-outline"
                size={44}
                color={colors.textTertiary}
                style={{ marginBottom: 8, opacity: 0.6 }}
              />
              <Text style={[styles.emptyTitle, { color: colors.text }]}>
                No Open Orders Pending Payment
              </Text>
              <Text style={[styles.emptySubtitle, { color: colors.textSecondary }]}>
                All customer orders have been fully settled or none match your filter.
              </Text>
            </View>
          }
        />
      )}

      {/* 4. Floating Bottom Action Dock (Exact 1:1 Web Parity) */}
      {selectedOrders.length > 0 && (
        <View
          style={[
            styles.floatingDock,
            { bottom: Math.max(insets.bottom, 12) + 8 },
          ]}
        >
          <View style={styles.dockLeft}>
            <View style={styles.dockPayRow}>
              <Text style={styles.dockPayLabel}>Pay </Text>
              <Text style={styles.dockPayAmount}>
                {formatAmountWithCurrency(totalSelectedPayable, selectedOrders[0]?.Currency || 'CNY')}
              </Text>
              <Text style={styles.dockPayLabel}> for {selectedOrders.length} {selectedOrders.length === 1 ? 'order' : 'orders'}</Text>
            </View>
            <View style={styles.dockCustomerPill}>
              <Text style={styles.dockCustomerText} numberOfLines={1}>
                {activeCustomerName}
              </Text>
            </View>
          </View>

          <View style={styles.dockButtonsRow}>
            <TouchableOpacity
              onPress={() => setSelectedOrders([])}
              style={styles.dockCancelBtn}
              activeOpacity={0.8}
            >
              <Text style={styles.dockCancelBtnText}>Cancel</Text>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() => navigation.navigate('CustomerPaymentForm', { selectedOrders })}
              style={styles.dockRecordBtn}
              activeOpacity={0.8}
            >
              <Text style={styles.dockRecordBtnText}>Record Payment</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  subtitleBanner: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  subtitleText: {
    fontSize: 12,
    fontFamily: 'Inter-Regular',
  },
  filterBar: {
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  tabsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  countWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  openOrdersLabel: {
    fontSize: 13,
    fontFamily: 'Inter-Bold',
  },
  countBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 8,
  },
  countBadgeText: {
    fontSize: 10.5,
    fontFamily: 'Inter-Bold',
  },
  filterChips: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 8,
    borderWidth: 1,
    padding: 2,
  },
  chipBtn: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  chipText: {
    fontSize: 11,
  },
  listContent: {
    padding: 12,
    paddingBottom: 24,
  },
  cardContainer: {
    marginBottom: 10,
  },
  card: {
    borderRadius: 12,
    padding: 12,
    gap: 8,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  checkboxBtn: {
    width: 20,
    height: 20,
    borderRadius: 5,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  orderCodeWrap: {
    flex: 1,
  },
  orderCodeText: {
    fontSize: 14.5,
    fontFamily: 'Inter-Bold',
  },
  projectSubtitle: {
    fontSize: 11.5,
    fontFamily: 'Inter-Regular',
    marginTop: 1,
  },
  customerRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  customerLabel: {
    fontSize: 12,
    fontFamily: 'Inter-Regular',
  },
  customerVal: {
    fontSize: 12.5,
    fontFamily: 'Inter-SemiBold',
    flexShrink: 1,
  },
  kpiBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 8,
    borderWidth: 1,
  },
  kpiCol: {
    flex: 1,
    gap: 1,
  },
  kpiDivider: {
    width: 1,
    height: 24,
    marginHorizontal: 8,
  },
  kpiLabel: {
    fontSize: 9.5,
    fontFamily: 'Inter-Bold',
    letterSpacing: 0.4,
  },
  kpiVal: {
    fontSize: 13.5,
    fontFamily: 'Inter-Bold',
    marginTop: 1,
  },
  kpiValBold: {
    fontSize: 13.5,
    fontFamily: 'Inter-Bold',
    marginTop: 1,
  },
  cardFooter: {
    paddingTop: 6,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  createdDateText: {
    fontSize: 11,
    fontFamily: 'Inter-Regular',
  },
  centerContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  loadingText: {
    fontSize: 13,
    fontFamily: 'Inter-Medium',
    marginTop: 10,
  },
  emptyContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 60,
    paddingHorizontal: 24,
  },
  emptyTitle: {
    fontSize: 14.5,
    fontFamily: 'Inter-Bold',
    marginBottom: 4,
  },
  emptySubtitle: {
    fontSize: 12,
    fontFamily: 'Inter-Regular',
    textAlign: 'center',
  },
  floatingDock: {
    position: 'absolute',
    left: 12,
    right: 12,
    backgroundColor: '#1e293b',
    borderRadius: 16,
    paddingVertical: 12,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 8,
    elevation: 8,
    borderWidth: 1,
    borderColor: '#334155',
  },
  dockLeft: {
    flex: 1,
    marginRight: 10,
  },
  dockPayRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    flexWrap: 'wrap',
  },
  dockPayLabel: {
    color: '#cbd5e1',
    fontSize: 11.5,
    fontFamily: 'Inter-Medium',
  },
  dockPayAmount: {
    color: '#ffffff',
    fontSize: 14,
    fontFamily: 'Inter-Bold',
  },
  dockCustomerPill: {
    alignSelf: 'flex-start',
    backgroundColor: 'rgba(59, 130, 246, 0.25)',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    marginTop: 3,
  },
  dockCustomerText: {
    color: '#93c5fd',
    fontSize: 10.5,
    fontFamily: 'Inter-SemiBold',
  },
  dockButtonsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  dockCancelBtn: {
    backgroundColor: '#334155',
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 8,
  },
  dockCancelBtnText: {
    color: '#e2e8f0',
    fontSize: 12,
    fontFamily: 'Inter-SemiBold',
  },
  dockRecordBtn: {
    backgroundColor: '#4f46e5',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
  },
  dockRecordBtnText: {
    color: '#ffffff',
    fontSize: 12,
    fontFamily: 'Inter-Bold',
  },
});
