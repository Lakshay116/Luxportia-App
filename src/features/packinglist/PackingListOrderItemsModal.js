import React, { useState, useEffect, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TouchableOpacity,
  FlatList,
  ActivityIndicator,
  Image,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAppTheme } from '../../theme/ThemeContext';
import { resolveMediaUrl } from '../../api/apiClient';
import AppCard from '../../common/components/AppCard';
import AppTextInput from '../../common/components/AppTextInput';
import AppStatusBadge from '../../common/components/AppStatusBadge';
import AppButton from '../../common/components/AppButton';
import packingListService from '../../api/packingListService';
import { showToast } from '../../common/components';

/**
 * Enterprise Mobile Order Items Modal for Packing List
 * 1:1 Parity with Web OrderItemsDrawer (Screenshot 3):
 * Header: SO-XXX > FACTORY_NAME
 * Subheader: Order Items (count badge) + Search input
 * Modern clean card layout without icons
 */
export default function PackingListOrderItemsModal({
  visible = false,
  onClose = () => {},
  orderId = null,
  factoryId = null,
  packingListId = null,
  orderCode = '',
  factoryName = '',
  existingPLItems = [],
}) {
  const { colors, isDark } = useAppTheme();
  const [loading, setLoading] = useState(false);
  const [orderItems, setOrderItems] = useState([]);
  const [searchText, setSearchText] = useState('');

  // Set of OrderItemIds currently present/matched in the active packing list
  const currentPLOrderItemIdSet = useMemo(() => {
    const ids = new Set();
    (existingPLItems || []).forEach((it) => {
      if (it.OrderItemId) ids.add(String(it.OrderItemId));
    });
    return ids;
  }, [existingPLItems]);

  useEffect(() => {
    if (visible && orderId) {
      fetchOrderItems();
      setSearchText('');
    }
  }, [visible, orderId, factoryId, packingListId]);

  const fetchOrderItems = async () => {
    if (!orderId) return;
    setLoading(true);
    try {
      const data = await packingListService.getOrderItems({
        orderId,
        factoryId: factoryId || '',
        packingListId: packingListId || '',
      });
      const list = Array.isArray(data) ? data : data?.data || [];
      setOrderItems(list);
    } catch (err) {
      console.warn('Failed to load order items for reconciliation:', err);
      showToast.error(err.message || 'Failed to load order items');
    } finally {
      setLoading(false);
    }
  };

  // Helper: item matched in current packing list
  const isItemMatchedInCurrentPL = (item) => {
    return (
      currentPLOrderItemIdSet.has(String(item.OrderItemId)) ||
      Boolean(item.IsMatchedInCurrentPL) ||
      Boolean(item.IsMatched)
    );
  };

  // Helper: item added to another packing list
  const isItemInOtherPL = (item) => {
    if (isItemMatchedInCurrentPL(item)) return false;
    return Boolean(
      item.IsMatchedInOtherPL ||
        (item.PackingListItemId && !isItemMatchedInCurrentPL(item))
    );
  };

  // Filtered items by search keyword
  const filteredItems = useMemo(() => {
    if (!searchText.trim()) return orderItems;
    const q = searchText.toLowerCase().trim();
    return orderItems.filter((it) => {
      const name = String(it.ItemName || '').toLowerCase();
      const code = String(it.ItemCode || '').toLowerCase();
      const dim = String(it.Dimensions || it.Dimension || '').toLowerCase();
      return name.includes(q) || code.includes(q) || dim.includes(q);
    });
  }, [orderItems, searchText]);

  const headerTitle = `${orderCode || `SO-${orderId}`} > ${factoryName || 'Factory'}`;

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent={false}
      onRequestClose={onClose}
    >
      <SafeAreaView
        edges={['top', 'bottom']}
        style={[styles.container, { backgroundColor: colors.background }]}
      >
        {/* 1. Header with Breadcrumb Title (SO-044 > JINHAN) */}
        <View
          style={[
            styles.header,
            {
              backgroundColor: isDark ? colors.surface : colors.surface,
              borderBottomColor: colors.border,
            },
          ]}
        >
          <TouchableOpacity
            onPress={onClose}
            style={styles.closeBtn}
            activeOpacity={0.7}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <MaterialCommunityIcons name="close" size={24} color={colors.text} />
          </TouchableOpacity>

          <Text
            style={[styles.headerTitle, { color: colors.text }]}
            numberOfLines={1}
          >
            {headerTitle}
          </Text>

          <View style={{ width: 28 }} />
        </View>

        {/* 2. Subheader Bar: Title, Count Badge, Search Input */}
        <View
          style={[
            styles.subHeader,
            {
              backgroundColor: isDark ? colors.surface : colors.surface,
              borderBottomColor: colors.border,
            },
          ]}
        >
          <View style={styles.titleBadgeRow}>
            <Text style={[styles.subHeaderTitle, { color: colors.text }]}>
              Order Items
            </Text>
            <View
              style={[
                styles.countBadge,
                {
                  backgroundColor: isDark
                    ? 'rgba(255, 255, 255, 0.08)'
                    : '#f1f5f9',
                  borderColor: colors.border,
                },
              ]}
            >
              <Text
                style={[
                  styles.countBadgeText,
                  { color: colors.textSecondary },
                ]}
              >
                {`${filteredItems.length} records`}
              </Text>
            </View>
          </View>

          <View style={{ marginTop: 8 }}>
            <AppTextInput
              placeholder="Search order item code, name, dimension..."
              value={searchText}
              onChangeText={setSearchText}
              icon="magnify"
              style={{ marginBottom: 0 }}
            />
          </View>
        </View>

        {/* 3. Items List */}
        {loading ? (
          <View style={styles.centerContainer}>
            <ActivityIndicator size="large" color={colors.primary} />
            <Text
              style={[styles.loadingText, { color: colors.textSecondary }]}
            >
              Loading Order Items...
            </Text>
          </View>
        ) : (
          <FlatList
            data={filteredItems}
            keyExtractor={(item, idx) =>
              String(item.OrderItemId || item.id || `oi-${idx}`)
            }
            contentContainerStyle={styles.listContent}
            renderItem={({ item }) => {
              const inCurrent = isItemMatchedInCurrentPL(item);
              const inOther = isItemInOtherPL(item);
              const resolvedImage = resolveMediaUrl(item.ImageUrl);
              const dimensions = item.Dimensions || item.Dimension || '—';
              const cbmVal =
                item.CBM !== undefined && item.CBM !== null
                  ? Number(item.CBM)
                  : 0;

              return (
                <AppCard style={styles.card}>
                  {/* Top: Photo Thumbnail + Title & Code + Status Tag */}
                  <View style={styles.cardHeaderRow}>
                    <View
                      style={[
                        styles.thumbnailBox,
                        {
                          backgroundColor: isDark
                            ? 'rgba(255, 255, 255, 0.05)'
                            : '#f8fafc',
                          borderColor: colors.border,
                        },
                      ]}
                    >
                      {resolvedImage ? (
                        <Image
                          source={{ uri: resolvedImage }}
                          style={styles.thumbnailImg}
                          resizeMode="cover"
                        />
                      ) : (
                        <View style={styles.thumbnailPlaceholder}>
                          <Text
                            style={[
                              styles.placeholderText,
                              { color: colors.textTertiary },
                            ]}
                          >
                            NO IMG
                          </Text>
                        </View>
                      )}
                    </View>

                    <View style={styles.itemTitleCol}>
                      <Text
                        style={[styles.itemName, { color: colors.text }]}
                        numberOfLines={1}
                      >
                        {item.ItemName || item.ItemCode || 'Order Item'}
                      </Text>
                      <Text
                        style={[
                          styles.itemCode,
                          { color: colors.textSecondary },
                        ]}
                        numberOfLines={1}
                      >
                        {item.ItemCode || '—'}
                      </Text>
                    </View>

                    <View style={styles.statusCol}>
                      {inCurrent ? (
                        <AppStatusBadge label="Matched" type="success" />
                      ) : inOther ? (
                        <AppStatusBadge
                          label="Added to other PL"
                          type="info"
                        />
                      ) : (
                        <AppStatusBadge label="Pending" type="warning" />
                      )}
                    </View>
                  </View>

                  {/* Clean Metrics Grid without redundant icons */}
                  <View
                    style={[
                      styles.metricsBar,
                      {
                        backgroundColor: isDark
                          ? 'rgba(255, 255, 255, 0.03)'
                          : '#f8fafc',
                        borderColor: colors.border,
                      },
                    ]}
                  >
                    <View style={styles.metricCol}>
                      <Text
                        style={[
                          styles.metricLabel,
                          { color: colors.textTertiary },
                        ]}
                      >
                        QUANTITY
                      </Text>
                      <Text
                        style={[styles.metricValue, { color: colors.text }]}
                      >
                        {item.Quantity || 1}
                      </Text>
                    </View>

                    <View style={styles.metricDivider} />

                    <View style={[styles.metricCol, { flex: 1.5 }]}>
                      <Text
                        style={[
                          styles.metricLabel,
                          { color: colors.textTertiary },
                        ]}
                      >
                        DIMENSIONS
                      </Text>
                      <Text
                        style={[styles.metricValue, { color: colors.text }]}
                        numberOfLines={1}
                      >
                        {dimensions}
                      </Text>
                    </View>

                    <View style={styles.metricDivider} />

                    <View style={styles.metricCol}>
                      <Text
                        style={[
                          styles.metricLabel,
                          { color: colors.textTertiary },
                        ]}
                      >
                        CBM
                      </Text>
                      <Text
                        style={[styles.metricValue, { color: colors.text }]}
                      >
                        {cbmVal > 0 ? `${cbmVal.toFixed(3)} m³` : '—'}
                      </Text>
                    </View>
                  </View>
                </AppCard>
              );
            }}
            ListEmptyComponent={
              <View style={styles.emptyContainer}>
                <Text style={[styles.emptyTitle, { color: colors.text }]}>
                  No Order Items Found
                </Text>
                <Text
                  style={[
                    styles.emptySubtitle,
                    { color: colors.textSecondary },
                  ]}
                >
                  {searchText
                    ? 'No items match your search keyword.'
                    : 'No items found for this order and factory.'}
                </Text>
              </View>
            }
          />
        )}

        {/* 4. Bottom Close Action */}
        <View
          style={[
            styles.bottomDock,
            {
              backgroundColor: isDark ? colors.surface : '#ffffff',
              borderTopColor: colors.border,
            },
          ]}
        >
          <AppButton
            title="Close"
            variant="outline"
            onPress={onClose}
            style={{ width: '100%' }}
          />
        </View>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
  },
  closeBtn: {
    padding: 4,
  },
  headerTitle: {
    fontSize: 15,
    fontFamily: 'Inter-SemiBold',
    flex: 1,
    textAlign: 'center',
    marginHorizontal: 8,
  },
  subHeader: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
  },
  titleBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  subHeaderTitle: {
    fontSize: 16,
    fontFamily: 'Inter-Bold',
  },
  countBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
  },
  countBadgeText: {
    fontSize: 11,
    fontFamily: 'Inter-SemiBold',
  },
  listContent: {
    padding: 14,
    paddingBottom: 20,
    gap: 8,
  },
  card: {
    borderRadius: 10,
    padding: 12,
    gap: 10,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  thumbnailBox: {
    width: 44,
    height: 44,
    borderRadius: 6,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  thumbnailImg: {
    width: '100%',
    height: '100%',
  },
  thumbnailPlaceholder: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  placeholderText: {
    fontSize: 8,
    fontFamily: 'Inter-Bold',
  },
  itemTitleCol: {
    flex: 1,
    gap: 2,
  },
  itemName: {
    fontSize: 13.5,
    fontFamily: 'Inter-SemiBold',
  },
  itemCode: {
    fontSize: 12,
    fontFamily: 'Inter-Regular',
  },
  statusCol: {
    alignItems: 'flex-end',
  },
  metricsBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 6,
    borderWidth: StyleSheet.hairlineWidth,
  },
  metricCol: {
    flex: 1,
    alignItems: 'center',
  },
  metricLabel: {
    fontSize: 9,
    fontFamily: 'Inter-SemiBold',
    letterSpacing: 0.3,
  },
  metricValue: {
    fontSize: 12,
    fontFamily: 'Inter-Bold',
    marginTop: 1,
  },
  metricDivider: {
    width: 1,
    height: 16,
    backgroundColor: '#cbd5e1',
    opacity: 0.4,
  },
  centerContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  loadingText: {
    marginTop: 10,
    fontSize: 13,
    fontFamily: 'Inter-Regular',
  },
  emptyContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 50,
    paddingHorizontal: 20,
  },
  emptyTitle: {
    fontSize: 15,
    fontFamily: 'Inter-Bold',
    marginBottom: 4,
  },
  emptySubtitle: {
    fontSize: 12.5,
    fontFamily: 'Inter-Regular',
    textAlign: 'center',
  },
  bottomDock: {
    padding: 14,
    borderTopWidth: 1,
  },
});
