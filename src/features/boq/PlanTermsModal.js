import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  Modal,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  KeyboardAvoidingView,
  Platform,
  Pressable,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAppTheme } from '../../theme/ThemeContext';
import { AppTextInput, AppButton, showToast } from '../../common/components';
import layoutPlanService from '../../api/layoutPlanService';
import { furnitureBudget, formatIndian } from './boqReviewUtils';

function parseOpt(raw) {
  if (raw === null || raw === undefined) return null;
  const cleaned = String(raw).replace(/,/g, '').trim();
  if (cleaned === '') return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : NaN;
}

export default function PlanTermsModal({ visible, plan, onClose, onSaved }) {
  const { colors } = useAppTheme();
  const insets = useSafeAreaInsets();
  const [budgetText, setBudgetText] = useState('');
  const [serviceText, setServiceText] = useState('');
  const [logisticsText, setLogisticsText] = useState('');
  const [conversionText, setConversionText] = useState('');
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!visible || !plan) return;
    setBudgetText(
      plan.BudgetAmount === null || plan.BudgetAmount === undefined
        ? ''
        : String(Number(plan.BudgetAmount))
    );
    setServiceText(
      plan.ServiceChargePercent === null || plan.ServiceChargePercent === undefined
        ? ''
        : String(Number(plan.ServiceChargePercent))
    );
    setLogisticsText(
      plan.LogisticsPercent === null || plan.LogisticsPercent === undefined
        ? ''
        : String(Number(plan.LogisticsPercent))
    );
    setConversionText(
      plan.ConversionRate === null || plan.ConversionRate === undefined
        ? ''
        : String(Number(plan.ConversionRate))
    );
    setErrors({});
  }, [visible, plan]);

  const bNum = parseOpt(budgetText);
  const sNum = parseOpt(serviceText);
  const lNum = parseOpt(logisticsText);
  const furnLeft =
    bNum !== null &&
    !Number.isNaN(bNum) &&
    bNum > 0 &&
    (sNum || 0) >= 0 &&
    (lNum || 0) >= 0 &&
    (sNum || 0) + (lNum || 0) <= 100
      ? furnitureBudget(bNum, sNum || 0, lNum || 0)
      : null;

  const handleSave = async () => {
    const errs = {};
    const bVal = parseOpt(budgetText);
    if (bVal !== null && (Number.isNaN(bVal) || bVal < 1)) {
      errs.budget = 'The budget must be above 0, or leave it empty';
    }
    const sVal = parseOpt(serviceText);
    if (sVal !== null && (Number.isNaN(sVal) || sVal < 0 || sVal > 100)) {
      errs.service = 'Must be between 0 and 100';
    }
    const lVal = parseOpt(logisticsText);
    if (lVal !== null && (Number.isNaN(lVal) || lVal < 0 || lVal > 100)) {
      errs.logistics = 'Must be between 0 and 100';
    } else if ((sVal || 0) + (lVal || 0) > 100) {
      errs.logistics = 'Together with the service charge it may not pass 100%';
    }
    const cVal = parseOpt(conversionText);
    if (cVal !== null && (Number.isNaN(cVal) || cVal <= 0)) {
      errs.conversion = 'The rate must be above 0, or leave it empty';
    }

    setErrors(errs);
    if (Object.keys(errs).length > 0) return;

    setSaving(true);
    try {
      await layoutPlanService.updateTerms(plan.LayoutPlanId, {
        BudgetAmount: bVal ?? null,
        ServiceChargePercent: sVal ?? null,
        LogisticsPercent: lVal ?? null,
        ConversionRate: cVal ?? null,
      });
      showToast.success('Budget and charges saved');
      onClose?.();
      onSaved?.();
    } catch (err) {
      showToast.error(err?.response?.data?.message || err?.message || 'Could not save');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      visible={visible}
      transparent
      statusBarTranslucent
      animationType="slide"
      onRequestClose={() => !saving && onClose?.()}
    >
      <KeyboardAvoidingView
        style={[styles.backdrop, { backgroundColor: colors.backdrop }]}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <Pressable style={styles.flex1} onPress={() => !saving && onClose?.()} />

        <View
          style={[
            styles.sheetCard,
            {
              backgroundColor: colors.surface,
              borderColor: colors.border,
              paddingBottom: Math.max(insets.bottom, 16) + 8,
            },
          ]}
        >
          <View style={[styles.handle, { backgroundColor: colors.borderSecondary }]} />

          <View style={[styles.header, { borderBottomColor: colors.border }]}>
            <Text style={[styles.headerTitle, { color: colors.text }]}>Budget and charges</Text>
            <TouchableOpacity
              onPress={() => !saving && onClose?.()}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              activeOpacity={0.7}
            >
              <MaterialCommunityIcons name="close" size={22} color={colors.textSecondary} />
            </TouchableOpacity>
          </View>

          <ScrollView
            bounces={false}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.body}
          >
            <AppTextInput
              label="Budget (leave empty for no budget)"
              value={budgetText}
              onChangeText={(t) => {
                setBudgetText(t);
                setErrors((p) => ({ ...p, budget: undefined }));
              }}
              placeholder="No budget"
              keyboardType="decimal-pad"
              disabled={saving}
              error={errors.budget}
            />

            <View style={styles.twoCol}>
              <View style={styles.flex1}>
                <AppTextInput
                  label="Service charge"
                  value={serviceText}
                  onChangeText={(t) => {
                    setServiceText(t);
                    setErrors((p) => ({ ...p, service: undefined, logistics: undefined }));
                  }}
                  placeholder="Not decided"
                  keyboardType="decimal-pad"
                  disabled={saving}
                  error={errors.service}
                  rightAccessory={
                    <Text style={[styles.suffix, { color: colors.textSecondary }]}>%</Text>
                  }
                />
              </View>
              <View style={styles.flex1}>
                <AppTextInput
                  label="Logistics charge"
                  value={logisticsText}
                  onChangeText={(t) => {
                    setLogisticsText(t);
                    setErrors((p) => ({ ...p, logistics: undefined }));
                  }}
                  placeholder="Not decided"
                  keyboardType="decimal-pad"
                  disabled={saving}
                  error={errors.logistics}
                  rightAccessory={
                    <Text style={[styles.suffix, { color: colors.textSecondary }]}>%</Text>
                  }
                />
              </View>
            </View>

            <AppTextInput
              label="Conversion rate (1 yuan = how many rupees)"
              value={conversionText}
              onChangeText={(t) => {
                setConversionText(t);
                setErrors((p) => ({ ...p, conversion: undefined }));
              }}
              placeholder="e.g. 15.4"
              keyboardType="decimal-pad"
              disabled={saving}
              error={errors.conversion}
              style={{ marginBottom: furnLeft !== null ? 10 : 4 }}
            />

            {furnLeft !== null && (
              <View
                style={[
                  styles.infoCard,
                  { backgroundColor: colors.infoLight, borderColor: colors.info },
                ]}
              >
                <Text style={[styles.infoTitle, { color: colors.info }]}>
                  Furniture budget: ₹ {formatIndian(furnLeft)}
                </Text>
                <Text style={[styles.infoSub, { color: colors.textSecondary }]}>
                  The budget minus the service charge and the logistics charge.
                </Text>
              </View>
            )}
          </ScrollView>

          <View style={[styles.footer, { borderTopColor: colors.border }]}>
            <AppButton
              title="Cancel"
              variant="outline"
              onPress={() => !saving && onClose?.()}
              disabled={saving}
              style={styles.flex1}
            />
            <AppButton
              title="Save"
              variant="primary"
              loading={saving}
              onPress={handleSave}
              style={styles.flex1}
            />
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex1: { flex: 1 },
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.42)',
    justifyContent: 'flex-end',
  },
  sheetCard: {
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderWidth: 1,
    maxHeight: '85%',
  },
  handle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    alignSelf: 'center',
    marginTop: 10,
    marginBottom: 4,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
  },
  headerTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  body: {
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 12,
  },
  twoCol: {
    flexDirection: 'row',
    gap: 10,
  },
  suffix: {
    fontSize: 13,
    fontWeight: '600',
    paddingHorizontal: 10,
  },
  infoCard: {
    borderWidth: 1,
    borderRadius: 10,
    padding: 10,
    marginBottom: 4,
  },
  infoTitle: {
    fontSize: 13,
    fontWeight: '700',
  },
  infoSub: {
    fontSize: 11,
    marginTop: 2,
  },
  footer: {
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: 16,
    paddingTop: 12,
    borderTopWidth: 1,
  },
});
