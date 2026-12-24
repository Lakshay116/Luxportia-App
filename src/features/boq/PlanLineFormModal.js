import React, { useState, useEffect, useMemo } from 'react';
import {
  View,
  Text,
  Modal,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  KeyboardAvoidingView,
  Platform,
  FlatList,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAppTheme } from '../../theme/ThemeContext';
import {
  AppTextInput,
  AppDropdownInput,
  AppButton,
  showToast,
  showConfirm,
} from '../../common/components';
import layoutPlanService from '../../api/layoutPlanService';
import { SHAPES } from './boqReviewUtils';

const NEW_ROOM = '__new_room__';

export default function PlanLineFormModal({ route, navigation }) {
  const {
    planId,
    mode = 'add', // 'add' | 'edit' | 'include'
    initialDraft = {},
    line = null,
    roomChoices = [],
    sheetLabel = '',
    activeSheetId = null,
    catalogNames = [],
  } = route?.params || {};

  const { colors } = useAppTheme();
  const insets = useSafeAreaInsets();

  const [draft, setDraft] = useState({
    Label: initialDraft?.Label || '',
    CatalogNames: Array.isArray(initialDraft?.CatalogNames) ? initialDraft.CatalogNames : [],
    SizeText: initialDraft?.SizeText || '',
    Quantity: initialDraft?.Quantity || 1,
    Shape: initialDraft?.Shape || null,
    LayoutRoomId: initialDraft?.LayoutRoomId ?? null,
    NewRoom: '',
    MarkerX: initialDraft?.MarkerX,
    MarkerY: initialDraft?.MarkerY,
  });
  const [saving, setSaving] = useState(false);
  const [catalogPickerOpen, setCatalogPickerOpen] = useState(false);
  const [catalogSearch, setCatalogSearch] = useState('');

  const handleDeleteLine = () => {
    if (!line?.LayoutLineId || saving) return;
    showConfirm({
      title: 'Remove item?',
      message: `Remove "${line.Label}" from the furniture list?`,
      confirmText: 'Remove',
      onConfirm: async () => {
        setSaving(true);
        try {
          await layoutPlanService.excludeLine(line.LayoutLineId);
          showToast.success('Removed from the list');
          navigation?.goBack?.();
        } catch (err) {
          showToast.error(err?.response?.data?.message || err?.message || 'Could not remove item');
        } finally {
          setSaving(false);
        }
      },
    });
  };

  useEffect(() => {
    const screenTitle =
      mode === 'add'
        ? 'Add an item'
        : mode === 'include'
          ? `Use "${line?.Label || ''}" as furniture`
          : 'Edit item';
    navigation?.setOptions?.({
      title: screenTitle,
      gestureEnabled: !saving,
      headerBackVisible: !saving,
      headerRight:
        mode === 'edit' && line?.LayoutLineId
          ? () => (
              <TouchableOpacity
                onPress={handleDeleteLine}
                disabled={saving}
                style={{ padding: 6, opacity: saving ? 0.45 : 1 }}
                activeOpacity={0.7}
              >
                <MaterialCommunityIcons
                  name="trash-can-outline"
                  size={21}
                  color={colors.error}
                />
              </TouchableOpacity>
            )
          : undefined,
    });
  }, [navigation, mode, line?.LayoutLineId, line?.Label, saving, colors.error]);

  const roomOptions = useMemo(
    () => [
      ...roomChoices.map((r) => ({ value: r.LayoutRoomId, label: r.Name })),
      { value: NEW_ROOM, label: '+ New room...' },
    ],
    [roomChoices]
  );

  const shapeOptions = useMemo(
    () => SHAPES.map((s) => ({ value: s, label: s })),
    []
  );

  const filteredCatalog = useMemo(() => {
    const q = catalogSearch.trim().toLowerCase();
    const list = Array.isArray(catalogNames) ? catalogNames : [];
    if (!q) return list;
    return list.filter((n) => String(n.Name || '').toLowerCase().includes(q));
  }, [catalogNames, catalogSearch]);

  const toggleCatalogName = (name) => {
    setDraft((prev) => {
      const cur = Array.isArray(prev.CatalogNames) ? prev.CatalogNames : [];
      const exists = cur.includes(name);
      return {
        ...prev,
        CatalogNames: exists ? cur.filter((x) => x !== name) : [...cur, name],
      };
    });
  };

  const canSubmit = String(draft.Label || '').trim().length > 0 && !saving;

  const handleSave = async () => {
    if (!canSubmit) return;
    const trimmedLabel = String(draft.Label || '').trim();
    const qty = Math.max(1, Number(draft.Quantity) || 1);

    setSaving(true);
    try {
      let resolvedRoomId = draft.LayoutRoomId;
      if (resolvedRoomId === NEW_ROOM) {
        const newRoomName = String(draft.NewRoom || '').trim();
        if (!newRoomName) {
          showToast.warning('Type a name for the new room.');
          setSaving(false);
          return;
        }
        const targetSheetId =
          mode === 'add' ? activeSheetId || null : line?.LayoutSheetId ?? activeSheetId ?? null;
        const createdRoom = await layoutPlanService.makeRoom(planId, targetSheetId, newRoomName);
        resolvedRoomId = createdRoom?.LayoutRoomId ?? null;
      }

      if (mode === 'add') {
        await layoutPlanService.createLine({
          LayoutPlanId: planId,
          Label: trimmedLabel,
          CatalogNames: draft.CatalogNames || [],
          SizeText: draft.SizeText || null,
          Quantity: qty,
          ...(draft.Shape ? { Shape: draft.Shape } : {}),
          ...(resolvedRoomId
            ? { LayoutRoomId: resolvedRoomId }
            : activeSheetId
              ? { LayoutSheetId: activeSheetId }
              : {}),
          ...(typeof draft.MarkerX === 'number' ? { MarkerX: draft.MarkerX } : {}),
          ...(typeof draft.MarkerY === 'number' ? { MarkerY: draft.MarkerY } : {}),
        });
        showToast.success('Item added');
      } else if (line) {
        const patch = {};
        if (trimmedLabel !== line.Label) patch.Label = trimmedLabel;
        if (
          JSON.stringify([...(draft.CatalogNames || [])].sort()) !==
            JSON.stringify([...(line.CatalogNames || [])].sort()) ||
          mode === 'include'
        ) {
          patch.CatalogNames = draft.CatalogNames || [];
        }
        if ((draft.SizeText || '') !== (line.SizeText || '')) {
          patch.SizeText = draft.SizeText || null;
        }
        if (qty !== line.Quantity) patch.Quantity = qty;
        if (draft.Shape && draft.Shape !== line.Shape) patch.Shape = draft.Shape;
        if (resolvedRoomId && resolvedRoomId !== line.LayoutRoomId) {
          patch.LayoutRoomId = resolvedRoomId;
        }
        if (mode === 'include') patch.IsIncluded = true;
        if (Object.keys(patch).length > 0) {
          await layoutPlanService.updateLine(line.LayoutLineId, patch);
        }
        showToast.success('Saved');
      }
      navigation?.goBack?.();
    } catch (err) {
      showToast.error(err?.response?.data?.message || err?.message || 'Could not save');
    } finally {
      setSaving(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={[styles.root, { backgroundColor: colors.background }]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        style={styles.flex1}
        contentContainerStyle={styles.body}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <AppDropdownInput
          label={`Room${mode === 'add' && sheetLabel ? ` (on ${sheetLabel})` : ''}`}
          value={draft.LayoutRoomId}
          onSelect={(val) => setDraft((d) => ({ ...d, LayoutRoomId: val }))}
          options={roomOptions}
          placeholder="Select room"
          searchable={true}
          disabled={saving}
        />

        {draft.LayoutRoomId === NEW_ROOM && (
          <AppTextInput
            label="New room name *"
            value={draft.NewRoom || ''}
            onChangeText={(t) => setDraft((d) => ({ ...d, NewRoom: t }))}
            placeholder="e.g. Reception Lounge"
            maxLength={120}
            autoCapitalize="words"
            disabled={saving}
          />
        )}

        <AppTextInput
          label="Name on the plan *"
          value={draft.Label || ''}
          onChangeText={(t) => setDraft((d) => ({ ...d, Label: t }))}
          placeholder="e.g. Dining chair, Coffee table"
          maxLength={160}
          autoCapitalize="sentences"
          disabled={saving}
        />

        {/* Multi-select Catalog Names */}
        <View style={styles.fieldBlock}>
          <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>
            Can be bought as (catalog items)
          </Text>
          <TouchableOpacity
            onPress={() => !saving && setCatalogPickerOpen(true)}
            activeOpacity={0.75}
            style={[
              styles.multiTrigger,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            {draft.CatalogNames?.length > 0 ? (
              <View style={styles.chipsWrap}>
                {draft.CatalogNames.map((name) => (
                  <View
                    key={name}
                    style={[styles.chip, { backgroundColor: colors.primaryLight }]}
                  >
                    <Text style={[styles.chipText, { color: colors.primary }]}>{name}</Text>
                    <TouchableOpacity
                      onPress={() => toggleCatalogName(name)}
                      hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                    >
                      <MaterialCommunityIcons name="close" size={13} color={colors.primary} />
                    </TouchableOpacity>
                  </View>
                ))}
              </View>
            ) : (
              <Text style={[styles.placeholderText, { color: colors.textTertiary }]}>
                Tap to choose catalog items (optional)
              </Text>
            )}
          </TouchableOpacity>
        </View>

        <AppTextInput
          label="Size (as on the plan, e.g. 6'0&quot; x 6'6&quot; or 1800 x 900 mm)"
          value={draft.SizeText || ''}
          onChangeText={(t) => setDraft((d) => ({ ...d, SizeText: t }))}
          placeholder="Optional"
          maxLength={120}
          disabled={saving}
        />

        <View style={styles.twoCol}>
          <View style={styles.flex1}>
            <AppTextInput
              label="Quantity"
              value={String(draft.Quantity ?? '')}
              onChangeText={(t) => {
                const clean = t.replace(/[^0-9]/g, '');
                setDraft((d) => ({
                  ...d,
                  Quantity: clean === '' ? '' : Math.max(1, Math.min(1000, Number(clean))),
                }));
              }}
              keyboardType="number-pad"
              disabled={saving}
            />
          </View>
          <View style={styles.flex1}>
            <AppDropdownInput
              label="Shape"
              value={draft.Shape}
              onSelect={(val) => setDraft((d) => ({ ...d, Shape: val }))}
              options={shapeOptions}
              placeholder="Optional"
              searchable={false}
              disabled={saving}
            />
          </View>
        </View>
      </ScrollView>

      {/* Flush Full-Width Footer with Proper Safe-Area Bottom Padding */}
      <View
        style={[
          styles.footer,
          {
            backgroundColor: colors.surface,
            borderTopColor: colors.border,
            paddingBottom: Math.max(insets.bottom, 16) + 8,
          },
        ]}
      >
        <AppButton
          title="Cancel"
          variant="outline"
          onPress={() => !saving && navigation?.goBack?.()}
          disabled={saving}
          style={styles.flex1}
        />
        <AppButton
          title={mode === 'add' ? 'Add' : 'Save'}
          variant="primary"
          loading={saving}
          disabled={!canSubmit}
          onPress={handleSave}
          style={styles.flex1}
        />
      </View>

      {/* Searchable Multi-Select Catalog Picker */}
      <Modal
        visible={catalogPickerOpen}
        animationType="slide"
        onRequestClose={() => setCatalogPickerOpen(false)}
      >
        <SafeAreaView
          edges={['top', 'bottom']}
          style={[styles.root, { backgroundColor: colors.background }]}
        >
          <View
            style={[
              styles.pickerHeader,
              { backgroundColor: colors.surface, borderBottomColor: colors.border },
            ]}
          >
            <TouchableOpacity
              onPress={() => setCatalogPickerOpen(false)}
              style={styles.closeBtn}
            >
              <MaterialCommunityIcons name="close" size={22} color={colors.text} />
            </TouchableOpacity>
            <Text style={[styles.headerTitle, { color: colors.text }]}>
              Catalog Items ({draft.CatalogNames?.length || 0})
            </Text>
            <TouchableOpacity onPress={() => setCatalogPickerOpen(false)}>
              <Text style={[styles.doneLink, { color: colors.primary }]}>Done</Text>
            </TouchableOpacity>
          </View>

          <View style={[styles.pickerSearchBox, { borderBottomColor: colors.border }]}>
            <AppTextInput
              value={catalogSearch}
              onChangeText={setCatalogSearch}
              placeholder="Search catalog item types..."
              style={{ marginBottom: 0 }}
            />
          </View>

          <FlatList
            data={filteredCatalog}
            keyExtractor={(item) => String(item.Name)}
            keyboardShouldPersistTaps="handled"
            renderItem={({ item }) => {
              const selected = (draft.CatalogNames || []).includes(item.Name);
              return (
                <TouchableOpacity
                  onPress={() => toggleCatalogName(item.Name)}
                  activeOpacity={0.7}
                  style={[
                    styles.catalogRow,
                    {
                      borderBottomColor: colors.border,
                      backgroundColor: selected ? colors.primaryLight : colors.surface,
                    },
                  ]}
                >
                  <View style={styles.flex1}>
                    <Text
                      style={[
                        styles.catalogName,
                        { color: selected ? colors.primary : colors.text },
                      ]}
                    >
                      {item.Name}
                    </Text>
                    {item.Count !== undefined && (
                      <Text style={[styles.catalogCount, { color: colors.textTertiary }]}>
                        {item.Count} item{item.Count === 1 ? '' : 's'} in catalog
                      </Text>
                    )}
                  </View>
                  <MaterialCommunityIcons
                    name={selected ? 'checkbox-marked' : 'checkbox-blank-outline'}
                    size={22}
                    color={selected ? colors.primary : colors.textTertiary}
                  />
                </TouchableOpacity>
              );
            }}
          />
        </SafeAreaView>
      </Modal>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  flex1: { flex: 1 },
  body: {
    padding: 16,
    paddingBottom: 28,
  },
  fieldBlock: {
    marginBottom: 16,
  },
  fieldLabel: {
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 6,
  },
  multiTrigger: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    minHeight: 46,
    justifyContent: 'center',
  },
  placeholderText: {
    fontSize: 13,
  },
  chipsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
  },
  chipText: {
    fontSize: 12,
    fontWeight: '600',
  },
  twoCol: {
    flexDirection: 'row',
    gap: 10,
  },
  footer: {
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: 16,
    paddingTop: 12,
    borderTopWidth: 1,
  },
  pickerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderBottomWidth: 1,
  },
  closeBtn: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    flex: 1,
    fontSize: 16,
    fontWeight: '700',
    textAlign: 'center',
  },
  doneLink: {
    fontSize: 14,
    fontWeight: '700',
    paddingHorizontal: 6,
  },
  pickerSearchBox: {
    padding: 12,
    borderBottomWidth: 1,
  },
  catalogRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 13,
    borderBottomWidth: 1,
  },
  catalogName: {
    fontSize: 14,
    fontWeight: '600',
  },
  catalogCount: {
    fontSize: 11,
    marginTop: 2,
  },
});
