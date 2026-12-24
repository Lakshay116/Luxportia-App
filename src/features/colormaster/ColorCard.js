import React, { useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Image } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAppTheme } from '../../theme/ThemeContext';
import AppCard from '../../common/components/AppCard';
import AppStatusBadge from '../../common/components/AppStatusBadge';
import ImagePreviewModal from '../../common/components/ImagePreviewModal';
import { resolveMediaUrl } from '../../api/apiClient';

export default function ColorCard({ color, onEdit = () => {} }) {
  const { colors, isDark } = useAppTheme();
  const [previewVisible, setPreviewVisible] = useState(false);

  const colorName = color?.ColorName || 'Unnamed Color';
  const colorCode = color?.ColorCode || '—';
  const factoryName = color?.Factory?.FactoryName || '—';
  const description = color?.Description || '';

  // Resolve Swatch Images (1:1 with Web ColorList.js)
  let rawImages = [];
  if (Array.isArray(color?.Images) && color.Images.length > 0) {
    rawImages = color.Images.map((img) => (typeof img === 'string' ? img : img?.url)).filter(Boolean);
  } else if (typeof color?.Images === 'string') {
    try {
      const parsed = JSON.parse(color.Images);
      if (Array.isArray(parsed)) {
        rawImages = parsed.map((img) => (typeof img === 'string' ? img : img?.url)).filter(Boolean);
      }
    } catch (_) {}
  }
  if (rawImages.length === 0 && color?.ImageUrl) {
    rawImages = [color.ImageUrl];
  }

  const resolvedImages = rawImages.map(resolveMediaUrl).filter(Boolean);
  const primaryImage = resolvedImages[0] || null;
  const extraCount = Math.max(0, resolvedImages.length - 1);

  return (
    <TouchableOpacity
      activeOpacity={0.92}
      onPress={() => onEdit(color)}
      style={{ marginBottom: 10 }}
    >
      <AppCard style={styles.card}>
        {/* Header: Swatch Image / Icon, Color Name, Color Code Badge */}
        <View style={styles.headerRow}>
          <View style={styles.headerLeft}>
            <View style={styles.titleWithIcon}>
              {primaryImage ? (
                <TouchableOpacity
                  activeOpacity={0.85}
                  onPress={(e) => {
                    e.stopPropagation();
                    setPreviewVisible(true);
                  }}
                  style={[styles.swatchImageBox, { borderColor: colors.border }]}
                >
                  <Image
                    source={{ uri: primaryImage }}
                    style={styles.swatchImage}
                    resizeMode="cover"
                  />
                  {extraCount > 0 && (
                    <View style={[styles.extraBadge, { backgroundColor: colors.primary }]}>
                      <Text style={styles.extraBadgeText}>+{extraCount}</Text>
                    </View>
                  )}
                </TouchableOpacity>
              ) : (
                <View
                  style={[
                    styles.swatchIconContainer,
                    { backgroundColor: isDark ? 'rgba(99, 102, 241, 0.2)' : 'rgba(99, 102, 241, 0.1)' },
                  ]}
                >
                  <MaterialCommunityIcons name="palette-outline" size={18} color={colors.primary} />
                </View>
              )}

              <Text style={[styles.nameText, { color: colors.text }]} numberOfLines={1}>
                {colorName}
              </Text>
            </View>
          </View>

          {colorCode !== '—' && (
            <AppStatusBadge label={colorCode} type="neutral" />
          )}
        </View>

        {/* Data Grid: Factory Supplier */}
        <View style={styles.dataGrid}>
          <View style={styles.gridRow}>
            <View style={styles.col}>
              <Text style={[styles.labelText, { color: colors.textTertiary }]}>Factory / Supplier: </Text>
              <Text style={[styles.valueText, { color: colors.textSecondary }]} numberOfLines={1}>
                {factoryName}
              </Text>
            </View>
          </View>

          {description ? (
            <View style={[styles.gridRow, { marginTop: 6 }]}>
              <View style={styles.col}>
                <Text style={[styles.labelText, { color: colors.textTertiary }]}>Details: </Text>
                <Text style={[styles.valueText, { color: colors.textSecondary }]} numberOfLines={2}>
                  {description}
                </Text>
              </View>
            </View>
          ) : null}
        </View>
      </AppCard>

      {previewVisible && primaryImage ? (
        <ImagePreviewModal
          visible={previewVisible}
          onClose={() => setPreviewVisible(false)}
          imageUrl={primaryImage}
          title={colorName}
          subtitle={colorCode !== '—' ? colorCode : factoryName}
        />
      ) : null}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 12,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  headerLeft: {
    flex: 1,
    marginRight: 8,
  },
  titleWithIcon: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  swatchIconContainer: {
    width: 36,
    height: 36,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  swatchImageBox: {
    width: 36,
    height: 36,
    borderRadius: 8,
    borderWidth: 1,
    position: 'relative',
  },
  swatchImage: {
    width: '100%',
    height: '100%',
    borderRadius: 7,
  },
  extraBadge: {
    position: 'absolute',
    top: -4,
    right: -4,
    minWidth: 16,
    height: 15,
    paddingHorizontal: 3,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  extraBadgeText: {
    color: '#ffffff',
    fontSize: 9,
    fontWeight: '700',
  },
  nameText: {
    fontSize: 15,
    fontWeight: '700',
    flex: 1,
  },
  dataGrid: {
    borderTopWidth: 1,
    borderTopColor: 'rgba(150, 150, 150, 0.1)',
    paddingTop: 8,
  },
  gridRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  col: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
  },
  labelText: {
    fontSize: 12,
    fontWeight: '500',
  },
  valueText: {
    fontSize: 12,
    fontWeight: '600',
    flex: 1,
  },
});
