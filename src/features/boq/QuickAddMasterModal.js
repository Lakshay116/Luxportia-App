import React, { useEffect, useState } from 'react';
import { Modal, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAppTheme } from '../../theme/ThemeContext';
import { AppButton, AppDropdownInput, AppTextInput, showToast } from '../../common/components';
import { layoutPlanService } from '../../api/layoutPlanService';
import { factoryService } from '../../api/factoryService';

/**
 * Shared quick "Add to Item Master" modal used by both Workspace (reference pieces / photo flow)
 * and Match Screen (Add / Replace / Add Extra from photo).
 */
export default function QuickAddMasterModal({
  visible,
  initialDraft = null,
  factories: externalFactories = null,
  onClose,
  onCreated,
}) {
  const { colors } = useAppTheme();
  const [factories, setFactories] = useState(externalFactories || []);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    ItemCode: '',
    ItemName: '',
    FactoryId: null,
    MRP: '',
    DimensionLength: '',
    DimensionWidth: '',
    DimensionHeight: '',
    ImageUrl: '',
  });

  useEffect(() => {
    if (Array.isArray(externalFactories) && externalFactories.length > 0) {
      setFactories(externalFactories);
      return;
    }
    if (!visible || factories.length > 0) return;
    factoryService
      .getAll()
      .then((res) => {
        const list = Array.isArray(res) ? res : res?.data || [];
        setFactories(list);
      })
      .catch(() => {});
  }, [visible, externalFactories, factories.length]);

  useEffect(() => {
    if (!visible || !initialDraft) return;
    const autoCode = initialDraft.ItemCode || `ITM-${Math.floor(100000 + Math.random() * 900000)}`;
    setForm({
      ItemCode: autoCode,
      ItemName: initialDraft.ItemName || '',
      FactoryId: initialDraft.FactoryId || factories[0]?.FactoryId || null,
      MRP: initialDraft.MRP ? String(initialDraft.MRP) : '',
      DimensionLength: initialDraft.DimensionLength ? String(initialDraft.DimensionLength) : '',
      DimensionWidth: initialDraft.DimensionWidth ? String(initialDraft.DimensionWidth) : '',
      DimensionHeight: initialDraft.DimensionHeight ? String(initialDraft.DimensionHeight) : '',
      ImageUrl: initialDraft.ImageUrl || '',
    });
  }, [visible, initialDraft]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (visible && !form.FactoryId && factories[0]?.FactoryId) {
      setForm((prev) => ({ ...prev, FactoryId: factories[0].FactoryId }));
    }
  }, [visible, factories, form.FactoryId]);

  const handleSave = async () => {
    const code = String(form.ItemCode || '').trim();
    const name = String(form.ItemName || '').trim();
    if (!code || !name) {
      showToast.warning('Item Code and Item Name are required');
      return;
    }
    if (!form.FactoryId) {
      showToast.warning('Please select a Factory');
      return;
    }
    setSaving(true);
    try {
      const dL = form.DimensionLength ? Number(form.DimensionLength) : null;
      const dW = form.DimensionWidth ? Number(form.DimensionWidth) : null;
      const dH = form.DimensionHeight ? Number(form.DimensionHeight) : null;
      const dimText = [dL, dW, dH].filter((v) => v && v > 0).join('*') || null;
      const created = await layoutPlanService.createRoomVizItem({
        ItemCode: code,
        ItemName: name,
        ModelNo: code,
        FactoryId: form.FactoryId,
        MRP: Number(form.MRP) || 0,
        Dimension: dimText,
        DimensionLength: dL,
        DimensionWidth: dW,
        DimensionHeight: dH,
        ImageUrl: form.ImageUrl || null,
        ItemImages: form.ImageUrl ? [{ url: form.ImageUrl, isPrimary: true }] : [],
      });
      if (!created?.ItemId) {
        throw new Error('Could not create Item Master record');
      }
      showToast.success(`${created.ItemName || name} saved to Item Master`);
      onClose?.();
      await onCreated?.(created, { dL, dW, dH });
    } catch (err) {
      showToast.error(err?.response?.data?.message || err?.message || 'Failed to save item');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      visible={Boolean(visible)}
      transparent
      animationType="slide"
      onRequestClose={() => !saving && onClose?.()}
    >
      <View style={[styles.backdrop, { backgroundColor: colors.backdrop }]}>
        <View style={[styles.sheet, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <View style={[styles.header, { borderBottomColor: colors.border }]}>
            <Text style={[styles.title, { color: colors.text }]}>Add to Item Master</Text>
            <TouchableOpacity disabled={saving} onPress={onClose} hitSlop={8}>
              <Ionicons name="close" size={22} color={colors.textSecondary} />
            </TouchableOpacity>
          </View>
          <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
            <AppTextInput
              label="Item Code *"
              value={form.ItemCode}
              onChangeText={(t) => setForm((m) => ({ ...m, ItemCode: t }))}
              placeholder="e.g. ITM-100234"
            />
            <AppTextInput
              label="Item Name *"
              value={form.ItemName}
              onChangeText={(t) => setForm((m) => ({ ...m, ItemName: t }))}
              placeholder="e.g. Dining Chair"
            />
            <AppDropdownInput
              label="Factory *"
              value={form.FactoryId}
              options={factories.map((f) => ({
                value: f.FactoryId,
                label: `${f.FactoryName}${f.Currency ? ` (${f.Currency})` : ''}`,
              }))}
              onSelect={(val) => setForm((m) => ({ ...m, FactoryId: val }))}
              placeholder="Select factory"
              searchable={true}
            />
            <AppTextInput
              label="MRP"
              value={form.MRP}
              onChangeText={(t) => setForm((m) => ({ ...m, MRP: t }))}
              keyboardType="decimal-pad"
              placeholder="e.g. 2400"
            />
            <View style={styles.dimsRow}>
              <View style={styles.flex1}>
                <AppTextInput
                  label="L (mm)"
                  value={form.DimensionLength}
                  onChangeText={(t) => setForm((m) => ({ ...m, DimensionLength: t }))}
                  keyboardType="numeric"
                />
              </View>
              <View style={styles.flex1}>
                <AppTextInput
                  label="W (mm)"
                  value={form.DimensionWidth}
                  onChangeText={(t) => setForm((m) => ({ ...m, DimensionWidth: t }))}
                  keyboardType="numeric"
                />
              </View>
              <View style={styles.flex1}>
                <AppTextInput
                  label="H (mm)"
                  value={form.DimensionHeight}
                  onChangeText={(t) => setForm((m) => ({ ...m, DimensionHeight: t }))}
                  keyboardType="numeric"
                />
              </View>
            </View>
            <View style={styles.footer}>
              <AppButton
                title="Cancel"
                variant="outline"
                disabled={saving}
                onPress={onClose}
                style={styles.flex1}
              />
              <AppButton
                title="Save to Item Master"
                variant="primary"
                loading={saving}
                disabled={saving}
                onPress={handleSave}
                style={styles.flex1}
              />
            </View>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  sheet: {
    maxHeight: '85%',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderTopWidth: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
  },
  title: {
    fontSize: 16,
    fontWeight: '700',
  },
  body: {
    padding: 14,
    gap: 10,
  },
  dimsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  flex1: {
    flex: 1,
  },
  footer: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 8,
  },
});
