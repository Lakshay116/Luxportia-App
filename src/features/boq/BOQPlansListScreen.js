import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  FlatList,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
  RefreshControl,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useIsFocused } from '@react-navigation/native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAppTheme } from '../../theme/ThemeContext';
import { AppTextInput, showToast } from '../../common/components';
import layoutPlanService, { decodeFileName } from '../../api/layoutPlanService';
import { BOQ_PERMISSIONS, STATUS_META, hasBoqPermission } from './boqReviewUtils';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function formatDate(value) {
  if (!value) return '—';
  const dt = new Date(value);
  if (Number.isNaN(dt.getTime())) return '—';
  const dd = String(dt.getDate()).padStart(2, '0');
  const mmm = MONTHS[dt.getMonth()];
  const yyyy = dt.getFullYear();
  return `${dd}-${mmm}-${yyyy}`;
}

function formatIndian(val) {
  if (val === null || val === undefined || val === '') return '—';
  const num = Number(val);
  if (!Number.isFinite(num)) return '—';
  return `₹ ${num.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

export default function BOQPlansListScreen({ navigation, user }) {
  const { colors, typography } = useAppTheme();
  const insets = useSafeAreaInsets();
  const isFocused = useIsFocused();

  const [plans, setPlans] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [search, setSearch] = useState('');

  const loadPlans = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const data = await layoutPlanService.getAll();
      setPlans(data);
    } catch (err) {
      if (!silent) {
        showToast.error(err?.response?.data?.message || err?.message || 'Failed to load plans');
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    if (isFocused) {
      loadPlans(plans.length > 0);
    }
  }, [isFocused]); // eslint-disable-line react-hooks/exhaustive-deps

  // 1:1 Web polling: quietly re-fetch every 5s while any plan is Reading (Waiting/Running) or Matching (Running)
  const hasBusyPlan = useMemo(
    () =>
      plans.some(
        (p) =>
          p?.Status === 'Analyzing' ||
          ['Waiting', 'Running'].includes(p?.Reading?.State) ||
          p?.Matching?.State === 'Running'
      ),
    [plans]
  );

  useEffect(() => {
    if (!isFocused || !hasBusyPlan) return undefined;
    const timer = setInterval(() => {
      loadPlans(true);
    }, 5000);
    return () => clearInterval(timer);
  }, [isFocused, hasBusyPlan, loadPlans]);

  const handleRefresh = useCallback(() => {
    setRefreshing(true);
    loadPlans(true);
  }, [loadPlans]);

  const filteredPlans = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return plans;
    return plans.filter((p) => {
      const statusLabel = (STATUS_META[p.Status] || {}).label || p.Status || '';
      const haystack = `${p.ProjectName || ''} ${p.FileName || ''} ${p.ArchitectName || ''} ${p.CustomerName || ''} ${p.CreatedByName || ''} ${statusLabel}`.toLowerCase();
      return haystack.includes(q);
    });
  }, [plans, search]);

  const getToneColors = (tone) => {
    switch (tone) {
      case 'info':
        return { bg: colors.infoLight, fg: colors.info };
      case 'warning':
        return { bg: colors.warningLight, fg: colors.warning };
      case 'primary':
        return { bg: colors.primaryLight, fg: colors.primary };
      case 'success':
        return { bg: colors.successLight, fg: colors.success };
      case 'error':
        return { bg: colors.errorLight, fg: colors.error };
      default:
        return { bg: colors.surfaceSecondary, fg: colors.textSecondary };
    }
  };

  const renderPlanCard = ({ item }) => {
    const statusInfo = STATUS_META[item.Status] || { label: item.Status || '—', tone: 'default' };
    const badgePalette = getToneColors(statusInfo.tone);

    return (
      <TouchableOpacity
        activeOpacity={0.8}
        onPress={() => {
          navigation?.navigate?.('BOQPlanReview', {
            planId: item.LayoutPlanId,
            projectName: item.ProjectName,
          });
        }}
        style={[
          styles.card,
          {
            backgroundColor: colors.card,
            borderColor: colors.border,
          },
        ]}
      >
        {/* Row 1: Project Name + Decoded File Name + Status Pill */}
        <View style={styles.cardTopRow}>
          <View style={styles.cardTitleWrap}>
            <Text
              style={[
                styles.projectName,
                { color: colors.text, fontFamily: typography?.bold },
              ]}
              numberOfLines={1}
            >
              {item.ProjectName || 'Untitled Plan'}
            </Text>
            {item.FileName ? (
              <Text
                style={[styles.fileName, { color: colors.textTertiary }]}
                numberOfLines={1}
              >
                {decodeFileName(item.FileName)}
              </Text>
            ) : null}
          </View>

          <View style={[styles.statusBadge, { backgroundColor: badgePalette.bg }]}>
            <Text style={[styles.statusText, { color: badgePalette.fg }]} numberOfLines={1}>
              {statusInfo.label}
            </Text>
          </View>
        </View>

        {/* Row 2: Compact 3-Column Strip (Architect | Customer | Budget) */}
        <View style={[styles.metaStrip, { borderTopColor: colors.border }]}>
          <View style={styles.metaCol}>
            <Text style={[styles.metaLabel, { color: colors.textTertiary }]}>ARCHITECT</Text>
            <Text style={[styles.metaValue, { color: colors.text }]} numberOfLines={1}>
              {item.ArchitectName || '—'}
            </Text>
          </View>

          <View style={[styles.metaCol, styles.metaColWide]}>
            <Text style={[styles.metaLabel, { color: colors.textTertiary }]}>CUSTOMER</Text>
            <Text style={[styles.metaValue, { color: colors.text }]} numberOfLines={1}>
              {item.CustomerName || '—'}
            </Text>
          </View>

          <View style={[styles.metaCol, styles.metaColRight]}>
            <Text style={[styles.metaLabel, { color: colors.textTertiary }]}>BUDGET</Text>
            <Text style={[styles.metaValue, styles.tabularValue, { color: colors.text }]} numberOfLines={1}>
              {formatIndian(item.BudgetAmount)}
            </Text>
          </View>
        </View>

        {/* Row 3: Single-Line Enterprise Footer (Created by · Updated) */}
        <View style={[styles.cardFooter, { borderTopColor: colors.border }]}>
          <Text style={[styles.footerText, { color: colors.textTertiary }]} numberOfLines={1}>
            By{' '}
            <Text style={[styles.footerValue, { color: colors.textSecondary }]}>
              {item.CreatedByName || '-'}
            </Text>
          </Text>
          <Text style={[styles.footerDate, { color: colors.textTertiary }]} numberOfLines={1}>
            Updated {formatDate(item.UpdatedDate)}
          </Text>
        </View>
      </TouchableOpacity>
    );
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      {/* Search & Count Header */}
      <View
        style={[
          styles.toolbar,
          { backgroundColor: colors.surface, borderBottomColor: colors.border },
        ]}
      >
        <AppTextInput
          value={search}
          onChangeText={setSearch}
          placeholder="Search by project, architect, customer, creator, file or status..."
          style={styles.searchInput}
        />
        <View style={styles.countRow}>
          <Text style={[styles.countText, { color: colors.textSecondary }]}>
            Plans · {filteredPlans.length} {filteredPlans.length === 1 ? 'record' : 'records'}
            {hasBusyPlan ? ' · Updating live' : ''}
          </Text>
        </View>
      </View>

      {loading && plans.length === 0 ? (
        <View style={styles.centerBox}>
          <ActivityIndicator size="large" color={colors.primary} />
          <Text style={[styles.emptyText, { color: colors.textSecondary }]}>Loading plans...</Text>
        </View>
      ) : (
        <FlatList
          data={filteredPlans}
          keyExtractor={(item) => String(item.LayoutPlanId)}
          renderItem={renderPlanCard}
          contentContainerStyle={[
            styles.listContent,
            { paddingBottom: Math.max(insets.bottom, 16) + 84 },
          ]}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={handleRefresh}
              tintColor={colors.primary}
            />
          }
          ListEmptyComponent={
            <View style={styles.centerBox}>
              <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
                {search.trim()
                  ? 'No plans match your search.'
                  : "No plans yet. Tap '+ New plan' to upload your first furniture layout."}
              </Text>
            </View>
          }
        />
      )}

      {/* Floating Bottom + New plan FAB (1:1 with OrdersListScreen FAB) */}
      {hasBoqPermission(user, BOQ_PERMISSIONS.PLAN_UPLOAD) && (
        <TouchableOpacity
          activeOpacity={0.85}
          accessibilityLabel="Add new plan"
          onPress={() => navigation?.navigate?.('NewBOQPlan')}
          style={[
            styles.fab,
            {
              backgroundColor: colors.primary,
              shadowColor: colors.text,
              bottom: Math.max(insets.bottom, 20),
            },
          ]}
        >
          <MaterialCommunityIcons name="plus" size={28} color={colors.activeNavText} />
        </TouchableOpacity>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  toolbar: {
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 10,
    borderBottomWidth: 1,
  },
  searchInput: {
    marginBottom: 8,
  },
  countRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  countText: {
    fontSize: 12,
    fontWeight: '500',
  },
  refreshText: {
    fontSize: 12,
    fontWeight: '600',
  },
  listContent: {
    paddingHorizontal: 12,
    paddingTop: 10,
    gap: 10,
  },
  card: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  cardTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  cardTitleWrap: {
    flex: 1,
  },
  projectName: {
    fontSize: 14.5,
    fontWeight: '700',
    lineHeight: 19,
  },
  fileName: {
    fontSize: 11.5,
    marginTop: 1,
  },
  statusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    flexShrink: 0,
  },
  statusText: {
    fontSize: 10.5,
    fontWeight: '700',
  },
  metaStrip: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginTop: 9,
    paddingTop: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: 8,
  },
  metaCol: {
    flex: 1,
  },
  metaColWide: {
    flex: 1.25,
  },
  metaColRight: {
    flex: 0.9,
    alignItems: 'flex-end',
  },
  metaLabel: {
    fontSize: 9.5,
    fontWeight: '600',
    letterSpacing: 0.4,
    marginBottom: 1,
  },
  metaValue: {
    fontSize: 12.5,
    fontWeight: '600',
  },
  tabularValue: {
    fontVariant: ['tabular-nums'],
  },
  cardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 8,
    paddingTop: 7,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: 8,
  },
  footerText: {
    flex: 1,
    fontSize: 11.5,
  },
  footerValue: {
    fontWeight: '600',
  },
  footerDate: {
    fontSize: 11.5,
    fontVariant: ['tabular-nums'],
    flexShrink: 0,
  },
  centerBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 28,
    paddingVertical: 60,
    gap: 10,
  },
  emptyText: {
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 19,
  },
  fab: {
    position: 'absolute',
    right: 20,
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 6,
    elevation: 8,
    zIndex: 9999,
  },
});
