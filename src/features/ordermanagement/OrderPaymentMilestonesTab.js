import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
  Modal,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme } from '../../theme/ThemeContext';
import AppCard from '../../common/components/AppCard';
import AppButton from '../../common/components/AppButton';
import AppTextInput from '../../common/components/AppTextInput';
import AppDropdownInput from '../../common/components/AppDropdownInput';
import AppDateInput from '../../common/components/AppDateInput';
import AppStatusBadge from '../../common/components/AppStatusBadge';
import { showToast, showConfirm } from '../../common/components';
import paymentService from '../../api/paymentService';

export const CUSTOMER_MILESTONE_OPTIONS = [
  { label: 'Advance Before QC', value: 'Advance Before QC' },
  { label: 'After QC', value: 'After QC' },
  { label: 'Logistic', value: 'Logistic' },
];

const formatRmb = (val) =>
  `¥ ${Number(val || 0).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

const formatDisplayDate = (isoDate) => {
  if (!isoDate) return '—';
  const clean = String(isoDate).slice(0, 10);
  const parts = clean.split('-');
  if (parts.length !== 3) return clean;
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const mIdx = parseInt(parts[1], 10) - 1;
  return `${parts[2]}-${months[mIdx] || parts[1]}-${parts[0]}`;
};

/**
 * Mobile Customer Payment Milestones Tab (Card View — 1:1 Web OrderPaymentMilestones Parity)
 */
export default function OrderPaymentMilestonesTab({
  order = null,
  customerTotal = 0,
  customerReceived = 0,
  onMilestonesChange = () => {},
}) {
  const { colors, isDark } = useAppTheme();
  const insets = useSafeAreaInsets();
  const orderId = order?.OrderId;

  const [milestones, setMilestones] = useState([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  // Add / Edit Bottom Sheet State
  const [editorVisible, setEditorVisible] = useState(false);
  const [editingRow, setEditingRow] = useState(null);
  const [formDescription, setFormDescription] = useState('');
  const [formPercentage, setFormPercentage] = useState('');
  const [formExpectedDate, setFormExpectedDate] = useState('');

  const onMilestonesChangeRef = useRef(onMilestonesChange);
  useEffect(() => {
    onMilestonesChangeRef.current = onMilestonesChange;
  }, [onMilestonesChange]);

  const loadMilestones = useCallback(async () => {
    if (!orderId) return;
    setLoading(true);
    try {
      const list = await paymentService.getMilestones({
        OrderId: orderId,
        PaymentType: 'CUSTOMER',
      });
      const safeList = Array.isArray(list) ? list : [];
      setMilestones(safeList);
      if (typeof onMilestonesChangeRef.current === 'function') {
        onMilestonesChangeRef.current(safeList);
      }
    } catch (err) {
      showToast.error(err?.message || 'Failed to load payment milestones');
    } finally {
      setLoading(false);
    }
  }, [orderId]);

  useEffect(() => {
    loadMilestones();
  }, [loadMilestones]);

  // Allocated & Remaining Percentage
  const allocatedPct = useMemo(() => {
    const sum = milestones.reduce((acc, m) => acc + (Number(m.TriggerPercentage) || 0), 0);
    return Math.round(sum * 100) / 100;
  }, [milestones]);

  const remainingPct = Math.max(0, Math.round((100 - allocatedPct) * 100) / 100);

  // Sequence-wise waterfall coverage (1:1 Web Parity)
  const enrichedMilestones = useMemo(() => {
    let remainingPool = Number(customerReceived || 0);
    return milestones.map((m, idx) => {
      const pct = Number(m.TriggerPercentage) || 0;
      const expectedAmt = Math.round(Number(customerTotal || 0) * (pct / 100) * 100) / 100;
      const receivedForRow =
        expectedAmt > 0 ? Math.min(expectedAmt, Math.max(0, remainingPool)) : 0;
      remainingPool = Math.max(0, Math.round((remainingPool - receivedForRow) * 100) / 100);

      let statusLabel = 'Pending';
      let statusType = 'warning';
      if (expectedAmt > 0 && receivedForRow >= expectedAmt - 0.01) {
        statusLabel = 'Paid';
        statusType = 'success';
      } else if (receivedForRow > 0.01) {
        statusLabel = 'Partial';
        statusType = 'info';
      }

      return {
        ...m,
        indexNo: idx + 1,
        pct,
        expectedAmt,
        receivedAmt: Math.round(receivedForRow * 100) / 100,
        statusLabel,
        statusType,
      };
    });
  }, [milestones, customerTotal, customerReceived]);

  const availableOptions = useMemo(() => {
    const usedSet = new Set(
      milestones
        .filter((m) => !editingRow || String(m.MilestoneId) !== String(editingRow.MilestoneId))
        .map((m) => String(m.Description || '').trim())
    );
    return CUSTOMER_MILESTONE_OPTIONS.filter((opt) => !usedSet.has(opt.value));
  }, [milestones, editingRow]);

  const canAddMilestone = remainingPct > 0.001 && milestones.length < CUSTOMER_MILESTONE_OPTIONS.length;

  const openAddModal = () => {
    if (!canAddMilestone) return;
    const usedSet = new Set(milestones.map((m) => String(m.Description || '').trim()));
    const firstAvail = CUSTOMER_MILESTONE_OPTIONS.find((o) => !usedSet.has(o.value));
    setEditingRow(null);
    setFormDescription(firstAvail ? firstAvail.value : '');
    setFormPercentage(remainingPct > 0 ? String(remainingPct) : '');
    setFormExpectedDate('');
    setEditorVisible(true);
  };

  const openEditModal = (row) => {
    setEditingRow(row);
    setFormDescription(row.Description || '');
    setFormPercentage(String(Number(row.TriggerPercentage) || 0));
    setFormExpectedDate(row.ExpectedDate ? String(row.ExpectedDate).slice(0, 10) : '');
    setEditorVisible(true);
  };

  const handleSaveMilestone = async () => {
    if (!orderId) return;
    const desc = String(formDescription || '').trim();
    const pctNum = parseFloat(formPercentage);

    if (!desc) {
      showToast.warning('Please select a milestone');
      return;
    }
    if (isNaN(pctNum) || pctNum <= 0 || pctNum > 100) {
      showToast.warning('Percentage must be between 0.01 and 100');
      return;
    }

    const otherAllocated = milestones
      .filter((m) => !editingRow || String(m.MilestoneId) !== String(editingRow.MilestoneId))
      .reduce((acc, m) => acc + (Number(m.TriggerPercentage) || 0), 0);

    if (otherAllocated + pctNum > 100.001) {
      const maxAllowed = Math.max(0, Math.round((100 - otherAllocated) * 100) / 100);
      showToast.error(`Total percentage cannot exceed 100% (max ${maxAllowed}% allowed).`);
      return;
    }

    setSaving(true);
    try {
      const payload = {
        OrderId: orderId,
        PaymentType: 'CUSTOMER',
        Description: desc,
        TriggerPercentage: pctNum,
        ExpectedDate: formExpectedDate || null,
      };

      if (editingRow?.MilestoneId) {
        await paymentService.updateMilestone(editingRow.MilestoneId, payload);
        showToast.success('Milestone updated');
      } else {
        await paymentService.createMilestone(payload);
        showToast.success('Milestone added');
      }

      setEditorVisible(false);
      await loadMilestones();
    } catch (err) {
      showToast.error(err?.response?.data?.message || err?.message || 'Failed to save milestone');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteMilestone = (row) => {
    showConfirm.delete({
      title: 'Delete Milestone',
      message: `Remove "${row.Description || 'this milestone'}"?`,
      confirmText: 'Delete',
      cancelText: 'Cancel',
      onConfirm: async () => {
        try {
          await paymentService.deleteMilestone(row.MilestoneId);
          showToast.success('Milestone deleted');
          await loadMilestones();
        } catch (err) {
          showToast.error(err?.response?.data?.message || err?.message || 'Failed to delete milestone');
        }
      },
    });
  };

  return (
    <View style={styles.container}>
      {/* 1. 4 Summary KPI Cards (2x2 Grid — 1:1 Web Parity) */}
      <View style={styles.kpiGrid}>
        <AppCard style={styles.kpiCard}>
          <Text style={[styles.kpiLabel, { color: colors.textSecondary }]}>Order Customer Total</Text>
          <Text style={[styles.kpiValue, { color: colors.text }]} numberOfLines={1} adjustsFontSizeToFit>
            {formatRmb(customerTotal)}
          </Text>
        </AppCard>

        <AppCard style={styles.kpiCard}>
          <Text style={[styles.kpiLabel, { color: colors.textSecondary }]}>Allocated Percentage</Text>
          <Text style={[styles.kpiValue, { color: colors.primary }]} numberOfLines={1}>
            {`${allocatedPct}% / 100%`}
          </Text>
        </AppCard>

        <AppCard style={styles.kpiCard}>
          <Text style={[styles.kpiLabel, { color: colors.textSecondary }]}>Remaining to Allocate</Text>
          <Text style={[styles.kpiValue, { color: remainingPct > 0 ? '#d97706' : colors.text }]} numberOfLines={1}>
            {`${remainingPct}%`}
          </Text>
        </AppCard>

        <AppCard style={styles.kpiCard}>
          <Text style={[styles.kpiLabel, { color: colors.textSecondary }]}>Customer Received</Text>
          <Text style={[styles.kpiValue, { color: '#059669' }]} numberOfLines={1} adjustsFontSizeToFit>
            {formatRmb(customerReceived)}
          </Text>
        </AppCard>
      </View>

      {/* 2. Section Header + Add Milestone Button */}
      <View style={styles.sectionHeaderRow}>
        <View style={styles.sectionTitleWrap}>
          <Text style={[styles.sectionTitle, { color: colors.text }]}>Payment Milestones</Text>
          <View style={[styles.countPill, { backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : '#f1f5f9' }]}>
            <Text style={[styles.countPillText, { color: colors.textSecondary }]}>
              {`${enrichedMilestones.length} ${enrichedMilestones.length === 1 ? 'record' : 'records'}`}
            </Text>
          </View>
        </View>

        <TouchableOpacity
          onPress={openAddModal}
          disabled={!canAddMilestone}
          activeOpacity={0.8}
          style={[
            styles.addBtn,
            {
              backgroundColor: canAddMilestone ? colors.primary : (isDark ? 'rgba(255,255,255,0.08)' : '#e2e8f0'),
              opacity: canAddMilestone ? 1 : 0.6,
            },
          ]}
        >
          <MaterialCommunityIcons
            name="plus"
            size={15}
            color={canAddMilestone ? '#ffffff' : colors.textTertiary}
          />
          <Text style={[styles.addBtnText, { color: canAddMilestone ? '#ffffff' : colors.textTertiary }]}>
            Add Row
          </Text>
        </TouchableOpacity>
      </View>

      {/* 3. Milestones Card List */}
      {loading && enrichedMilestones.length === 0 ? (
        <View style={styles.loadingBox}>
          <ActivityIndicator size="small" color={colors.primary} />
          <Text style={[styles.loadingText, { color: colors.textSecondary }]}>Loading milestones...</Text>
        </View>
      ) : enrichedMilestones.length === 0 ? (
        <AppCard style={styles.emptyCard}>
          <MaterialCommunityIcons name="flag-outline" size={32} color={colors.textTertiary} />
          <Text style={[styles.emptyTitle, { color: colors.text }]}>No Payment Milestones Yet</Text>
          <Text style={[styles.emptySub, { color: colors.textSecondary }]}>
            Tap "Add Row" to define Advance Before QC, After QC, or Logistic payment schedules.
          </Text>
        </AppCard>
      ) : (
        <View style={styles.cardsStack}>
          {enrichedMilestones.map((row) => {
            const progressPct =
              row.expectedAmt > 0 ? Math.min(100, Math.round((row.receivedAmt / row.expectedAmt) * 100)) : 0;

            return (
              <TouchableOpacity
                key={row.MilestoneId || row.indexNo}
                activeOpacity={0.8}
                onPress={() => openEditModal(row)}
              >
                <AppCard style={styles.milestoneCard}>
                  {/* Card Header: # + Milestone Name + Status Badge */}
                  <View style={styles.cardHeaderRow}>
                    <View style={styles.cardHeaderLeft}>
                      <View style={[styles.indexBadge, { backgroundColor: isDark ? 'rgba(99,102,241,0.18)' : '#eef2ff' }]}>
                        <Text style={[styles.indexBadgeText, { color: colors.primary }]}>{`#${row.indexNo}`}</Text>
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.milestoneTitle, { color: colors.text }]} numberOfLines={1}>
                          {row.Description || 'Milestone'}
                        </Text>
                        <Text style={[styles.milestoneDateSub, { color: colors.textSecondary }]}>
                          {`Expected Date: ${formatDisplayDate(row.ExpectedDate)}`}
                        </Text>
                      </View>
                    </View>
                    <AppStatusBadge label={row.statusLabel} type={row.statusType} />
                  </View>

                  {/* Metrics Row: Percentage | Expected Amount | Received */}
                  <View
                    style={[
                      styles.metricsBox,
                      {
                        backgroundColor: isDark ? 'rgba(255,255,255,0.03)' : '#f8fafc',
                        borderColor: colors.border,
                      },
                    ]}
                  >
                    <View style={styles.metricCol}>
                      <Text style={[styles.metricLabel, { color: colors.textTertiary }]}>PERCENTAGE</Text>
                      <Text style={[styles.metricValue, { color: colors.primary }]}>
                        {`${row.pct.toFixed(2)}%`}
                      </Text>
                    </View>
                    <View style={[styles.metricDivider, { backgroundColor: colors.border }]} />
                    <View style={styles.metricCol}>
                      <Text style={[styles.metricLabel, { color: colors.textTertiary }]}>EXPECTED</Text>
                      <Text style={[styles.metricValue, { color: colors.text }]} numberOfLines={1} adjustsFontSizeToFit>
                        {formatRmb(row.expectedAmt)}
                      </Text>
                    </View>
                    <View style={[styles.metricDivider, { backgroundColor: colors.border }]} />
                    <View style={styles.metricCol}>
                      <Text style={[styles.metricLabel, { color: colors.textTertiary }]}>RECEIVED</Text>
                      <Text
                        style={[
                          styles.metricValue,
                          { color: row.receivedAmt > 0 ? '#059669' : colors.textSecondary },
                        ]}
                        numberOfLines={1}
                        adjustsFontSizeToFit
                      >
                        {formatRmb(row.receivedAmt)}
                      </Text>
                    </View>
                  </View>

                  {/* Coverage Progress Bar */}
                  <View style={styles.progressRow}>
                    <View style={[styles.progressTrack, { backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : '#e2e8f0' }]}>
                      <View
                        style={[
                          styles.progressFill,
                          {
                            width: `${progressPct}%`,
                            backgroundColor:
                              row.statusLabel === 'Paid'
                                ? '#10b981'
                                : row.statusLabel === 'Partial'
                                  ? '#3b82f6'
                                  : '#f59e0b',
                          },
                        ]}
                      />
                    </View>
                    <Text style={[styles.progressPctText, { color: colors.textSecondary }]}>
                      {`${progressPct}%`}
                    </Text>
                  </View>
                </AppCard>
              </TouchableOpacity>
            );
          })}
        </View>
      )}

      {/* 4. Add / Edit Milestone Bottom Sheet */}
      <Modal
        visible={editorVisible}
        transparent
        animationType="slide"
        statusBarTranslucent
        onRequestClose={() => setEditorVisible(false)}
      >
        <View style={styles.sheetOverlay}>
          <TouchableOpacity
            style={StyleSheet.absoluteFillObject}
            activeOpacity={1}
            onPress={() => setEditorVisible(false)}
          />
          <View
            style={[
              styles.sheetCard,
              {
                backgroundColor: isDark ? colors.surface : '#ffffff',
                borderTopColor: colors.border,
                paddingBottom: Math.max(insets.bottom, 16) + 8,
              },
            ]}
          >
            <View style={styles.sheetGrabberWrap}>
              <View style={[styles.sheetGrabber, { backgroundColor: isDark ? 'rgba(255,255,255,0.2)' : '#cbd5e1' }]} />
            </View>

            <View style={[styles.sheetHeader, { borderBottomColor: colors.border }]}>
              <Text style={[styles.sheetTitle, { color: colors.text }]}>
                {editingRow ? 'Edit Payment Milestone' : 'Add Payment Milestone'}
              </Text>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                {editingRow && (
                  <TouchableOpacity
                    onPress={() => {
                      const target = editingRow;
                      setEditorVisible(false);
                      handleDeleteMilestone(target);
                    }}
                    activeOpacity={0.75}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 4,
                      paddingHorizontal: 9,
                      paddingVertical: 5,
                      borderRadius: 8,
                      borderWidth: 1,
                      backgroundColor: isDark ? 'rgba(239, 68, 68, 0.14)' : '#fef2f2',
                      borderColor: isDark ? 'rgba(239, 68, 68, 0.3)' : '#fecaca',
                    }}
                  >
                    <MaterialCommunityIcons name="trash-can-outline" size={14} color="#ef4444" />
                    <Text style={{ fontSize: 12, fontWeight: '700', color: '#ef4444' }}>Delete</Text>
                  </TouchableOpacity>
                )}
                <TouchableOpacity onPress={() => setEditorVisible(false)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                  <MaterialCommunityIcons name="close" size={20} color={colors.textSecondary} />
                </TouchableOpacity>
              </View>
            </View>

            <View style={styles.sheetBody}>
              <AppDropdownInput
                label="Milestone *"
                placeholder="Select milestone..."
                options={availableOptions}
                value={formDescription}
                onSelect={(val) => setFormDescription(val)}
              />

              <AppTextInput
                label="Percentage (%) *"
                placeholder="e.g. 50"
                keyboardType="decimal-pad"
                value={formPercentage}
                onChangeText={setFormPercentage}
              />

              <Text style={[styles.expectedPreviewText, { color: colors.textSecondary }]}>
                {`Expected Amount: ${formatRmb((Number(customerTotal || 0) * (parseFloat(formPercentage) || 0)) / 100)}`}
              </Text>

              <AppDateInput
                label="Expected Date"
                placeholder="Select expected date"
                value={formExpectedDate}
                onChange={(val) => setFormExpectedDate(val)}
              />

              <View style={styles.sheetActionsRow}>
                <AppButton
                  title="Cancel"
                  variant="outline"
                  onPress={() => setEditorVisible(false)}
                  style={{ flex: 1 }}
                />
                <AppButton
                  title={editingRow ? 'Update Milestone' : 'Save Milestone'}
                  icon="check"
                  loading={saving}
                  disabled={saving}
                  onPress={handleSaveMilestone}
                  style={{ flex: 1.4 }}
                />
              </View>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: 12,
  },
  kpiGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  kpiCard: {
    width: '48.3%',
    padding: 12,
  },
  kpiLabel: {
    fontSize: 11,
    fontWeight: '600',
    marginBottom: 4,
  },
  kpiValue: {
    fontSize: 16,
    fontWeight: '800',
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 2,
  },
  sectionTitleWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: '800',
  },
  countPill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 10,
  },
  countPillText: {
    fontSize: 11,
    fontWeight: '600',
  },
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
  },
  addBtnText: {
    fontSize: 12,
    fontWeight: '700',
  },
  loadingBox: {
    paddingVertical: 32,
    alignItems: 'center',
    gap: 8,
  },
  loadingText: {
    fontSize: 12,
    fontWeight: '500',
  },
  emptyCard: {
    padding: 24,
    alignItems: 'center',
    gap: 6,
  },
  emptyTitle: {
    fontSize: 14,
    fontWeight: '700',
    marginTop: 4,
  },
  emptySub: {
    fontSize: 12,
    textAlign: 'center',
    lineHeight: 17,
  },
  cardsStack: {
    gap: 10,
  },
  milestoneCard: {
    padding: 14,
    gap: 10,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  cardHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  indexBadge: {
    width: 30,
    height: 30,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  indexBadgeText: {
    fontSize: 12,
    fontWeight: '800',
  },
  milestoneTitle: {
    fontSize: 14,
    fontWeight: '700',
  },
  milestoneDateSub: {
    fontSize: 11,
    marginTop: 2,
  },
  metricsBox: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 10,
    paddingVertical: 9,
    paddingHorizontal: 8,
  },
  metricCol: {
    flex: 1,
    alignItems: 'center',
  },
  metricDivider: {
    width: 1,
    height: 24,
  },
  metricLabel: {
    fontSize: 9.5,
    fontWeight: '700',
    letterSpacing: 0.3,
    marginBottom: 2,
  },
  metricValue: {
    fontSize: 12.5,
    fontWeight: '800',
  },
  progressRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  progressTrack: {
    flex: 1,
    height: 6,
    borderRadius: 3,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 3,
  },
  progressPctText: {
    fontSize: 11,
    fontWeight: '700',
    width: 34,
    textAlign: 'right',
  },
  cardFooterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  cardActionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 7,
    borderRadius: 8,
    borderWidth: 1,
  },
  cardActionText: {
    fontSize: 12,
    fontWeight: '700',
  },
  sheetOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.55)',
    justifyContent: 'flex-end',
  },
  sheetCard: {
    width: '100%',
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    borderTopWidth: 1,
    overflow: 'hidden',
  },
  sheetGrabberWrap: {
    paddingVertical: 8,
    alignItems: 'center',
  },
  sheetGrabber: {
    width: 36,
    height: 4,
    borderRadius: 2,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingBottom: 12,
    borderBottomWidth: 1,
  },
  sheetTitle: {
    fontSize: 16,
    fontWeight: '800',
  },
  sheetBody: {
    padding: 16,
    gap: 4,
  },
  expectedPreviewText: {
    fontSize: 12,
    fontWeight: '600',
    marginTop: -6,
    marginBottom: 10,
  },
  sheetActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 10,
  },
});
