import React, { useState, useEffect, useMemo } from 'react';
import {
  View,
  Text,
  Modal,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  ActivityIndicator,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme } from '../../theme/ThemeContext';
import AppButton from '../../common/components/AppButton';
import { showToast } from '../../common/components/AppToast';
import { orderService } from '../../api/orderService';

export default function ExportFactoryPIBottomSheet({
  visible = false,
  onClose = () => { },
  orderId,
  orderCode = '',
  orderItems = [],
  factories = [],
}) {
  const insets = useSafeAreaInsets();
  const { colors, isDark } = useAppTheme();

  const [selectedFactoryIds, setSelectedFactoryIds] = useState([]);
  const [isDownloading, setIsDownloading] = useState(false);
  const [downloadingFactoryId, setDownloadingFactoryId] = useState(null);

  // Compute distinct factories in active order items (1:1 with Web ERP)
  const orderFactories = useMemo(() => {
    const map = new Map();
    (orderItems || []).forEach((it) => {
      if (it.IsDeleted || it.Status === 'Deleted' || it.ContainerStatus === 'Deleted') return;
      const fId = it.FactoryId || it.Item?.FactoryId || it.Factory?.FactoryId;
      if (!fId) return;

      const fKey = String(fId);
      const fObj =
        (factories || []).find((f) => String(f.FactoryId) === fKey) ||
        it.Factory ||
        it.Item?.Factory;
      const fName =
        fObj?.FactoryName ||
        it.FactoryName ||
        `Factory #${fId}`;

      if (!map.has(fKey)) {
        map.set(fKey, {
          FactoryId: fId,
          FactoryName: fName,
          itemsCount: 0,
          totalQty: 0,
        });
      }
      const entry = map.get(fKey);
      entry.itemsCount += 1;
      entry.totalQty += Number(it.Quantity || 1);
    });

    return Array.from(map.values()).sort((a, b) =>
      a.FactoryName.localeCompare(b.FactoryName)
    );
  }, [orderItems, factories]);

  // Default select all factories when opened
  useEffect(() => {
    if (visible) {
      setSelectedFactoryIds(orderFactories.map((f) => String(f.FactoryId)));
      setIsDownloading(false);
      setDownloadingFactoryId(null);
    }
  }, [visible, orderFactories]);

  const allSelected =
    orderFactories.length > 0 &&
    selectedFactoryIds.length === orderFactories.length;

  const handleToggleSelectAll = () => {
    if (allSelected) {
      setSelectedFactoryIds([]);
    } else {
      setSelectedFactoryIds(orderFactories.map((f) => String(f.FactoryId)));
    }
  };

  const handleToggleFactory = (factoryId) => {
    const fKey = String(factoryId);
    setSelectedFactoryIds((prev) =>
      prev.includes(fKey) ? prev.filter((id) => id !== fKey) : [...prev, fKey]
    );
  };

  // Download a single factory PI
  const handleDownloadSingle = async (factory) => {
    if (!orderId || !factory?.FactoryId) return;
    setDownloadingFactoryId(String(factory.FactoryId));
    try {
      showToast.loading(`Generating Factory PI for ${factory.FactoryName}...`);
      await orderService.exportPI(
        orderId,
        'FACTORY_PI',
        'FACTORY',
        factory.FactoryId
      );
      showToast.success(`Factory PI for ${factory.FactoryName} downloaded!`);
    } catch (err) {
      console.warn('Factory PI Export Error:', err);
      showToast.error(err?.message || `Failed to export PI for ${factory.FactoryName}`);
    } finally {
      setDownloadingFactoryId(null);
    }
  };

  // Download all selected factory PIs sequentially
  const handleDownloadSelected = async () => {
    const targets = orderFactories.filter((f) =>
      selectedFactoryIds.includes(String(f.FactoryId))
    );
    if (targets.length === 0) {
      showToast.warning('Please select at least one factory to export.');
      return;
    }

    setIsDownloading(true);
    let successCount = 0;
    try {
      showToast.loading(`Exporting ${targets.length} Factory PI(s)...`);

      for (let i = 0; i < targets.length; i++) {
        const fact = targets[i];
        try {
          await orderService.exportPI(
            orderId,
            'FACTORY_PI',
            'FACTORY',
            fact.FactoryId
          );
          successCount++;
          if (i < targets.length - 1) {
            await new Promise((res) => setTimeout(res, 600));
          }
        } catch (subErr) {
          console.warn(`Export failed for factory ${fact.FactoryName}:`, subErr);
        }
      }

      if (successCount > 0) {
        showToast.success(
          `Successfully exported ${successCount} of ${targets.length} Factory PI(s)!`
        );
        onClose();
      } else {
        showToast.error('Failed to export selected Factory PIs.');
      }
    } catch (err) {
      console.warn('Batch Factory PI Export Error:', err);
      showToast.error(err?.message || 'Failed to export Factory PIs');
    } finally {
      setIsDownloading(false);
    }
  };

  if (!visible) return null;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      statusBarTranslucent={true}
      onRequestClose={onClose}
    >
      <View style={styles.backdrop}>
        <TouchableOpacity
          style={StyleSheet.absoluteFill}
          activeOpacity={1}
          onPress={onClose}
        />
        <View
          style={[
            styles.sheetContainer,
            {
              backgroundColor: isDark ? colors.surface : '#ffffff',
              paddingBottom: Math.max(insets.bottom, 16),
            },
          ]}
        >
          {/* Top Drag Indicator */}
          <View style={styles.dragHandleContainer}>
            <View
              style={[
                styles.dragHandle,
                { backgroundColor: isDark ? 'rgba(255,255,255,0.2)' : 'rgba(0,0,0,0.15)' },
              ]}
            />
          </View>

          {/* Header */}
          <View
            style={[
              styles.header,
              { borderBottomColor: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.06)' },
            ]}
          >
            <View style={styles.headerTitleRow}>

              <View style={{ flex: 1 }}>
                <Text style={[styles.headerTitle, { color: colors.text }]}>
                  Download Factory PI
                </Text>
                <Text style={[styles.headerSubtitle, { color: colors.textSecondary }]}>
                  {orderCode ? `${orderCode} · ` : ''}
                  {orderFactories.length} {orderFactories.length === 1 ? 'Factory' : 'Factories'} Available
                </Text>
              </View>
              <TouchableOpacity
                onPress={onClose}
                style={[
                  styles.closeBtn,
                  { backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.05)' },
                ]}
                activeOpacity={0.7}
              >
                <MaterialCommunityIcons name="close" size={18} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            {/* Select All Row */}
            {orderFactories.length > 0 && (
              <TouchableOpacity
                onPress={handleToggleSelectAll}
                style={styles.selectAllRow}
                activeOpacity={0.7}
              >
                <MaterialCommunityIcons
                  name={allSelected ? 'checkbox-marked' : 'checkbox-blank-outline'}
                  size={20}
                  color={allSelected ? colors.primary : colors.textSecondary}
                />
                <Text style={[styles.selectAllText, { color: colors.text }]}>
                  {allSelected ? 'Deselect All' : `Select All Factories (${orderFactories.length})`}
                </Text>
              </TouchableOpacity>
            )}
          </View>

          {/* Factory List */}
          <ScrollView
            style={styles.listScroll}
            contentContainerStyle={styles.listContent}
            showsVerticalScrollIndicator={false}
          >
            {orderFactories.length === 0 ? (
              <View style={styles.emptyContainer}>
                <MaterialCommunityIcons
                  name="storefront-outline"
                  size={42}
                  color={colors.textTertiary || '#94a3b8'}
                />
                <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
                  No active factories found in this order
                </Text>
              </View>
            ) : (
              orderFactories.map((fact) => {
                const isSelected = selectedFactoryIds.includes(String(fact.FactoryId));
                const isThisDownloading = downloadingFactoryId === String(fact.FactoryId);

                return (
                  <TouchableOpacity
                    key={String(fact.FactoryId)}
                    onPress={() => handleToggleFactory(fact.FactoryId)}
                    style={[
                      styles.factoryCard,
                      {
                        backgroundColor: isDark ? 'rgba(255,255,255,0.03)' : '#f8fafc',
                        borderColor: isSelected
                          ? colors.primary
                          : isDark
                            ? 'rgba(255,255,255,0.08)'
                            : '#e2e8f0',
                      },
                    ]}
                    activeOpacity={0.8}
                  >
                    {/* Checkbox */}
                    <MaterialCommunityIcons
                      name={isSelected ? 'checkbox-marked' : 'checkbox-blank-outline'}
                      size={22}
                      color={isSelected ? colors.primary : colors.textSecondary}
                      style={{ marginRight: 12 }}
                    />

                    {/* Factory Information */}
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.factoryName, { color: colors.text }]} numberOfLines={1}>
                        {fact.FactoryName}
                      </Text>
                      <View style={styles.factoryMetaRow}>
                        <View
                          style={[
                            styles.badgePill,
                            { backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : '#e2e8f0' },
                          ]}
                        >
                          <Text style={[styles.badgeText, { color: colors.textSecondary }]}>
                            {fact.itemsCount} {fact.itemsCount === 1 ? 'item' : 'items'}
                          </Text>
                        </View>
                        <View
                          style={[
                            styles.badgePill,
                            { backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : '#e2e8f0' },
                          ]}
                        >
                          <Text style={[styles.badgeText, { color: colors.textSecondary }]}>
                            {fact.totalQty} pcs
                          </Text>
                        </View>
                      </View>
                    </View>

                    {/* Individual Download Button */}
                    <TouchableOpacity
                      onPress={() => handleDownloadSingle(fact)}
                      disabled={isThisDownloading || isDownloading}
                      style={[
                        styles.singleDownloadBtn,
                        {
                          backgroundColor: isDark ? 'rgba(16, 185, 129, 0.15)' : '#ecfdf5',
                          borderColor: isDark ? 'rgba(16, 185, 129, 0.3)' : '#a7f3d0',
                        },
                      ]}
                      activeOpacity={0.7}
                    >
                      {isThisDownloading ? (
                        <ActivityIndicator size="small" color="#10b981" />
                      ) : (
                        <MaterialCommunityIcons name="download" size={18} color="#10b981" />
                      )}
                    </TouchableOpacity>
                  </TouchableOpacity>
                );
              })
            )}
          </ScrollView>

          {/* Bottom Action Footer */}
          {orderFactories.length > 0 && (
            <View
              style={[
                styles.footer,
                { borderTopColor: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.06)' },
              ]}
            >
              <AppButton
                title={
                  isDownloading
                    ? 'Exporting...'
                    : selectedFactoryIds.length > 0
                      ? `Download (${selectedFactoryIds.length})`
                      : 'Download'
                }
                onPress={handleDownloadSelected}
                variant="primary"
                size="large"
                loading={isDownloading}
                disabled={selectedFactoryIds.length === 0 || isDownloading}
                icon={!isDownloading ? <MaterialCommunityIcons name="file-excel-box" size={18} color="#ffffff" /> : null}
                style={{ width: '100%' }}
              />
            </View>
          )}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
    justifyContent: 'flex-end',
  },
  sheetContainer: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    maxHeight: '80%',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.15,
    shadowRadius: 12,
    elevation: 20,
  },
  dragHandleContainer: {
    alignItems: 'center',
    paddingTop: 10,
    paddingBottom: 6,
  },
  dragHandle: {
    width: 38,
    height: 4.5,
    borderRadius: 3,
  },
  header: {
    paddingHorizontal: 18,
    paddingTop: 8,
    paddingBottom: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  headerIconBox: {
    width: 38,
    height: 38,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontSize: 16,
    fontWeight: '700',
    fontFamily: 'DMSans-Bold',
  },
  headerSubtitle: {
    fontSize: 12,
    fontWeight: '500',
    marginTop: 2,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  selectAllRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 14,
    paddingVertical: 2,
  },
  selectAllText: {
    fontSize: 13,
    fontWeight: '600',
    marginLeft: 10,
  },
  listScroll: {
    maxHeight: 380,
  },
  listContent: {
    paddingHorizontal: 18,
    paddingTop: 14,
    paddingBottom: 16,
    gap: 10,
  },
  emptyContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 40,
  },
  emptyText: {
    fontSize: 13,
    marginTop: 8,
    fontWeight: '500',
  },
  factoryCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
  },
  factoryName: {
    fontSize: 14,
    fontWeight: '700',
    fontFamily: 'DMSans-Bold',
    marginBottom: 4,
  },
  factoryMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  badgePill: {
    paddingHorizontal: 8,
    paddingVertical: 2.5,
    borderRadius: 6,
  },
  badgeText: {
    fontSize: 11,
    fontWeight: '600',
  },
  singleDownloadBtn: {
    width: 36,
    height: 36,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 10,
  },
  footer: {
    paddingHorizontal: 18,
    paddingTop: 14,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
});
