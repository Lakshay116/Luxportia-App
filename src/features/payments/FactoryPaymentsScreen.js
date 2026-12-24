import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  RefreshControl,
  ActivityIndicator,
  TouchableOpacity,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAppTheme } from '../../theme/ThemeContext';
import AppTextInput from '../../common/components/AppTextInput';
import showToast from '../../common/components/AppToast';
import paymentService from '../../api/paymentService';
import FactoryPaymentCard from './FactoryPaymentCard';

/**
 * Mobile Factory Payments & Forex Screen
 * Exact 1:1 Parity with Web ERP Factory Payments ledger.
 */
export default function FactoryPaymentsScreen({ navigation }) {
  const { colors, isDark } = useAppTheme();

  const [payments, setPayments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [searchText, setSearchText] = useState('');

  // 1. Fetch Factory Payments Ledger
  const fetchPayments = useCallback(async (isSilent = false) => {
    if (!isSilent && !refreshing) {
      setLoading(true);
    }

    try {
      const data = await paymentService.getAll({ paymentType: 'FACTORY' });
      const list = Array.isArray(data) ? data : data?.data || [];
      setPayments(list);
    } catch (err) {
      if (!isSilent) {
        console.warn('Failed to fetch factory payments:', err);
        showToast.error(err.message || 'Failed to load factory payments');
      }
    } finally {
      setLoading(false);
    }
  }, [refreshing]);

  useEffect(() => {
    fetchPayments();
  }, [fetchPayments]);

  // Re-fetch whenever screen comes into focus
  useEffect(() => {
    const unsubscribe = navigation.addListener('focus', () => {
      fetchPayments(true);
    });
    return unsubscribe;
  }, [navigation, fetchPayments]);

  const onRefresh = async () => {
    setRefreshing(true);
    await fetchPayments(true);
    setRefreshing(false);
  };

  // Filter Payments by search
  const filteredPayments = useMemo(() => {
    if (!searchText.trim()) return payments;
    const q = searchText.toLowerCase().trim();
    return payments.filter((p) => {
      const fact = (p.Factory?.FactoryName || '').toLowerCase();
      const cust = (p.Customer?.CustomerName || '').toLowerCase();
      const ord = (p.OrderCode || (p.OrderId ? `SO-${p.OrderId}` : '')).toLowerCase();
      const proj = (p.Order?.ProjectName || '').toLowerCase();
      const voucher = (p.PaymentCode || '').toLowerCase();
      const ref = (p.PaymentReference || '').toLowerCase();
      const mode = (p.PaymentMode || '').toLowerCase();
      return (
        fact.includes(q) ||
        cust.includes(q) ||
        ord.includes(q) ||
        proj.includes(q) ||
        voucher.includes(q) ||
        ref.includes(q) ||
        mode.includes(q)
      );
    });
  }, [payments, searchText]);

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      {/* 1. Top Search Header Bar */}
      <View
        style={[
          styles.topBar,
          {
            backgroundColor: isDark ? colors.surface : colors.surface,
            borderBottomColor: colors.border,
          },
        ]}
      >
        <AppTextInput
          placeholder="Search factory, order, customer, reference..."
          icon="magnify"
          value={searchText}
          onChangeText={setSearchText}
          style={{ marginBottom: 0 }}
        />
      </View>

      {/* 2. Sub-Header: Payments Tab / Count (1:1 Web Parity) */}
      <View
        style={[
          styles.subHeader,
          {
            backgroundColor: isDark ? 'rgba(255, 255, 255, 0.02)' : '#f8fafc',
            borderBottomColor: colors.border,
          },
        ]}
      >
        <View style={styles.tabBadgeWrap}>
          <Text style={[styles.tabTitle, { color: colors.text }]}>Payments</Text>
          <View
            style={[
              styles.countPill,
              {
                backgroundColor: isDark ? 'rgba(99, 102, 241, 0.18)' : '#e0e7ff',
              },
            ]}
          >
            <Text style={[styles.countPillText, { color: colors.primary }]}>
              {filteredPayments.length} {filteredPayments.length === 1 ? 'record' : 'records'}
            </Text>
          </View>
        </View>
      </View>

      {/* 3. Payments Cards List */}
      {loading && !refreshing && payments.length === 0 ? (
        <View style={styles.centerContainer}>
          <ActivityIndicator size="large" color={colors.primary} />
          <Text style={[styles.loadingText, { color: colors.textSecondary }]}>
            Loading Factory Payments...
          </Text>
        </View>
      ) : (
        <FlatList
          data={filteredPayments}
          keyExtractor={(item, idx) => String(item.PaymentId || item.id || `pay-fac-${idx}`)}
          renderItem={({ item }) => (
            <FactoryPaymentCard
              payment={item}
              onPress={(p) => {
                navigation.navigate('FactoryPaymentForm', {
                  payment: p,
                  isViewOnly: true,
                });
              }}
            />
          )}
          contentContainerStyle={styles.listContent}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              colors={[colors.primary]}
              tintColor={colors.primary}
            />
          }
          ListEmptyComponent={
            <View style={styles.emptyContainer}>
              <MaterialCommunityIcons
                name="credit-card-off-outline"
                size={44}
                color={colors.textTertiary}
                style={{ marginBottom: 8, opacity: 0.6 }}
              />
              <Text style={[styles.emptyTitle, { color: colors.text }]}>
                No Factory Payments Found
              </Text>
              <Text style={[styles.emptySubtitle, { color: colors.textSecondary }]}>
                {searchText
                  ? 'No records match your search criteria.'
                  : 'No factory remittance vouchers recorded yet.'}
              </Text>
            </View>
          }
        />
      )}

      {/* 4. Floating Action Button (FAB) to Record Payment (1:1 with Customer Payment & PL) */}
      <TouchableOpacity
        onPress={() => navigation.navigate('SelectFactoryOrder')}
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
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  subHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  tabBadgeWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  tabTitle: {
    fontSize: 13,
    fontFamily: 'Inter-Bold',
  },
  countPill: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 10,
  },
  countPillText: {
    fontSize: 10.5,
    fontFamily: 'Inter-Bold',
  },
  listContent: {
    padding: 12,
    paddingBottom: 90, // Clearance for FAB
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
