import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Image,
  ScrollView,
  Modal,
  TouchableWithoutFeedback,
  ActivityIndicator,
  Alert,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { useAppTheme } from '../../theme/ThemeContext';
import { resolveMediaUrl } from '../../api/apiClient';
import uploadService from '../../api/uploadService';
import ImagePreviewModal from '../../common/components/ImagePreviewModal';
import { showConfirm } from '../../common/components';

/**
 * Enterprise Mobile Multi-Image Uploader for Item Master
 * Mirrors Web's ItemImageGallery.js:
 * 1. Visual canvas showing active photo, primary cover star toggle, and full-screen zoom
 * 2. Horizontal thumbnail selector with "+" upload tile
 * 3. Camera capture and Photo Library picker with automated backend upload
 */
export default function ItemImageUploader({
  images = [],
  primaryImageUrl = '',
  itemName = 'Product',
  onChange = () => {},
}) {
  const { colors, isDark } = useAppTheme();
  const [activeIndex, setActiveIndex] = useState(0);
  const [pickerModalVisible, setPickerModalVisible] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [zoomModalVisible, setZoomModalVisible] = useState(false);

  // Normalize list into array of { url, isPrimary, caption }
  const normalizedImages = Array.isArray(images) ? images : [];

  useEffect(() => {
    if (activeIndex >= normalizedImages.length) {
      setActiveIndex(Math.max(0, normalizedImages.length - 1));
    }
  }, [normalizedImages.length, activeIndex]);

  const activeImage = normalizedImages[activeIndex] || null;
  const resolvedActiveUrl = activeImage ? resolveMediaUrl(activeImage.url) : null;

  // Handle Photo Picker (Camera or Library)
  const handleLaunchCamera = async () => {
    try {
      setPickerModalVisible(false);
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) {
        Alert.alert('Permission Required', 'Camera permission is required to take product photos.');
        return;
      }
      const result = await ImagePicker.launchCameraAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        quality: 0.85,
      });

      if (!result.canceled && result.assets && result.assets.length > 0) {
        await uploadAndAppend(result.assets[0]);
      }
    } catch (err) {
      Alert.alert('Camera Error', err.message || 'Failed to open camera');
    }
  };

  const handleLaunchLibrary = async () => {
    try {
      setPickerModalVisible(false);
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        Alert.alert('Permission Required', 'Gallery access is required to select product photos.');
        return;
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsMultipleSelection: true,
        selectionLimit: 5,
        quality: 0.85,
      });

      if (!result.canceled && result.assets && result.assets.length > 0) {
        for (const asset of result.assets) {
          await uploadAndAppend(asset);
        }
      }
    } catch (err) {
      Alert.alert('Gallery Error', err.message || 'Failed to select photos');
    }
  };

  const uploadAndAppend = async (asset) => {
    setUploading(true);
    try {
      const fileName = asset.fileName || `product_${Date.now()}.jpg`;
      const mimeType = asset.mimeType || 'image/jpeg';
      const uploadedUrl = await uploadService.uploadImage(asset.uri, fileName, mimeType, 'items');

      if (uploadedUrl) {
        const isFirst = normalizedImages.length === 0;
        const newImg = {
          url: uploadedUrl,
          isPrimary: isFirst,
          caption: '',
        };
        const updated = [...normalizedImages, newImg];
        onChange(updated);
        setActiveIndex(updated.length - 1);
      }
    } catch (err) {
      Alert.alert('Upload Failed', err.message || 'Could not upload image');
    } finally {
      setUploading(false);
    }
  };

  // Set Primary Cover Photo
  const handleSetPrimary = (targetIndex) => {
    const updated = normalizedImages.map((img, idx) => ({
      ...img,
      isPrimary: idx === targetIndex,
    }));
    onChange(updated);
  };

  // Remove Image
  const handleRemoveImage = (targetIndex) => {
    showConfirm.delete({
      title: 'Remove Photo',
      message: 'Are you sure you want to remove this product photo?',
      confirmText: 'Remove',
      onConfirm: () => {
        const updated = normalizedImages.filter((_, idx) => idx !== targetIndex);
        if (updated.length > 0 && !updated.some((i) => i.isPrimary)) {
          updated[0].isPrimary = true;
        }
        onChange(updated);
        if (activeIndex >= updated.length) {
          setActiveIndex(Math.max(0, updated.length - 1));
        }
      },
    });
  };

  return (
    <View style={styles.container}>
      {/* Header Strip: PRODUCT IMAGES + Star Subtitle */}
      <View style={styles.headerRow}>
        <View style={styles.headerTitleWrap}>
          <MaterialCommunityIcons name="image-multiple-outline" size={16} color={colors.primary} />
          <Text style={[styles.headerTitle, { color: colors.textSecondary }]}>
            PRODUCT IMAGES
          </Text>
        </View>
        <Text style={[styles.headerSubtitle, { color: isDark ? '#fbbf24' : '#b45309' }]}>
          ★ Star indicates primary cover photo
        </Text>
      </View>

      {/* Main Canvas */}
      <View
        style={[
          styles.canvasCard,
          {
            backgroundColor: isDark ? '#0f172a' : '#f8fafc',
            borderColor: colors.border,
          },
        ]}
      >
        {uploading ? (
          <View style={styles.uploadingBox}>
            <ActivityIndicator size="large" color={colors.primary} />
            <Text style={[styles.uploadingText, { color: colors.textSecondary }]}>
              Uploading photo to cloud...
            </Text>
          </View>
        ) : normalizedImages.length === 0 ? (
          <View style={styles.emptyBox}>
            <MaterialCommunityIcons name="image-outline" size={44} color={colors.textTertiary} />
            <Text style={[styles.emptyTitle, { color: colors.textSecondary }]}>
              No Product Images Attached
            </Text>
            <TouchableOpacity
              onPress={() => setPickerModalVisible(true)}
              style={[styles.uploadBtn, { backgroundColor: colors.primary }]}
              activeOpacity={0.8}
            >
              <MaterialCommunityIcons name="plus" size={16} color="#ffffff" />
              <Text style={styles.uploadBtnText}>Upload Photos</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <TouchableOpacity
            activeOpacity={0.92}
            onPress={() => setZoomModalVisible(true)}
            style={styles.imageCanvas}
          >
            <Image
              source={{ uri: resolvedActiveUrl }}
              style={styles.mainImage}
              resizeMode="contain"
            />

            {/* Top-Left: Primary Star Toggle */}
            <View style={styles.topLeftControls}>
              {activeImage?.isPrimary ? (
                <View style={styles.primaryCoverBadge}>
                  <MaterialCommunityIcons name="star" size={11} color="#ffffff" />
                  <Text style={styles.primaryCoverBadgeText}>Primary Cover</Text>
                </View>
              ) : (
                <TouchableOpacity
                  onPress={(e) => {
                    e.stopPropagation();
                    handleSetPrimary(activeIndex);
                  }}
                  style={styles.setPrimaryBtn}
                  activeOpacity={0.7}
                >
                  <MaterialCommunityIcons name="star-outline" size={12} color="#ffffff" />
                  <Text style={styles.setPrimaryBtnText}>Set as Cover</Text>
                </TouchableOpacity>
              )}
            </View>

            {/* Top-Right: Zoom & Delete Controls */}
            <View style={styles.topRightControls}>
              <TouchableOpacity
                onPress={() => setZoomModalVisible(true)}
                style={styles.actionIconBtn}
                activeOpacity={0.7}
              >
                <MaterialCommunityIcons name="magnify-plus-outline" size={16} color="#ffffff" />
              </TouchableOpacity>

              <TouchableOpacity
                onPress={(e) => {
                  e.stopPropagation();
                  handleRemoveImage(activeIndex);
                }}
                style={[styles.actionIconBtn, { backgroundColor: 'rgba(239, 68, 68, 0.85)' }]}
                activeOpacity={0.7}
              >
                <MaterialCommunityIcons name="trash-can-outline" size={16} color="#ffffff" />
              </TouchableOpacity>
            </View>

            {/* Bottom-Right: Photo Counter */}
            <View style={styles.counterPill}>
              <Text style={styles.counterPillText}>
                {activeIndex + 1} / {normalizedImages.length}
              </Text>
            </View>
          </TouchableOpacity>
        )}
      </View>

      {/* Horizontal Thumbnail Selector (Plus Tile + Image Thumbnails) */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.thumbnailRow}
      >
        {/* "+" Add Photo Tile */}
        <TouchableOpacity
          onPress={() => setPickerModalVisible(true)}
          disabled={uploading}
          style={[
            styles.addTile,
            {
              backgroundColor: isDark ? 'rgba(255,255,255,0.03)' : '#f8fafc',
              borderColor: colors.border,
            },
          ]}
          activeOpacity={0.7}
        >
          {uploading ? (
            <ActivityIndicator size="small" color={colors.primary} />
          ) : (
            <MaterialCommunityIcons name="plus" size={22} color={colors.textSecondary} />
          )}
        </TouchableOpacity>

        {/* Thumbnails */}
        {normalizedImages.map((img, idx) => {
          const isSelected = idx === activeIndex;
          const thumbUri = resolveMediaUrl(img.url);
          return (
            <TouchableOpacity
              key={`thumb-${idx}`}
              onPress={() => setActiveIndex(idx)}
              style={[
                styles.thumbBtn,
                {
                  borderColor: isSelected ? colors.primary : colors.border,
                  borderWidth: isSelected ? 2 : 1,
                  backgroundColor: isDark ? '#1e293b' : '#ffffff',
                },
              ]}
              activeOpacity={0.8}
            >
              <Image source={{ uri: thumbUri }} style={styles.thumbImage} resizeMode="cover" />
              {img.isPrimary && (
                <View style={styles.thumbStarBadge}>
                  <MaterialCommunityIcons name="star" size={8} color="#ffffff" />
                </View>
              )}
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      {/* Photo Picker Modal (Camera vs Library) */}
      <Modal
        visible={pickerModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setPickerModalVisible(false)}
      >
        <TouchableWithoutFeedback onPress={() => setPickerModalVisible(false)}>
          <View style={styles.modalBackdrop}>
            <TouchableWithoutFeedback>
              <View
                style={[
                  styles.pickerCard,
                  {
                    backgroundColor: isDark ? colors.surface : '#ffffff',
                    borderColor: colors.border,
                  },
                ]}
              >
                <Text style={[styles.pickerTitle, { color: colors.text }]}>Add Product Photo</Text>
                <Text style={[styles.pickerDesc, { color: colors.textSecondary }]}>
                  Capture with camera or select high-res photos from gallery
                </Text>

                <View style={styles.pickerOptionsRow}>
                  <TouchableOpacity
                    onPress={handleLaunchCamera}
                    style={[styles.pickerOptionBtn, { borderColor: colors.border, backgroundColor: isDark ? '#1e293b' : '#f8fafc' }]}
                    activeOpacity={0.7}
                  >
                    <MaterialCommunityIcons name="camera-outline" size={28} color={colors.primary} />
                    <Text style={[styles.pickerOptionText, { color: colors.text }]}>Take Photo</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    onPress={handleLaunchLibrary}
                    style={[styles.pickerOptionBtn, { borderColor: colors.border, backgroundColor: isDark ? '#1e293b' : '#f8fafc' }]}
                    activeOpacity={0.7}
                  >
                    <MaterialCommunityIcons name="image-multiple-outline" size={28} color={colors.primary} />
                    <Text style={[styles.pickerOptionText, { color: colors.text }]}>Photo Library</Text>
                  </TouchableOpacity>
                </View>

                <TouchableOpacity
                  onPress={() => setPickerModalVisible(false)}
                  style={[styles.pickerCancelBtn, { borderTopColor: colors.border }]}
                >
                  <Text style={[styles.pickerCancelText, { color: colors.textSecondary }]}>Cancel</Text>
                </TouchableOpacity>
              </View>
            </TouchableWithoutFeedback>
          </View>
        </TouchableWithoutFeedback>
      </Modal>

      {/* Full-Screen Zoom Lightbox */}
      <ImagePreviewModal
        visible={zoomModalVisible}
        onClose={() => setZoomModalVisible(false)}
        imageUrl={resolvedActiveUrl}
        title={itemName}
        subtitle={activeImage?.isPrimary ? 'Primary Cover Photo' : `Photo ${activeIndex + 1}`}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    marginBottom: 16,
    gap: 10,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 2,
  },
  headerTitleWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  headerTitle: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  headerSubtitle: {
    fontSize: 10,
    fontWeight: '600',
  },
  canvasCard: {
    height: 200,
    borderRadius: 14,
    borderWidth: 1,
    overflow: 'hidden',
    justifyContent: 'center',
    alignItems: 'center',
  },
  uploadingBox: {
    alignItems: 'center',
    gap: 8,
  },
  uploadingText: {
    fontSize: 12,
    fontWeight: '600',
  },
  emptyBox: {
    alignItems: 'center',
    gap: 8,
  },
  emptyTitle: {
    fontSize: 13,
    fontWeight: '600',
  },
  uploadBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
    marginTop: 4,
  },
  uploadBtnText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '700',
  },
  imageCanvas: {
    width: '100%',
    height: '100%',
    position: 'relative',
    justifyContent: 'center',
    alignItems: 'center',
  },
  mainImage: {
    width: '100%',
    height: '100%',
  },
  topLeftControls: {
    position: 'absolute',
    top: 8,
    left: 8,
  },
  primaryCoverBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#f59e0b',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.2,
    shadowRadius: 2,
    elevation: 2,
  },
  primaryCoverBadgeText: {
    color: '#ffffff',
    fontSize: 10,
    fontWeight: '700',
  },
  setPrimaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(0, 0, 0, 0.65)',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 12,
  },
  setPrimaryBtnText: {
    color: '#ffffff',
    fontSize: 10,
    fontWeight: '600',
  },
  topRightControls: {
    position: 'absolute',
    top: 8,
    right: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  actionIconBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: 'rgba(0, 0, 0, 0.65)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  counterPill: {
    position: 'absolute',
    bottom: 8,
    right: 8,
    backgroundColor: 'rgba(0, 0, 0, 0.65)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 10,
  },
  counterPillText: {
    color: '#ffffff',
    fontSize: 10,
    fontWeight: '700',
  },
  thumbnailRow: {
    flexDirection: 'row',
    gap: 8,
    paddingVertical: 2,
  },
  addTile: {
    width: 54,
    height: 54,
    borderRadius: 10,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    alignItems: 'center',
    justifyContent: 'center',
  },
  thumbBtn: {
    width: 54,
    height: 54,
    borderRadius: 10,
    overflow: 'hidden',
    position: 'relative',
  },
  thumbImage: {
    width: '100%',
    height: '100%',
  },
  thumbStarBadge: {
    position: 'absolute',
    top: 2,
    left: 2,
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: '#f59e0b',
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  pickerCard: {
    width: '100%',
    maxWidth: 340,
    borderRadius: 16,
    borderWidth: 1,
    padding: 18,
    alignItems: 'center',
  },
  pickerTitle: {
    fontSize: 16,
    fontWeight: '700',
    marginBottom: 4,
  },
  pickerDesc: {
    fontSize: 12,
    textAlign: 'center',
    marginBottom: 16,
  },
  pickerOptionsRow: {
    flexDirection: 'row',
    gap: 12,
    width: '100%',
    marginBottom: 16,
  },
  pickerOptionBtn: {
    flex: 1,
    paddingVertical: 16,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    gap: 8,
  },
  pickerOptionText: {
    fontSize: 12,
    fontWeight: '600',
  },
  pickerCancelBtn: {
    width: '100%',
    paddingTop: 12,
    borderTopWidth: 1,
    alignItems: 'center',
  },
  pickerCancelText: {
    fontSize: 13,
    fontWeight: '600',
  },
});
