import React, { useState, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Image,
  Alert,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAppTheme } from '../../theme/ThemeContext';
import { resolveMediaUrl } from '../../api/apiClient';
import { getCurrencySymbol } from '../../utils/currencyHelper';
import AppCard from '../../common/components/AppCard';
import AppStatusBadge from '../../common/components/AppStatusBadge';
import ImagePreviewModal from '../../common/components/ImagePreviewModal';
import { showConfirm } from '../../common/components';
import ItemInfoBottomSheet from './ItemInfoBottomSheet';
import { resolveOrderItemCbm } from '../../utils/cbmHelper';
import { evaluateContainerItemTransit } from '../container/ContainerItemCard';

/**
 * Ultra-Clean Compact Order Item Card (Minimized Height)
 */
export default function OrderItemCard({
  orderItem,
  serviceChargePercent = 5,
  logisticChargePercent = 25,
  exchangeRate = 0,
  onEdit = () => { },
  onDelete = null,
  onRestore = null,
  selectable = false,
  isSelected = false,
  onToggleSelect = null,
  isDraft = true,
  orderAttachments = [],
  onToggleCbmSource = null,
  plCbmMatches = [],
}) {
  const { colors, isDark } = useAppTheme();
  const [imageModalVisible, setImageModalVisible] = useState(false);
  const [infoSheetVisible, setInfoSheetVisible] = useState(false);
  const [thumbError, setThumbError] = useState(false);

  const item = orderItem?.Item || {};
  const itemCode = item?.ItemCode || `ITM-${orderItem?.ItemId || '000'}`;
  const productName = item?.ItemName || 'Unnamed Item';
  const category = item?.Category || 'Furniture';
  const factoryName =
    orderItem?.Factory?.FactoryName ||
    item?.Factory?.FactoryName ||
    (orderItem?.FactoryId ? `Factory #${orderItem.FactoryId}` : '—');

  // Factory currency vs standardized RMB ('¥') order base currency
  const factoryCurrency = (
    orderItem?.Factory?.Currency ||
    item?.Factory?.Currency ||
    orderItem?.Currency ||
    'CNY'
  ).toString().trim().toUpperCase();
  const isRmbFactory = !factoryCurrency || factoryCurrency === 'CNY' || factoryCurrency === 'RMB' || factoryCurrency === '¥' || factoryCurrency === '￥';
  const facCurSym = getCurrencySymbol(factoryCurrency);
  const curSym = '¥';

  const qty = Number(orderItem?.Quantity || 1);
  const unitRate = Number(orderItem?.Rate || item?.MRP || 0);
  const factoryUnitRate = orderItem?.FactoryRate !== undefined && orderItem?.FactoryRate !== null
    ? Number(orderItem.FactoryRate)
    : unitRate;
  const piUnitRate = unitRate;
  const mrpUnitRate = orderItem?.MRP !== undefined && orderItem?.MRP !== null ? Number(orderItem.MRP) : piUnitRate;
  const totalPiRate = piUnitRate * qty;
  const totalMrp = mrpUnitRate * qty;
  const isNetPrice = (orderItem?.PricePolicy || orderItem?.Factory?.PricePolicy || item?.Factory?.PricePolicy || 'MRP') === 'Net Price';
  const marginPercent = Number(orderItem?.MarginPercent || 0);

  const factoryDisc = isNetPrice ? 0 : Number(orderItem?.FactoryDiscountPercent || 0);
  const custDisc = isNetPrice ? 0 : Number(orderItem?.CustomerDiscountPercent || 0);

  const ownerTotal =
    orderItem?.TotalPrice !== undefined && Number(orderItem.TotalPrice) > 0
      ? Number(orderItem.TotalPrice)
      : (isNetPrice ? totalPiRate : Math.round(piUnitRate * (1 - factoryDisc / 100) * qty * 100) / 100);
  const factoryDiscVal = isNetPrice ? 0 : Math.max(0, totalPiRate - ownerTotal);

  const custUnitRate = isNetPrice
    ? (marginPercent > 0 && marginPercent < 100 ? Math.round((mrpUnitRate / (1 - marginPercent / 100)) * 100) / 100 : mrpUnitRate)
    : Number(
      orderItem?.CustomerPrice !== undefined && orderItem?.CustomerPrice !== null
        ? orderItem.CustomerPrice
        : Math.round(mrpUnitRate * (1 - custDisc / 100) * 100) / 100
    );
  const customerTotal = Math.round(custUnitRate * qty * 100) / 100;
  const custDiscVal = isNetPrice ? 0 : Math.max(0, totalMrp - customerTotal);
  const custMarginVal = isNetPrice ? Math.max(0, customerTotal - totalMrp) : 0;

  // Dynamic service and logistic charges matching Web ERP
  const effectiveServiceChargePercent = Number(serviceChargePercent ?? 5);
  const effectiveLogisticChargePercent = Number(logisticChargePercent ?? 25);
  const serviceCharge = customerTotal * (effectiveServiceChargePercent / 100);
  const logisticCharge = customerTotal * (effectiveLogisticChargePercent / 100);
  const finalTotalPrice = customerTotal + serviceCharge + logisticCharge;

  const effectiveExchangeRate = Number(
    exchangeRate || orderItem?.Order?.ExchangeRate || 0
  );
  const customerTotalInr = effectiveExchangeRate > 0 ? customerTotal * effectiveExchangeRate : 0;
  const finalTotalInr = effectiveExchangeRate > 0 ? finalTotalPrice * effectiveExchangeRate : 0;

  const {
    expectedTotalCbm: totalCbm,
    actualCbm,
    hasActualCbm,
    sourceLabel: cbmSourceLabel,
    rawSource: cbmRawSource,
    masterCbm,
    dimUnitCbm,
  } = resolveOrderItemCbm(orderItem, isDraft);

  const hasMasterCbm = masterCbm > 0;
  const hasPlCbm = Array.isArray(plCbmMatches) && plCbmMatches.length > 0;
  const hasDimCbm = Number(dimUnitCbm || 0) > 0;

  const colorVal = orderItem?.Color || item?.ColorFinish || 'Standard';

  const dimensionDisplay =
    orderItem?.Dimension ||
    (orderItem?.DimensionLength && orderItem?.DimensionWidth && orderItem?.DimensionHeight
      ? `${orderItem.DimensionLength} × ${orderItem.DimensionWidth} × ${orderItem.DimensionHeight} mm`
      : (item?.Dimension || (item?.DimensionLength && `${item.DimensionLength} × ${item.DimensionWidth} × ${item.DimensionHeight} mm`) || null));

  // Single Overall Status (1:1 parity with Web OrderForm / OrderItemList getItemOverallStatus)
  const overallStatus = useMemo(() => {
    if (orderItem?.IsDeleted || orderItem?.isDeleted) {
      return { label: 'Removed', type: 'error' };
    }
    const rawStatus = String(orderItem?.Status || '').trim();
    if (rawStatus === 'Ready for Dispatch') {
      return { label: 'Ready for Dispatch', type: 'success' };
    }
    if (rawStatus === 'In Transit') {
      return { label: 'In Transit', type: 'success' };
    }

    const linkedCi =
      orderItem?.ContainerItem ||
      (Array.isArray(orderItem?.ContainerItems) ? orderItem.ContainerItems[0] : null);
    if (linkedCi) {
      const linkedPl =
        orderItem?.PackingListItem ||
        (Array.isArray(orderItem?.OrderItemPackingListItems) ? orderItem.OrderItemPackingListItems[0] : null);
      const verification = evaluateContainerItemTransit({
        LoadingImage: linkedCi.LoadingImage,
        CartoonQuantity: linkedPl?.CartoonQuantity || 1,
      });
      if (verification.isFullyVerified) {
        return { label: 'In Transit', type: 'success' };
      }
    }

    if (rawStatus === 'Container Allocated') {
      return { label: 'Container Allocated', type: 'info' };
    }
    if (rawStatus === 'Packing List Approved') {
      return { label: 'Packing List Approved', type: 'info' };
    }
    if (rawStatus === 'Packing List Assigned') {
      return { label: 'Packing List Assigned', type: 'info' };
    }
    if (rawStatus === 'QC Approved') {
      return { label: 'QC Approved', type: 'purple' };
    }

    const containerStatus = (orderItem?.ContainerStatus || '').toLowerCase();
    const packingStatus = (orderItem?.PackingStatus || '').toLowerCase();
    const qcStatus = (orderItem?.QCStatus || '').toLowerCase();

    if (containerStatus === 'shipped') {
      return { label: 'Shipped', type: 'success' };
    }
    if (packingStatus === 'packed') {
      return { label: 'Packed', type: 'info' };
    }
    if (qcStatus === 'approved') {
      return { label: 'QC Approved', type: 'purple' };
    }
    if (qcStatus === 'uploaded' || qcStatus === 'qcuploaded' || qcStatus === 'qc uploaded') {
      return { label: 'QC Uploaded', type: 'info' };
    }
    return { label: rawStatus || 'QC Pending', type: 'warning' };
  }, [
    orderItem?.IsDeleted,
    orderItem?.isDeleted,
    orderItem?.Status,
    orderItem?.ContainerItem,
    orderItem?.ContainerItems,
    orderItem?.PackingListItem,
    orderItem?.OrderItemPackingListItems,
    orderItem?.ContainerStatus,
    orderItem?.PackingStatus,
    orderItem?.QCStatus,
  ]);

  const containerCode =
    orderItem?.Container?.ContainerCode ||
    orderItem?.ContainerCode ||
    orderItem?.ContainerItem?.Container?.ContainerCode ||
    null;

  const rawImageUrl = item?.ImageUrl || item?.Image || null;
  const resolvedImageUrl = resolveMediaUrl(rawImageUrl);

  const handleDeletePrompt = () => {
    if (!onDelete || !isDraft) return;
    showConfirm.delete({
      title: 'Remove Line Item',
      message: `Are you sure you want to remove "${itemCode} - ${productName}" from this order?`,
      confirmText: 'Remove',
      cancelText: 'Cancel',
      onConfirm: () => onDelete(orderItem),
    });
  };

  return (
    <View style={styles.cardContainer}>
      <TouchableOpacity
        activeOpacity={0.92}
        onPress={() => setInfoSheetVisible(true)}
      >
        <AppCard
          style={[
            styles.card,
            {
              backgroundColor: isDark ? colors.surface : '#ffffff',
              borderColor: isSelected ? '#10b981' : colors.border,
              borderWidth: isSelected ? 1.5 : 1,
            },
          ]}
        >
          {/* Row 1: Thumbnail + Title/(i)/Subtitle + Status Badge */}
          <View style={styles.headerRow}>
            {selectable ? (
              <TouchableOpacity
                onPress={() => onToggleSelect && onToggleSelect(orderItem)}
                style={[
                  styles.checkboxBtn,
                  {
                    borderColor: isSelected ? '#10b981' : colors.border,
                    backgroundColor: isSelected ? '#10b981' : (isDark ? 'rgba(255, 255, 255, 0.05)' : '#ffffff'),
                  },
                ]}
                activeOpacity={0.7}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                {isSelected ? (
                  <MaterialCommunityIcons name="check" size={14} color="#ffffff" />
                ) : null}
              </TouchableOpacity>
            ) : null}

            {/* Compact Thumbnail */}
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
                <MaterialCommunityIcons name="image-outline" size={20} color={colors.textTertiary} />
              )}
            </TouchableOpacity>

            {/* Title & Metadata */}
            <View style={styles.headerCenter}>
              <View style={styles.titleInfoRow}>
                <Text style={[styles.productNameText, { color: colors.text }]} numberOfLines={2}>
                  {productName}
                </Text>
              </View>

              <Text style={[styles.itemSubText, { color: colors.textSecondary }]} numberOfLines={1}>
                {`${itemCode} · ${category} · ${factoryName}`}
              </Text>
            </View>

            {/* Top Right Status Badges */}
            <View style={styles.topRightBadgesWrap}>
              <AppStatusBadge label={overallStatus.label} type={overallStatus.type} />
              {containerCode && (overallStatus.label === 'Container Allocated' || overallStatus.label === 'In Transit') ? (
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
              ) : null}
            </View>
          </View>

          {/* Row 2: Placement Pill / Color Pill + Qty Breakdown on Left | TOTAL on Right */}
          <View style={styles.midInfoRow}>
            <View style={styles.colorQtyWrap}>
              {orderItem?.Placement ? (
                <View style={[styles.placementChip, { backgroundColor: isDark ? 'rgba(59, 130, 246, 0.15)' : '#eff6ff', borderColor: isDark ? 'rgba(59, 130, 246, 0.3)' : '#bfdbfe' }]}>
                  <MaterialCommunityIcons name="door" size={12} color="#3b82f6" style={{ marginRight: 3 }} />
                  <Text style={[styles.placementChipText, { color: '#2563eb' }]} numberOfLines={1}>
                    {orderItem.Placement}
                  </Text>
                </View>
              ) : null}
              {colorVal && colorVal !== 'Standard' ? (
                <View style={[styles.colorChip, { backgroundColor: isDark ? 'rgba(255, 255, 255, 0.08)' : '#f1f5f9' }]}>
                  <Text style={[styles.colorChipText, { color: colors.textSecondary }]} numberOfLines={1}>
                    {colorVal}
                  </Text>
                </View>
              ) : null}
              {dimensionDisplay ? (
                <View style={[styles.colorChip, { backgroundColor: isDark ? 'rgba(255, 255, 255, 0.08)' : '#f1f5f9' }]}>
                  <Text style={[styles.colorChipText, { color: colors.textSecondary }]} numberOfLines={1}>
                    {dimensionDisplay}
                  </Text>
                </View>
              ) : null}
              <Text style={[styles.qtyBreakdownText, { color: colors.textTertiary }]}>
                {`${qty} × PI ${curSym}${piUnitRate.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} · MRP ${curSym}${mrpUnitRate.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
              </Text>
            </View>

            <View style={styles.totalWrap}>
              <Text style={[styles.totalLabel, { color: '#059669' }]}>TOTAL</Text>
              <Text
                style={[styles.totalAmount, { color: '#047857' }]}
                numberOfLines={1}
                adjustsFontSizeToFit={true}
                minimumFontScale={0.8}
              >
                {`${curSym}${finalTotalPrice.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
              </Text>
              {effectiveExchangeRate > 0 ? (
                <Text style={[styles.totalInrText, { color: '#059669' }]} numberOfLines={1}>
                  {`(₹ ${finalTotalInr.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })})`}
                </Text>
              ) : null}
            </View>
          </View>

          {/* Row 3: Side-by-Side Dual Price Boxes (Compact Height) */}
          <View style={styles.pricingBoxesRow}>
            {/* Factory Price Card (Soft Lavender) */}
            <View
              style={[
                styles.priceBox,
                {
                  backgroundColor: isDark ? 'rgba(99, 102, 241, 0.12)' : '#f5f3ff',
                  borderColor: isDark ? 'rgba(99, 102, 241, 0.25)' : '#ede9fe',
                },
              ]}
            >
              <Text style={[styles.priceBoxLabel, { color: '#6366f1' }]}>FACTORY PRICE</Text>
              <Text
                style={[styles.priceBoxVal, { color: '#4f46e5' }]}
                numberOfLines={1}
                adjustsFontSizeToFit={true}
                minimumFontScale={0.8}
              >
                {`${curSym}${ownerTotal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
              </Text>
              {effectiveExchangeRate > 0 ? (
                <Text style={[styles.priceBoxInr, { color: '#6366f1' }]} numberOfLines={1}>
                  {`(₹ ${(ownerTotal * effectiveExchangeRate).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })})`}
                </Text>
              ) : null}
              <Text style={[styles.priceBoxSub, { color: '#6366f1' }]} numberOfLines={1}>
                {isNetPrice
                  ? 'Net Price Policy'
                  : `${factoryDisc}% off · -${curSym}${Math.round(factoryDiscVal).toLocaleString()}`}
              </Text>
            </View>

            {/* Customer Price Card (Soft Mint) */}
            <View
              style={[
                styles.priceBox,
                {
                  backgroundColor: isDark ? 'rgba(16, 185, 129, 0.12)' : '#ecfdf5',
                  borderColor: isDark ? 'rgba(16, 185, 129, 0.25)' : '#d1fae5',
                },
              ]}
            >
              <Text style={[styles.priceBoxLabel, { color: '#059669' }]}>CUSTOMER PRICE</Text>
              <Text
                style={[styles.priceBoxVal, { color: '#047857' }]}
                numberOfLines={1}
                adjustsFontSizeToFit={true}
                minimumFontScale={0.8}
              >
                {`${curSym}${customerTotal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
              </Text>
              {effectiveExchangeRate > 0 ? (
                <Text style={[styles.priceBoxInr, { color: '#059669' }]} numberOfLines={1}>
                  {`(₹ ${customerTotalInr.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })})`}
                </Text>
              ) : null}
              <Text style={[styles.priceBoxSub, { color: '#059669' }]} numberOfLines={1}>
                {isNetPrice
                  ? `${marginPercent}% margin · +${curSym}${Math.round(custMarginVal).toLocaleString()}`
                  : `${custDisc}% off · -${curSym}${Math.round(custDiscVal).toLocaleString()}`}
              </Text>
            </View>
          </View>

          {/* Row 4: Footer (Service % · Logistic % · CBM + 3-Tier Availability Strip + Edit & Delete) */}
          <View style={styles.footerRow}>
            <View style={{ flex: 1, marginRight: 8 }}>
              <Text style={[styles.footerMetricsText, { color: colors.textSecondary }]}>
                {`Service ${effectiveServiceChargePercent}% · Logistic ${effectiveLogisticChargePercent}% · Exp CBM ${totalCbm > 0 ? `${totalCbm.toFixed(3)} (${cbmSourceLabel})` : '—'}${hasActualCbm ? ` · Act CBM ${actualCbm.toFixed(3)} (PL)` : ''}`}
              </Text>
              <View style={styles.cbmPillsRow}>
                {[
                  { key: 'MASTER', label: 'Master', available: hasMasterCbm, active: cbmSourceLabel === 'Master' },
                  { key: 'PACKING_LIST', label: 'PL', available: hasPlCbm, active: cbmSourceLabel === 'PL' },
                  { key: 'DIMENSION', label: 'Dims', available: hasDimCbm, active: cbmSourceLabel === 'Dims' },
                ].map((pill) => (
                  <View
                    key={pill.key}
                    style={[
                      styles.cbmMiniPill,
                      pill.active
                        ? { backgroundColor: colors.primary, borderColor: colors.primary }
                        : {
                            backgroundColor: isDark ? 'rgba(255,255,255,0.05)' : '#f1f5f9',
                            borderColor: colors.border,
                            opacity: pill.available ? 1 : 0.45,
                          },
                    ]}
                  >
                    <Text
                      style={[
                        styles.cbmMiniPillText,
                        { color: pill.active ? '#ffffff' : colors.textSecondary },
                      ]}
                    >
                      {pill.label}
                    </Text>
                    {pill.available && !pill.active && <View style={styles.cbmMiniDot} />}
                  </View>
                ))}
              </View>
            </View>

            <View style={styles.actionsWrap}>
              {onRestore ? (
                <TouchableOpacity
                  onPress={() => onRestore(orderItem)}
                  style={[
                    styles.restoreBtn,
                    {
                      backgroundColor: isDark ? 'rgba(16, 185, 129, 0.15)' : '#ecfdf5',
                      borderColor: isDark ? 'rgba(16, 185, 129, 0.3)' : '#a7f3d0',
                    },
                  ]}
                  activeOpacity={0.7}
                >
                  <MaterialCommunityIcons name="restore" size={14} color="#10b981" style={{ marginRight: 3 }} />
                  <Text style={[styles.restoreBtnText, { color: '#059669' }]}>
                    Restore
                  </Text>
                </TouchableOpacity>
              ) : isDraft ? (
                <>
                  <TouchableOpacity
                    onPress={() => onEdit(orderItem)}
                    style={[
                      styles.editBtn,
                      {
                        borderColor: colors.border,
                        backgroundColor: isDark ? 'rgba(255, 255, 255, 0.05)' : '#ffffff',
                      },
                    ]}
                    activeOpacity={0.7}
                  >
                    <Text style={[styles.editBtnText, { color: colors.text }]}>
                      Edit
                    </Text>
                  </TouchableOpacity>

                  {onDelete ? (
                    <TouchableOpacity
                      onPress={handleDeletePrompt}
                      style={[
                        styles.deleteBtn,
                        {
                          backgroundColor: isDark ? 'rgba(239, 68, 68, 0.15)' : '#fee2e2',
                        },
                      ]}
                      activeOpacity={0.7}
                    >
                      <MaterialCommunityIcons name="trash-can-outline" size={14} color="#ef4444" />
                    </TouchableOpacity>
                  ) : null}
                </>
              ) : null}
            </View>
          </View>
        </AppCard>
      </TouchableOpacity>

      {/* Image Preview Modal */}
      {imageModalVisible && (
        <ImagePreviewModal
          visible={imageModalVisible}
          onClose={() => setImageModalVisible(false)}
          imageUrl={resolvedImageUrl}
          title={itemCode}
          subtitle={productName}
        />
      )}

      {/* Item Details Bottom Sheet (Opened by tapping item card) */}
      {infoSheetVisible && (
        <ItemInfoBottomSheet
          visible={infoSheetVisible}
          onClose={() => setInfoSheetVisible(false)}
          orderItem={orderItem}
          attachments={orderAttachments}
          isOrderFinalized={!isDraft}
          serviceChargePercent={effectiveServiceChargePercent}
          logisticChargePercent={effectiveLogisticChargePercent}
          exchangeRate={effectiveExchangeRate}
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
    borderRadius: 12,
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderWidth: 1,
    gap: 6,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  imageContainer: {
    width: 38,
    height: 38,
    borderRadius: 6,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    marginTop: 2,
  },
  thumbnailImage: {
    width: '100%',
    height: '100%',
  },
  headerCenter: {
    flex: 1,
    minWidth: 0,
    gap: 2,
    paddingRight: 4,
  },
  titleInfoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  productNameText: {
    fontSize: 13.5,
    fontWeight: '700',
    lineHeight: 18,
    flexShrink: 1,
  },

  itemSubText: {
    fontSize: 10.5,
    fontWeight: '500',
  },
  topRightBadgesWrap: {
    alignItems: 'flex-end',
    justifyContent: 'flex-start',
    gap: 3,
    flexShrink: 0,
    maxWidth: '42%',
  },
  midInfoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  colorQtyWrap: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    rowGap: 3,
    columnGap: 5,
  },
  colorChip: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 5,
    maxWidth: 150,
  },
  placementChip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 5,
    borderWidth: 1,
    maxWidth: 160,
  },
  loadingChip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 5,
    borderWidth: 1,
  },
  loadingChipText: {
    fontSize: 10,
    fontWeight: '700',
  },
  placementChipText: {
    fontSize: 10.5,
    fontWeight: '700',
    flexShrink: 1,
  },
  colorChipText: {
    fontSize: 10.5,
    fontWeight: '500',
    flexShrink: 1,
  },
  qtyBreakdownText: {
    fontSize: 11.5,
    fontWeight: '500',
  },
  totalWrap: {
    alignItems: 'flex-end',
    justifyContent: 'center',
    flexShrink: 0,
    paddingLeft: 4,
  },
  totalLabel: {
    fontSize: 8.5,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  totalAmount: {
    fontSize: 15.5,
    fontWeight: '800',
    lineHeight: 19,
  },
  totalInrText: {
    fontSize: 10,
    fontWeight: '600',
    lineHeight: 13,
  },
  pricingBoxesRow: {
    flexDirection: 'row',
    gap: 6,
  },
  priceBox: {
    flex: 1,
    borderRadius: 7,
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 5,
    gap: 1,
  },
  priceBoxLabel: {
    fontSize: 8.5,
    fontWeight: '700',
    letterSpacing: 0.3,
  },
  priceBoxVal: {
    fontSize: 14,
    fontWeight: '800',
    lineHeight: 18,
  },
  priceBoxInr: {
    fontSize: 9.5,
    fontWeight: '700',
    lineHeight: 12,
  },
  priceBoxSub: {
    fontSize: 9.5,
    fontWeight: '600',
  },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 2,
  },
  footerMetricsText: {
    fontSize: 10.5,
    fontWeight: '500',
    flexShrink: 1,
  },
  actionsWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  editBtn: {
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  editBtnText: {
    fontSize: 11,
    fontWeight: '600',
  },
  deleteBtn: {
    width: 24,
    height: 24,
    borderRadius: 5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  eyeBtn: {
    width: 26,
    height: 24,
    borderRadius: 5,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxBtn: {
    width: 20,
    height: 20,
    borderRadius: 5,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 6,
    alignSelf: 'center',
  },
  restoreBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 5,
  },
  restoreBtnText: {
    fontSize: 11,
    fontWeight: '700',
  },
  cbmPillsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: 5,
  },
  cbmMiniPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
    borderWidth: 1,
  },
  cbmMiniPillText: {
    fontSize: 9.5,
    fontWeight: '700',
  },
  cbmMiniDot: {
    width: 5,
    height: 5,
    borderRadius: 3,
    backgroundColor: '#f59e0b',
  },
});
