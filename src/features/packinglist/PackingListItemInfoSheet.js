import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TouchableOpacity,
  ScrollView,
  Image,
  Dimensions,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme } from '../../theme/ThemeContext';
import { resolveMediaUrl } from '../../api/apiClient';
import AppStatusBadge from '../../common/components/AppStatusBadge';
import ImagePreviewModal from '../../common/components/ImagePreviewModal';

const { height: SCREEN_HEIGHT } = Dimensions.get('window');

/**
 * Standard Header Translations mapping Chinese and alternative headers
 * from factory Excel/PDF manifests to standardized English labels.
 */
export const HEADER_TRANSLATIONS = {
  '图片': 'Photo',
  '图': 'Photo',
  '产品图片': 'Photo',
  'picture': 'Photo',
  'photo': 'Photo',
  'image': 'Photo',
  '型号': 'Model No',
  '货号': 'Model No',
  'item no': 'Model No',
  'model no': 'Model No',
  '名称': 'Description',
  '品名': 'Description',
  '产品名称': 'Description',
  'description': 'Description',
  'item name': 'Description',
  '规格': 'Dimensions',
  '尺寸': 'Dimensions',
  'size': 'Dimensions',
  'dimension': 'Dimensions',
  'dimensions': 'Dimensions',
  '材质': 'Material',
  '材料': 'Material',
  'material': 'Material',
  '颜色': 'Color',
  'color': 'Color',
  'colour': 'Color',
  '数量': 'Quantity',
  'qty': 'Quantity',
  'quantity': 'Quantity',
  '件数': 'Cartons',
  '箱数': 'Cartons',
  'ctns': 'Cartons',
  'cartons': 'Cartons',
  '方数': 'Volume (CBM)',
  '体积': 'Volume (CBM)',
  'cbm': 'Volume (CBM)',
  'volume': 'Volume (CBM)',
  '重量': 'Weight (kg)',
  '毛重': 'Gross Weight (kg)',
  '净重': 'Net Weight (kg)',
  'weight': 'Weight (kg)',
  'g.w.': 'Gross Weight (kg)',
  'n.w.': 'Net Weight (kg)',
  '客户': 'Customer Tag',
  'customer': 'Customer Tag',
  'tag': 'Customer Tag',
  '海关编码': 'HS Code',
  'hs code': 'HS Code',
  '包装': 'Packaging',
  '包装方式': 'Packaging',
  '备注': 'Remarks',
  'remark': 'Remarks',
};

export const translateHeader = (key) => {
  if (!key) return '';
  const trimmed = String(key).trim();
  const lower = trimmed.toLowerCase();
  return HEADER_TRANSLATIONS[trimmed] || HEADER_TRANSLATIONS[lower] || trimmed;
};

/**
 * Parses reconciliation analysis into structured Issues vs Checks Passed
 * Exact 1:1 Parity with Web ERP (PackingListForm.js).
 */
export const parseReconciliationAnalysis = (record, factoryContext = {}) => {
  if (!record) return { issues: [], passed: [], score: 0, orderCode: '', modelCode: '', isReconciled: false };

  const isReconciled = Boolean(
    record.AiReason ||
    record.MatchedOrderItemId ||
    record.MatchedOrderCode ||
    record.MatchedItemCode ||
    record.IsConfirmedMatch ||
    record.UserConfirmedMatch ||
    record.MatchReason === 'Manually Matched' ||
    record.MatchReason === 'Matched (Manual)' ||
    (record.IsMatched && record.MatchedItemCode)
  );

  if (!isReconciled) {
    return { issues: [], passed: [], score: 0, orderCode: '', modelCode: '', isReconciled: false };
  }

  const score = Math.round(record.MatchScore || (record.IsMatched ? 85 : 0));
  const orderCode = record.MatchedOrderCode || (record.OrderId ? `SO-${record.OrderId}` : '');
  const plModel = String(record.ItemCode || record.ModelNo || record.raw?.['型号'] || record.raw?.['货号'] || '').trim();
  const orderModel = String(record.MatchedItemCode || '').trim();
  const modelCode = orderModel || plModel || '—';

  const plDimRaw = String(record.Dimensions || record.Dimension || record.raw?.['规格'] || record.raw?.['尺寸'] || '').trim();
  const orderDimRaw = String(record.MatchedDimensions || '').trim();
  const dimensions = orderDimRaw || plDimRaw || '—';

  const plColor = (record.Color || record.raw?.['颜色'] || record.raw?.['color'] || record.raw?.['Color'] || '').toString().trim();
  const orderColor = (record.MatchedColor || '').toString().trim();

  const plMat = (record.Material || record.raw?.['材质'] || record.raw?.['material'] || record.raw?.['Material'] || '').toString().trim();
  const orderMat = (record.MatchedMaterial || '').toString().trim();

  const issues = [];
  const passed = [];

  const activeFactoryId = String(
    record?.FactoryId ||
    factoryContext?.FactoryId ||
    factoryContext?.factoryId ||
    ''
  );
  const activeFactoryName = String(
    record?.FactoryName ||
    factoryContext?.FactoryName ||
    factoryContext?.factoryName ||
    ''
  ).toLowerCase();
  const isJinhan = activeFactoryId === '21' || activeFactoryId === '31' || activeFactoryName.includes('jinhan');

  // 1-3. Material, Color, Dimension checks (only for non-Jinhan factories - 1:1 with Web ERP)
  if (!isJinhan) {
    // 1. Material check: only evaluated if compared against a real order item attribute
    if (orderMat) {
      if (plMat) {
        if (!plMat.toLowerCase().includes(orderMat.toLowerCase()) && !orderMat.toLowerCase().includes(plMat.toLowerCase())) {
          issues.push({
            title: 'Material differs',
            plValue: plMat,
            orderValue: orderMat,
          });
        } else {
          passed.push({ label: 'Material', value: orderMat });
        }
      } else {
        passed.push({ label: 'Material', value: orderMat });
      }
    }

    // 2. Color check: only evaluated if compared against a real order item attribute
    if (orderColor) {
      if (plColor) {
        if (!plColor.toLowerCase().includes(orderColor.toLowerCase()) && !orderColor.toLowerCase().includes(plColor.toLowerCase())) {
          issues.push({
            title: 'Color differs',
            plValue: plColor,
            orderValue: orderColor,
          });
        } else {
          passed.push({ label: 'Color', value: orderColor });
        }
      } else {
        passed.push({ label: 'Color', value: orderColor });
      }
    }

    // 3. Dimension check: only evaluated if compared against a real order item attribute
    if (orderDimRaw) {
      const normalizeDim = (str) => String(str || '').replace(/\s+/g, '').replace(/x/gi, '*').toLowerCase();
      const normPlDim = normalizeDim(plDimRaw);
      const normOrderDim = normalizeDim(orderDimRaw);
      if (normPlDim && normOrderDim && normPlDim !== normOrderDim && !normPlDim.includes(normOrderDim) && !normOrderDim.includes(normPlDim)) {
        issues.push({
          title: 'Dimension differs',
          plValue: plDimRaw || '—',
          orderValue: orderDimRaw || '—',
        });
      } else {
        passed.push({ label: 'Dimension', value: orderDimRaw });
      }
    }
  }

  // 4. Model / Item Code check (1:1 with Web ERP)
  const modelLabel = isJinhan ? 'Model No' : 'Model';
  if (orderModel) {
    if (plModel && plModel.toLowerCase() !== orderModel.toLowerCase() && !plModel.toLowerCase().includes(orderModel.toLowerCase()) && !orderModel.toLowerCase().includes(plModel.toLowerCase())) {
      issues.push({
        title: `${modelLabel} differs`,
        plValue: plModel,
        orderValue: orderModel,
      });
    } else {
      passed.push({ label: modelLabel, value: orderModel });
    }
  } else if (modelCode && modelCode !== '—') {
    passed.push({ label: modelLabel, value: modelCode });
  }

  // 5. Quantity check (1:1 with Web ERP)
  let plQtyNum = record.Quantity !== undefined && record.Quantity !== null ? Number(record.Quantity) : null;
  let orderQtyNum = record.MatchedQuantity !== undefined && record.MatchedQuantity !== null ? Number(record.MatchedQuantity) : null;

  const aiReasonStr = String(record.AiReason || '');
  const qtyDiffMatch = aiReasonStr.match(/Quantity not matched in order item \(Order:\s*['"]?(\d+)['"]?,\s*PL:\s*['"]?(\d+)['"]?\)/i);
  if (qtyDiffMatch) {
    orderQtyNum = Number(qtyDiffMatch[1]);
    plQtyNum = Number(qtyDiffMatch[2]);
  }

  if (plQtyNum !== null && orderQtyNum !== null) {
    if (plQtyNum !== orderQtyNum) {
      issues.push({
        title: 'Quantity differs',
        plValue: `${plQtyNum} pcs`,
        orderValue: `${orderQtyNum} pcs`,
      });
    } else {
      passed.push({ label: 'Quantity', value: `${orderQtyNum} pcs` });
    }
  } else if (plQtyNum !== null) {
    passed.push({ label: 'Quantity', value: `${plQtyNum} pcs` });
  }

  return {
    score,
    orderCode: orderCode || 'Order Item',
    modelCode,
    issues,
    passed,
    isReconciled: true,
  };
};

/**
 * Determine reconciliation status: 'Matched' | 'Potential' | 'Unmatched'
 * Exactly mirrors Web ERP logic.
 */
export const getReconciliationStatus = (record, factoryContext = {}) => {
  if (!record || !record.IsMatched) return 'Unmatched';
  if (
    record.IsConfirmedMatch ||
    record.UserConfirmedMatch ||
    record.MatchReason === 'Manually Matched' ||
    record.MatchReason === 'Matched (Manual)' ||
    record.MatchReason === 'Matched (Confirmed)'
  ) {
    return 'Matched';
  }

  const { issues } = parseReconciliationAnalysis(record, factoryContext);
  if (issues && issues.length > 0) {
    return 'Potential';
  }
  return 'Matched';
};

/**
 * PackingListItemInfoSheet Component
 * Mirrors Order Management's ItemInfoBottomSheet with:
 * 1. Product Image & Tap to Zoom Preview
 * 2. Status Badge & Product Header
 * 3. Complete Reconciliation Analysis ("Why?" Breakdown, Issues, Passed Checks, and "Match" Button)
 * 4. Extracted Product Specifications Grid
 * 5. Original Raw Document Data with translated manifest columns
 */
export default function PackingListItemInfoSheet({
  visible = false,
  onClose = () => { },
  item = null,
  factoryId = null,
  factoryName = null,
  onConfirmMatch = () => { },
}) {
  const { colors, isDark } = useAppTheme();
  const insets = useSafeAreaInsets();
  const [previewModalVisible, setPreviewModalVisible] = useState(false);
  const [thumbError, setThumbError] = useState(false);

  if (!item) return null;

  const factoryContext = {
    FactoryId: factoryId || item.FactoryId,
    FactoryName: factoryName || item.FactoryName,
  };

  const resolvedImageUrl = resolveMediaUrl(item.ImageUrl);
  const itemCode = item.ItemCode || item.ModelNo || 'NO-SKU';
  const itemName = item.ItemName || item.Description || 'Unnamed Packing Item';
  const chineseName = item.ChineseName || '';
  const customerTag = item.CustomerTag || '';

  const reconStatus = getReconciliationStatus(item, factoryContext);
  const analysis = parseReconciliationAnalysis(item, factoryContext);
  const aiReason = item.AiReason || item.MatchReason || '';

  // Raw Manifest Columns from item.raw or item.RawData
  let rawData = item.raw || item.RawData;
  if (typeof rawData === 'string') {
    try {
      rawData = JSON.parse(rawData);
    } catch (e) {
      rawData = null;
    }
  }

  const rawEntries = rawData && typeof rawData === 'object' && !Array.isArray(rawData)
    ? Object.entries(rawData).filter(([key]) => {
      // filter out system keys or index
      const k = String(key).trim();
      return !/^(序号|sn|s\.?no\.?|sr\.?no\.?|serial\s*no\.?|seq|index|isMatched|matchScore)$/i.test(k);
    })
    : [];

  const statusBadgeType =
    reconStatus === 'Matched' ? 'success' :
      reconStatus === 'Potential' ? 'warning' : 'default';

  const isAllocated = Boolean(item?.ContainerId || item?.ContainerItemId);
  const isInContainer =
    isAllocated ||
    item?.ContainerStatus === 'Allocated' ||
    item?.ContainerStatus === 'Shipped' ||
    Boolean(item?.ContainerCode || item?.Container?.ContainerCode);
  const containerCode = item?.ContainerCode || item?.Container?.ContainerCode || 'In Container';
  const isApproved = item?.Status === 'Approved' || isAllocated || isInContainer;

  const showMatchButton = reconStatus === 'Potential' && !item.IsConfirmedMatch && !item.UserConfirmedMatch && !isApproved;

  return (
    <>
      <Modal
        visible={visible}
        transparent
        animationType="slide"
        statusBarTranslucent={true}
        onRequestClose={onClose}
      >
        <View style={styles.overlay}>
          <TouchableOpacity
            style={StyleSheet.absoluteFillObject}
            activeOpacity={1}
            onPress={onClose}
          />

          <View
            style={[
              styles.sheetContainer,
              {
                backgroundColor: isDark ? colors.surface : '#ffffff',
                borderTopColor: colors.border,
                paddingBottom: Math.max(insets.bottom, 24),
              },
            ]}
          >
            {/* Grabber Bar */}
            <View style={styles.grabberHandle} />

            {/* Header Row */}
            <View style={[styles.headerRow, { borderBottomColor: colors.border }]}>
              <View style={styles.headerTitleWrap}>
                <Text style={[styles.sheetTitle, { color: colors.text }]}>
                  Packing List Item Info
                </Text>
              </View>

              <TouchableOpacity
                onPress={onClose}
                style={[
                  styles.closeBtn,
                  { backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : '#f1f5f9' },
                ]}
                activeOpacity={0.7}
              >
                <MaterialCommunityIcons name="close" size={18} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            <ScrollView
              contentContainerStyle={styles.scrollContent}
              showsVerticalScrollIndicator={false}
            >
              {/* 1. Product Image Canvas (with Tap to Zoom) */}
              <View
                style={[
                  styles.galleryWrapper,
                  {
                    backgroundColor: isDark ? 'rgba(255,255,255,0.03)' : '#f8fafc',
                    borderColor: colors.border,
                  },
                ]}
              >
                {resolvedImageUrl && !thumbError ? (
                  <TouchableOpacity
                    activeOpacity={0.9}
                    onPress={() => setPreviewModalVisible(true)}
                    style={[
                      styles.mainCanvasContainer,
                      {
                        backgroundColor: isDark ? '#0f172a' : '#ffffff',
                        borderColor: colors.border,
                      },
                    ]}
                  >
                    <Image
                      source={{ uri: resolvedImageUrl }}
                      style={styles.mainCanvasImage}
                      resizeMode="contain"
                      onError={() => setThumbError(true)}
                    />
                    <View style={styles.zoomBadge}>
                      <MaterialCommunityIcons name="magnify-plus-outline" size={12} color="#ffffff" />
                      <Text style={styles.zoomBadgeText}>Zoom</Text>
                    </View>
                  </TouchableOpacity>
                ) : (
                  <View
                    style={[
                      styles.noImagesNotice,
                      {
                        backgroundColor: isDark ? 'rgba(255,255,255,0.03)' : '#f8fafc',
                        borderColor: colors.border,
                      },
                    ]}
                  >
                    <MaterialCommunityIcons
                      name="package-variant-closed"
                      size={28}
                      color={colors.textTertiary}
                    />
                    <Text style={[styles.noImagesText, { color: colors.textSecondary }]}>
                      No image available for this line item
                    </Text>
                  </View>
                )}
              </View>

              {/* 2. Identity Card: Item Code, Status Badge, Item Name & Chinese Name */}
              <View
                style={[
                  styles.identityCard,
                  {
                    backgroundColor: isDark ? 'rgba(255,255,255,0.03)' : '#f8fafc',
                    borderColor: colors.border,
                  },
                ]}
              >
                <View style={styles.codeStatusRow}>
                  <View
                    style={[
                      styles.codeTag,
                      { backgroundColor: isDark ? 'rgba(99,102,241,0.15)' : '#eef2ff' },
                    ]}
                  >
                    <Text style={[styles.itemCodeText, { color: colors.primary }]}>{itemCode}</Text>
                  </View>

                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                    {isApproved ? (
                      <AppStatusBadge label="Approved" type="success" />
                    ) : null}
                    <AppStatusBadge
                      label={
                        !analysis.isReconciled && !item.IsMatched
                          ? 'Pending'
                          : reconStatus === 'Matched'
                          ? analysis.score ? `Matched ${analysis.score}%` : 'Matched'
                          : reconStatus === 'Potential'
                            ? 'Potential'
                            : 'Unmatched'
                      }
                      type={
                        !analysis.isReconciled && !item.IsMatched
                          ? 'warning'
                          : statusBadgeType
                      }
                    />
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

                <Text style={[styles.productNameText, { color: colors.text }]} numberOfLines={2}>
                  {itemName}
                </Text>

                {chineseName ? (
                  <View style={styles.metaRow}>
                    <MaterialCommunityIcons name="translate" size={14} color={colors.textTertiary} />
                    <Text style={[styles.metaText, { color: colors.textSecondary }]}>
                      Chinese Name: <Text style={{ color: colors.text, fontWeight: '600' }}>{chineseName}</Text>
                    </Text>
                  </View>
                ) : null}

                {customerTag ? (
                  <View style={styles.metaRow}>
                    <MaterialCommunityIcons name="tag-outline" size={14} color={colors.textTertiary} />
                    <Text style={[styles.metaText, { color: colors.textSecondary }]}>
                      Customer Tag: <Text style={{ color: colors.text, fontWeight: '600' }}>{customerTag}</Text>
                    </Text>
                  </View>
                ) : null}
              </View>

              {/* 3. Reconciliation Analysis & "Why?" Flow */}
              <View
                style={[
                  styles.sectionBox,
                  {
                    backgroundColor: isDark ? 'rgba(255,255,255,0.03)' : '#f8fafc',
                    borderColor: colors.border,
                  },
                ]}
              >
                <View style={styles.sectionHeaderRow}>
                  <Text style={[styles.sectionTitle, { color: colors.text }]}>
                    RECONCILIATION ANALYSIS
                  </Text>
                </View>

                {!analysis.isReconciled ? (
                  <View
                    style={[
                      styles.notReconciledBox,
                      {
                        backgroundColor: isDark ? 'rgba(255,255,255,0.03)' : '#f8fafc',
                        borderColor: colors.border,
                      },
                    ]}
                  >
                    <MaterialCommunityIcons
                      name="information-outline"
                      size={20}
                      color={colors.textTertiary}
                      style={{ marginBottom: 4 }}
                    />
                    <Text style={[styles.notReconciledText, { color: colors.textSecondary }]}>
                      Item has not been reconciled yet.
                    </Text>
                    <Text style={[styles.notReconciledSub, { color: colors.textTertiary }]}>
                      Tap "Reconcile" on the Items tab to run AI matching against the sales order.
                    </Text>
                  </View>
                ) : (
                  <>
                    {/* Destination Order & Model */}
                    <View
                      style={[
                        styles.matchedDestinationRow,
                        {
                          backgroundColor: isDark ? 'rgba(255,255,255,0.04)' : '#ffffff',
                          borderColor: colors.border,
                        },
                      ]}
                    >
                      <Text style={[styles.specLabel, { color: colors.textTertiary }]}>MATCHED TO</Text>
                      <Text style={[styles.matchedDestinationValue, { color: colors.text }]}>
                        {analysis.modelCode} · {analysis.orderCode}
                      </Text>
                    </View>

                    {/* ISSUES (Discrepancies) */}
                    {analysis.issues.length > 0 && (
                      <View style={styles.issuesGroup}>
                        <View style={styles.subSectionHeader}>
                          <Text style={[styles.subSectionTitle, { color: '#d97706' }]}>
                            DISCREPANCIES DETECTED ({analysis.issues.length})
                          </Text>
                        </View>

                        {analysis.issues.map((issue, idx) => (
                          <View
                            key={`issue-${idx}`}
                            style={[
                              styles.issueCard,
                              {
                                backgroundColor: isDark ? 'rgba(245, 158, 11, 0.12)' : '#fffbeb',
                                borderColor: isDark ? 'rgba(245, 158, 11, 0.3)' : '#fde68a',
                              },
                            ]}
                          >
                            <View style={styles.issueTitleRow}>
                              <Text style={styles.issueTitleText}>{issue.title}</Text>
                            </View>
                            <View style={styles.issueValues}>
                              <Text style={styles.issueValLine}>
                                <Text style={styles.issueValMuted}>Packing list: </Text>
                                <Text style={[styles.issueValBold, { color: isDark ? '#fef3c7' : '#78350f' }]}>
                                  {issue.plValue}
                                </Text>
                              </Text>
                              <Text style={styles.issueValLine}>
                                <Text style={styles.issueValMuted}>Order {analysis.orderCode}: </Text>
                                <Text style={[styles.issueValBold, { color: isDark ? '#fef3c7' : '#78350f' }]}>
                                  {issue.orderValue}
                                </Text>
                              </Text>
                            </View>
                          </View>
                        ))}
                      </View>
                    )}

                    {/* CHECKS PASSED */}
                    {analysis.passed.length > 0 && (
                      <View style={styles.passedGroup}>
                        <View style={styles.subSectionHeader}>
                          <Text style={[styles.subSectionTitle, { color: '#059669' }]}>
                            CHECKS PASSED ({analysis.passed.length})
                          </Text>
                        </View>

                        <View
                          style={[
                            styles.passedTable,
                            {
                              backgroundColor: isDark ? 'rgba(255,255,255,0.04)' : '#ffffff',
                              borderColor: colors.border,
                            },
                          ]}
                        >
                          {analysis.passed.map((chk, idx) => (
                            <View
                              key={`chk-${idx}`}
                              style={[
                                styles.passedRow,
                                idx > 0 && { borderTopColor: colors.border, borderTopWidth: StyleSheet.hairlineWidth },
                              ]}
                            >
                              <View style={styles.passedRowLeft}>
                                <Text style={styles.passedCheckmark}>✓</Text>
                                <Text style={[styles.passedLabel, { color: colors.textSecondary }]}>
                                  {chk.label}
                                </Text>
                              </View>
                              <Text
                                style={[styles.passedValue, { color: colors.text }]}
                                numberOfLines={1}
                              >
                                {chk.value}
                              </Text>
                            </View>
                          ))}
                        </View>
                      </View>
                    )}

                    {/* AI / Match Reason Summary */}
                    {aiReason ? (
                      <View
                        style={[
                          styles.aiReasonBox,
                          {
                            backgroundColor: reconStatus === 'Matched'
                              ? (isDark ? 'rgba(16, 185, 129, 0.12)' : '#ecfdf5')
                              : (isDark ? 'rgba(245, 158, 11, 0.12)' : '#fffbeb'),
                            borderColor: reconStatus === 'Matched' ? '#10b981' : '#f59e0b',
                          },
                        ]}
                      >
                        <MaterialCommunityIcons
                          name={reconStatus === 'Matched' ? 'check-decagram' : 'information-outline'}
                          size={14}
                          color={reconStatus === 'Matched' ? '#059669' : '#d97706'}
                          style={{ marginTop: 1, marginRight: 6 }}
                        />
                        <View style={{ flex: 1 }}>
                          <Text style={[styles.specLabel, { color: reconStatus === 'Matched' ? '#059669' : '#d97706' }]}>
                            AI RECONCILIATION SUMMARY
                          </Text>
                          <Text
                            style={[
                              styles.aiReasonText,
                              {
                                color: reconStatus === 'Matched'
                                  ? (isDark ? '#34d399' : '#047857')
                                  : (isDark ? '#fbbf24' : '#b45309'),
                              },
                            ]}
                          >
                            {aiReason}
                          </Text>
                        </View>
                      </View>
                    ) : null}

                    {/* Match Button (Converts Potential to Matched - 1:1 Web Parity) */}
                    {showMatchButton && (
                      <View style={styles.matchButtonRow}>
                        <TouchableOpacity
                          onPress={() => onConfirmMatch(item)}
                          style={styles.confirmMatchBtn}
                          activeOpacity={0.8}
                        >
                          <MaterialCommunityIcons name="checkbox-marked-circle-outline" size={16} color="#ffffff" />
                          <Text style={styles.confirmMatchBtnText}>
                            Match
                          </Text>
                        </TouchableOpacity>
                      </View>
                    )}
                  </>
                )}
              </View>

              {/* 4. Standard Extracted Physical Specifications */}
              <View
                style={[
                  styles.sectionBox,
                  {
                    backgroundColor: isDark ? 'rgba(255,255,255,0.03)' : '#f8fafc',
                    borderColor: colors.border,
                  },
                ]}
              >
                <View style={styles.sectionHeaderRow}>
                  <MaterialCommunityIcons name="tune-variant" size={16} color={colors.primary} />
                  <Text style={[styles.sectionTitle, { color: colors.text }]}>
                    SPECIFICATIONS & QUANTITIES
                  </Text>
                </View>

                {/* 2-Column Grid */}
                <View style={styles.specsGrid}>
                  <View style={[styles.specGridItem, { borderColor: colors.border }]}>
                    <Text style={[styles.specLabel, { color: colors.textTertiary }]}>DIMENSIONS</Text>
                    <Text style={[styles.specValue, { color: colors.text }]}>
                      {item.Dimensions || '—'}
                    </Text>
                  </View>

                  <View style={[styles.specGridItem, { borderColor: colors.border }]}>
                    <Text style={[styles.specLabel, { color: colors.textTertiary }]}>COLOR / FINISH</Text>
                    <Text style={[styles.specValue, { color: colors.text }]}>
                      {item.Color || '—'}
                    </Text>
                  </View>

                  <View style={[styles.specGridItem, { borderColor: colors.border }]}>
                    <Text style={[styles.specLabel, { color: colors.textTertiary }]}>MATERIAL</Text>
                    <Text style={[styles.specValue, { color: colors.text }]}>
                      {item.Material || '—'}
                    </Text>
                  </View>

                  <View style={[styles.specGridItem, { borderColor: colors.border }]}>
                    <Text style={[styles.specLabel, { color: colors.textTertiary }]}>CARTONS</Text>
                    <Text style={[styles.specValue, { color: colors.text }]}>
                      {item.CartoonQuantity || item.PackingCtns || 1} ctns
                    </Text>
                  </View>

                  <View style={[styles.specGridItem, { borderColor: colors.border }]}>
                    <Text style={[styles.specLabel, { color: colors.textTertiary }]}>QUANTITY</Text>
                    <Text style={[styles.specValue, { color: colors.text }]}>
                      {item.Quantity || 1} pcs
                    </Text>
                  </View>

                  <View style={[styles.specGridItem, { borderColor: colors.border }]}>
                    <Text style={[styles.specLabel, { color: colors.textTertiary }]}>VOLUME (CBM)</Text>
                    <Text style={[styles.specValue, { color: colors.text }]}>
                      {Number(item.CBM) > 0 ? `${Number(item.CBM).toFixed(3)} m³` : '—'}
                    </Text>
                  </View>

                  <View style={[styles.specGridItem, { borderColor: colors.border }]}>
                    <Text style={[styles.specLabel, { color: colors.textTertiary }]}>WEIGHT</Text>
                    <Text style={[styles.specValue, { color: colors.text }]}>
                      {Number(item.Weight) > 0 ? `${Number(item.Weight).toFixed(2)} kg` : '—'}
                    </Text>
                  </View>

                  <View style={[styles.specGridItem, { borderColor: colors.border }]}>
                    <Text style={[styles.specLabel, { color: colors.textTertiary }]}>HS CODE</Text>
                    <Text style={[styles.specValue, { color: colors.text }]}>
                      {item.HSNSACCode || '—'}
                    </Text>
                  </View>
                </View>
              </View>

              {/* 5. Original Raw Document Data (From Uploaded Excel/PDF Manifest) */}
              <View
                style={[
                  styles.sectionBox,
                  {
                    backgroundColor: isDark ? 'rgba(255,255,255,0.03)' : '#f8fafc',
                    borderColor: colors.border,
                  },
                ]}
              >
                <View style={styles.sectionHeaderRow}>
                  <MaterialCommunityIcons name="file-excel-outline" size={16} color="#10b981" />
                  <Text style={[styles.sectionTitle, { color: colors.text }]}>
                    ORIGINAL MANIFEST DATA (RAW)
                  </Text>
                </View>

                {rawEntries.length > 0 ? (
                  <View
                    style={[
                      styles.rawEntriesContainer,
                      {
                        backgroundColor: isDark ? 'rgba(255,255,255,0.04)' : '#ffffff',
                        borderColor: colors.border,
                      },
                    ]}
                  >
                    {rawEntries.map(([key, val], idx) => {
                      const translated = translateHeader(key);
                      const isImageCol = /^(图片|产品图片|photo|picture|image|图)$/i.test(key);
                      const valStr = typeof val === 'object' && val !== null ? JSON.stringify(val) : String(val ?? '—');

                      return (
                        <View
                          key={`raw-${idx}`}
                          style={[
                            styles.rawRow,
                            idx > 0 && { borderTopColor: colors.border, borderTopWidth: StyleSheet.hairlineWidth },
                          ]}
                        >
                          <View style={styles.rawKeyCol}>
                            <Text style={[styles.rawKeyText, { color: colors.textSecondary }]}>
                              {translated}
                            </Text>
                            {translated !== key && (
                              <Text style={[styles.rawKeySub, { color: colors.textTertiary }]}>
                                {key}
                              </Text>
                            )}
                          </View>

                          <View style={styles.rawValCol}>
                            {isImageCol && typeof val === 'string' && val.trim() ? (
                              <Image
                                source={{ uri: resolveMediaUrl(val) }}
                                style={styles.rawThumb}
                                resizeMode="cover"
                              />
                            ) : (
                              <Text style={[styles.rawValText, { color: colors.text }]}>
                                {valStr || '—'}
                              </Text>
                            )}
                          </View>
                        </View>
                      );
                    })}
                  </View>
                ) : (
                  <View style={styles.emptyRawBox}>
                    <Text style={[styles.emptyRawText, { color: colors.textTertiary }]}>
                      No raw manifest columns recorded for this item.
                    </Text>
                  </View>
                )}
              </View>
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Full-Screen Image Preview Modal */}
      {previewModalVisible && resolvedImageUrl && (
        <ImagePreviewModal
          visible={previewModalVisible}
          onClose={() => setPreviewModalVisible(false)}
          imageUrl={resolvedImageUrl}
          title={itemCode}
          subtitle={itemName}
        />
      )}
    </>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
    justifyContent: 'flex-end',
  },
  sheetContainer: {
    maxHeight: SCREEN_HEIGHT * 0.9,
    minHeight: SCREEN_HEIGHT * 0.55,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderTopWidth: 1,
    overflow: 'hidden',
  },
  grabberHandle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#94a3b8',
    alignSelf: 'center',
    marginTop: 8,
    marginBottom: 4,
    opacity: 0.6,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerTitleWrap: {
    flex: 1,
  },
  sheetTitle: {
    fontSize: 16,
    fontFamily: 'Inter-Bold',
  },
  closeBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrollContent: {
    padding: 16,
    gap: 12,
  },
  galleryWrapper: {
    borderRadius: 12,
    borderWidth: 1,
    overflow: 'hidden',
  },
  mainCanvasContainer: {
    width: '100%',
    height: 180,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  mainCanvasImage: {
    width: '100%',
    height: '100%',
  },
  zoomBadge: {
    position: 'absolute',
    top: 8,
    right: 8,
    backgroundColor: 'rgba(0,0,0,0.65)',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 12,
  },
  zoomBadgeText: {
    color: '#ffffff',
    fontSize: 10,
    fontFamily: 'Inter-Medium',
  },
  noImagesNotice: {
    paddingVertical: 24,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  noImagesText: {
    fontSize: 12,
    fontFamily: 'Inter-Regular',
  },
  identityCard: {
    padding: 12,
    borderRadius: 10,
    borderWidth: 1,
    gap: 6,
  },
  codeStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  codeTag: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  itemCodeText: {
    fontSize: 13,
    fontFamily: 'Inter-Bold',
  },
  productNameText: {
    fontSize: 14,
    fontFamily: 'Inter-SemiBold',
    lineHeight: 18,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 2,
  },
  metaText: {
    fontSize: 11.5,
    fontFamily: 'Inter-Regular',
  },
  sectionBox: {
    borderRadius: 10,
    borderWidth: 1,
    padding: 12,
    gap: 10,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  sectionTitle: {
    fontSize: 12,
    fontFamily: 'Inter-Bold',
    letterSpacing: 0.4,
  },
  matchedDestinationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 8,
    borderRadius: 6,
    borderWidth: StyleSheet.hairlineWidth,
  },
  matchedDestinationValue: {
    fontSize: 12.5,
    fontFamily: 'Inter-Bold',
  },
  issuesGroup: {
    gap: 6,
  },
  subSectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  subSectionTitle: {
    fontSize: 10.5,
    fontFamily: 'Inter-Bold',
    letterSpacing: 0.3,
  },
  issueCard: {
    borderRadius: 8,
    borderWidth: 1,
    padding: 8,
    gap: 4,
  },
  issueTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  issueTitleText: {
    fontSize: 11.5,
    fontFamily: 'Inter-Bold',
    color: '#d97706',
  },
  issueValues: {
    paddingLeft: 16,
    gap: 2,
  },
  issueValLine: {
    fontSize: 11,
    fontFamily: 'Inter-Regular',
  },
  issueValMuted: {
    color: '#94a3b8',
  },
  issueValBold: {
    fontFamily: 'Inter-SemiBold',
  },
  passedGroup: {
    gap: 6,
  },
  passedTable: {
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  passedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  passedRowLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  passedCheckmark: {
    color: '#059669',
    fontWeight: 'bold',
    fontSize: 12,
  },
  passedLabel: {
    fontSize: 11,
    fontFamily: 'Inter-Medium',
  },
  passedValue: {
    fontSize: 11.5,
    fontFamily: 'Inter-SemiBold',
  },
  aiReasonBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    padding: 8,
    borderRadius: 6,
    borderLeftWidth: 3,
  },
  aiReasonText: {
    fontSize: 11,
    fontFamily: 'Inter-Regular',
    lineHeight: 15,
    marginTop: 2,
  },
  matchButtonRow: {
    marginTop: 4,
  },
  confirmMatchBtn: {
    backgroundColor: '#059669',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 9,
    borderRadius: 8,
    shadowColor: '#059669',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 3,
    elevation: 2,
  },
  confirmMatchBtnText: {
    color: '#ffffff',
    fontSize: 12.5,
    fontFamily: 'Inter-Bold',
  },
  specsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  specGridItem: {
    width: '48%',
    padding: 8,
    borderRadius: 6,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 2,
  },
  specLabel: {
    fontSize: 9,
    fontFamily: 'Inter-Bold',
    letterSpacing: 0.3,
  },
  specValue: {
    fontSize: 11.5,
    fontFamily: 'Inter-SemiBold',
  },
  rawEntriesContainer: {
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  rawRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  rawKeyCol: {
    flex: 1,
    paddingRight: 8,
  },
  rawKeyText: {
    fontSize: 11,
    fontFamily: 'Inter-SemiBold',
  },
  rawKeySub: {
    fontSize: 9,
    fontFamily: 'Inter-Regular',
  },
  rawValCol: {
    flex: 1.5,
    alignItems: 'flex-end',
  },
  rawValText: {
    fontSize: 11.5,
    fontFamily: 'Inter-Regular',
    textAlign: 'right',
  },
  rawThumb: {
    width: 32,
    height: 32,
    borderRadius: 4,
  },
  emptyRawBox: {
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyRawText: {
    fontSize: 11,
    fontFamily: 'Inter-Regular',
  },
  notReconciledBox: {
    paddingVertical: 18,
    paddingHorizontal: 16,
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  notReconciledText: {
    fontSize: 12.5,
    fontFamily: 'Inter-SemiBold',
    textAlign: 'center',
  },
  notReconciledSub: {
    fontSize: 11,
    fontFamily: 'Inter-Regular',
    textAlign: 'center',
    lineHeight: 15,
  },
});
