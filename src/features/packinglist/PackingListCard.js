import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import AppCard from '../../common/components/AppCard';
import AppStatusBadge from '../../common/components/AppStatusBadge';

/**
 * Mobile Packing List Card Component
 * Matches OrderCard aesthetic 1:1 with metadata pills, 4-metric KPIs,
 * and live reconciliation progress bar.
 */
export default function PackingListCard({
  packingList,
  onPress = () => {},
  onEdit = () => {},
  onDelete = () => {},
}) {
  const { colors, isDark } = useAppTheme();

  const plId = packingList?.PackingListId;
  const plNumber = plId ? `PL-${String(plId).padStart(2, '0')}` : '—';
  const plName = packingList?.PackingListName || '';
  const factoryName = packingList?.Factory?.FactoryName || 'Factory';
  const orderCode = packingList?.Order?.OrderCode || (packingList?.OrderId ? `SO-${packingList.OrderId}` : 'No Order');
  const customerName = packingList?.Order?.Customer?.CustomerName || '';
  const projectName = packingList?.Order?.ProjectName || '';

  const items = Array.isArray(packingList?.Items) ? packingList.Items : [];
  const itemsCount = Number(packingList?.itemsCount || items.length || 0);

  const calculatedCartons = items.reduce(
    (sum, it) => sum + (Number(it.CartoonQuantity || it.Cartons || it.raw?.['件数'] || it.raw?.['箱数'] || it.raw?.['ctns']) || 0),
    0
  );
  const totalCartons = packingList?.totalCartons != null && Number(packingList.totalCartons) > 0
    ? Number(packingList.totalCartons)
    : calculatedCartons;

  const calculatedCBM = items.reduce(
    (sum, it) => sum + (Number(it.CBM || it.Volume || it.raw?.['方数'] || it.raw?.['体积'] || it.raw?.['cbm']) || 0),
    0
  );
  const totalCBM = packingList?.totalCBM != null && Number(packingList.totalCBM) > 0
    ? Number(packingList.totalCBM)
    : calculatedCBM;

  const totalWeight = Number(packingList?.totalWeight || 0);

  // Compute matched items count & ratio
  const matchedCount = items.filter((it) => it.IsMatched).length;
  const matchRatio = itemsCount > 0 ? matchedCount / itemsCount : 0;
  const matchPercent = Math.round(matchRatio * 100);

  const extractionStatus = packingList?.ExtractionStatus || (packingList?.isExtracting ? 'In Progress' : 'Pending');

  // Status badge config aligned 1:1 with Web PackingListsTable (Extracted -> Approved)
  const isAllApproved =
    packingList?.allApproved ||
    String(packingList?.Status || '').toLowerCase() === 'approved' ||
    (Array.isArray(items) && items.length > 0 && items.every((it) => String(it.Status || '').toLowerCase() === 'approved'));

  const isFailed = extractionStatus === 'Failed' || String(packingList?.Status || '').toLowerCase() === 'failed';
  const isExtracted = extractionStatus === 'Extracted' || extractionStatus === 'Completed' || (itemsCount > 0 && !isFailed);
  const isExtracting = extractionStatus === 'In Progress' || (extractionStatus === 'Pending' && itemsCount === 0);

  const getStatusBadgeConfig = () => {
    if (isAllApproved) return { label: 'Approved', type: 'success' };
    if (isFailed) return { label: 'Failed', type: 'error' };
    if (isExtracted) return { label: 'Extracted', type: 'info' };
    if (isExtracting) return { label: 'Extracting...', type: 'warning' };
    return { label: extractionStatus || 'Pending', type: 'warning' };
  };

  const statusConfig = getStatusBadgeConfig();

  const formattedDate = packingList?.CreatedDate
    ? new Date(packingList.CreatedDate).toLocaleDateString('en-GB', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
      })
    : null;

  return (
    <TouchableOpacity
      activeOpacity={0.92}
      onPress={() => onPress(packingList)}
      style={{ marginBottom: 10 }}
    >
      <AppCard style={styles.card}>
        {/* Row 1: Header Top Row (PL Number on Left, Status Badge on Right) */}
        <View style={styles.headerTopRow}>
          <Text style={[styles.codeText, { color: colors.text }]} numberOfLines={1}>
            {plNumber}
          </Text>

          <View style={styles.headerRight}>
            <AppStatusBadge label={statusConfig.label} type={statusConfig.type} />
          </View>
        </View>

        {/* Row 2: Packing List Name (Full Width) */}
        {plName && plName !== plNumber ? (
          <Text style={[styles.titleText, { color: colors.text }]} numberOfLines={2}>
            {plName}
          </Text>
        ) : null}

        {/* Row 3: Subtitle (Factory • Order • Customer (Project)) */}
        <Text style={[styles.subtitleText, { color: colors.textSecondary }]} numberOfLines={2}>
          {factoryName} • <Text style={{ color: colors.primary, fontWeight: '600' }}>{orderCode}</Text>
          {customerName ? ` • ${customerName}` : ''}
          {projectName ? ` (${projectName})` : ''}
        </Text>

        {/* Row 2: 4-Col Key Metric KPIs Bar */}
        <View
          style={[
            styles.metricsBar,
            {
              backgroundColor: isDark ? 'rgba(255, 255, 255, 0.04)' : '#f8fafc',
              borderColor: colors.border,
            },
          ]}
        >
          <View style={styles.metricItem}>
            <Text style={[styles.metricLabel, { color: colors.textTertiary }]}>ITEMS</Text>
            <Text style={[styles.metricValue, { color: colors.text }]}>{itemsCount}</Text>
          </View>

          <View style={styles.metricDivider} />

          <View style={styles.metricItem}>
            <Text style={[styles.metricLabel, { color: colors.textTertiary }]}>CARTONS</Text>
            <Text style={[styles.metricValue, { color: colors.text }]}>{totalCartons}</Text>
          </View>

          <View style={styles.metricDivider} />

          <View style={styles.metricItem}>
            <Text style={[styles.metricLabel, { color: colors.textTertiary }]}>CBM</Text>
            <Text style={[styles.metricValue, { color: colors.text }]}>
              {totalCBM > 0 ? totalCBM.toFixed(3) : '—'}
            </Text>
          </View>
        </View>

        {/* Row 3: Footer with Date */}
        {formattedDate ? (
          <View style={[styles.footerRow, { borderTopColor: colors.border }]}>
            <Text style={[styles.footerDateText, { color: colors.textTertiary }]}>
              {`Created ${formattedDate}`}
            </Text>
          </View>
        ) : null}
      </AppCard>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  card: {
    padding: 14,
    gap: 8,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
  },
  headerTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  codeText: {
    fontSize: 15,
    fontFamily: 'Inter-Bold',
    flexShrink: 0,
  },
  titleText: {
    fontSize: 14.5,
    fontFamily: 'Inter-SemiBold',
    marginTop: 4,
    lineHeight: 19,
  },
  subtitleText: {
    fontSize: 12,
    fontFamily: 'Inter-Regular',
    marginTop: 2,
    lineHeight: 16,
  },
  headerRight: {
    alignItems: 'flex-end',
  },
  metricsBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 7,
    paddingHorizontal: 10,
    borderRadius: 8,
    borderWidth: 1,
    marginTop: 2,
  },
  metricItem: {
    flex: 1,
    alignItems: 'center',
  },
  metricLabel: {
    fontSize: 9.5,
    fontFamily: 'Inter-SemiBold',
    letterSpacing: 0.4,
  },
  metricValue: {
    fontSize: 12.5,
    fontFamily: 'Inter-Bold',
    marginTop: 1,
  },
  metricDivider: {
    width: 1,
    height: 18,
    backgroundColor: '#cbd5e1',
    opacity: 0.5,
  },
  progressSection: {
    gap: 4,
    marginTop: 2,
  },
  progressLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  progressLabel: {
    fontSize: 10.5,
    fontFamily: 'Inter-Regular',
  },
  progressPercent: {
    fontSize: 11,
    fontFamily: 'Inter-Bold',
  },
  progressBarTrack: {
    height: 6,
    borderRadius: 3,
    overflow: 'hidden',
  },
  progressBarFill: {
    height: '100%',
    borderRadius: 3,
  },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 8,
    marginTop: 2,
  },
  footerDateText: {
    fontSize: 11,
    fontFamily: 'Inter-Regular',
  },
  actionsWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 9,
    paddingVertical: 3.5,
    borderRadius: 6,
    borderWidth: 1,
    gap: 4,
  },
  actionBtnText: {
    fontSize: 11,
    fontFamily: 'Inter-SemiBold',
  },
  deleteActionBtn: {
    width: 26,
    height: 25,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
