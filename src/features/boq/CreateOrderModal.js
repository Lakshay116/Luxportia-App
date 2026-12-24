import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  Modal,
  Pressable,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAppTheme } from '../../theme/ThemeContext';
import { AppButton, AppTextInput, AppDropdownInput, showToast } from '../../common/components';
import layoutPlanService from '../../api/layoutPlanService';
import customerService from '../../api/customerService';

/**
 * Content-height Bottom Sheet for "Create Order" (1:1 with Web CreateOrderModal.js).
 */
export default function CreateOrderModal({ visible, plan, missing = [], onClose, onCreated }) {
  const { colors, typography } = useAppTheme();
  const insets = useSafeAreaInsets();
  const [customerId, setCustomerId] = useState(null);
  const [projectName, setProjectName] = useState('');
  const [customers, setCustomers] = useState([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setCustomerId(null);
    setProjectName('');
    if (!plan?.Customer) {
      customerService
        .getAll()
        .then((res) => {
          const list = Array.isArray(res) ? res : res?.data || [];
          setCustomers(list);
        })
        .catch(() => {});
    }
  }, [visible, plan?.Customer]);

  const handleCreate = async () => {
    if (busy || !plan) return;
    const data = {};
    if (!plan.Customer) {
      if (!customerId) {
        showToast.warning('Choose the customer this order is for.');
        return;
      }
      data.CustomerId = customerId;
    }
    if (projectName.trim()) {
      data.ProjectName = projectName.trim();
    }
    setBusy(true);
    try {
      const result = await layoutPlanService.createOrderFromPlan(plan.LayoutPlanId, data);
      showToast.success(`Order ${result?.OrderCode || ''} created as draft`);
      onCreated?.(result);
    } catch (err) {
      showToast.error(err?.response?.data?.message || err?.message || 'Could not create the order');
    } finally {
      setBusy(false);
    }
  };

  const customerOptions = customers.map((c) => ({
    value: c.CustomerId,
    label: `${c.CustomerName}${c.CustomerType ? ` · ${c.CustomerType}` : ''}`,
  }));

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={busy ? undefined : onClose}
    >
      <KeyboardAvoidingView
        style={[styles.backdrop, { backgroundColor: colors.backdrop }]}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <Pressable style={styles.flex1} onPress={busy ? undefined : onClose} />
        <View
          style={[
            styles.sheet,
            {
              backgroundColor: colors.surface,
              borderColor: colors.border,
              paddingBottom: Math.max(insets.bottom, 16) + 8,
            },
          ]}
        >
          <View style={[styles.handle, { backgroundColor: colors.borderSecondary }]} />

          <View style={[styles.header, { borderBottomColor: colors.border }]}>
            <Text style={[styles.title, { color: colors.text, fontFamily: typography?.bold }]}>
              Create an order
            </Text>
            <TouchableOpacity
              onPress={busy ? undefined : onClose}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            >
              <MaterialCommunityIcons name="close" size={22} color={colors.textSecondary} />
            </TouchableOpacity>
          </View>

          <ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.body}
            keyboardShouldPersistTaps="handled"
          >
            <Text style={[styles.desc, { color: colors.textSecondary }]}>
              A draft order is made from what is chosen now: the finalized items, and the AI
              suggestion where nothing is finalized. Anything else (shipment date, remarks) can be
              filled in later in Orders.
            </Text>

            {plan?.Customer ? (
              <View
                style={[
                  styles.infoBox,
                  { backgroundColor: colors.surfaceSecondary, borderColor: colors.border },
                ]}
              >
                <View style={styles.infoRow}>
                  <Text style={[styles.infoLabel, { color: colors.textTertiary }]}>Customer</Text>
                  <Text style={[styles.infoVal, { color: colors.text }]}>
                    {plan.Customer.CustomerName}
                  </Text>
                </View>
                {plan.Architect ? (
                  <View style={styles.infoRow}>
                    <Text style={[styles.infoLabel, { color: colors.textTertiary }]}>Architect</Text>
                    <Text style={[styles.infoVal, { color: colors.text }]}>
                      {plan.Architect.Name}
                    </Text>
                  </View>
                ) : null}
              </View>
            ) : (
              <View style={styles.fieldWrap}>
                <AppDropdownInput
                  label="Customer"
                  placeholder="Choose the customer"
                  value={customerId}
                  onChange={setCustomerId}
                  options={customerOptions}
                />
              </View>
            )}

            <View style={styles.fieldWrap}>
              <AppTextInput
                label="Project name (optional)"
                placeholder={plan?.ProjectName || 'Plan name is used if left empty'}
                value={projectName}
                onChangeText={setProjectName}
                maxLength={255}
              />
            </View>

            {missing.length > 0 && (
              <View
                style={[
                  styles.warnBox,
                  { backgroundColor: colors.warningLight, borderColor: colors.warning },
                ]}
              >
                <Text style={[styles.warnTitle, { color: colors.warning }]}>
                  {missing.length} furniture line{missing.length === 1 ? ' has' : 's have'} no item
                  and will not be in the order
                </Text>
                {missing.slice(0, 5).map((g) => (
                  <Text key={g.GroupKey} style={[styles.warnItem, { color: colors.text }]}>
                    • {g.Kind}
                    {g.Quantity > 1 ? ` ×${g.Quantity}` : ''}{' '}
                    <Text style={{ color: colors.textSecondary }}>
                      ({(g.Rooms || [])[0] || g.Room?.Name || 'Room'})
                    </Text>
                  </Text>
                ))}
                {missing.length > 5 && (
                  <Text style={[styles.warnItem, { color: colors.textSecondary }]}>
                    and {missing.length - 5} more
                  </Text>
                )}
              </View>
            )}
          </ScrollView>

          <View style={[styles.footer, { borderTopColor: colors.border }]}>
            <AppButton
              title="Cancel"
              variant="secondary"
              disabled={busy}
              onPress={onClose}
              style={styles.flex1}
            />
            <AppButton
              title="Create order"
              variant="primary"
              loading={busy}
              disabled={busy}
              onPress={handleCreate}
              style={styles.flex1}
            />
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'flex-end',
  },
  flex1: { flex: 1 },
  sheet: {
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderTopWidth: 1,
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
  title: {
    fontSize: 16,
    fontWeight: '700',
  },
  body: {
    padding: 16,
    gap: 12,
  },
  desc: {
    fontSize: 12.5,
    lineHeight: 18,
  },
  infoBox: {
    borderWidth: 1,
    borderRadius: 10,
    padding: 12,
    gap: 6,
  },
  infoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  infoLabel: {
    fontSize: 12,
  },
  infoVal: {
    fontSize: 13,
    fontWeight: '700',
  },
  fieldWrap: {
    marginTop: 2,
  },
  warnBox: {
    borderWidth: 1,
    borderRadius: 10,
    padding: 10,
    gap: 4,
  },
  warnTitle: {
    fontSize: 12,
    fontWeight: '700',
    marginBottom: 2,
  },
  warnItem: {
    fontSize: 12,
    lineHeight: 17,
  },
  footer: {
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: 16,
    paddingTop: 12,
    borderTopWidth: 1,
  },
});
