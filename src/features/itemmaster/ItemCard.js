import React, { useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Image } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAppTheme } from '../../theme/ThemeContext';
import { resolveMediaUrl } from '../../api/apiClient';
import { getCurrencySymbol } from '../../utils/currencyHelper';
import AppCard from '../../common/components/AppCard';
import AppStatusBadge from '../../common/components/AppStatusBadge';
import ImagePreviewModal from '../../common/components/ImagePreviewModal';

export default function ItemCard({
  item,
  onEdit = () => {},
}) {
  const { colors, isDark } = useAppTheme();
  const [imageModalVisible, setImageModalVisible] = useState(false);
  const [thumbError, setThumbError] = useState(false);

  const itemCode = item?.ItemCode || `ITEM-${String(item?.ItemId || '000').padStart(3, '0')}`;
  const itemName = item?.ItemName || 'Unnamed Item';
  const category = item?.Category || 'General';
  const factoryName = item?.Factory?.FactoryName || (item?.FactoryId ? `Factory #${item.FactoryId}` : '—');
  const factoryCurrency = item?.Factory?.Currency || 'CNY';
  const curSym = getCurrencySymbol(factoryCurrency);
  const mrp = item?.MRP !== undefined && item?.MRP !== null ? Number(item.MRP) : 0;
  const formattedPrice = mrp
    ? `${curSym} ${mrp.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
    : `${curSym} 0.00`;
  const cbm = item?.CBM !== undefined && item?.CBM !== null ? Number(item.CBM).toFixed(3) : null;
  const dimension = item?.Dimension || '';
  const material = item?.Material || '';
  const colorFinish = item?.ColorFinish || '';
  const rawImageUrl = item?.ImageUrl || item?.Image || null;
  const resolvedImageUrl = resolveMediaUrl(rawImageUrl);
  const createdBy = item?.CreatedByName || item?.CreatedBy || 'Admin';

  const formattedDate = item?.CreatedDate
    ? new Date(item.CreatedDate).toLocaleDateString('en-GB', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      })
    : null;

  // Combine specs (Material & Color)
  const specsParts = [];
  if (material) specsParts.push(material);
  if (colorFinish) specsParts.push(colorFinish);
  const specs = specsParts.join(' / ');

  return (
    <>
      <TouchableOpacity
        activeOpacity={0.92}
        onPress={() => onEdit(item)}
        style={{ marginBottom: 10 }}
      >
        <AppCard style={styles.card}>
          {/* 1. Top Section: Image + Code/Category/Title + Price */}
          <View style={styles.headerRow}>
            {/* Image Thumbnail Container (Tap to open full preview) */}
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
                <MaterialCommunityIcons name="image-outline" size={24} color={colors.textTertiary} />
              )}
            </TouchableOpacity>

          {/* Center Info: Bold Item Code + Category Pill + Product Title */}
          <View style={styles.headerCenter}>
            <Text style={[styles.itemCodeText, { color: colors.text }]} numberOfLines={1}>
              {itemCode}
            </Text>
            <View style={styles.categoryBadgeRow}>
              {item?.Similarity !== undefined && item?.Similarity !== null ? (
                <AppStatusBadge label={`${Math.round(item.Similarity)}% Match`} type="success" />
              ) : null}
              <AppStatusBadge label={category} type="info" />
            </View>
            <Text style={[styles.itemName, { color: colors.textSecondary }]} numberOfLines={1}>
              {itemName}
            </Text>
          </View>

          {/* Right: Bold Price in ₹ */}
          <View style={styles.headerRight}>
            <Text style={[styles.itemPrice, { color: colors.text }]}>
              {formattedPrice}
            </Text>
          </View>
        </View>

        {/* 2. Structured Data Grid */}
        <View style={styles.dataGrid}>
          {/* Row 1: Factory & CBM */}
          <View style={styles.gridRow}>
            <View style={styles.col}>
              <MaterialCommunityIcons name="factory" size={13} color={colors.textTertiary} style={{ marginRight: 4 }} />
              <Text style={[styles.labelText, { color: colors.textTertiary }]}>Factory: </Text>
              <Text style={[styles.valueText, { color: colors.textSecondary }]} numberOfLines={1}>
                {factoryName} {item?.Factory?.Currency ? `(${item.Factory.Currency})` : ''}
              </Text>
            </View>

            {cbm !== null ? (
              <View style={styles.colRight}>
                <Text style={[styles.labelText, { color: colors.textTertiary }]}>CBM: </Text>
                <Text style={[styles.valueText, { color: colors.textSecondary }]} numberOfLines={1}>
                  {cbm} m³
                </Text>
              </View>
            ) : null}
          </View>

          {/* Row 2: Dimensions & Specs (Material/Color) */}
          {dimension || specs ? (
            <View style={[styles.gridRow, { marginTop: 4 }]}>
              {dimension ? (
                <View style={styles.col}>
                  <Text style={[styles.labelText, { color: colors.textTertiary }]}>Dim: </Text>
                  <Text style={[styles.valueText, { color: colors.textSecondary }]} numberOfLines={1}>
                    {dimension}
                  </Text>
                </View>
              ) : <View style={styles.col} />}

              {specs ? (
                <View style={styles.colRight}>
                  <Text style={[styles.labelText, { color: colors.textTertiary }]}>Specs: </Text>
                  <Text style={[styles.valueText, { color: colors.textSecondary }]} numberOfLines={1}>
                    {specs}
                  </Text>
                </View>
              ) : null}
            </View>
          ) : null}
        </View>

        {/* 3. Dedicated Creator Footer Row */}
        <View style={[styles.footerRow, { borderTopColor: colors.border }]}>
          <Text style={[styles.footerText, { color: colors.textSecondary }]}>
            Created by: <Text style={{ color: colors.text, fontWeight: '600' }}>{createdBy}</Text>
          </Text>
          {formattedDate ? (
            <Text style={[styles.footerText, { color: colors.textTertiary }]}>
              {formattedDate}
            </Text>
          ) : null}
        </View>
      </AppCard>
    </TouchableOpacity>

    {/* Full-Screen Image Viewer Modal */}
    <ImagePreviewModal
      visible={imageModalVisible}
      onClose={() => setImageModalVisible(false)}
      imageUrl={resolvedImageUrl}
      title={itemCode}
      subtitle={itemName}
    />
  </>
);
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingTop: 10,
    paddingBottom: 6,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  imageContainer: {
    width: 54,
    height: 54,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  thumbnailImage: {
    width: '100%',
    height: '100%',
  },
  headerCenter: {
    flex: 1,
    gap: 2,
  },
  itemCodeText: {
    fontSize: 15,
    fontWeight: '800',
    letterSpacing: -0.2,
  },
  categoryBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginVertical: 1,
  },
  itemName: {
    fontSize: 13,
    fontWeight: '600',
    letterSpacing: -0.1,
  },
  headerRight: {
    alignItems: 'flex-end',
    justifyContent: 'flex-start',
    paddingTop: 1,
  },
  itemPrice: {
    fontSize: 15,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  dataGrid: {
    marginTop: 8,
  },
  gridRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  col: {
    flex: 1.2,
    flexDirection: 'row',
    alignItems: 'center',
  },
  colRight: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
  labelText: {
    fontSize: 11,
    fontWeight: '600',
  },
  valueText: {
    fontSize: 12,
    flexShrink: 1,
  },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    marginTop: 7,
    paddingTop: 5,
    paddingBottom: 2,
  },
  footerText: {
    fontSize: 10,
  },
});

