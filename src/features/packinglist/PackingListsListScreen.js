import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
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
import { showToast, showConfirm } from '../../common/components';
import PackingListCard from './PackingListCard';
import ImportPackingListModal from './ImportPackingListModal';
import packingListService from '../../api/packingListService';

export default function PackingListsListScreen({ navigation }) {
  const { colors, isDark } = useAppTheme();
  const [packingLists, setPackingLists] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [searchText, setSearchText] = useState('');
  const [isImportModalVisible, setIsImportModalVisible] = useState(false);

  const isFirstRender = useRef(true);

  // Fetch all Packing Lists from backend
  const fetchPackingLists = useCallback(async (isSilent = false) => {
    if (!isSilent && !refreshing) {
      setLoading(true);
    }

    try {
      const data = await packingListService.getAll();
      const rawList = Array.isArray(data) ? data : data?.data || [];
      const list = rawList.map((pl) => {
        const items = Array.isArray(pl.Items) ? pl.Items : [];
        const totalCartons = items.reduce(
          (sum, it) => sum + (Number(it.CartoonQuantity || it.Cartons || it.raw?.['件数'] || it.raw?.['箱数'] || it.raw?.['ctns']) || 0),
          0
        );
        const totalCBM = items.reduce(
          (sum, it) => sum + (Number(it.CBM || it.Volume || it.raw?.['方数'] || it.raw?.['体积'] || it.raw?.['cbm']) || 0),
          0
        );
        return {
          ...pl,
          itemsCount: items.length,
          totalCartons: pl.totalCartons || totalCartons,
          totalCBM: pl.totalCBM || Math.round(totalCBM * 1000) / 1000,
        };
      });
      setPackingLists(list);
    } catch (err) {
      if (!isSilent) {
        console.warn('Failed to load packing lists:', err.message);
        showToast.error(err.message || 'Failed to load packing lists');
      }
    } finally {
      setLoading(false);
    }
  }, []);

  // Initial load
  useEffect(() => {
    fetchPackingLists();
  }, [fetchPackingLists]);

  // Compute if any packing list is currently extracting
  const hasPendingExtraction = useMemo(() => {
    return packingLists.some(
      (pl) =>
        (pl.ExtractionStatus === 'Pending' || pl.ExtractionStatus === 'In Progress' || pl.isExtracting) &&
        (!pl.itemsCount || pl.itemsCount === 0)
    );
  }, [packingLists]);

  // Auto-polling when any packing list has extraction in progress (Exact 1:1 Web Parity)
  useEffect(() => {
    if (!hasPendingExtraction) return;

    const timer = setInterval(() => {
      fetchPackingLists(true);
    }, 3500);

    return () => clearInterval(timer);
  }, [hasPendingExtraction, fetchPackingLists]);

  // Re-fetch whenever screen comes into focus
  useEffect(() => {
    const unsubscribe = navigation.addListener('focus', () => {
      fetchPackingLists(true);
    });
    return unsubscribe;
  }, [navigation, fetchPackingLists]);

  // Pull to refresh
  const onRefresh = async () => {
    setRefreshing(true);
    await fetchPackingLists(true);
    setRefreshing(false);
  };

  // Delete packing list with confirmation dialog
  const handleDeletePackingList = (pl) => {
    const plName = pl.PackingListName || `PL #${pl.PackingListId}`;
    showConfirm.delete({
      title: 'Delete Packing List',
      message: `Are you sure you want to delete "${plName}"? This action cannot be undone.`,
      confirmText: 'Delete',
      cancelText: 'Cancel',
      onConfirm: async () => {
        try {
          await packingListService.delete(pl.PackingListId);
          showToast.success(`Packing list "${plName}" deleted successfully!`);
          fetchPackingLists(true);
        } catch (err) {
          showToast.error(err.message || 'Failed to delete packing list');
        }
      },
    });
  };

  // Filtered Packing Lists by search text (1:1 Web Parity)
  const filteredPackingLists = packingLists.filter((pl) => {
    if (!searchText.trim()) return true;
    const q = searchText.toLowerCase().trim();
    const plNumber = pl.PackingListId ? `pl-${String(pl.PackingListId).padStart(2, '0')}` : '';
    const plRawNum = pl.PackingListId ? String(pl.PackingListId) : '';
    const name = (pl.PackingListName || '').toLowerCase();
    const fact = (pl.Factory?.FactoryName || '').toLowerCase();
    const ord = (pl.Order?.OrderCode || (pl.OrderId ? `SO-${pl.OrderId}` : '')).toLowerCase();
    const proj = (pl.Order?.ProjectName || '').toLowerCase();
    const cust = (pl.Order?.Customer?.CustomerName || '').toLowerCase();
    return (
      plNumber.includes(q) ||
      plRawNum.includes(q) ||
      name.includes(q) ||
      fact.includes(q) ||
      ord.includes(q) ||
      proj.includes(q) ||
      cust.includes(q)
    );
  });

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
          placeholder="Search packing list, factory, order..."
          icon="magnify"
          value={searchText}
          onChangeText={setSearchText}
          style={{ marginBottom: 0 }}
        />
      </View>

      {/* 1b. Active Background AI Extraction Banner */}
      {hasPendingExtraction && (
        <View
          style={[
            styles.banner,
            {
              backgroundColor: isDark ? 'rgba(245, 158, 11, 0.15)' : '#fef3c7',
              borderBottomColor: isDark ? 'rgba(245, 158, 11, 0.4)' : '#fde68a',
            },
          ]}
        >
          <ActivityIndicator size="small" color="#d97706" style={{ marginRight: 8 }} />
          <Text style={[styles.bannerText, { color: isDark ? '#fbbf24' : '#92400e' }]}>
            Background AI extraction is actively processing documents...
          </Text>
          <View style={[styles.inProgressBadge, { backgroundColor: isDark ? 'rgba(245, 158, 11, 0.3)' : '#fcd34d' }]}>
            <Text style={[styles.inProgressText, { color: isDark ? '#fef3c7' : '#78350f' }]}>
              In Progress
            </Text>
          </View>
        </View>
      )}

      {/* 2. Packing Lists Cards List */}
      {loading && !refreshing && packingLists.length === 0 ? (
        <View style={styles.centerContainer}>
          <ActivityIndicator size="large" color={colors.primary} />
          <Text style={[styles.loadingText, { color: colors.textSecondary }]}>
            Loading Packing Lists...
          </Text>
        </View>
      ) : (
        <FlatList
          data={filteredPackingLists}
          keyExtractor={(item, idx) => String(item.PackingListId || item.id || `pl-${idx}`)}
          renderItem={({ item }) => (
            <PackingListCard
              packingList={item}
              onPress={() => navigation.navigate('PackingListForm', { packingListId: item.PackingListId })}
              onEdit={() => navigation.navigate('PackingListForm', { packingListId: item.PackingListId })}
              onDelete={handleDeletePackingList}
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
          ListHeaderComponent={
            filteredPackingLists.length > 0 ? (
              <View style={styles.summaryBar}>
                <Text style={[styles.summaryText, { color: colors.textSecondary }]}>
                  {`Showing ${filteredPackingLists.length} Packing List${filteredPackingLists.length === 1 ? '' : 's'}`}
                </Text>
              </View>
            ) : null
          }
          ListEmptyComponent={
            !loading ? (
              <View style={styles.emptyContainer}>
                <MaterialCommunityIcons
                  name="package-variant-closed"
                  size={52}
                  color={colors.textTertiary}
                  style={{ marginBottom: 12, opacity: 0.6 }}
                />
                <Text style={[styles.emptyTitle, { color: colors.text }]}>
                  No Packing Lists Found
                </Text>
                <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
                  {searchText
                    ? 'No packing lists match your search keywords. Try adjusting your query.'
                    : 'Get started by creating your first factory packing list using the button below.'}
                </Text>
              </View>
            ) : null
          }
        />
      )}

      {/* 3. Floating Action Button (FAB) to Extract / Import Packing Lists */}
      <TouchableOpacity
        onPress={() => setIsImportModalVisible(true)}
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

      {/* 4. Multi-File Bulk Import Modal */}
      <ImportPackingListModal
        visible={isImportModalVisible}
        onClose={() => {
          setIsImportModalVisible(false);
          fetchPackingLists(true);
        }}
        onSuccess={() => fetchPackingLists(true)}
      />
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
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
  bannerText: {
    fontSize: 12,
    fontFamily: 'Inter-SemiBold',
    flex: 1,
  },
  inProgressBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
  inProgressText: {
    fontSize: 11,
    fontFamily: 'Inter-SemiBold',
  },
  listContent: {
    padding: 14,
    paddingBottom: 90, // Clearance for FAB
  },
  summaryBar: {
    marginBottom: 8,
  },
  summaryText: {
    fontSize: 12,
    fontFamily: 'Inter-SemiBold',
  },
  centerContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  loadingText: {
    marginTop: 12,
    fontSize: 13,
    fontFamily: 'Inter-Regular',
  },
  emptyContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 60,
    paddingHorizontal: 30,
  },
  emptyTitle: {
    fontSize: 16,
    fontFamily: 'Inter-Bold',
    marginBottom: 6,
  },
  emptyText: {
    fontSize: 13,
    fontFamily: 'Inter-Regular',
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
