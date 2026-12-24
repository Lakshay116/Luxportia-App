import React, { useState, useEffect, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  FlatList,
  TouchableOpacity,
  ActivityIndicator,
  Image,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAppTheme } from '../../theme/ThemeContext';
import AppTextInput from '../../common/components/AppTextInput';
import AppButton from '../../common/components/AppButton';
import { showToast } from '../../common/components';
import containerService from '../../api/containerService';
import { resolveMediaUrl } from '../../api/apiClient';

/**
 * Enterprise Add Container Items Modal
 * Clean typography-driven design without icons.
 * Fetches Open Approved Packing List Items, allows search, multi-selection, and allocation.
 */
export default function AddContainerItemsModal({
  visible = false,
  onClose = () => {},
  allocatedItemIds = [],
  currentAllocatedCBM = 0,
  maxCapacityCBM = 68.0,
  onAllocate = () => {},
}) {
  const { colors, typography, isDark } = useAppTheme();
  const [loading, setLoading] = useState(false);
  const [items, setItems] = useState([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedIds, setSelectedIds] = useState([]);

  // Fetch items whenever modal opens
  useEffect(() => {
    if (visible) {
      fetchItems();
      setSelectedIds([]);
      setSearchQuery('');
    }
  }, [visible]);

  const fetchItems = async () => {
    setLoading(true);
    try {
      const data = await containerService.getOpenApprovedItems();
      const list = Array.isArray(data) ? data : data?.data || [];
      setItems(list);
    } catch (err) {
      console.warn('Error fetching open approved items:', err);
      showToast.error(err.message || 'Failed to load approved items');
    } finally {
      setLoading(false);
    }
  };

  // Exclude items already allocated in container
  const availableItems = useMemo(() => {
    const allocatedSet = new Set((allocatedItemIds || []).map(String));
    return items.filter((it) => {
      const pId = String(it.PackingListItemId || '');
      const oId = String(it.OrderItemId || '');
      return (!pId || !allocatedSet.has(pId)) && (!oId || !allocatedSet.has(oId));
    });
  }, [items, allocatedItemIds]);

  // Filtered by search query
  const filteredItems = useMemo(() => {
    if (!searchQuery.trim()) return availableItems;
    const q = searchQuery.toLowerCase().trim();
    return availableItems.filter((it) => {
      const name = String(it.ItemName || '').toLowerCase();
      const code = String(it.ItemCode || it.ModelNo || '').toLowerCase();
      const cust = String(it.CustomerName || '').toLowerCase();
      const fact = String(it.FactoryName || '').toLowerCase();
      const ord = String(it.OrderCode || '').toLowerCase();
      const pl = String(it.PackingListName || '').toLowerCase();
      return (
        name.includes(q) ||
        code.includes(q) ||
        cust.includes(q) ||
        fact.includes(q) ||
        ord.includes(q) ||
        pl.includes(q)
      );
    });
  }, [availableItems, searchQuery]);

  // Toggle selection
  const handleToggleSelect = (item) => {
    const key = String(item.PackingListItemId || item.OrderItemId || item.id);
    setSelectedIds((prev) =>
      prev.includes(key) ? prev.filter((id) => id !== key) : [...prev, key]
    );
  };

  // Selected records & CBM math
  const selectedRecords = useMemo(() => {
    const idSet = new Set(selectedIds);
    return availableItems.filter((it) =>
      idSet.has(String(it.PackingListItemId || it.OrderItemId || it.id))
    );
  }, [availableItems, selectedIds]);

  const selectedCBM = useMemo(() => {
    const sum = selectedRecords.reduce((acc, it) => acc + (Number(it.CBM) || 0), 0);
    return Math.round(sum * 1000) / 1000;
  }, [selectedRecords]);

  const currentCBM = Number(currentAllocatedCBM) || 0;
  const projectedTotalCBM = Math.round((currentCBM + selectedCBM) * 1000) / 1000;
  const isOverCapacity = projectedTotalCBM > maxCapacityCBM;
  const remainingAfter = Math.round((maxCapacityCBM - projectedTotalCBM) * 1000) / 1000;

  // Submit allocation
  const handleConfirmAllocate = () => {
    if (selectedRecords.length === 0) return;
    if (isOverCapacity) {
      showToast.error(
        `Allocated volume cannot exceed strictly 68.0 CBM (Projected: ${projectedTotalCBM} m³).`
      );
      return;
    }
    onAllocate(selectedRecords);
    onClose();
  };

  const renderItem = ({ item }) => {
    const key = String(item.PackingListItemId || item.OrderItemId || item.id);
    const isSelected = selectedIds.includes(key);
    const itemName = item.ItemName || item.Name || 'Item';
    const itemCode = item.ItemCode || item.ModelNo || '—';
    const cbmVal = Number(item.CBM || 0).toFixed(3);
    const cartons = item.CartoonQuantity || item.CartonQuantity || item.Cartons || 0;
    const qty = item.Quantity || 0;
    const photo = resolveMediaUrl(item.ImageUrl || item.Photo || item.ItemImage);

    return (
      <TouchableOpacity
        onPress={() => handleToggleSelect(item)}
        activeOpacity={0.7}
        style={[
          styles.itemRowCard,
          {
            backgroundColor: isSelected
              ? (isDark ? 'rgba(59, 130, 246, 0.15)' : '#eff6ff')
              : (isDark ? colors.surface : '#ffffff'),
            borderColor: isSelected ? colors.primary : colors.border,
          },
        ]}
      >
        {/* Selection Checkbox (Typographic circle / box) */}
        <View
          style={[
            styles.checkboxBox,
            {
              borderColor: isSelected ? colors.primary : colors.border,
              backgroundColor: isSelected ? colors.primary : 'transparent',
            },
          ]}
        >
          {isSelected && (
            <Text style={styles.checkMarkText}>✓</Text>
          )}
        </View>

        {/* Thumbnail preview */}
        {photo ? (
          <Image
            source={{ uri: photo }}
            style={[styles.itemThumb, { borderColor: colors.border }]}
            resizeMode="cover"
          />
        ) : (
          <View
            style={[
              styles.itemThumbFallback,
              {
                backgroundColor: isDark ? colors.surfaceSecondary : '#f1f5f9',
                borderColor: colors.border,
              },
            ]}
          >
            <Text
              style={[
                styles.itemThumbText,
                { color: colors.textSecondary, fontFamily: typography.bold },
              ]}
            >
              {itemName.charAt(0).toUpperCase()}
            </Text>
          </View>
        )}

        {/* Details */}
        <View style={styles.itemContent}>
          <Text
            allowFontScaling={false}
            style={[styles.itemTitle, { color: colors.text, fontFamily: typography.bold }]}
            numberOfLines={1}
          >
            {itemName}
          </Text>

          <Text
            allowFontScaling={false}
            style={[styles.itemSub, { color: colors.textSecondary, fontFamily: typography.regular }]}
            numberOfLines={1}
          >
            {itemCode} · {item.OrderCode || (item.OrderId ? `SO-${item.OrderId}` : '—')}
          </Text>

          <View style={styles.specsRow}>
            <Text
              allowFontScaling={false}
              style={[styles.specText, { color: colors.textTertiary, fontFamily: typography.medium }]}
            >
              {cartons} ctn · {qty} pcs
            </Text>
            <Text
              allowFontScaling={false}
              style={[styles.cbmBadgeText, { color: colors.primary, fontFamily: typography.bold }]}
            >
              {cbmVal} m³
            </Text>
          </View>
        </View>
      </TouchableOpacity>
    );
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent={false}
      onRequestClose={onClose}
    >
      <SafeAreaView
        edges={['top', 'bottom']}
        style={[styles.modalContainer, { backgroundColor: colors.background }]}
      >
        {/* Header Bar */}
        <View
          style={[
            styles.modalHeader,
            {
              backgroundColor: isDark ? colors.surface : '#ffffff',
              borderBottomColor: colors.border,
            },
          ]}
        >
          <TouchableOpacity
            onPress={onClose}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            style={styles.closeBtn}
            activeOpacity={0.7}
          >
            <Text
              allowFontScaling={false}
              style={[styles.closeBtnText, { color: colors.text, fontFamily: typography.medium }]}
            >
              Cancel
            </Text>
          </TouchableOpacity>

          <Text
            allowFontScaling={false}
            style={[styles.modalTitle, { color: colors.text, fontFamily: typography.bold }]}
          >
            Add Items
          </Text>

          <View style={{ width: 50 }} />
        </View>

        {/* Search input */}
        <View style={styles.searchContainer}>
          <AppTextInput
            placeholder="Search items, model, order, PL..."
            value={searchQuery}
            onChangeText={setSearchQuery}
          />
        </View>

        {/* List Content */}
        {loading ? (
          <View style={styles.centerContainer}>
            <ActivityIndicator size="large" color={colors.primary} />
            <Text
              allowFontScaling={false}
              style={[styles.loadingText, { color: colors.textSecondary, fontFamily: typography.medium }]}
            >
              Loading approved items...
            </Text>
          </View>
        ) : filteredItems.length === 0 ? (
          <View style={styles.centerContainer}>
            <Text
              allowFontScaling={false}
              style={[styles.emptyTitle, { color: colors.text, fontFamily: typography.semiBold }]}
            >
              No Open Approved Items
            </Text>
            <Text
              allowFontScaling={false}
              style={[styles.emptySubtitle, { color: colors.textSecondary, fontFamily: typography.regular }]}
            >
              All approved packing list items have already been allocated.
            </Text>
          </View>
        ) : (
          <FlatList
            data={filteredItems}
            keyExtractor={(it) => String(it.PackingListItemId || it.OrderItemId || it.id)}
            renderItem={renderItem}
            contentContainerStyle={styles.listContent}
          />
        )}

        {/* Bottom Bar: Selection Summary & Allocate Button */}
        <View
          style={[
            styles.bottomBar,
            {
              backgroundColor: isDark ? colors.surface : '#ffffff',
              borderTopColor: colors.border,
            },
          ]}
        >
          <View style={styles.bottomMetrics}>
            <Text
              allowFontScaling={false}
              style={[styles.selectedCountText, { color: colors.text, fontFamily: typography.bold }]}
            >
              {selectedIds.length} item{selectedIds.length === 1 ? '' : 's'} selected
            </Text>

            <Text
              allowFontScaling={false}
              style={[
                styles.projectedCbmText,
                {
                  color: isOverCapacity ? '#ef4444' : colors.textSecondary,
                  fontFamily: typography.medium,
                },
              ]}
            >
              +{selectedCBM.toFixed(3)} m³ · {isOverCapacity ? 'Exceeds 68 CBM' : `${remainingAfter.toFixed(3)} m³ left`}
            </Text>
          </View>

          <AppButton
            title={selectedIds.length > 0 ? `Allocate (${selectedIds.length})` : 'Allocate'}
            onPress={handleConfirmAllocate}
            disabled={selectedIds.length === 0 || isOverCapacity}
            variant="primary"
            style={styles.allocateBtn}
          />
        </View>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  modalContainer: {
    flex: 1,
  },
  modalHeader: {
    height: 52,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    borderBottomWidth: 1,
  },
  closeBtn: {
    paddingVertical: 6,
    paddingHorizontal: 4,
  },
  closeBtnText: {
    fontSize: 15,
  },
  modalTitle: {
    fontSize: 17,
  },
  searchContainer: {
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 4,
  },
  centerContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  loadingText: {
    marginTop: 12,
    fontSize: 14,
  },
  emptyTitle: {
    fontSize: 16,
    marginBottom: 6,
  },
  emptySubtitle: {
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 18,
  },
  listContent: {
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  itemRowCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
    marginBottom: 8,
  },
  checkboxBox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  checkMarkText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: 'bold',
    lineHeight: 15,
  },
  itemThumb: {
    width: 44,
    height: 44,
    borderRadius: 6,
    borderWidth: 1,
    marginRight: 10,
  },
  itemThumbFallback: {
    width: 44,
    height: 44,
    borderRadius: 6,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  itemThumbText: {
    fontSize: 15,
  },
  itemContent: {
    flex: 1,
  },
  itemTitle: {
    fontSize: 14,
    lineHeight: 18,
  },
  itemSub: {
    fontSize: 12,
    marginTop: 2,
  },
  specsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 4,
  },
  specText: {
    fontSize: 11,
  },
  cbmBadgeText: {
    fontSize: 12,
  },
  bottomBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderTopWidth: 1,
  },
  bottomMetrics: {
    flex: 1,
    marginRight: 12,
  },
  selectedCountText: {
    fontSize: 14,
  },
  projectedCbmText: {
    fontSize: 12,
    marginTop: 2,
  },
  allocateBtn: {
    minWidth: 120,
  },
});
