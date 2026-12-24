import React, { useState, useEffect, useLayoutEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  TouchableOpacity,
  Image,
  Modal,
  ActivityIndicator,
  Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { useAppTheme } from '../../theme/ThemeContext';
import AppButton from '../../common/components/AppButton';
import AppTextInput from '../../common/components/AppTextInput';
import AppDropdownInput from '../../common/components/AppDropdownInput';
import ImagePreviewModal from '../../common/components/ImagePreviewModal';
import { showToast, showConfirm } from '../../common/components';
import colorService from '../../api/colorService';
import factoryService from '../../api/factoryService';
import uploadService from '../../api/uploadService';
import authService from '../../api/authService';
import { resolveMediaUrl } from '../../api/apiClient';
import { getFormPermissions } from '../../utils/permissions';

/**
 * Shared Color Swatch Images Uploader (1:1 Web ColorMasterForm.js Parity)
 * Supports up to 8 swatch photos via Camera or Gallery with preview & remove.
 */
function ColorSwatchUploader({
  images = [],
  onChange = () => {},
  disabled = false,
}) {
  const { colors, isDark } = useAppTheme();
  const [uploading, setUploading] = useState(false);
  const [pickerVisible, setPickerVisible] = useState(false);
  const [previewUrl, setPreviewUrl] = useState(null);

  const normalizedImages = Array.isArray(images) ? images.filter(Boolean) : [];

  const uploadAndAppend = async (asset) => {
    setUploading(true);
    try {
      const fileName = asset.fileName || `color_swatch_${Date.now()}.jpg`;
      const mimeType = asset.mimeType || 'image/jpeg';
      const uploadedUrl = await uploadService.uploadImage(asset.uri, fileName, mimeType, 'colors');
      if (uploadedUrl) {
        onChange((prev) => {
          const list = Array.isArray(prev) ? prev : [];
          if (list.length >= 8) return list;
          return [...list, uploadedUrl];
        });
        showToast.success('Swatch image uploaded successfully');
      }
    } catch (err) {
      showToast.error(err.message || 'Failed to upload swatch image');
    } finally {
      setUploading(false);
    }
  };

  const handleLaunchCamera = async () => {
    try {
      setPickerVisible(false);
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) {
        Alert.alert('Permission Required', 'Camera permission is required to capture swatch photos.');
        return;
      }
      const res = await ImagePicker.launchCameraAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        quality: 0.85,
      });
      if (!res.canceled && res.assets && res.assets.length > 0) {
        await uploadAndAppend(res.assets[0]);
      }
    } catch (err) {
      showToast.error(err.message || 'Failed to open camera');
    }
  };

  const handleLaunchLibrary = async () => {
    try {
      setPickerVisible(false);
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        Alert.alert('Permission Required', 'Gallery access is required to select swatch photos.');
        return;
      }
      const remaining = Math.max(1, 8 - normalizedImages.length);
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsMultipleSelection: true,
        selectionLimit: remaining,
        quality: 0.85,
      });
      if (!res.canceled && res.assets && res.assets.length > 0) {
        for (const asset of res.assets.slice(0, remaining)) {
          await uploadAndAppend(asset);
        }
      }
    } catch (err) {
      showToast.error(err.message || 'Failed to select photos');
    }
  };

  const handleRemove = (idxToRemove) => {
    onChange((prev) => (Array.isArray(prev) ? prev.filter((_, idx) => idx !== idxToRemove) : []));
  };

  return (
    <View style={styles.swatchSection}>
      <Text style={[styles.swatchLabel, { color: colors.textSecondary }]}>
        Color Swatch Images
      </Text>

      <View style={styles.swatchGrid}>
        {normalizedImages.map((imgUrl, idx) => {
          const resolved = resolveMediaUrl(imgUrl);
          return (
            <View
              key={`${imgUrl}_${idx}`}
              style={[
                styles.swatchTile,
                { borderColor: colors.border, backgroundColor: colors.surfaceSecondary },
              ]}
            >
              <TouchableOpacity
                activeOpacity={0.85}
                onPress={() => resolved && setPreviewUrl(resolved)}
                style={styles.swatchThumbWrap}
              >
                {resolved ? (
                  <Image source={{ uri: resolved }} style={styles.swatchThumb} resizeMode="cover" />
                ) : (
                  <MaterialCommunityIcons name="image-outline" size={24} color={colors.textTertiary} />
                )}
              </TouchableOpacity>

              {!disabled && (
                <TouchableOpacity
                  onPress={() => handleRemove(idx)}
                  style={styles.removeSwatchBtn}
                  activeOpacity={0.8}
                >
                  <MaterialCommunityIcons name="close" size={12} color="#ffffff" />
                </TouchableOpacity>
              )}
            </View>
          );
        })}

        {!disabled && normalizedImages.length < 8 && (
          <TouchableOpacity
            onPress={() => !uploading && setPickerVisible(true)}
            activeOpacity={0.75}
            disabled={uploading}
            style={[
              styles.uploadTile,
              {
                borderColor: colors.border,
                backgroundColor: isDark ? 'rgba(255,255,255,0.03)' : '#f8fafc',
              },
            ]}
          >
            {uploading ? (
              <ActivityIndicator size="small" color={colors.primary} />
            ) : (
              <>
                <MaterialCommunityIcons name="plus" size={22} color={colors.textSecondary} />
                <Text style={[styles.uploadTileText, { color: colors.textSecondary }]}>Upload</Text>
              </>
            )}
          </TouchableOpacity>
        )}
      </View>

      {/* Camera / Gallery Picker Sheet */}
      <Modal
        visible={pickerVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setPickerVisible(false)}
      >
        <View style={styles.modalBackdrop}>
          <TouchableOpacity
            style={StyleSheet.absoluteFill}
            activeOpacity={1}
            onPress={() => setPickerVisible(false)}
          />
          <View
            style={[
              styles.pickerSheet,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <Text style={[styles.pickerTitle, { color: colors.text }]}>
              Upload Color Swatch Image
            </Text>

            <TouchableOpacity
              onPress={handleLaunchCamera}
              style={[styles.pickerOption, { borderColor: colors.border }]}
              activeOpacity={0.75}
            >
              <MaterialCommunityIcons name="camera-outline" size={20} color={colors.primary} />
              <Text style={[styles.pickerOptionText, { color: colors.text }]}>Take Photo with Camera</Text>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={handleLaunchLibrary}
              style={[styles.pickerOption, { borderColor: colors.border }]}
              activeOpacity={0.75}
            >
              <MaterialCommunityIcons name="image-multiple-outline" size={20} color={colors.primary} />
              <Text style={[styles.pickerOptionText, { color: colors.text }]}>Choose from Photo Gallery</Text>
            </TouchableOpacity>

            <AppButton
              title="Cancel"
              variant="outline"
              onPress={() => setPickerVisible(false)}
              style={{ marginTop: 4 }}
            />
          </View>
        </View>
      </Modal>

      {previewUrl ? (
        <ImagePreviewModal
          visible={Boolean(previewUrl)}
          onClose={() => setPreviewUrl(null)}
          imageUrl={previewUrl}
          title="Color Swatch Preview"
        />
      ) : null}
    </View>
  );
}

/**
 * Reusable Color Master Form Modal (1:1 Web ColorMasterForm.js Parity)
 * Used when clicking "+ Add Color" from the Order Item Card's Color dropdown.
 */
export function ColorMasterFormModal({
  visible = false,
  defaultFactoryId = null,
  defaultFactoryName = '',
  factories = [],
  onClose = () => {},
  onCreated = () => {},
}) {
  const { colors, isDark } = useAppTheme();
  const [factoryId, setFactoryId] = useState(defaultFactoryId ? Number(defaultFactoryId) : null);
  const [colorName, setColorName] = useState('');
  const [colorCode, setColorCode] = useState('');
  const [swatchImages, setSwatchImages] = useState([]);
  const [description, setDescription] = useState('');
  const [errors, setErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (visible) {
      setFactoryId(defaultFactoryId ? Number(defaultFactoryId) : null);
      setColorName('');
      setColorCode('');
      setSwatchImages([]);
      setDescription('');
      setErrors({});
    }
  }, [visible, defaultFactoryId]);

  const factoryOptions = (() => {
    const list = (factories || []).map((f) => ({
      label: f.FactoryName,
      value: Number(f.FactoryId),
    }));
    if (
      defaultFactoryId &&
      defaultFactoryName &&
      !list.some((opt) => Number(opt.value) === Number(defaultFactoryId))
    ) {
      list.unshift({
        label: defaultFactoryName,
        value: Number(defaultFactoryId),
      });
    }
    return list;
  })();

  const validate = () => {
    const errs = {};
    if (!factoryId) errs.factoryId = 'Please select a factory';
    if (!colorName.trim()) errs.colorName = 'Please enter a color name';
    setErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const handleSave = async () => {
    if (!validate()) return;
    setSubmitting(true);
    try {
      const payload = {
        FactoryId: Number(factoryId),
        ColorName: colorName.trim(),
        ColorCode: colorCode?.trim() || null,
        Description: description?.trim() || null,
        ImageUrl: swatchImages[0] || null,
        Images: swatchImages,
      };
      const res = await colorService.create(payload);
      const created = res?.data || res;
      showToast.success('Color added successfully!');
      onCreated({
        ...payload,
        ...(created && typeof created === 'object' ? created : {}),
        ColorId: created?.ColorId || created?.id || null,
      });
      onClose();
    } catch (err) {
      showToast.error(err.message || 'Failed to add color');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <View style={styles.modalBackdrop}>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.modalKeyboardWrap}
        >
          <View
            style={[
              styles.modalContainer,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            {/* Header */}
            <View style={[styles.modalHeader, { borderBottomColor: colors.border }]}>
              <Text style={[styles.modalHeaderTitle, { color: colors.text }]}>
                New Color
              </Text>
              <TouchableOpacity
                onPress={onClose}
                style={[styles.closeCircle, { backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : '#f1f5f9' }]}
              >
                <MaterialCommunityIcons name="close" size={18} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            <ScrollView
              contentContainerStyle={styles.modalBody}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              <AppDropdownInput
                label="Factory / Supplier *"
                value={factoryId}
                options={factoryOptions}
                onSelect={(val) => {
                  setFactoryId(Number(val));
                  if (errors.factoryId) setErrors((prev) => ({ ...prev, factoryId: null }));
                }}
                placeholder="Select factory..."
                error={errors.factoryId}
                searchable={factoryOptions.length > 4}
              />

              <AppTextInput
                label="Color Name *"
                placeholder="e.g. Walnut Brown, Beige, Matte Black, Charcoal Velvet"
                value={colorName}
                onChangeText={(val) => {
                  setColorName(val);
                  if (errors.colorName) setErrors((prev) => ({ ...prev, colorName: null }));
                }}
                error={errors.colorName}
              />

              <AppTextInput
                label="Color Code"
                placeholder="e.g. BEIG-837, BLK-01, W02, 5147, NV-008C / L8566-80"
                value={colorCode}
                onChangeText={setColorCode}
              />

              <ColorSwatchUploader
                images={swatchImages}
                onChange={setSwatchImages}
              />

              <AppTextInput
                label="Description / Finish Details"
                placeholder="Additional details about finish, material composition, texture or swatches..."
                value={description}
                onChangeText={setDescription}
                multiline
                numberOfLines={3}
                style={{ minHeight: 76, textAlignVertical: 'top' }}
              />
            </ScrollView>

            {/* Footer */}
            <View style={[styles.modalFooter, { borderTopColor: colors.border }]}>
              <AppButton
                title="Cancel"
                variant="outline"
                onPress={onClose}
                style={{ flex: 1 }}
              />
              <AppButton
                title="Add Color"
                onPress={handleSave}
                loading={submitting}
                style={{ flex: 1.5 }}
              />
            </View>
          </View>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
}

/**
 * Full-Screen Color Master Form Screen (ColorStack)
 * 1:1 Parity with Web ColorMasterForm.js
 */
export default function ColorFormScreen({ route, navigation }) {
  const { colors, isDark } = useAppTheme();
  const editingColor = route?.params?.color || null;
  const defaultFactoryId = route?.params?.defaultFactoryId || null;
  const isEditMode = Boolean(editingColor && editingColor.ColorId);

  // Form Fields (1:1 with Web ColorMasterForm.js)
  const [factoryId, setFactoryId] = useState(null);
  const [colorName, setColorName] = useState('');
  const [colorCode, setColorCode] = useState('');
  const [swatchImages, setSwatchImages] = useState([]);
  const [description, setDescription] = useState('');

  const [factories, setFactories] = useState([]);
  const [loading, setLoading] = useState(false);
  const [errors, setErrors] = useState({});
  const [currentUser, setCurrentUser] = useState(null);

  useEffect(() => {
    authService.getCurrentUser().then(setCurrentUser);
  }, []);

  const permissions = getFormPermissions(currentUser, 'ColorMaster');
  const canSubmit = isEditMode ? permissions.canUpdate : permissions.canCreate;

  // 1. Fetch Factories for dropdown
  useEffect(() => {
    let isMounted = true;
    factoryService
      .getAll()
      .then((res) => {
        if (!isMounted) return;
        const list = Array.isArray(res) ? res : res.data || [];
        setFactories(list);
      })
      .catch((err) => {
        console.warn('[ColorFormScreen] Failed to load factories:', err.message);
      });

    return () => {
      isMounted = false;
    };
  }, []);

  // 2. Initialize fields
  useEffect(() => {
    if (editingColor && editingColor.ColorId) {
      setFactoryId(editingColor.FactoryId ? Number(editingColor.FactoryId) : null);
      setColorName(editingColor.ColorName || '');
      setColorCode(editingColor.ColorCode || '');
      setDescription(editingColor.Description || '');

      let initialImages = [];
      if (Array.isArray(editingColor.Images) && editingColor.Images.length > 0) {
        initialImages = editingColor.Images.map((img) => (typeof img === 'string' ? img : img?.url)).filter(Boolean);
      } else if (typeof editingColor.Images === 'string') {
        try {
          const parsed = JSON.parse(editingColor.Images);
          if (Array.isArray(parsed)) {
            initialImages = parsed.map((img) => (typeof img === 'string' ? img : img?.url)).filter(Boolean);
          }
        } catch (_) {}
      }
      if (initialImages.length === 0 && editingColor.ImageUrl) {
        initialImages = [editingColor.ImageUrl];
      }
      setSwatchImages(initialImages);
    } else {
      setFactoryId(defaultFactoryId ? Number(defaultFactoryId) : null);
      setColorName('');
      setColorCode('');
      setSwatchImages([]);
      setDescription('');
    }
    setErrors({});
  }, [editingColor, defaultFactoryId, route.params]);

  // 3. Header title & Delete button
  const formTitle = isEditMode
    ? (editingColor?.ColorName ? `Edit ${editingColor.ColorName}` : 'Edit Color')
    : 'New Color';

  const handleDelete = useCallback(() => {
    if (!editingColor?.ColorId) return;

    showConfirm.delete({
      title: 'Delete Color',
      message: `Are you sure you want to delete "${colorName || 'this color'}"?`,
      confirmText: 'Delete',
      onConfirm: async () => {
        setLoading(true);
        try {
          await colorService.delete(editingColor.ColorId);
          showToast.success('Color deleted successfully');
          navigation.goBack();
        } catch (err) {
          showToast.error(err.message || 'Failed to delete color');
        } finally {
          setLoading(false);
        }
      },
    });
  }, [editingColor, colorName, navigation]);

  useLayoutEffect(() => {
    navigation.setOptions({
      title: formTitle,
      headerRight: () =>
        isEditMode && permissions.canDelete ? (
          <TouchableOpacity
            onPress={handleDelete}
            style={styles.headerDeleteBtn}
            activeOpacity={0.7}
          >
            <MaterialCommunityIcons name="trash-can-outline" size={22} color="#ef4444" />
          </TouchableOpacity>
        ) : null,
    });
  }, [navigation, formTitle, isEditMode, permissions.canDelete, handleDelete]);

  const factoryOptions = factories.map((f) => ({
    label: f.FactoryName,
    value: Number(f.FactoryId),
  }));

  // 4. Validation (Matching Web Ant Design rules)
  const validate = () => {
    const errs = {};
    if (!factoryId) {
      errs.factoryId = 'Please select a factory';
    }
    if (!colorName.trim()) {
      errs.colorName = 'Please enter a color name';
    }
    setErrors(errs);
    return Object.keys(errs).length === 0;
  };

  // 5. Submit Handler (1:1 Payload Parity with Web ColorMasterForm.js)
  const handleSave = async () => {
    if (!validate()) return;

    setLoading(true);
    try {
      const payload = {
        FactoryId: Number(factoryId),
        ColorName: colorName.trim(),
        ColorCode: colorCode?.trim() || null,
        Description: description?.trim() || null,
        ImageUrl: swatchImages[0] || null,
        Images: swatchImages,
      };

      if (isEditMode) {
        await colorService.update(editingColor.ColorId, payload);
        showToast.success('Color updated successfully!');
      } else {
        await colorService.create(payload);
        showToast.success('Color added successfully!');
      }

      navigation.goBack();
    } catch (err) {
      showToast.error(err.message || 'Failed to save color');
    } finally {
      setLoading(false);
    }
  };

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
          {/* 1. Factory Dropdown */}
          <AppDropdownInput
            label="Factory / Supplier *"
            value={factoryId}
            options={factoryOptions}
            onSelect={(val) => {
              setFactoryId(Number(val));
              if (errors.factoryId) setErrors((prev) => ({ ...prev, factoryId: null }));
            }}
            placeholder="Select factory..."
            error={errors.factoryId}
            searchable={factoryOptions.length > 4}
            disabled={!canSubmit}
          />

          {/* 2. Color Name */}
          <AppTextInput
            label="Color Name *"
            placeholder="e.g. Walnut Brown, Beige, Matte Black, Charcoal Velvet"
            value={colorName}
            onChangeText={(val) => {
              setColorName(val);
              if (errors.colorName) setErrors((prev) => ({ ...prev, colorName: null }));
            }}
            error={errors.colorName}
            editable={canSubmit}
          />

          {/* 3. Color Code */}
          <AppTextInput
            label="Color Code"
            placeholder="e.g. BEIG-837, BLK-01, W02, 5147, NV-008C / L8566-80"
            value={colorCode}
            onChangeText={setColorCode}
            editable={canSubmit}
          />

          {/* 4. Color Swatch Images (1:1 with Web ColorMasterForm.js) */}
          <ColorSwatchUploader
            images={swatchImages}
            onChange={setSwatchImages}
            disabled={!canSubmit}
          />

          {/* 5. Description */}
          <AppTextInput
            label="Description / Finish Details"
            placeholder="Additional details about finish, material composition, texture or swatches..."
            value={description}
            onChangeText={setDescription}
            multiline
            numberOfLines={3}
            editable={canSubmit}
            style={{ minHeight: 76, textAlignVertical: 'top' }}
          />
        </ScrollView>

        {/* Sticky Fixed Bottom Bar */}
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
                title={isEditMode ? 'Save Changes' : 'Add Color'}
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
  swatchSection: {
    marginBottom: 16,
  },
  swatchLabel: {
    fontSize: 13,
    fontWeight: '600',
    marginBottom: 8,
  },
  swatchGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  swatchTile: {
    width: 76,
    height: 76,
    borderRadius: 10,
    borderWidth: 1,
    overflow: 'hidden',
    position: 'relative',
  },
  swatchThumbWrap: {
    width: '100%',
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  swatchThumb: {
    width: '100%',
    height: '100%',
  },
  removeSwatchBtn: {
    position: 'absolute',
    top: 4,
    right: 4,
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: 'rgba(239, 68, 68, 0.9)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  uploadTile: {
    width: 76,
    height: 76,
    borderRadius: 10,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  uploadTileText: {
    fontSize: 11,
    fontWeight: '600',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'flex-end',
  },
  modalKeyboardWrap: {
    width: '100%',
    maxHeight: '90%',
  },
  modalContainer: {
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderTopWidth: 1,
    maxHeight: '100%',
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderBottomWidth: 1,
  },
  modalHeaderTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  closeCircle: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalBody: {
    padding: 16,
    paddingBottom: 8,
  },
  modalFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderTopWidth: 1,
  },
  pickerSheet: {
    margin: 16,
    padding: 18,
    borderRadius: 16,
    borderWidth: 1,
    gap: 10,
  },
  pickerTitle: {
    fontSize: 15,
    fontWeight: '700',
    marginBottom: 4,
  },
  pickerOption: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 10,
    borderWidth: 1,
  },
  pickerOptionText: {
    fontSize: 14,
    fontWeight: '600',
  },
});
