import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  RefreshControl,
  TouchableOpacity,
  ActivityIndicator,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAppTheme } from '../../theme/ThemeContext';
import AppTextInput from '../../common/components/AppTextInput';
import CustomerCard from './CustomerCard';
import customerService from '../../api/customerService';
import authService from '../../api/authService';
import { exportReportToCSV } from '../../utils/exportHelper';
import { showToast } from '../../common/components/AppToast';
import { getFormPermissions } from '../../utils/permissions';

const PAGE_SIZE = 10;

export default function CustomerMasterScreen({ navigation }) {
  const { colors, isDark } = useAppTheme();
  const [currentUser, setCurrentUser] = useState(null);
  const [customers, setCustomers] = useState([]);
  const [totalCount, setTotalCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [searchText, setSearchText] = useState('');

  const isFirstRender = useRef(true);

  // Fetch Customers from API with pagination (limit + offset)
  const fetchCustomers = useCallback(async (offset = 0, isAppend = false, query = '') => {
    if (isAppend) {
      setLoadingMore(true);
    } else if (offset === 0 && !refreshing) {
      setLoading(true);
    }

    try {
      const params = {
        limit: PAGE_SIZE,
        offset,
      };
      if (query.trim()) {
        params.search = query.trim();
      }

      const res = await customerService.getAll(params);
      const list = Array.isArray(res) ? res : res.data || [];
      const total = res.count !== undefined ? res.count : list.length;

      setTotalCount(total);
      if (isAppend) {
        setCustomers((prev) => [...prev, ...list]);
      } else {
        setCustomers(list);
      }
    } catch (err) {
      console.warn('Failed to load customers:', err.message);
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  }, [refreshing]);

  // Initial load
  useEffect(() => {
    authService.getCurrentUser().then(setCurrentUser);
    fetchCustomers(0, false, '');
  }, []);

  const permissions = getFormPermissions(currentUser, 'CustomerMaster');

  // Debounced search on query changes
  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }

    const timer = setTimeout(() => {
      fetchCustomers(0, false, searchText);
    }, 350);

    return () => clearTimeout(timer);
  }, [searchText, fetchCustomers]);

  // Re-fetch whenever screen comes into focus
  useEffect(() => {
    const unsubscribe = navigation.addListener('focus', () => {
      fetchCustomers(0, false, searchText);
    });
    return unsubscribe;
  }, [navigation, searchText, fetchCustomers]);

  // Pull to refresh
  const onRefresh = async () => {
    setRefreshing(true);
    await fetchCustomers(0, false, searchText);
    setRefreshing(false);
  };

  // Load more on scroll reach bottom
  const handleLoadMore = () => {
    if (loading || loadingMore || refreshing) return;
    if (customers.length < totalCount) {
      fetchCustomers(customers.length, true, searchText);
    }
  };

  const handleEdit = (customer) => {
    navigation.navigate('CustomerForm', { customer: { ...customer } });
  };

  const handleExportCustomers = async () => {
    if (!customers || customers.length === 0) {
      showToast.info('There are no customers to export.');
      return;
    }

    const exportData = customers.map((c) => ({
      CustomerCode: `CUST-${String(c.CustomerId).padStart(4, '0')}`,
      CustomerName: c.CustomerName || '-',
      CustomerType: c.CustomerType || '-',
      ContactPerson: c.ContactPerson || '-',
      Phone: c.Phone || '-',
      Email: c.Email || '-',
      Address: c.Address || '-',
      GSTIN: c.GSTIN || '-',
      CustomerDiscountPercent: c.CustomerDiscountPercent ? `${c.CustomerDiscountPercent}%` : '0%',
    }));

    const exportCols = [
      { label: 'Customer Code', key: 'CustomerCode' },
      { label: 'Customer / Company Name', key: 'CustomerName' },
      { label: 'Segment Type', key: 'CustomerType' },
      { label: 'Contact Person', key: 'ContactPerson' },
      { label: 'Phone Number', key: 'Phone' },
      { label: 'Email Address', key: 'Email' },
      { label: 'Delivery Address', key: 'Address' },
      { label: 'GSTIN', key: 'GSTIN' },
      { label: 'Contracted Discount', key: 'CustomerDiscountPercent' },
    ];

    await exportReportToCSV(exportData, exportCols, 'Customer_Master_List');
  };

  const handleDelete = async (customerId) => {
    try {
      await customerService.delete(customerId);
      await fetchCustomers(0, false, searchText);
    } catch (err) {
      console.warn('Delete failed:', err.message);
    }
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      {/* 1. Top Search Header Bar */}
      <View style={[styles.topBar, { backgroundColor: isDark ? colors.surface : colors.surface, borderBottomColor: colors.border }]}>
        <AppTextInput
          placeholder="Search customers, contact, phone, GSTIN..."
          icon="magnify"
          value={searchText}
          onChangeText={setSearchText}
          style={{ marginBottom: 0 }}
        />
      </View>

      {/* 2. Customer Cards List */}
      {loading && !refreshing && customers.length === 0 ? (
        <View style={styles.centerContainer}>
          <ActivityIndicator size="large" color={colors.primary} />
          <Text style={[styles.loadingText, { color: colors.textSecondary }]}>
            Loading Customer Master...
          </Text>
        </View>
      ) : (
        <FlatList
          data={customers}
          keyExtractor={(item) => String(item.CustomerId || item.id || Math.random())}
          renderItem={({ item }) => (
            <CustomerCard
              customer={item}
              onEdit={permissions.canUpdate ? handleEdit : undefined}
              onDelete={permissions.canDelete ? handleDelete : undefined}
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
                  ? `Showing ${customers.length} of ${totalCount} Customers`
                  : '0 Customers Registered'}
              </Text>
              {customers.length > 0 && permissions.canExport && (
                <TouchableOpacity
                  onPress={handleExportCustomers}
                  style={[styles.exportBtn, { borderColor: colors.border, backgroundColor: isDark ? colors.surfaceSecondary : '#ffffff' }]}
                  activeOpacity={0.7}
                >
                  <MaterialCommunityIcons name="file-excel-outline" size={14} color="#10b981" />
                  <Text style={[styles.exportBtnText, { color: colors.text }]}>Export</Text>
                </TouchableOpacity>
              )}
            </View>
          }
          ListFooterComponent={
            loadingMore ? (
              <View style={styles.footerLoader}>
                <ActivityIndicator size="small" color={colors.primary} />
                <Text style={[styles.footerText, { color: colors.textSecondary }]}>
                  Loading more customers...
                </Text>
              </View>
            ) : customers.length > 0 && customers.length >= totalCount && totalCount > PAGE_SIZE ? (
              <View style={styles.footerEnd}>
                <Text style={[styles.footerEndText, { color: colors.textTertiary }]}>
                  All {totalCount} customers loaded
                </Text>
              </View>
            ) : null
          }
          ListEmptyComponent={
            !loading ? (
              <View style={styles.emptyContainer}>
                <MaterialCommunityIcons
                  name="account-group-outline"
                  size={54}
                  color={colors.textTertiary}
                  style={{ marginBottom: 12 }}
                />
                <Text style={[styles.emptyTitle, { color: colors.text }]}>
                  No Customers Found
                </Text>
                <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
                  {searchText
                    ? 'No clients match your search query. Try different keywords.'
                    : 'Get started by adding your first B2B customer or project client using the button below.'}
                </Text>
              </View>
            ) : null
          }
        />
      )}

      {/* 3. Floating Action Button (FAB) permanently locked on bottom right */}
      {permissions.canCreate && (
        <TouchableOpacity
          onPress={() => navigation.navigate('CustomerForm', { customer: null })}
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
  listContent: {
    padding: 14,
    paddingBottom: 90, // Guaranteed clearance for fixed FAB
  },
  summaryBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
    paddingHorizontal: 2,
  },
  summaryText: {
    fontSize: 12,
    fontWeight: '600',
  },
  exportBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    borderWidth: 1,
  },
  exportBtnText: {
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
