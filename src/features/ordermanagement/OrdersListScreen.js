import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  RefreshControl,
  TouchableOpacity,
  ActivityIndicator,
  Modal,
  ScrollView,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme } from '../../theme/ThemeContext';
import AppTextInput from '../../common/components/AppTextInput';
import AppDropdownInput from '../../common/components/AppDropdownInput';
import AppDateInput from '../../common/components/AppDateInput';
import AppButton from '../../common/components/AppButton';
import { showToast } from '../../common/components/AppToast';
import OrderCard from './OrderCard';
import orderService from '../../api/orderService';
import customerService from '../../api/customerService';
import architectService from '../../api/architectService';
import authService from '../../api/authService';
import { getFormPermissions } from '../../utils/permissions';

const PAGE_SIZE = 10;

const ORDER_STATUS_OPTIONS = [
  { label: 'Draft', value: 'Draft' },
  { label: 'Extracting PI', value: 'In Progress' },
  { label: 'In Production (Finalized)', value: 'Finalized' },
  { label: 'QC Approved', value: 'QCApproved' },
  { label: 'Packed', value: 'Packed' },
  { label: 'Containerized', value: 'Containerized' },
  { label: 'Shipped', value: 'Shipped' },
];

export default function OrdersListScreen({ navigation }) {
  const { colors, isDark } = useAppTheme();
  const insets = useSafeAreaInsets();
  const [currentUser, setCurrentUser] = useState(null);
  const [orders, setOrders] = useState([]);
  const [totalCount, setTotalCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [searchText, setSearchText] = useState('');

  // Filter Bottom Sheet State
  const [isFilterSheetOpen, setIsFilterSheetOpen] = useState(false);
  const [customers, setCustomers] = useState([]);
  const [architects, setArchitects] = useState([]);
  const [appliedFilters, setAppliedFilters] = useState({
    customerId: null,
    architectId: null,
    status: null,
    startDate: null,
    endDate: null,
  });
  const [draftFilters, setDraftFilters] = useState({
    customerId: null,
    architectId: null,
    status: null,
    startDate: null,
    endDate: null,
  });

  const isFirstRender = useRef(true);

  useEffect(() => {
    authService.getCurrentUser().then(setCurrentUser);
  }, []);

  // Load filter dropdown options lazily when Filter Sheet opens
  useEffect(() => {
    if (!isFilterSheetOpen) return;
    if (customers.length === 0) {
      customerService
        .getAll()
        .then((res) => {
          const list = Array.isArray(res) ? res : res?.data || [];
          setCustomers(
            list.map((c) => ({
              label: c.CustomerName || c.Name,
              value: c.CustomerId,
            }))
          );
        })
        .catch(() => {});
    }
    if (architects.length === 0) {
      architectService
        .getAll()
        .then((res) => {
          const list = Array.isArray(res) ? res : res?.data || [];
          setArchitects(
            list.map((a) => ({
              label: a.Name || a.FirmName,
              value: a.ArchitectId,
            }))
          );
        })
        .catch(() => {});
    }
  }, [isFilterSheetOpen, customers.length, architects.length]);

  const permissions = getFormPermissions(currentUser, 'Orders');

  const activeFilterCount = useMemo(() => {
    let count = 0;
    if (appliedFilters.customerId) count++;
    if (appliedFilters.architectId) count++;
    if (appliedFilters.status) count++;
    if (appliedFilters.startDate || appliedFilters.endDate) count++;
    return count;
  }, [appliedFilters]);

  const buildQueryParams = useCallback((offset, query, filters) => {
    const params = {
      limit: PAGE_SIZE,
      offset,
    };
    if (query.trim()) params.search = query.trim();
    if (filters?.customerId) params.customerId = filters.customerId;
    if (filters?.architectId) params.architectId = filters.architectId;
    if (filters?.status) params.status = filters.status;
    if (filters?.startDate) params.startDate = filters.startDate;
    if (filters?.endDate) params.endDate = filters.endDate;
    return params;
  }, []);

  // Fetch Orders from API with pagination & filters
  const fetchOrders = useCallback(
    async (offset = 0, isAppend = false, query = searchText, filters = appliedFilters, silent = false) => {
      if (!silent) {
        if (isAppend) {
          setLoadingMore(true);
        } else if (offset === 0 && !refreshing) {
          setLoading(true);
        }
      }

      try {
        const params = buildQueryParams(offset, query, filters);
        const res = await orderService.getAll(params);
        const list = Array.isArray(res) ? res : res?.data || [];
        const total = res?.count !== undefined ? res.count : list.length;

        setTotalCount(total);
        if (isAppend) {
          setOrders((prev) => [...prev, ...list]);
        } else {
          setOrders(list);
        }
      } catch (err) {
        if (!silent) console.warn('Failed to load orders:', err.message);
      } finally {
        if (!silent) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [refreshing, searchText, appliedFilters, buildQueryParams]
  );

  // Initial load
  useEffect(() => {
    fetchOrders(0, false, '', appliedFilters);
  }, []);

  // Debounced search & filter updates
  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }
    const timer = setTimeout(() => {
      fetchOrders(0, false, searchText, appliedFilters);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchText, appliedFilters]);

  // Re-fetch whenever screen comes into focus
  useEffect(() => {
    const unsubscribe = navigation.addListener('focus', () => {
      fetchOrders(0, false, searchText, appliedFilters, true);
    });
    return unsubscribe;
  }, [navigation, searchText, appliedFilters]);

  // Auto-poll every 5s if any order is currently 'In Progress' (background PI extraction)
  const hasInProgressOrders = useMemo(
    () => orders.some((o) => o?.OrderStatus === 'In Progress'),
    [orders]
  );

  useEffect(() => {
    if (!hasInProgressOrders) return;
    const interval = setInterval(() => {
      if (navigation.isFocused()) {
        fetchOrders(0, false, searchText, appliedFilters, true);
      }
    }, 5000);
    return () => clearInterval(interval);
  }, [hasInProgressOrders, navigation, searchText, appliedFilters]);

  // Pull to refresh
  const onRefresh = async () => {
    setRefreshing(true);
    await fetchOrders(0, false, searchText, appliedFilters);
    setRefreshing(false);
  };

  // Load more on scroll reach bottom
  const handleLoadMore = () => {
    if (loading || loadingMore || refreshing) return;
    if (orders.length < totalCount) {
      fetchOrders(orders.length, true, searchText, appliedFilters);
    }
  };

  const handleOpenFilterSheet = () => {
    setDraftFilters({ ...appliedFilters });
    setIsFilterSheetOpen(true);
  };

  const handleApplyFilters = () => {
    setAppliedFilters({ ...draftFilters });
    setIsFilterSheetOpen(false);
  };

  const handleResetFilters = () => {
    const empty = {
      customerId: null,
      architectId: null,
      status: null,
      startDate: null,
      endDate: null,
    };
    setDraftFilters(empty);
    setAppliedFilters(empty);
    setIsFilterSheetOpen(false);
  };

  const handleExportOrders = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      const exportParams = {};
      if (searchText.trim()) exportParams.search = searchText.trim();
      if (appliedFilters.customerId) exportParams.customerId = appliedFilters.customerId;
      if (appliedFilters.architectId) exportParams.architectId = appliedFilters.architectId;
      if (appliedFilters.status) exportParams.status = appliedFilters.status;
      if (appliedFilters.startDate) exportParams.startDate = appliedFilters.startDate;
      if (appliedFilters.endDate) exportParams.endDate = appliedFilters.endDate;
      await orderService.exportOrders(exportParams);
      showToast.success('Orders report exported successfully!');
    } catch (err) {
      showToast.error(err.message || 'Failed to export orders');
    } finally {
      setExporting(false);
    }
  };

  const handleSelectOrder = (order) => {
    navigation.navigate('OrderForm', { orderId: order.OrderId, order });
  };

  const handleEditOrder = (order) => {
    navigation.navigate('OrderForm', { orderId: order.OrderId, order: { ...order } });
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      {/* 1. Top Search Header Bar with Filter Icon inside Search Bar + Export Button */}
      <View style={[styles.topBar, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}>
        <View style={styles.searchRow}>
          <AppTextInput
            placeholder="Search project, customer, code..."
            icon="magnify"
            value={searchText}
            onChangeText={setSearchText}
            style={{ flex: 1, marginBottom: 0 }}
            rightAccessory={
              <TouchableOpacity
                onPress={handleOpenFilterSheet}
                style={styles.searchFilterBtn}
                activeOpacity={0.7}
                hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
              >
                <MaterialCommunityIcons
                  name="filter-variant"
                  size={20}
                  color={activeFilterCount > 0 ? colors.primary : colors.textSecondary}
                />
                {activeFilterCount > 0 && (
                  <View style={[styles.filterBadge, { backgroundColor: colors.primary }]}>
                    <Text style={styles.filterBadgeText}>{activeFilterCount}</Text>
                  </View>
                )}
              </TouchableOpacity>
            }
          />
          {permissions.canExport && (
            <TouchableOpacity
              onPress={handleExportOrders}
              disabled={exporting}
              style={[
                styles.exportIconBtn,
                {
                  backgroundColor: isDark ? colors.surfaceSecondary : '#f8fafc',
                  borderColor: colors.border,
                },
              ]}
              activeOpacity={0.7}
            >
              {exporting ? (
                <ActivityIndicator size="small" color={colors.primary} />
              ) : (
                <MaterialCommunityIcons name="download-outline" size={20} color={colors.text} />
              )}
            </TouchableOpacity>
          )}
        </View>
      </View>

      {/* 2. Orders Cards List */}
      {loading && !refreshing && orders.length === 0 ? (
        <View style={styles.centerContainer}>
          <ActivityIndicator size="large" color={colors.primary} />
          <Text style={[styles.loadingText, { color: colors.textSecondary }]}>
            Loading Orders Management...
          </Text>
        </View>
      ) : (
        <FlatList
          data={orders}
          keyExtractor={(item) => String(item.OrderId || item.id || Math.random())}
          renderItem={({ item }) => (
            <OrderCard
              order={item}
              onPress={handleSelectOrder}
              onEdit={permissions.canUpdate ? handleEditOrder : undefined}
            />
          )}
          contentContainerStyle={styles.listContent}
          onEndReached={handleLoadMore}
          onEndReachedThreshold={0.3}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              colors={[colors.primary]}
              tintColor={colors.primary}
            />
          }
          ListHeaderComponent={
            <View style={styles.summaryBar}>
              <Text style={[styles.summaryText, { color: colors.textSecondary }]}>
                {totalCount > 0
                  ? `Showing ${orders.length} of ${totalCount} Orders`
                  : '0 Orders Registered'}
              </Text>
              {activeFilterCount > 0 && (
                <TouchableOpacity onPress={handleResetFilters}>
                  <Text style={[styles.clearFiltersText, { color: colors.primary }]}>
                    Clear Filters ({activeFilterCount})
                  </Text>
                </TouchableOpacity>
              )}
            </View>
          }
          ListFooterComponent={
            loadingMore ? (
              <View style={styles.footerLoader}>
                <ActivityIndicator size="small" color={colors.primary} />
                <Text style={[styles.footerText, { color: colors.textSecondary }]}>
                  Loading more orders...
                </Text>
              </View>
            ) : orders.length > 0 && orders.length >= totalCount && totalCount > PAGE_SIZE ? (
              <View style={styles.footerEnd}>
                <Text style={[styles.footerEndText, { color: colors.textTertiary }]}>
                  All {totalCount} orders loaded
                </Text>
              </View>
            ) : null
          }
          ListEmptyComponent={
            !loading ? (
              <View style={styles.emptyContainer}>
                <MaterialCommunityIcons
                  name="shopping-outline"
                  size={54}
                  color={colors.textTertiary}
                  style={{ marginBottom: 12 }}
                />
                <Text style={[styles.emptyTitle, { color: colors.text }]}>
                  No Orders Found
                </Text>
                <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
                  {searchText || activeFilterCount > 0
                    ? 'No sales orders match your search or filters. Try adjusting them.'
                    : 'Get started by creating your first client project order using the button below.'}
                </Text>
              </View>
            ) : null
          }
        />
      )}

      {/* 3. Filter Bottom Sheet */}
      <Modal
        visible={isFilterSheetOpen}
        transparent
        animationType="slide"
        statusBarTranslucent={true}
        onRequestClose={() => setIsFilterSheetOpen(false)}
      >
        <View style={styles.modalOverlay}>
          <TouchableOpacity
            style={StyleSheet.absoluteFillObject}
            activeOpacity={1}
            onPress={() => setIsFilterSheetOpen(false)}
          />
          <View
            style={[
              styles.filterSheet,
              {
                backgroundColor: isDark ? colors.surface : '#ffffff',
                borderTopColor: colors.border,
                paddingBottom: Math.max(insets.bottom, 18),
              },
            ]}
          >
            <View style={[styles.filterHeader, { borderBottomColor: colors.border }]}>
              <Text style={[styles.filterTitle, { color: colors.text }]}>Filter Orders</Text>
              <TouchableOpacity onPress={() => setIsFilterSheetOpen(false)} style={{ padding: 4 }}>
                <MaterialCommunityIcons name="close" size={20} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            <ScrollView contentContainerStyle={styles.filterContent} keyboardShouldPersistTaps="handled">
              <AppDropdownInput
                label="Customer"
                placeholder="All Customers"
                searchable={true}
                options={customers}
                value={draftFilters.customerId}
                onSelect={(val) => setDraftFilters((prev) => ({ ...prev, customerId: val }))}
              />
              <AppDropdownInput
                label="Architect"
                placeholder="All Architects"
                searchable={true}
                options={architects}
                value={draftFilters.architectId}
                onSelect={(val) => setDraftFilters((prev) => ({ ...prev, architectId: val }))}
              />
              <AppDropdownInput
                label="Order Status"
                placeholder="All Statuses"
                options={ORDER_STATUS_OPTIONS}
                value={draftFilters.status}
                onSelect={(val) => setDraftFilters((prev) => ({ ...prev, status: val }))}
              />
              <View style={styles.dateRow}>
                <View style={{ flex: 1 }}>
                  <AppDateInput
                    label="Start Date"
                    placeholder="Select start date"
                    value={draftFilters.startDate}
                    onChange={(val) => setDraftFilters((prev) => ({ ...prev, startDate: val }))}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <AppDateInput
                    label="End Date"
                    placeholder="Select end date"
                    value={draftFilters.endDate}
                    onChange={(val) => setDraftFilters((prev) => ({ ...prev, endDate: val }))}
                  />
                </View>
              </View>
            </ScrollView>

            <View style={[styles.filterFooter, { borderTopColor: colors.border }]}>
              <AppButton
                title="Reset"
                variant="outline"
                onPress={handleResetFilters}
                style={{ flex: 1 }}
              />
              <AppButton
                title="Apply Filters"
                onPress={handleApplyFilters}
                style={{ flex: 1.4 }}
              />
            </View>
          </View>
        </View>
      </Modal>

      {/* 4. Floating Action Button (FAB) to Create Order */}
      {permissions.canCreate && (
        <TouchableOpacity
          onPress={() => navigation.navigate('OrderForm', { order: null })}
          style={[
            styles.fab,
            {
              backgroundColor: colors.primary,
              shadowColor: '#000000',
            },
          ]}
          activeOpacity={0.85}
        >
          <MaterialCommunityIcons name="plus" size={28} color="#ffffff" />
        </TouchableOpacity>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  topBar: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  searchFilterBtn: {
    paddingHorizontal: 10,
    height: '100%',
    justifyContent: 'center',
    alignItems: 'center',
    position: 'relative',
  },
  filterBadge: {
    position: 'absolute',
    top: 6,
    right: 4,
    minWidth: 15,
    height: 15,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 3,
  },
  filterBadgeText: {
    color: '#ffffff',
    fontSize: 9,
    fontWeight: '800',
  },
  exportIconBtn: {
    width: 44,
    height: 44,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  listContent: {
    padding: 14,
    paddingBottom: 90,
  },
  summaryBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  summaryText: {
    fontSize: 12,
    fontWeight: '600',
  },
  clearFiltersText: {
    fontSize: 12,
    fontWeight: '700',
  },
  centerContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  loadingText: {
    marginTop: 12,
    fontSize: 13,
  },
  footerLoader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 16,
    gap: 8,
  },
  footerText: {
    fontSize: 12,
    fontWeight: '500',
  },
  footerEnd: {
    alignItems: 'center',
    paddingVertical: 14,
  },
  footerEndText: {
    fontSize: 11,
    fontStyle: 'italic',
  },
  emptyContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 60,
    paddingHorizontal: 30,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '700',
    marginBottom: 6,
  },
  emptyText: {
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 18,
  },
  modalOverlay: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
  },
  filterSheet: {
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderTopWidth: 1,
    maxHeight: '80%',
  },
  filterHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderBottomWidth: 1,
  },
  filterTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  filterContent: {
    padding: 16,
    gap: 10,
  },
  dateRow: {
    flexDirection: 'row',
    gap: 10,
  },
  filterFooter: {
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: 16,
    paddingTop: 12,
    borderTopWidth: 1,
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
