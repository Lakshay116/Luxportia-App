import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Image,
  TextInput,
  ScrollView,
  Modal,
  Dimensions,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAppTheme } from '../../theme/ThemeContext';
import { resolveMediaUrl } from '../../api/apiClient';
import AppCard from '../../common/components/AppCard';
import AppStatusBadge from '../../common/components/AppStatusBadge';
import ImagePreviewModal from '../../common/components/ImagePreviewModal';
import { getReconciliationStatus } from './PackingListItemInfoSheet';

/**
 * Mobile Packing List Item Card Component
 * 1:1 Parity with Web ERP Packing List Items Table (Screenshot & User Requirements):
 * 1. 3-state Reconciliation Status: Matched (green), Potential (amber), Unmatched (gray).
 * 2. Amber Highlight for 'Potential' items (matching Web ERP !bg-amber-50).
 * 3. '(i)' Information Button next to code/status opening the AI Reconciliation Inspector Popup.
 * 4. Inline 'Order Item' Searchable Dropdown allowing 1-click mapping/unmapping.
 * 5. Modern clean 2-row layout without cluttered icons.
 */
export default function PackingListItemCard({
  item,
  factoryId = null,
  factoryName = null,
  orderItemsOptions = [],
  onOrderItemChange = () => {},
  onOpenInspector = () => {},
  selectable = true,
  isSelected = false,
  onToggleSelect = null,
  onPress = () => {},
  onToggleMatch = () => {},
  onEdit = () => {},
  onDelete = () => {},
}) {
  const { colors, isDark } = useAppTheme();
  const triggerRef = useRef(null);
  const [dropdownCoords, setDropdownCoords] = useState({ x: 0, y: 0, width: 0, height: 38 });
  const [imageModalVisible, setImageModalVisible] = useState(false);
  const [pickerVisible, setPickerVisible] = useState(false);
  const [pickerSearch, setPickerSearch] = useState('');
  const [thumbError, setThumbError] = useState(false);

  // Authoritative field extraction (direct properties + raw Excel fallback)
  const raw = item.raw || item.RawData || {};
  const piNo = raw['PI No.'] || raw['PI No'] || item.PINo || item.piNo || '—';

  // Genuine model code from document (filters out N/A and NO-SKU placeholders)
  const rawModel = raw['Model No'] || raw['Item No.'] || raw['Item No'] || raw['型号'] || item.ItemCode || item.ModelNo || '';
  const isGeneric = !rawModel || ['N/A', 'NA', 'NO-SKU', 'NOSKU', 'NONE', 'NULL'].includes(String(rawModel).trim().toUpperCase());
  const itemCode = isGeneric ? '' : String(rawModel).trim();
  const itemName = item.ItemName || item.Description || raw['Description'] || raw['品名'] || raw['产品名称'] || '';
  const photoUrl = item.ImageUrl || item.Photo || raw['Photo'] || '';

  const qty = Number(item.Quantity !== undefined ? item.Quantity : raw['Qty (pcs)'] || raw['Qty'] || 1);
  const ctns = Number(item.CartoonQuantity !== undefined ? item.CartoonQuantity : raw['Cartons'] || raw['PackingCtns'] || 1);
  const pcsPerCtn = raw['Pcs/Ctn'] || raw['Pcs/ctn'] || (qty && ctns ? (qty / ctns).toFixed(1) : '—');
  const nwPerCtn = raw['N.W/ Ctn'] || raw['N.W/Ctn'] || raw['N.W'] || '—';
  const totalNw = raw['Total N.W'] || raw['Total N.W.'] || (item.Weight ? `${item.Weight} kg` : '—');
  const totalGw = raw['Total G.W'] || raw['Total G.W.'] || raw['G.W'] || '—';
  const cbm = Number(item.CBM !== undefined ? item.CBM : raw['CBM'] || 0);

  const factoryContext = {
    FactoryId: factoryId || item.FactoryId,
    FactoryName: factoryName || item.FactoryName,
  };

  // Status computation (1:1 Web Parity)
  const reconStatus = getReconciliationStatus(item, factoryContext);
  const isPotential = reconStatus === 'Potential';
  const isMatched = reconStatus === 'Matched' || (Boolean(item.IsMatched) && !isPotential);
  const isAllocated = Boolean(item.ContainerId || item.ContainerItemId);
  const isInContainer =
    isAllocated ||
    item.ContainerStatus === 'Allocated' ||
    item.ContainerStatus === 'Shipped' ||
    Boolean(item.ContainerCode || item.Container?.ContainerCode);
  const isApproved = item.Status === 'Approved' || isAllocated || isInContainer;
  const containerCode = item.ContainerCode || item.Container?.ContainerCode || 'In Container';

  const resolvedImageUrl = resolveMediaUrl(photoUrl);

  useEffect(() => {
    setThumbError(false);
  }, [resolvedImageUrl]);

  // Find currently mapped order item label
  const mappedOrderItem = useMemo(() => {
    if (!item.OrderItemId) return null;
    return orderItemsOptions.find(
      (opt) => String(opt.value) === String(item.OrderItemId)
    );
  }, [item.OrderItemId, orderItemsOptions]);

  const mappedOrderItemLabel = mappedOrderItem
    ? mappedOrderItem.label
    : item.MatchedItemCode
    ? `${item.MatchedItemCode}${item.MatchedItemName ? ` - ${item.MatchedItemName}` : ''}`
    : null;

  // Filtered dropdown picker options
  const filteredPickerOptions = useMemo(() => {
    if (!pickerSearch.trim()) return orderItemsOptions;
    const q = pickerSearch.toLowerCase().trim();
    return orderItemsOptions.filter((opt) =>
      (opt.label || '').toLowerCase().includes(q)
    );
  }, [orderItemsOptions, pickerSearch]);

  // Handle Toggle Floating Dropdown (measures trigger position in window)
  const handleToggleDropdown = () => {
    if (isInContainer || isApproved) return;
    if (pickerVisible) {
      setPickerVisible(false);
      return;
    }
    if (triggerRef.current?.measureInWindow) {
      triggerRef.current.measureInWindow((x, y, width, height) => {
        const { width: winWidth } = Dimensions.get('window');
        setDropdownCoords({
          x: typeof x === 'number' && !isNaN(x) ? x : 16,
          y: typeof y === 'number' && !isNaN(y) ? y : 100,
          width: typeof width === 'number' && width > 0 ? width : winWidth - 32,
          height: typeof height === 'number' && height > 0 ? height : 38,
        });
        setPickerSearch('');
        setPickerVisible(true);
      });
    } else {
      setPickerVisible(true);
    }
  };

  // Dimensions & Positioning for Floating Menu over other cards
  const { width: SCREEN_WIDTH, height: SCREEN_HEIGHT } = Dimensions.get('window');
  const menuWidth = Math.min(Math.max(dropdownCoords.width, 260), SCREEN_WIDTH - 24);
  let menuLeft = dropdownCoords.x;
  if (menuLeft + menuWidth > SCREEN_WIDTH - 12) {
    menuLeft = SCREEN_WIDTH - menuWidth - 12;
  }
  if (menuLeft < 12) {
    menuLeft = 12;
  }

  const estimatedMenuHeight = Math.min(
    filteredPickerOptions.length * 42 + (orderItemsOptions.length > 3 ? 46 : 0) + (item.OrderItemId ? 40 : 0) + 16,
    230
  );
  const spaceBelow = SCREEN_HEIGHT - (dropdownCoords.y + dropdownCoords.height);
  const openAbove = spaceBelow < estimatedMenuHeight + 20 && dropdownCoords.y > estimatedMenuHeight;
  const menuTop = openAbove
    ? Math.max(20, dropdownCoords.y - estimatedMenuHeight - 4)
    : Math.min(dropdownCoords.y + dropdownCoords.height + 4, SCREEN_HEIGHT - estimatedMenuHeight - 20);

  return (
    <View style={styles.cardContainer}>
      <TouchableOpacity activeOpacity={0.88} onPress={() => onPress(item)}>
        <AppCard
          style={[
            styles.card,
            isPotential && {
              backgroundColor: isDark
                ? 'rgba(245, 158, 11, 0.08)'
                : '#fffbeb',
              borderColor: isDark ? 'rgba(245, 158, 11, 0.35)' : '#fde68a',
              borderWidth: 1.5,
            },
            isSelected && {
              borderColor: '#10b981',
              borderWidth: 1.5,
            },
          ]}
        >
          {/* Row 1: Checkbox + Thumbnail + Item Code + (i) Button + Description + Status Badges */}
          <View style={styles.headerRow}>
            {selectable ? (
              <TouchableOpacity
                onPress={() => !isInContainer && onToggleSelect && onToggleSelect(item)}
                disabled={isInContainer}
                style={[
                  styles.checkboxBtn,
                  {
                    borderColor: isInContainer
                      ? isDark
                        ? 'rgba(255,255,255,0.1)'
                        : '#cbd5e1'
                      : isSelected
                      ? '#10b981'
                      : colors.border,
                    backgroundColor: isInContainer
                      ? isDark
                        ? 'rgba(255,255,255,0.02)'
                        : '#f1f5f9'
                      : isSelected
                      ? '#10b981'
                      : isDark
                      ? 'rgba(255, 255, 255, 0.05)'
                      : '#ffffff',
                    opacity: isInContainer ? 0.5 : 1,
                  },
                ]}
                activeOpacity={0.7}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                {isInContainer ? (
                  <MaterialCommunityIcons
                    name="lock-outline"
                    size={11}
                    color={colors.textTertiary}
                  />
                ) : isSelected ? (
                  <MaterialCommunityIcons name="check" size={12} color="#ffffff" />
                ) : null}
              </TouchableOpacity>
            ) : null}

            {/* Thumbnail */}
            <TouchableOpacity
              activeOpacity={resolvedImageUrl ? 0.75 : 1}
              disabled={!resolvedImageUrl}
              onPress={() => setImageModalVisible(true)}
              style={[
                styles.imageContainer,
                {
                  backgroundColor: isDark ? 'rgba(255, 255, 255, 0.05)' : '#f1f5f9',
                  borderColor: colors.border,
                },
              ]}
            >
              {resolvedImageUrl && !thumbError ? (
                <Image
                  source={{ uri: resolvedImageUrl }}
                  style={styles.thumbnailImage}
                  resizeMode="cover"
                  onError={() => setThumbError(true)}
                />
              ) : (
                <Text style={[styles.placeholderText, { color: colors.textTertiary }]}>
                  IMG
                </Text>
              )}
            </TouchableOpacity>

            {/* Item Title & SKU with (i) Information Icon */}
            <View style={styles.headerCenter}>
              <View style={styles.codeRow}>
                <Text
                  style={[styles.itemCodeText, { color: colors.text }]}
                  numberOfLines={1}
                >
                  {itemCode || itemName || '—'}
                </Text>

                {/* (i) Button: Opens AI Reconciliation Inspector Modal */}
                <TouchableOpacity
                  onPress={() => onOpenInspector({ ...item, ...factoryContext })}
                  style={[
                    styles.infoIconBtn,
                    {
                      backgroundColor: isPotential
                        ? 'rgba(245, 158, 11, 0.15)'
                        : isMatched
                        ? 'rgba(16, 185, 129, 0.12)'
                        : 'rgba(100, 116, 139, 0.12)',
                    },
                  ]}
                  activeOpacity={0.7}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                  <MaterialCommunityIcons
                    name="information-variant"
                    size={13}
                    color={
                      isPotential
                        ? '#d97706'
                        : isMatched
                        ? '#059669'
                        : colors.textTertiary
                    }
                  />
                </TouchableOpacity>
              </View>

              {itemCode && itemName ? (
                <Text
                  style={[styles.itemNameText, { color: colors.textSecondary }]}
                  numberOfLines={2}
                >
                  {itemName}
                </Text>
              ) : null}
            </View>

            {/* Top Right Status Badges: Matched / Potential / Unmatched + Approved + Container Code */}
            <View style={styles.topRightBadgesWrap}>
              {isApproved ? (
                <AppStatusBadge label="Approved" type="success" />
              ) : isPotential ? (
                <AppStatusBadge label="Potential" type="warning" />
              ) : isMatched ? (
                <AppStatusBadge label="Matched" type="success" />
              ) : (
                <AppStatusBadge label="Unmatched" type="default" />
              )}
              {isInContainer && (
                <AppStatusBadge
                  label={containerCode}
                  type="info"
                  icon={
                    <MaterialCommunityIcons
                      name="cube-outline"
                      size={12}
                      color={isDark ? '#60a5fa' : '#2563eb'}
                    />
                  }
                />
              )}
            </View>
          </View>

          {/* Row 2: Clean 2-Row Modern Metrics Grid (No Redundant Icons) */}
          <View
            style={[
              styles.metricsContainer,
              {
                backgroundColor: isDark
                  ? 'rgba(255, 255, 255, 0.03)'
                  : isPotential
                  ? '#fefce8'
                  : '#f8fafc',
                borderColor: colors.border,
              },
            ]}
          >
            {/* Sub-Row 1 */}
            <View style={styles.metricsRow}>
              <View style={styles.metricCell}>
                <Text style={[styles.metricLabel, { color: colors.textTertiary }]}>
                  PI NO.
                </Text>
                <Text style={[styles.metricVal, { color: colors.text }]} numberOfLines={1}>
                  {piNo}
                </Text>
              </View>

              <View style={styles.metricDivider} />

              <View style={styles.metricCell}>
                <Text style={[styles.metricLabel, { color: colors.textTertiary }]}>
                  QTY (PCS)
                </Text>
                <Text style={[styles.metricVal, { color: colors.text }]}>
                  {qty}
                </Text>
              </View>

              <View style={styles.metricDivider} />

              <View style={styles.metricCell}>
                <Text style={[styles.metricLabel, { color: colors.textTertiary }]}>
                  PCS/CTN
                </Text>
                <Text style={[styles.metricVal, { color: colors.text }]}>
                  {pcsPerCtn}
                </Text>
              </View>

              <View style={styles.metricDivider} />

              <View style={styles.metricCell}>
                <Text style={[styles.metricLabel, { color: colors.textTertiary }]}>
                  CARTONS
                </Text>
                <Text style={[styles.metricVal, { color: colors.text }]}>
                  {ctns}
                </Text>
              </View>
            </View>

            <View style={[styles.metricsRowDivider, { backgroundColor: colors.border }]} />

            {/* Sub-Row 2 */}
            <View style={styles.metricsRow}>
              <View style={styles.metricCell}>
                <Text style={[styles.metricLabel, { color: colors.textTertiary }]}>
                  N.W/CTN
                </Text>
                <Text style={[styles.metricVal, { color: colors.text }]} numberOfLines={1}>
                  {nwPerCtn}
                </Text>
              </View>

              <View style={styles.metricDivider} />

              <View style={styles.metricCell}>
                <Text style={[styles.metricLabel, { color: colors.textTertiary }]}>
                  TOTAL N.W
                </Text>
                <Text style={[styles.metricVal, { color: colors.text }]} numberOfLines={1}>
                  {totalNw}
                </Text>
              </View>

              <View style={styles.metricDivider} />

              <View style={styles.metricCell}>
                <Text style={[styles.metricLabel, { color: colors.textTertiary }]}>
                  TOTAL G.W
                </Text>
                <Text style={[styles.metricVal, { color: colors.text }]} numberOfLines={1}>
                  {totalGw}
                </Text>
              </View>

              <View style={styles.metricDivider} />

              <View style={styles.metricCell}>
                <Text style={[styles.metricLabel, { color: colors.textTertiary }]}>
                  CBM
                </Text>
                <Text style={[styles.metricVal, { color: colors.text }]} numberOfLines={1}>
                  {cbm > 0 ? `${cbm.toFixed(3)}` : '—'}
                </Text>
              </View>
            </View>
          </View>

          {/* Row 3: Inline 'Order Item' Search & Select Dropdown (1:1 Web Parity) */}
          <View style={styles.orderItemRow}>
            <Text style={[styles.orderItemLabel, { color: colors.textTertiary }]}>
              ORDER ITEM
            </Text>

            <TouchableOpacity
              ref={triggerRef}
              onPress={handleToggleDropdown}
              disabled={isInContainer || isApproved}
              style={[
                styles.orderItemSelectBtn,
                {
                  borderColor: pickerVisible
                    ? colors.primary
                    : mappedOrderItemLabel
                    ? '#10b981'
                    : colors.border,
                  backgroundColor: isDark ? 'rgba(255, 255, 255, 0.04)' : '#ffffff',
                  opacity: isInContainer || isApproved ? 0.75 : 1,
                },
              ]}
              activeOpacity={0.7}
            >
              <Text
                style={[
                  styles.orderItemSelectText,
                  { color: mappedOrderItemLabel ? colors.text : colors.textTertiary },
                ]}
                numberOfLines={1}
              >
                {mappedOrderItemLabel || 'Search & select item...'}
              </Text>

              {mappedOrderItemLabel && !isInContainer && !isApproved ? (
                <TouchableOpacity
                  onPress={(e) => {
                    e.stopPropagation();
                    onOrderItemChange(item, null);
                  }}
                  style={{ padding: 2 }}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                  <MaterialCommunityIcons
                    name="close-circle"
                    size={16}
                    color={colors.textTertiary}
                  />
                </TouchableOpacity>
              ) : (
                <MaterialCommunityIcons
                  name={pickerVisible ? 'chevron-up' : 'chevron-down'}
                  size={18}
                  color={pickerVisible ? colors.primary : colors.textTertiary}
                />
              )}
            </TouchableOpacity>
          </View>
        </AppCard>
      </TouchableOpacity>

      {/* Floating Dropdown Popover Menu (Floats OVER other cards with ZERO card expansion) */}
      {pickerVisible && (
        <Modal
          visible={pickerVisible}
          transparent={true}
          animationType="none"
          onRequestClose={() => setPickerVisible(false)}
        >
          {/* Completely transparent backdrop to dismiss on outside tap */}
          <TouchableOpacity
            style={StyleSheet.absoluteFill}
            activeOpacity={1}
            onPress={() => setPickerVisible(false)}
          />

          {/* Elevated Floating Popover Card anchored right under trigger */}
          <View
            style={[
              styles.floatingDropdownCard,
              {
                top: menuTop,
                left: menuLeft,
                width: menuWidth,
                maxHeight: estimatedMenuHeight,
                backgroundColor: isDark ? colors.card : '#ffffff',
                borderColor: isDark ? 'rgba(255, 255, 255, 0.15)' : colors.border,
              },
            ]}
          >
            {/* Search Bar if > 3 options */}
            {orderItemsOptions.length > 3 && (
              <View
                style={[
                  styles.floatingSearchBox,
                  {
                    backgroundColor: isDark ? 'rgba(255, 255, 255, 0.05)' : '#f8fafc',
                    borderColor: colors.border,
                  },
                ]}
              >
                <MaterialCommunityIcons
                  name="magnify"
                  size={15}
                  color={colors.textTertiary}
                />
                <TextInput
                  placeholder="Search order items..."
                  placeholderTextColor={colors.textTertiary}
                  value={pickerSearch}
                  onChangeText={setPickerSearch}
                  style={[styles.floatingSearchInput, { color: colors.text }]}
                />
                {pickerSearch ? (
                  <TouchableOpacity onPress={() => setPickerSearch('')}>
                    <MaterialCommunityIcons
                      name="close-circle"
                      size={15}
                      color={colors.textTertiary}
                    />
                  </TouchableOpacity>
                ) : null}
              </View>
            )}

            {/* Unmap Option */}
            {item.OrderItemId ? (
              <TouchableOpacity
                onPress={() => {
                  onOrderItemChange(item, null);
                  setPickerVisible(false);
                  setPickerSearch('');
                }}
                style={[styles.floatingUnmapBtn, { borderColor: colors.border }]}
                activeOpacity={0.7}
              >
                <MaterialCommunityIcons name="link-off" size={15} color="#ef4444" />
                <Text style={styles.floatingUnmapBtnText}>Unmap Order Item</Text>
              </TouchableOpacity>
            ) : null}

            {/* Options List */}
            <ScrollView
              nestedScrollEnabled={true}
              contentContainerStyle={{ paddingVertical: 2 }}
              showsVerticalScrollIndicator={true}
              keyboardShouldPersistTaps="handled"
            >
              {filteredPickerOptions.length === 0 ? (
                <View style={styles.floatingEmptyBox}>
                  <Text
                    style={[
                      styles.floatingEmptyText,
                      { color: colors.textTertiary },
                    ]}
                  >
                    No matching order items
                  </Text>
                </View>
              ) : (
                filteredPickerOptions.map((opt) => {
                  const isSelectedOpt =
                    String(opt.value) === String(item.OrderItemId);
                  const isDisabled = Boolean(opt.disabled);

                  return (
                    <TouchableOpacity
                      key={String(opt.value)}
                      disabled={isDisabled}
                      onPress={() => {
                        onOrderItemChange(item, opt.value);
                        setPickerVisible(false);
                        setPickerSearch('');
                      }}
                      style={[
                        styles.floatingOptItem,
                        {
                          borderBottomColor: isDark
                            ? 'rgba(255, 255, 255, 0.05)'
                            : '#f1f5f9',
                        },
                        isSelectedOpt && {
                          backgroundColor: isDark
                            ? 'rgba(16, 185, 129, 0.15)'
                            : '#ecfdf5',
                        },
                        isDisabled && { opacity: 0.45 },
                      ]}
                      activeOpacity={0.7}
                    >
                      <View style={{ flex: 1, paddingRight: 6 }}>
                        <Text
                          style={[
                            styles.floatingOptLabel,
                            {
                              color: isSelectedOpt
                                ? '#059669'
                                : isDisabled
                                ? colors.textTertiary
                                : colors.text,
                              fontWeight: isSelectedOpt ? '700' : '500',
                            },
                          ]}
                          numberOfLines={2}
                        >
                          {opt.label}
                        </Text>
                      </View>

                      {isSelectedOpt ? (
                        <MaterialCommunityIcons
                          name="check"
                          size={16}
                          color="#059669"
                        />
                      ) : null}
                    </TouchableOpacity>
                  );
                })
              )}
            </ScrollView>
          </View>
        </Modal>
      )}

      {/* Image Preview Modal */}
      {imageModalVisible && (
        <ImagePreviewModal
          visible={imageModalVisible}
          onClose={() => setImageModalVisible(false)}
          imageUrl={resolvedImageUrl}
          title={itemCode}
          subtitle={itemName}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  cardContainer: {
    marginBottom: 8,
  },
  card: {
    borderRadius: 10,
    padding: 12,
    gap: 8,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 9,
  },
  checkboxBtn: {
    width: 20,
    height: 20,
    borderRadius: 4,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  imageContainer: {
    width: 38,
    height: 38,
    borderRadius: 6,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    marginTop: 1,
  },
  thumbnailImage: {
    width: '100%',
    height: '100%',
  },
  placeholderText: {
    fontSize: 8,
    fontFamily: 'Inter-Bold',
  },
  headerCenter: {
    flex: 1,
    minWidth: 0,
    gap: 2,
    paddingRight: 4,
  },
  codeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  itemCodeText: {
    fontSize: 13,
    fontFamily: 'Inter-Bold',
    flexShrink: 1,
  },
  infoIconBtn: {
    width: 18,
    height: 18,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  itemNameText: {
    fontSize: 11,
    fontFamily: 'Inter-Regular',
    lineHeight: 15,
  },
  topRightBadgesWrap: {
    alignItems: 'flex-end',
    justifyContent: 'flex-start',
    gap: 3,
    flexShrink: 0,
    maxWidth: '38%',
  },
  metricsContainer: {
    borderRadius: 6,
    borderWidth: StyleSheet.hairlineWidth,
    paddingVertical: 6,
    paddingHorizontal: 8,
    gap: 6,
  },
  metricsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  metricCell: {
    flex: 1,
    alignItems: 'center',
    paddingHorizontal: 2,
  },
  metricLabel: {
    fontSize: 8.5,
    fontFamily: 'Inter-SemiBold',
    letterSpacing: 0.3,
  },
  metricVal: {
    fontSize: 11.5,
    fontFamily: 'Inter-Bold',
    marginTop: 1,
  },
  metricDivider: {
    width: 1,
    height: 18,
    backgroundColor: '#cbd5e1',
    opacity: 0.4,
  },
  metricsRowDivider: {
    height: StyleSheet.hairlineWidth,
    width: '100%',
    opacity: 0.4,
  },
  orderItemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 2,
  },
  orderItemLabel: {
    fontSize: 9,
    fontFamily: 'Inter-SemiBold',
    letterSpacing: 0.3,
    width: 70,
  },
  orderItemSelectBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 6,
    borderWidth: 1,
    gap: 6,
  },
  orderItemSelectText: {
    flex: 1,
    fontSize: 11.5,
    fontFamily: 'Inter-Medium',
  },
  floatingDropdownCard: {
    position: 'absolute',
    borderRadius: 8,
    borderWidth: 1,
    padding: 8,
    gap: 6,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.22,
    shadowRadius: 10,
    elevation: 12,
    zIndex: 9999,
  },
  floatingSearchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 6,
    borderWidth: 1,
    gap: 6,
  },
  floatingSearchInput: {
    flex: 1,
    fontSize: 12,
    fontFamily: 'Inter-Regular',
    padding: 0,
  },
  floatingUnmapBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 6,
    borderRadius: 6,
    borderWidth: 1,
    gap: 6,
    backgroundColor: 'rgba(239, 68, 68, 0.06)',
  },
  floatingUnmapBtnText: {
    fontSize: 11.5,
    fontFamily: 'Inter-SemiBold',
    color: '#ef4444',
  },
  floatingOptItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 8,
    paddingVertical: 8,
    borderRadius: 6,
    borderBottomWidth: 0.5,
  },
  floatingOptLabel: {
    fontSize: 12,
    fontFamily: 'Inter-Medium',
  },
  floatingEmptyBox: {
    paddingVertical: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  floatingEmptyText: {
    fontSize: 11.5,
    fontFamily: 'Inter-Regular',
  },
});
