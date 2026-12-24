import React, { useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Image } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAppTheme } from '../../theme/ThemeContext';
import AppCard from '../../common/components/AppCard';
import ImagePreviewModal from '../../common/components/ImagePreviewModal';
import { resolveMediaUrl } from '../../api/apiClient';

/**
 * Deterministic Multi-Carton QR + Live Camera Verification Evaluator (1:1 with Backend/Web)
 * Follows Total(Index) carton numbering format: e.g. 3(1), 3(2), 3(3) for a 3-carton item.
 */
export function evaluateContainerItemTransit(item) {
  const totalCartons = Math.max(
    1,
    parseInt(item?.CartoonQuantity || item?.CartonQuantity || item?.Cartons || 1, 10) || 1
  );
  const expectedCartons = [];
  for (let i = 1; i <= totalCartons; i++) {
    expectedCartons.push(`${totalCartons}(${i})`);
  }

  const rawImages = Array.isArray(item?.LoadingImage)
    ? item.LoadingImage.filter(Boolean)
    : item?.LoadingImage
      ? [item.LoadingImage]
      : [];

  const verifiedSet = new Set();

  rawImages.forEach((rawUrl) => {
    const str = String(rawUrl || '');
    const qIdx = str.indexOf('?');
    if (qIdx === -1) return;

    const queryStr = str.substring(qIdx + 1);
    let capturedAt = '';
    let carton = '';

    queryStr.split('&').forEach((pair) => {
      const [k, v] = pair.split('=');
      if (!k || v === undefined) return;
      const key = decodeURIComponent(k).trim();
      let val = '';
      try {
        val = decodeURIComponent(v).trim();
      } catch (_) {
        val = String(v).trim();
      }
      if (key === 'capturedAt') capturedAt = val;
      if (key === 'carton') carton = val;
    });

    if (capturedAt && carton) {
      const match = carton.match(/^(\d+)\((\d+)\)$/);
      if (match) {
        const numA = parseInt(match[1], 10);
        const numB = parseInt(match[2], 10);
        if (numA === totalCartons && numB >= 1 && numB <= totalCartons) {
          verifiedSet.add(`${totalCartons}(${numB})`);
        } else if (numB === totalCartons && numA >= 1 && numA <= totalCartons) {
          verifiedSet.add(`${totalCartons}(${numA})`);
        } else {
          verifiedSet.add(carton);
        }
      } else if (totalCartons === 1) {
        verifiedSet.add('1(1)');
      }
    }
  });

  const verifiedCartons = expectedCartons.filter((c) => verifiedSet.has(c));
  const verifiedCartonsCount = verifiedCartons.length;
  const isFullyVerified = verifiedCartonsCount >= totalCartons;

  let statusLabel = 'Pending';
  let statusTone = 'neutral';
  if (isFullyVerified) {
    statusLabel = 'In Transit';
    statusTone = 'success';
  } else if (verifiedCartonsCount > 0) {
    statusLabel = `${verifiedCartonsCount}/${totalCartons} Verified`;
    statusTone = 'warning';
  }

  return {
    statusLabel,
    statusTone,
    verifiedCartonsCount,
    totalCartons,
    verifiedCartons,
    expectedCartons,
    isFullyVerified,
  };
}

/**
 * Compact Container Item Card
 * Minimized height with aligned metadata (no order/PL name) and dual-mode theme support.
 */
export default function ContainerItemCard({
  item,
  index,
  onRemove,
  onPress,
  isApproved = false,
  readOnly = false,
}) {
  const { colors, typography, isDark } = useAppTheme();
  const [imageModalVisible, setImageModalVisible] = useState(false);
  const [thumbError, setThumbError] = useState(false);

  if (!item) return null;

  // Key fields
  const itemName = item.ItemName || item.Name || 'Container Item';
  const itemCode = item.ItemCode || item.ModelNo || item.Code || '—';
  const factoryName = item.FactoryName || item.Factory?.FactoryName || '—';
  const orderCode = item.OrderCode || (item.OrderId ? `SO-${item.OrderId}` : '—');
  const customerName = item.CustomerName || item.Customer?.CustomerName || '';

  // Metrics
  const cartons = item.CartoonQuantity || item.CartonQuantity || item.Cartons || 0;
  const quantity = item.Quantity || 0;
  const cbm = Number(item.CBM || 0).toFixed(3);
  const weight = Number(item.Weight || 0).toFixed(2);

  // Loading Images Count & Transit Verification Status
  const rawLoadingImages = Array.isArray(item.LoadingImage)
    ? item.LoadingImage.filter(Boolean)
    : item.LoadingImage
      ? [item.LoadingImage]
      : [];
  const loadingImagesCount = rawLoadingImages.length;
  const transitVerification = evaluateContainerItemTransit(item);

  // Thumbnail
  const photoUrl = resolveMediaUrl(item.ImageUrl || item.Photo || item.ItemImage || item.image);

  const subMetaParts = [itemCode, factoryName, orderCode, customerName].filter(
    (p) => p && p !== '—'
  );
  const subMetaText = subMetaParts.length > 0 ? subMetaParts.join(' · ') : itemCode;

  const isCardTappable = Boolean(isApproved && typeof onPress === 'function');

  return (
    <TouchableOpacity
      activeOpacity={isCardTappable ? 0.78 : 1}
      disabled={!isCardTappable}
      onPress={() => isCardTappable && onPress(item, index)}
    >
      <AppCard
        variant="outlined"
        style={[
          styles.card,
          {
            backgroundColor: isDark ? colors.surface : '#ffffff',
            borderColor: colors.border,
          },
        ]}
      >
        {/* Row 1: Compact Thumbnail + Item Title & Aligned Metadata + Action / Loading Badge */}
        <View style={styles.cardHeader}>
          <TouchableOpacity
            activeOpacity={photoUrl && !thumbError ? 0.75 : 1}
            disabled={!photoUrl || thumbError}
            onPress={() => setImageModalVisible(true)}
          >
            {photoUrl && !thumbError ? (
              <Image
                source={{ uri: photoUrl }}
                style={[styles.thumbnail, { borderColor: colors.border }]}
                resizeMode="cover"
                onError={() => setThumbError(true)}
              />
            ) : (
              <View
                style={[
                  styles.thumbnailFallback,
                  {
                    backgroundColor: isDark ? colors.surfaceSecondary : '#f1f5f9',
                    borderColor: colors.border,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.thumbnailText,
                    { color: colors.textSecondary, fontFamily: typography.bold },
                  ]}
                >
                  {itemName.charAt(0).toUpperCase()}
                </Text>
              </View>
            )}
          </TouchableOpacity>

          <View style={styles.headerInfo}>
            <Text
              allowFontScaling={false}
              style={[styles.itemName, { color: colors.text, fontFamily: typography.bold }]}
              numberOfLines={1}
            >
              {itemName}
            </Text>

            <Text
              allowFontScaling={false}
              style={[styles.subMetaText, { color: colors.textSecondary, fontFamily: typography.medium }]}
              numberOfLines={1}
            >
              {subMetaText}
            </Text>
          </View>

          {isApproved ? (
            <View style={styles.approvedBadgesCol}>
              {/* 1. Transit Verification Status Badge (`In Transit` / `k/N Verified` / `Pending`) */}
              <View
                style={[
                  styles.transitStatusBadge,
                  transitVerification.statusTone === 'success'
                    ? {
                        backgroundColor: isDark ? 'rgba(16, 185, 129, 0.16)' : '#ecfdf5',
                        borderColor: isDark ? 'rgba(16, 185, 129, 0.35)' : '#a7f3d0',
                      }
                    : transitVerification.statusTone === 'warning'
                      ? {
                          backgroundColor: isDark ? 'rgba(245, 158, 11, 0.16)' : '#fffbeb',
                          borderColor: isDark ? 'rgba(245, 158, 11, 0.35)' : '#fde68a',
                        }
                      : {
                          backgroundColor: isDark ? 'rgba(148, 163, 184, 0.12)' : '#f1f5f9',
                          borderColor: isDark ? 'rgba(148, 163, 184, 0.25)' : '#cbd5e1',
                        },
                ]}
              >
                <Text
                  allowFontScaling={false}
                  style={[
                    styles.transitStatusBadgeText,
                    {
                      color:
                        transitVerification.statusTone === 'success'
                          ? '#059669'
                          : transitVerification.statusTone === 'warning'
                            ? '#d97706'
                            : colors.textSecondary,
                      fontFamily: typography.bold,
                    },
                  ]}
                >
                  {transitVerification.statusLabel}
                </Text>
              </View>

              {/* 2. Loading Photos Count / Upload Pill */}
              <View
                style={[
                  styles.loadingPhotoBadge,
                  loadingImagesCount > 0
                    ? {
                        backgroundColor: isDark ? 'rgba(99, 102, 241, 0.14)' : '#eef2ff',
                        borderColor: isDark ? 'rgba(99, 102, 241, 0.32)' : '#c7d2fe',
                      }
                    : {
                        backgroundColor: isDark ? 'rgba(99, 102, 241, 0.15)' : '#eef2ff',
                        borderColor: isDark ? 'rgba(99, 102, 241, 0.35)' : '#c7d2fe',
                      },
                ]}
              >
                <Text
                  allowFontScaling={false}
                  style={[
                    styles.loadingPhotoBadgeText,
                    {
                      color: colors.primary,
                      fontFamily: typography.semiBold,
                    },
                  ]}
                >
                  {loadingImagesCount > 0
                    ? `${loadingImagesCount} ${loadingImagesCount === 1 ? 'Photo' : 'Photos'}`
                    : 'Upload'}
                </Text>
              </View>
            </View>
          ) : (
            !readOnly &&
            onRemove && (
              <TouchableOpacity
                onPress={() => onRemove(item, index)}
                activeOpacity={0.7}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                style={[
                  styles.removeIconBtn,
                  {
                    backgroundColor: isDark ? 'rgba(239, 68, 68, 0.15)' : '#fee2e2',
                  },
                ]}
              >
                <MaterialCommunityIcons name="trash-can-outline" size={15} color="#ef4444" />
              </TouchableOpacity>
            )
          )}
        </View>

      {/* Row 2: Compact 4-Metric Strip */}
      <View
        style={[
          styles.metricsGrid,
          {
            backgroundColor: isDark ? 'rgba(255, 255, 255, 0.03)' : '#f8fafc',
            borderColor: colors.border,
          },
        ]}
      >
        <View style={styles.metricCell}>
          <Text
            allowFontScaling={false}
            style={[styles.metricLabel, { color: colors.textTertiary, fontFamily: typography.semiBold }]}
          >
            CARTONS
          </Text>
          <Text
            allowFontScaling={false}
            style={[styles.metricValue, { color: colors.text, fontFamily: typography.bold }]}
          >
            {cartons}
          </Text>
        </View>

        <View style={[styles.metricDivider, { backgroundColor: colors.border }]} />

        <View style={styles.metricCell}>
          <Text
            allowFontScaling={false}
            style={[styles.metricLabel, { color: colors.textTertiary, fontFamily: typography.semiBold }]}
          >
            QTY
          </Text>
          <Text
            allowFontScaling={false}
            style={[styles.metricValue, { color: colors.text, fontFamily: typography.bold }]}
          >
            {quantity}
          </Text>
        </View>

        <View style={[styles.metricDivider, { backgroundColor: colors.border }]} />

        <View style={styles.metricCell}>
          <Text
            allowFontScaling={false}
            style={[styles.metricLabel, { color: colors.textTertiary, fontFamily: typography.semiBold }]}
          >
            VOLUME
          </Text>
          <Text
            allowFontScaling={false}
            style={[styles.metricValue, { color: colors.primary, fontFamily: typography.bold }]}
          >
            {cbm} m³
          </Text>
        </View>

        <View style={[styles.metricDivider, { backgroundColor: colors.border }]} />

        <View style={styles.metricCell}>
          <Text
            allowFontScaling={false}
            style={[styles.metricLabel, { color: colors.textTertiary, fontFamily: typography.semiBold }]}
          >
            WEIGHT
          </Text>
          <Text
            allowFontScaling={false}
            style={[styles.metricValue, { color: colors.text, fontFamily: typography.bold }]}
          >
            {weight} kg
          </Text>
        </View>
      </View>

      {/* Full-Screen Image Preview Modal */}
      {imageModalVisible && (
        <ImagePreviewModal
          visible={imageModalVisible}
          onClose={() => setImageModalVisible(false)}
          imageUrl={photoUrl}
          title={itemCode}
          subtitle={itemName}
        />
      )}
      </AppCard>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  card: {
    marginHorizontal: 14,
    marginBottom: 8,
    borderRadius: 10,
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderWidth: 1,
    gap: 7,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
  },
  thumbnail: {
    width: 38,
    height: 38,
    borderRadius: 6,
    borderWidth: 1,
  },
  thumbnailFallback: {
    width: 38,
    height: 38,
    borderRadius: 6,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  thumbnailText: {
    fontSize: 14,
  },
  headerInfo: {
    flex: 1,
    gap: 2,
  },
  itemName: {
    fontSize: 13.5,
    lineHeight: 17,
  },
  subMetaText: {
    fontSize: 11,
  },
  removeIconBtn: {
    width: 28,
    height: 28,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  approvedBadgesCol: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  transitStatusBadge: {
    paddingHorizontal: 7,
    paddingVertical: 4,
    borderRadius: 6,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  transitStatusBadgeText: {
    fontSize: 10.5,
  },
  loadingPhotoBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 7,
    paddingVertical: 4,
    borderRadius: 6,
    borderWidth: 1,
  },
  loadingPhotoBadgeText: {
    fontSize: 10.5,
  },
  metricsGrid: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderRadius: 6,
    borderWidth: StyleSheet.hairlineWidth,
    paddingVertical: 5,
    paddingHorizontal: 6,
  },
  metricCell: {
    flex: 1,
    alignItems: 'center',
  },
  metricDivider: {
    width: 1,
    height: 18,
    opacity: 0.6,
  },
  metricLabel: {
    fontSize: 8.5,
    letterSpacing: 0.3,
    marginBottom: 1,
  },
  metricValue: {
    fontSize: 12,
  },
});
