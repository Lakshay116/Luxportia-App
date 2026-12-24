import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import AppCard from '../../common/components/AppCard';
import AppStatusBadge from '../../common/components/AppStatusBadge';

/**
 * Modern Typographic Container Card
 * Clean, icon-free layout with dual-mode theme support
 */
export default function ContainerCard({
  container,
  onPress = () => { },
}) {
  const { colors, typography, isDark } = useAppTheme();

  if (!container) return null;

  const containerCode =
    container.ContainerCode ||
    (container.ContainerId ? `CNT-${String(container.ContainerId).padStart(3, '0')}` : 'Container');

  const containerName = container.ContainerName || '—';
  const status = container.Status || 'Pending';

  // Capacity & Allocation metrics
  const maxCapacity =
    container.MaxCapacityCBM !== undefined && container.MaxCapacityCBM !== null
      ? Number(container.MaxCapacityCBM)
      : 68.0;

  const allocatedItemsCount =
    container.allocatedItemsCount !== undefined
      ? Number(container.allocatedItemsCount)
      : container.ContainerItems?.length || 0;

  const allocatedCbm =
    container.totalAllocatedCBM !== undefined
      ? Number(container.totalAllocatedCBM)
      : container.ContainerItems?.reduce(
        (sum, it) => sum + (Number(it.CBM) || 0),
        0
      ) || 0;

  const utilizationPercent =
    maxCapacity > 0 ? Math.min(100, Math.round((allocatedCbm / maxCapacity) * 100)) : 0;

  // Schedule dates
  const loadDate = container.ContainerLoadingDate || container.VesselShippingDate;
  const arriveDate = container.ArrivalDate || container.DoorstepDeliveryDate;

  const formatDate = (dateStr) => {
    if (!dateStr) return null;
    const d = new Date(dateStr);
    return isNaN(d.getTime())
      ? String(dateStr)
      : d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  };

  const formattedLoadDate = formatDate(loadDate);
  const formattedArriveDate = formatDate(arriveDate);

  // Creator & Created Date
  const createdBy =
    container.CreatedByName ||
    container.Creator?.FullName ||
    container.User?.FullName ||
    (typeof container.CreatedBy === 'string' && isNaN(Number(container.CreatedBy))
      ? container.CreatedBy
      : 'Admin');

  const createdDate = formatDate(
    container.CreatedDate || container.CreatedAt || container.createdAt
  );

  // Status Badge Mapping
  const getStatusType = (st) => {
    const s = String(st).toLowerCase();
    if (s.includes('deliver') || s.includes('arrive') || s.includes('complete')) return 'success';
    if (s.includes('ship') || s.includes('transit') || s.includes('allocate')) return 'info';
    if (s.includes('load')) return 'purple';
    if (s.includes('pend')) return 'warning';
    return 'neutral';
  };

  return (
    <TouchableOpacity
      activeOpacity={0.88}
      onPress={() => onPress(container)}
      style={styles.touchableWrapper}
    >
      <AppCard style={styles.card}>
        {/* 1. Header: Container Code, Name, and Status Badge */}
        <View style={styles.headerRow}>
          <View style={styles.headerLeft}>
            <Text
              allowFontScaling={false}
              style={[
                styles.codeText,
                { color: colors.text, fontFamily: typography.bold },
              ]}
              numberOfLines={1}
            >
              {containerCode}
            </Text>
            {containerName !== '—' && (
              <Text
                allowFontScaling={false}
                style={[
                  styles.nameText,
                  { color: colors.textSecondary, fontFamily: typography.medium },
                ]}
                numberOfLines={1}
              >
                {containerName}
              </Text>
            )}
          </View>

          <AppStatusBadge label={status} type={getStatusType(status)} />
        </View>

        {/* 2. Key Metrics Grid (Zero Icons, Pure Typographic Hierarchy) */}
        <View
          style={[
            styles.metricsContainer,
            {
              backgroundColor: isDark ? 'rgba(255, 255, 255, 0.03)' : '#f8fafc',
              borderColor: colors.border,
            },
          ]}
        >
          <View style={styles.metricColumn}>
            <Text
              allowFontScaling={false}
              style={[styles.metricLabel, { color: colors.textTertiary, fontFamily: typography.semiBold }]}
            >
              MAX CAPACITY
            </Text>
            <Text
              allowFontScaling={false}
              style={[styles.metricValue, { color: colors.text, fontFamily: typography.bold }]}
            >
              {maxCapacity.toFixed(2)} CBM
            </Text>
          </View>

          <View style={[styles.verticalDivider, { backgroundColor: colors.border }]} />

          <View style={styles.metricColumn}>
            <Text
              allowFontScaling={false}
              style={[styles.metricLabel, { color: colors.textTertiary, fontFamily: typography.semiBold }]}
            >
              ALLOCATED ITEMS
            </Text>
            <Text
              allowFontScaling={false}
              style={[styles.metricValue, { color: colors.text, fontFamily: typography.bold }]}
            >
              {allocatedItemsCount} items
            </Text>
          </View>

          <View style={[styles.verticalDivider, { backgroundColor: colors.border }]} />

          <View style={styles.metricColumn}>
            <Text
              allowFontScaling={false}
              style={[styles.metricLabel, { color: colors.textTertiary, fontFamily: typography.semiBold }]}
            >
              ALLOCATED CBM
            </Text>
            <Text
              allowFontScaling={false}
              style={[styles.metricValue, { color: colors.primary, fontFamily: typography.bold }]}
            >
              {allocatedCbm.toFixed(3)} CBM
            </Text>
          </View>
        </View>

        {/* 3. Volumetric Utilization Bar */}
        {/* <View style={styles.utilizationSection}>
          <View style={styles.utilizationHeader}>
            <Text
              allowFontScaling={false}
              style={[styles.utilizationLabel, { color: colors.textTertiary, fontFamily: typography.regular }]}
            >
              Utilization
            </Text>
            <Text
              allowFontScaling={false}
              style={[styles.utilizationPercent, { color: colors.textSecondary, fontFamily: typography.semiBold }]}
            >
              {utilizationPercent}%
            </Text>
          </View>
          <View
            style={[
              styles.progressBarTrack,
              { backgroundColor: isDark ? 'rgba(255, 255, 255, 0.08)' : '#e2e8f0' },
            ]}
          >
            <View
              style={[
                styles.progressBarFill,
                {
                  width: `${utilizationPercent}%`,
                  backgroundColor:
                    utilizationPercent > 90
                      ? colors.warning
                      : utilizationPercent > 0
                      ? colors.primary
                      : 'transparent',
                },
              ]}
            />
          </View>
        </View> */}

        {/* 4. ETD / ETA Schedule (Only if at least one date is set) */}
        {(formattedLoadDate || formattedArriveDate) && (
          <View style={[styles.scheduleRow, { borderTopColor: colors.border }]}>
            {formattedLoadDate && (
              <View style={styles.scheduleItem}>
                <Text
                  allowFontScaling={false}
                  style={[styles.scheduleLabel, { color: colors.textTertiary, fontFamily: typography.medium }]}
                >
                  ETD (Load):
                </Text>
                <Text
                  allowFontScaling={false}
                  style={[styles.scheduleValue, { color: colors.text, fontFamily: typography.semiBold }]}
                >
                  {formattedLoadDate}
                </Text>
              </View>
            )}

            {formattedArriveDate && (
              <View style={styles.scheduleItem}>
                <Text
                  allowFontScaling={false}
                  style={[styles.scheduleLabel, { color: colors.textTertiary, fontFamily: typography.medium }]}
                >
                  ETA (Arrive):
                </Text>
                <Text
                  allowFontScaling={false}
                  style={[styles.scheduleValue, { color: colors.text, fontFamily: typography.semiBold }]}
                >
                  {formattedArriveDate}
                </Text>
              </View>
            )}
          </View>
        )}

        {/* 5. Footer: Creator & Created Date */}
        <View style={[styles.footerRow, { borderTopColor: colors.border }]}>
          <Text
            allowFontScaling={false}
            style={[styles.footerText, { color: colors.textSecondary, fontFamily: typography.regular }]}
            numberOfLines={1}
          >
            Created by: <Text style={{ color: colors.text, fontFamily: typography.semiBold }}>{createdBy}</Text>
          </Text>

          {createdDate && (
            <Text
              allowFontScaling={false}
              style={[styles.footerText, { color: colors.textTertiary, fontFamily: typography.regular }]}
            >
              {createdDate}
            </Text>
          )}
        </View>
      </AppCard>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  touchableWrapper: {
    marginBottom: 12,
  },
  card: {
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 10,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  headerLeft: {
    flex: 1,
    marginRight: 10,
  },
  codeText: {
    fontSize: 16,
    letterSpacing: 0.2,
  },
  nameText: {
    fontSize: 13,
    marginTop: 2,
  },
  metricsContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    borderRadius: 10,
    paddingVertical: 10,
    paddingHorizontal: 10,
    marginBottom: 10,
  },
  metricColumn: {
    flex: 1,
    alignItems: 'center',
  },
  verticalDivider: {
    width: 1,
    height: 26,
  },
  metricLabel: {
    fontSize: 10,
    letterSpacing: 0.3,
    marginBottom: 3,
  },
  metricValue: {
    fontSize: 13,
  },
  utilizationSection: {
    marginBottom: 10,
    paddingHorizontal: 2,
  },
  utilizationHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  utilizationLabel: {
    fontSize: 11,
  },
  utilizationPercent: {
    fontSize: 11,
  },
  progressBarTrack: {
    height: 5,
    borderRadius: 3,
    overflow: 'hidden',
  },
  progressBarFill: {
    height: '100%',
    borderRadius: 3,
  },
  scheduleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    paddingTop: 8,
    marginBottom: 8,
    flexWrap: 'wrap',
    gap: 12,
  },
  scheduleItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  scheduleLabel: {
    fontSize: 11,
  },
  scheduleValue: {
    fontSize: 12,
  },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    paddingTop: 8,
  },
  footerText: {
    fontSize: 11,
  },
});
