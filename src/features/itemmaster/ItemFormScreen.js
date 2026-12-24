import React, { useState, useEffect, useLayoutEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  TouchableOpacity,
  Alert,
  DeviceEventEmitter,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAppTheme } from '../../theme/ThemeContext';
import AppButton from '../../common/components/AppButton';
import AppTextInput from '../../common/components/AppTextInput';
import AppDropdownInput from '../../common/components/AppDropdownInput';
import AppAttachmentInput from '../../common/components/AppAttachmentInput';
import { showToast, showConfirm } from '../../common/components';
import itemService from '../../api/itemService';
import layoutPlanService from '../../api/layoutPlanService';
import factoryService from '../../api/factoryService';
import authService from '../../api/authService';
import { getCurrencySymbol, getCurrencyIcon } from '../../utils/currencyHelper';
import { getFormPermissions } from '../../utils/permissions';
import ItemImageUploader from './ItemImageUploader';

/**
 * Enterprise Item Master Form for Mobile
 * 1:1 Parity with Web's ItemMasterForm.js:
 * 1. Top dedicated interactive multi-image uploader area with primary cover selection
 * 2. Exact sequential field order matching web
 * 3. 3-part Dimension in mm (Length × Width × Height)
 * 4. 2-part Packing (Pc / Ctns)
 * 5. Full payload and validation parity
 */
export default function ItemFormScreen({
  route,
  navigation,
}) {
  const { colors, isDark } = useAppTheme();
  const editingItem = route?.params?.item || null;
  const initialDraft = route?.params?.initialDraft || null;
  const callbackId = route?.params?.callbackId || null;
  const isEditMode = Boolean(editingItem && editingItem.ItemId);

  // Form States - 1:1 Parity with Web
  const [itemImages, setItemImages] = useState([]);
  const [itemCode, setItemCode] = useState('');
  const [itemName, setItemName] = useState('');
  const [modelNo, setModelNo] = useState('');
  const [factoryId, setFactoryId] = useState(null);
  const [mrp, setMrp] = useState('');

  // 3-Part Dimensions
  const [dimLength, setDimLength] = useState('');
  const [dimWidth, setDimWidth] = useState('');
  const [dimHeight, setDimHeight] = useState('');

  // 2-Part Packing
  const [packingPc, setPackingPc] = useState('1');
  const [packingCtns, setPackingCtns] = useState('1');

  const [cbm, setCbm] = useState('');
  const [grossWeight, setGrossWeight] = useState('');
  const [hsnCode, setHsnCode] = useState('');
  const [material, setMaterial] = useState('');
  const [attachmentUrl, setAttachmentUrl] = useState('');
  const [description, setDescription] = useState('');

  const [factories, setFactories] = useState([]);
  const [rawFactoriesList, setRawFactoriesList] = useState([]);
  const [loading, setLoading] = useState(false);
  const [errors, setErrors] = useState({});
  const [currentUser, setCurrentUser] = useState(null);

  useEffect(() => {
    authService.getCurrentUser().then(setCurrentUser);
  }, []);

  const permissions = getFormPermissions(currentUser, 'ItemMaster');
  const canSubmit = isEditMode ? permissions.canUpdate : permissions.canCreate;

  // Fetch factories list for dropdown
  useEffect(() => {
    const loadFactories = async () => {
      try {
        const data = await factoryService.getAll();
        const list = Array.isArray(data) ? data : data.data || [];
        setRawFactoriesList(list);
        setFactories(
          list.map((f) => ({
            label: `${f.FactoryName}${f.Country ? ` (${f.Country})` : ''}${f.Currency ? ` • ${f.Currency}` : ''}`,
            value: f.FactoryId,
            currency: f.Currency,
          }))
        );
      } catch (err) {
        console.warn('Failed to load factories for dropdown:', err.message);
      }
    };
    loadFactories();
  }, []);

  // Hydrate fields (1:1 with Web ItemMasterForm.js)
  useEffect(() => {
    if (editingItem && editingItem.ItemId) {
      setItemCode(editingItem.ItemCode || '');
      setItemName(editingItem.ItemName || '');
      setModelNo(editingItem.ModelNo || '');
      setFactoryId(editingItem.FactoryId || null);
      setMrp(editingItem.MRP !== undefined && editingItem.MRP !== null ? String(editingItem.MRP) : '');

      // Parse dimensions (length, width, height)
      const dimParts = editingItem.Dimension ? String(editingItem.Dimension).match(/(\d+(?:\.\d+)?)/g) : null;
      const dL = editingItem.DimensionLength !== null && editingItem.DimensionLength !== undefined
        ? String(editingItem.DimensionLength)
        : (dimParts && dimParts[0] ? String(dimParts[0]) : '');
      const dW = editingItem.DimensionWidth !== null && editingItem.DimensionWidth !== undefined
        ? String(editingItem.DimensionWidth)
        : (dimParts && dimParts[1] ? String(dimParts[1]) : '');
      const dH = editingItem.DimensionHeight !== null && editingItem.DimensionHeight !== undefined
        ? String(editingItem.DimensionHeight)
        : (dimParts && dimParts[2] ? String(dimParts[2]) : '');
      setDimLength(dL);
      setDimWidth(dW);
      setDimHeight(dH);

      // Parse packing (Pc / Ctns)
      const packMatch = editingItem.Packing ? String(editingItem.Packing).match(/(\d+)\s*(?:pc|pcs)?\s*[\/:]\s*(\d+)/i) : null;
      const pPc = editingItem.PackingPc !== null && editingItem.PackingPc !== undefined
        ? String(editingItem.PackingPc)
        : (packMatch ? String(packMatch[1]) : '1');
      const pCtns = editingItem.PackingCtns !== null && editingItem.PackingCtns !== undefined
        ? String(editingItem.PackingCtns)
        : (packMatch ? String(packMatch[2]) : '1');
      setPackingPc(pPc);
      setPackingCtns(pCtns);

      setCbm(editingItem.CBM !== undefined && editingItem.CBM !== null ? String(editingItem.CBM) : '');
      setGrossWeight(editingItem.GrossWeight !== undefined && editingItem.GrossWeight !== null ? String(editingItem.GrossWeight) : '');
      setHsnCode(editingItem.HSNSACCode || '');

      // Normalize multi-images
      let initialImages = [];
      if (editingItem.ItemImages && Array.isArray(editingItem.ItemImages) && editingItem.ItemImages.length > 0) {
        initialImages = editingItem.ItemImages;
      } else if (editingItem.ImageUrl || editingItem.Image) {
        initialImages = [{ url: editingItem.ImageUrl || editingItem.Image, isPrimary: true }];
      }
      setItemImages(initialImages);

      // Separate spec documents (.pdf, .docx, drawings) from product photos
      const isProductImage = (url) => {
        if (!url) return false;
        const clean = String(url).trim().toLowerCase();
        const primaryClean = String(editingItem.ImageUrl || editingItem.Image || '').trim().toLowerCase();
        if (clean === primaryClean) return true;
        if (Array.isArray(editingItem.ItemImages)) {
          return editingItem.ItemImages.some((img) => {
            const u = typeof img === 'string' ? img : img?.url;
            return u && String(u).trim().toLowerCase() === clean;
          });
        }
        return false;
      };

      let initialAttachment = '';
      if (editingItem.AttachmentUrl && !isProductImage(editingItem.AttachmentUrl)) {
        initialAttachment = editingItem.AttachmentUrl;
      } else if (Array.isArray(editingItem.Attachments)) {
        const docAtt = editingItem.Attachments.find((att) => att?.FileUrl && !isProductImage(att.FileUrl));
        if (docAtt) {
          initialAttachment = docAtt.FileUrl;
        }
      }
      setAttachmentUrl(initialAttachment);
      setMaterial(editingItem.Material || '');
      setDescription(editingItem.Description || '');
    } else {
      const autoCode =
        (initialDraft?.ItemCode && String(initialDraft.ItemCode).trim()) ||
        `ITM-${Math.floor(100000 + Math.random() * 900000)}`;
      setItemCode(autoCode);
      setItemName(initialDraft?.ItemName ? String(initialDraft.ItemName) : '');
      setModelNo(initialDraft?.ModelNo ? String(initialDraft.ModelNo) : '');
      setFactoryId(initialDraft?.FactoryId || null);
      setMrp(
        initialDraft?.MRP !== undefined && initialDraft?.MRP !== null && initialDraft?.MRP !== ''
          ? String(initialDraft.MRP)
          : ''
      );
      setDimLength(
        initialDraft?.DimensionLength !== undefined && initialDraft?.DimensionLength !== null
          ? String(initialDraft.DimensionLength)
          : ''
      );
      setDimWidth(
        initialDraft?.DimensionWidth !== undefined && initialDraft?.DimensionWidth !== null
          ? String(initialDraft.DimensionWidth)
          : ''
      );
      setDimHeight(
        initialDraft?.DimensionHeight !== undefined && initialDraft?.DimensionHeight !== null
          ? String(initialDraft.DimensionHeight)
          : ''
      );
      setPackingPc('1');
      setPackingCtns('1');
      setCbm('');
      setGrossWeight('');
      setHsnCode('');
      setMaterial(initialDraft?.Material ? String(initialDraft.Material) : '');
      const draftImages =
        Array.isArray(initialDraft?.ItemImages) && initialDraft.ItemImages.length > 0
          ? initialDraft.ItemImages
          : initialDraft?.ImageUrl
            ? [{ url: initialDraft.ImageUrl, isPrimary: true }]
            : [];
      setItemImages(draftImages);
      setAttachmentUrl('');
      setDescription(initialDraft?.Description ? String(initialDraft.Description) : '');
    }
    setErrors({});
  }, [editingItem, initialDraft, route.params]);

  const handleDelete = useCallback(() => {
    if (!editingItem?.ItemId) return;

    showConfirm.delete({
      title: 'Delete Item',
      message: `Are you sure you want to delete "${itemName || editingItem.ItemCode || 'this item'}"?`,
      confirmText: 'Delete',
      onConfirm: async () => {
        setLoading(true);
        try {
          await itemService.delete(editingItem.ItemId);
          showToast.success('Item removed from factory catalog');
          navigation.goBack();
        } catch (err) {
          showToast.error(err.message || 'Failed to delete item');
        } finally {
          setLoading(false);
        }
      },
    });
  }, [editingItem, itemName, navigation]);

  useLayoutEffect(() => {
    if (isEditMode && permissions.canDelete) {
      navigation.setOptions({
        headerRight: () => (
          <TouchableOpacity
            onPress={handleDelete}
            style={styles.headerDeleteBtn}
            activeOpacity={0.7}
          >
            <MaterialCommunityIcons name="trash-can-outline" size={22} color="#ef4444" />
          </TouchableOpacity>
        ),
      });
    } else {
      navigation.setOptions({
        headerRight: () => null,
      });
    }
  }, [navigation, isEditMode, permissions.canDelete, handleDelete]);

  const validate = () => {
    const errs = {};
    if (!itemCode.trim()) {
      errs.itemCode = 'Please enter Item Code';
    }
    if (!itemName.trim()) {
      errs.itemName = 'Please enter Item Name';
    }
    if (!factoryId) {
      errs.factoryId = 'Please select a factory';
    }
    if (!mrp.trim() || isNaN(Number(mrp))) {
      errs.mrp = 'Please enter MRP';
    }
    setErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const handleSave = async () => {
    if (!validate()) return;

    setLoading(true);
    try {
      const dL = dimLength.trim() ? Number(dimLength) : null;
      const dW = dimWidth.trim() ? Number(dimWidth) : null;
      const dH = dimHeight.trim() ? Number(dimHeight) : null;
      let dimString = null;
      if (dL !== null || dW !== null || dH !== null) {
        dimString = `${dL || 0} × ${dW || 0} × ${dH || 0} mm`;
      }

      const pPc = packingPc.trim() ? Number(packingPc) : 1;
      const pCtns = packingCtns.trim() ? Number(packingCtns) : 1;
      const packString = `${pPc} Pc / ${pCtns} ${pCtns > 1 ? 'Cartons' : 'Carton'}`;

      const primaryImg = itemImages.find((img) => img.isPrimary)?.url || itemImages[0]?.url || null;

      const payload = {
        ItemCode: itemCode.trim(),
        ItemName: itemName.trim(),
        ModelNo: modelNo.trim() || null,
        FactoryId: factoryId || null,
        MRP: parseFloat(mrp) || 0,
        Dimension: dimString,
        DimensionLength: dL,
        DimensionWidth: dW,
        DimensionHeight: dH,
        Packing: packString,
        PackingPc: pPc,
        PackingCtns: pCtns,
        CBM: cbm.trim() ? parseFloat(cbm) : null,
        GrossWeight: grossWeight.trim() ? parseFloat(grossWeight) : null,
        HSNSACCode: hsnCode.trim() || null,
        Material: material.trim() || null,
        ImageUrl: primaryImg,
        ItemImages: itemImages,
        AttachmentUrl: attachmentUrl.trim() || null,
        Description: description.trim() || null,
        Category: editingItem?.Category || 'General',
      };

      if (isEditMode) {
        await itemService.update(editingItem.ItemId, payload);
        showToast.success('Item updated successfully!');
      } else {
        const created = await itemService.create(payload);
        showToast.success('Item created successfully in factory catalog!');
        if (callbackId && created?.ItemId) {
          let dto = created;
          try {
            const fetched = await layoutPlanService.getRoomVizItemsByIds([created.ItemId]);
            if (Array.isArray(fetched) && fetched[0]) dto = fetched[0];
          } catch {
            // Fall back to created item payload
          }
          DeviceEventEmitter.emit('boq:itemCreated', { callbackId, item: dto });
        }
      }

      navigation.goBack();
    } catch (err) {
      showToast.error(err.message || 'Failed to save item');
    } finally {
      setLoading(false);
    }
  };

  const selectedFactory = rawFactoriesList.find((f) => String(f.FactoryId) === String(factoryId)) || editingItem?.Factory;
  const activeCurrency = selectedFactory?.Currency || editingItem?.Factory?.Currency || 'CNY';
  const activeCurSym = getCurrencySymbol(activeCurrency);
  const activeCurIcon = getCurrencyIcon(activeCurrency);

  return (
    <SafeAreaView edges={['bottom']} style={[styles.container, { backgroundColor: colors.background }]}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={{ flex: 1 }}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* Top: Product Images Uploader (1:1 with Web) */}
          <ItemImageUploader
            images={itemImages}
            primaryImageUrl={itemImages.find((i) => i.isPrimary)?.url}
            itemName={itemName || 'Product'}
            onChange={setItemImages}
          />

          {/* Field 1: Item Code */}
          <AppTextInput
            label="Item Code *"
            placeholder="e.g. ITM-1001"
            value={itemCode}
            onChangeText={(val) => {
              setItemCode(val);
              if (errors.itemCode) setErrors((prev) => ({ ...prev, itemCode: null }));
            }}
            autoCapitalize="characters"
            error={errors.itemCode}
          />

          {/* Field 2: Item Name */}
          <AppTextInput
            label="Item Name *"
            placeholder="e.g. Luxury Bouclé Lounge Chair"
            value={itemName}
            onChangeText={(val) => {
              setItemName(val);
              if (errors.itemName) setErrors((prev) => ({ ...prev, itemName: null }));
            }}
            error={errors.itemName}
          />

          {/* Field 3: Model No. */}
          <AppTextInput
            label="Model No."
            placeholder="e.g. MOD-8821"
            value={modelNo}
            onChangeText={setModelNo}
          />

          {/* Field 4: Factory Name */}
          <AppDropdownInput
            label="Factory Name *"
            value={factoryId}
            options={factories}
            onSelect={(val) => {
              setFactoryId(val);
              if (errors.factoryId) setErrors((prev) => ({ ...prev, factoryId: null }));
            }}
            placeholder="Search factory..."
            error={errors.factoryId}
          />

          {/* Field 5: MRP */}
          <AppTextInput
            label={`MRP (${activeCurSym} ${activeCurrency}) *`}
            placeholder={`${activeCurSym} 0.00`}
            icon={activeCurIcon}
            value={mrp}
            onChangeText={(val) => {
              setMrp(val);
              if (errors.mrp) setErrors((prev) => ({ ...prev, mrp: null }));
            }}
            keyboardType="decimal-pad"
            error={errors.mrp}
          />

          {/* Field 6: Dimension in mm (3-Part Length × Width × Height) */}
          <View style={styles.fieldBlock}>
            <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>Dimension in mm</Text>
            <View style={styles.dimensionRow}>
              <View style={styles.dimHalf}>
                <AppTextInput
                  placeholder="Length"
                  value={dimLength}
                  onChangeText={setDimLength}
                  keyboardType="numeric"
                  style={{ marginBottom: 0 }}
                />
              </View>
              <Text style={[styles.mathSign, { color: colors.textTertiary }]}>×</Text>
              <View style={styles.dimHalf}>
                <AppTextInput
                  placeholder="Width"
                  value={dimWidth}
                  onChangeText={setDimWidth}
                  keyboardType="numeric"
                  style={{ marginBottom: 0 }}
                />
              </View>
              <Text style={[styles.mathSign, { color: colors.textTertiary }]}>×</Text>
              <View style={styles.dimHalf}>
                <AppTextInput
                  placeholder="Height"
                  value={dimHeight}
                  onChangeText={setDimHeight}
                  keyboardType="numeric"
                  style={{ marginBottom: 0 }}
                />
              </View>
              <Text style={[styles.unitLabel, { color: colors.textTertiary }]}>mm</Text>
            </View>
          </View>

          {/* Field 7: Packing (Pc/Ctns) (2-Part Pc / Ctns) */}
          <View style={styles.fieldBlock}>
            <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>Packing (Pc/Ctns)</Text>
            <View style={styles.packingRow}>
              <View style={styles.packingItem}>
                <AppTextInput
                  placeholder="1"
                  value={packingPc}
                  onChangeText={setPackingPc}
                  keyboardType="numeric"
                  style={{ flex: 1, marginBottom: 0 }}
                />
                <Text style={[styles.packingSuffix, { color: colors.textSecondary }]}>Pc</Text>
              </View>

              <Text style={[styles.slashSign, { color: colors.textTertiary }]}>/</Text>

              <View style={styles.packingItem}>
                <AppTextInput
                  placeholder="1"
                  value={packingCtns}
                  onChangeText={setPackingCtns}
                  keyboardType="numeric"
                  style={{ flex: 1, marginBottom: 0 }}
                />
                <Text style={[styles.packingSuffix, { color: colors.textSecondary }]}>Ctns</Text>
              </View>
            </View>
          </View>

          {/* Field 8: Unit CBM */}
          <AppTextInput
            label="Unit CBM (m³)"
            placeholder="e.g. 0.450"
            value={cbm}
            onChangeText={setCbm}
            keyboardType="decimal-pad"
          />

          {/* Field 9: Gross Weight */}
          <AppTextInput
            label="Gross Weight (kg)"
            placeholder="e.g. 24.5"
            value={grossWeight}
            onChangeText={setGrossWeight}
            keyboardType="decimal-pad"
          />

          {/* Field 10: HSN SAC */}
          <AppTextInput
            label="HSN SAC"
            placeholder="e.g. 9403.60.00"
            value={hsnCode}
            onChangeText={setHsnCode}
          />

          {/* Field 10b: Material */}
          <AppTextInput
            label="Material"
            placeholder="e.g. Walnut Wood, Pandora Marble, Saddle Leather"
            value={material}
            onChangeText={setMaterial}
          />

          {/* Field 11: Specification Document Attachment */}
          <AppAttachmentInput
            label="Specification Document Attachment"
            value={attachmentUrl}
            onChange={setAttachmentUrl}
            buttonText="Upload"
            hint="Spec sheet, drawings (.pdf, .docx, .zip)"
            folder="items"
          />

          {/* Field 12: Description */}
          <AppTextInput
            label="Description"
            placeholder="Enter product description, specifications, or notes..."
            value={description}
            onChangeText={setDescription}
            multiline
            numberOfLines={3}
            style={{ minHeight: 70 }}
            inputStyle={{ height: 70, textAlignVertical: 'top' }}
          />
        </ScrollView>

        {/* Sticky Fixed Bottom Action Bar */}
        <View
          style={[
            styles.bottomBar,
            {
              backgroundColor: isDark ? colors.surface : colors.surface,
              borderTopColor: colors.border,
            },
          ]}
        >
          <View style={styles.actionButtonsRow}>
            <AppButton
              title="Cancel"
              variant="outline"
              onPress={() => navigation.goBack()}
              style={{ flex: 1 }}
            />

            {canSubmit && (
              <AppButton
                title={isEditMode ? 'Save Changes' : 'Create Item'}
                onPress={handleSave}
                loading={loading}
                style={{ flex: 1.5 }}
              />
            )}
          </View>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  headerDeleteBtn: {
    padding: 6,
    marginRight: 8,
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 24,
  },
  fieldBlock: {
    marginBottom: 16,
  },
  fieldLabel: {
    fontSize: 13,
    fontWeight: '600',
    marginBottom: 6,
  },
  dimensionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  dimHalf: {
    flex: 1,
  },
  mathSign: {
    fontSize: 16,
    fontWeight: '700',
    paddingHorizontal: 1,
  },
  unitLabel: {
    fontSize: 12,
    fontWeight: '600',
    marginLeft: 2,
  },
  packingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  packingItem: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  packingSuffix: {
    fontSize: 12,
    fontWeight: '600',
    minWidth: 26,
  },
  slashSign: {
    fontSize: 16,
    fontWeight: '700',
    paddingHorizontal: 2,
  },
  bottomBar: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderTopWidth: 1,
  },
  actionButtonsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
});
