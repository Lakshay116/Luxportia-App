import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TouchableOpacity,
  ScrollView,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAppTheme } from '../../theme/ThemeContext';
import { parseReconciliationAnalysis, getReconciliationStatus } from './PackingListItemInfoSheet';

/**
 * Enterprise AI Reconciliation Inspector Modal
 * 100% 1:1 Parity with Web ERP's AI Analysis Popover (User Screenshot):
 * 1. ISSUES (X) with amber warning container showing field diffs (Packing list vs Order)
 * 2. CHECKS PASSED (Y) with green checkmarks (Color, Dimension, Model, Quantity, etc.)
 * 3. Matched to: Model · Order
 * 4. Status: Potential with prominent [Match] button to manually approve match
 */
export default function ReconciliationInspectorModal({
  visible = false,
  onClose = () => {},
  item = null,
  factoryId = null,
  factoryName = null,
  onConfirmMatch = () => {},
}) {
  const { colors, isDark } = useAppTheme();

  if (!item) return null;

  const factoryContext = {
    FactoryId: factoryId || item.FactoryId,
    FactoryName: factoryName || item.FactoryName,
  };

  const analysis = parseReconciliationAnalysis(item, factoryContext);
  const reconStatus = getReconciliationStatus(item, factoryContext);
  const isAllocated = Boolean(
    item.ContainerId ||
    item.ContainerItemId ||
    item.ContainerStatus === 'Allocated' ||
    item.ContainerStatus === 'Shipped' ||
    item.ContainerCode ||
    item.Container?.ContainerCode
  );
  const isApproved = item.Status === 'Approved' || isAllocated;
  const isPotential = reconStatus === 'Potential' && !isApproved;

  const handleMatchPress = () => {
    if (isApproved) return;
    onConfirmMatch(item);
    onClose();
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <View style={styles.modalBackdrop}>
        <View
          style={[
            styles.cardContainer,
            {
              backgroundColor: isDark ? colors.surface : '#ffffff',
              borderColor: colors.border,
            },
          ]}
        >
          {/* Header */}
          <View
            style={[
              styles.headerRow,
              { borderBottomColor: colors.border },
            ]}
          >
            <View style={styles.headerTitleCol}>
              <Text style={[styles.headerTitle, { color: colors.text }]}>
                Reconciliation Analysis
              </Text>
              <Text
                style={[styles.headerSubtitle, { color: colors.textSecondary }]}
                numberOfLines={1}
              >
                {item.ItemCode || item.ModelNo || 'Packing Item'}
              </Text>
            </View>

            <TouchableOpacity
              onPress={onClose}
              style={styles.closeBtn}
              activeOpacity={0.7}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            >
              <MaterialCommunityIcons
                name="close"
                size={22}
                color={colors.textSecondary}
              />
            </TouchableOpacity>
          </View>

          {/* Scrollable Content */}
          <ScrollView
            style={styles.scrollArea}
            contentContainerStyle={styles.scrollContent}
            showsVerticalScrollIndicator={false}
          >
            {/* 1. ISSUES SECTION (Exact 1:1 Web Screenshot) */}
            {analysis.issues.length > 0 && (
              <View style={styles.sectionBlock}>
                <Text style={styles.sectionHeaderTitle}>
                  {`ISSUES (${analysis.issues.length})`}
                </Text>
                <View style={styles.issuesList}>
                  {analysis.issues.map((issue, idx) => (
                    <View
                      key={idx}
                      style={[
                        styles.issueCard,
                        {
                          backgroundColor: isDark
                            ? 'rgba(245, 158, 11, 0.12)'
                            : '#fffbeb',
                          borderColor: isDark
                            ? 'rgba(245, 158, 11, 0.35)'
                            : '#fde68a',
                        },
                      ]}
                    >
                      <View style={styles.issueTitleRow}>
                        <MaterialCommunityIcons
                          name="alert"
                          size={15}
                          color="#d97706"
                        />
                        <Text style={styles.issueTitleText}>
                          {issue.title}
                        </Text>
                      </View>

                      <View style={styles.issueDiffBody}>
                        <View style={styles.diffLine}>
                          <Text
                            style={[
                              styles.diffLabel,
                              { color: colors.textSecondary },
                            ]}
                          >
                            Packing list:{' '}
                          </Text>
                          <Text
                            style={[styles.diffVal, { color: colors.text }]}
                          >
                            {issue.plValue}
                          </Text>
                        </View>

                        <View style={styles.diffLine}>
                          <Text
                            style={[
                              styles.diffLabel,
                              { color: colors.textSecondary },
                            ]}
                          >
                            {`Order ${analysis.orderCode}: `}
                          </Text>
                          <Text
                            style={[styles.diffVal, { color: colors.text }]}
                          >
                            {issue.orderValue}
                          </Text>
                        </View>
                      </View>
                    </View>
                  ))}
                </View>
              </View>
            )}

            {/* 2. CHECKS PASSED SECTION (Exact 1:1 Web Screenshot) */}
            {analysis.passed.length > 0 && (
              <View style={styles.sectionBlock}>
                <Text style={styles.sectionHeaderTitle}>
                  {`CHECKS PASSED (${analysis.passed.length})`}
                </Text>
                <View
                  style={[
                    styles.passedBox,
                    {
                      backgroundColor: isDark
                        ? 'rgba(255, 255, 255, 0.03)'
                        : '#f8fafc',
                      borderColor: colors.border,
                    },
                  ]}
                >
                  {analysis.passed.map((chk, idx) => (
                    <View
                      key={idx}
                      style={[
                        styles.passedRow,
                        idx > 0 && {
                          borderTopWidth: StyleSheet.hairlineWidth,
                          borderTopColor: colors.border,
                        },
                      ]}
                    >
                      <View style={styles.passedLabelCol}>
                        <Text style={styles.checkMark}>✓</Text>
                        <Text
                          style={[
                            styles.passedLabel,
                            { color: colors.textSecondary },
                          ]}
                        >
                          {chk.label}
                        </Text>
                      </View>

                      <Text
                        style={[
                          styles.passedValue,
                          { color: colors.text },
                        ]}
                        numberOfLines={1}
                      >
                        {chk.value}
                      </Text>
                    </View>
                  ))}
                </View>
              </View>
            )}

            {/* 3. Matched To Bar */}
            <View
              style={[
                styles.matchedToBar,
                {
                  backgroundColor: isDark
                    ? 'rgba(255, 255, 255, 0.04)'
                    : '#f1f5f9',
                  borderColor: colors.border,
                },
              ]}
            >
              <Text
                style={[
                  styles.matchedToLabel,
                  { color: colors.textSecondary },
                ]}
              >
                Matched to:
              </Text>
              <Text
                style={[styles.matchedToValue, { color: colors.text }]}
                numberOfLines={1}
              >
                {`${analysis.modelCode} · ${analysis.orderCode}`}
              </Text>
            </View>
          </ScrollView>

          {/* Footer Action Bar: Status: Potential & Match Button */}
          <View
            style={[
              styles.footerRow,
              { borderTopColor: colors.border },
            ]}
          >
            <View style={styles.statusCol}>
              <Text
                style={[
                  styles.statusText,
                  {
                    color: isPotential
                      ? '#d97706'
                      : reconStatus === 'Matched'
                      ? '#059669'
                      : colors.textTertiary,
                  },
                ]}
              >
                {`Status: ${reconStatus}`}
              </Text>
            </View>

            <View style={styles.actionsCol}>
              {isPotential && (
                <TouchableOpacity
                  onPress={handleMatchPress}
                  style={styles.matchBtn}
                  activeOpacity={0.8}
                >
                  <MaterialCommunityIcons
                    name="check-circle"
                    size={16}
                    color="#ffffff"
                  />
                  <Text style={styles.matchBtnText}>Match</Text>
                </TouchableOpacity>
              )}

              <TouchableOpacity
                onPress={onClose}
                style={[
                  styles.closeActionBtn,
                  { borderColor: colors.border },
                ]}
                activeOpacity={0.7}
              >
                <Text
                  style={[
                    styles.closeActionBtnText,
                    { color: colors.textSecondary },
                  ]}
                >
                  Close
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  cardContainer: {
    width: '100%',
    maxWidth: 380,
    borderRadius: 12,
    borderWidth: 1,
    overflow: 'hidden',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 10,
    elevation: 8,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerTitleCol: {
    flex: 1,
  },
  headerTitle: {
    fontSize: 14.5,
    fontFamily: 'Inter-Bold',
  },
  headerSubtitle: {
    fontSize: 11.5,
    fontFamily: 'Inter-Regular',
    marginTop: 1,
  },
  closeBtn: {
    padding: 2,
  },
  scrollArea: {
    maxHeight: 380,
  },
  scrollContent: {
    padding: 14,
    gap: 12,
  },
  sectionBlock: {
    gap: 6,
  },
  sectionHeaderTitle: {
    fontSize: 10.5,
    fontFamily: 'Inter-Bold',
    color: '#64748b',
    letterSpacing: 0.5,
  },
  issuesList: {
    gap: 8,
  },
  issueCard: {
    borderRadius: 8,
    borderWidth: 1,
    padding: 10,
    gap: 6,
  },
  issueTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  issueTitleText: {
    fontSize: 12,
    fontFamily: 'Inter-Bold',
    color: '#b45309',
  },
  issueDiffBody: {
    paddingLeft: 18,
    gap: 2,
  },
  diffLine: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  diffLabel: {
    fontSize: 11,
    fontFamily: 'Inter-Regular',
  },
  diffVal: {
    fontSize: 11,
    fontFamily: 'Inter-Bold',
  },
  passedBox: {
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  passedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 7,
    paddingHorizontal: 10,
  },
  passedLabelCol: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  checkMark: {
    fontSize: 13,
    color: '#059669',
    fontWeight: 'bold',
  },
  passedLabel: {
    fontSize: 11.5,
    fontFamily: 'Inter-Medium',
  },
  passedValue: {
    fontSize: 11.5,
    fontFamily: 'Inter-SemiBold',
    maxWidth: 160,
  },
  matchedToBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
  },
  matchedToLabel: {
    fontSize: 11.5,
    fontFamily: 'Inter-Medium',
  },
  matchedToValue: {
    fontSize: 12,
    fontFamily: 'Inter-Bold',
  },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  statusCol: {
    flex: 1,
  },
  statusText: {
    fontSize: 12,
    fontFamily: 'Inter-Bold',
  },
  actionsCol: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  matchBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#059669',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 6,
    gap: 4,
  },
  matchBtnText: {
    color: '#ffffff',
    fontSize: 12,
    fontFamily: 'Inter-Bold',
  },
  closeActionBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 6,
    borderWidth: 1,
  },
  closeActionBtnText: {
    fontSize: 12,
    fontFamily: 'Inter-Medium',
  },
});
