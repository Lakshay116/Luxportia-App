import React, { useState, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Modal,
  TouchableWithoutFeedback,
  ActivityIndicator,
  Alert,
  Image,
  Platform,
  Linking,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { useAppTheme } from '../../theme/ThemeContext';
import uploadService from '../../api/uploadService';
import { resolveMediaUrl } from '../../api/apiClient';

/**
 * Enterprise Mobile Attachment & Media Picker Component
 * Supports direct Camera capture, Photo Gallery selection, and Document picking with automated backend upload.
 * Supports single or multiple file attachments, and tap-to-download/open.
 */
export default function AppAttachmentInput({
  label = 'Attachments',
  value = '',
  onChange = () => { },
  hint = '',
  buttonText = 'Upload',
  folder = 'items',
  style,
  disabled = false,
  multiple = false,
}) {
  const { colors, isDark } = useAppTheme();
  const [pickerModalVisible, setPickerModalVisible] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [downloadingUrl, setDownloadingUrl] = useState(null);

  // Parse value into normalized array of string URLs
  const fileList = useMemo(() => {
    if (!value) return [];
    if (Array.isArray(value)) {
      return value
        .map((v) => (typeof v === 'object' && v ? v.FileUrl || v.url || '' : String(v || '')))
        .filter(Boolean);
    }
    if (typeof value === 'string') {
      return value
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
    }
    return [];
  }, [value]);

  const emitChange = (newList) => {
    if (multiple) {
      if (Array.isArray(value)) {
        onChange(newList);
      } else {
        onChange(newList.join(','));
      }
    } else {
      onChange(newList[0] || '');
    }
  };

  // 1. Camera Capture (Always single capture)
  const handleLaunchCamera = async () => {
    try {
      setPickerModalVisible(false);
      const permissionResult = await ImagePicker.requestCameraPermissionsAsync();

      if (!permissionResult.granted) {
        Alert.alert(
          'Permission Required',
          'Camera access is required to take photos of items or documents.'
        );
        return;
      }

      const result = await ImagePicker.launchCameraAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        quality: 0.8,
      });

      if (!result.canceled && result.assets && result.assets.length > 0) {
        const asset = result.assets[0];
        setUploading(true);
        try {
          const uploadedUrl = await uploadService.uploadImage(
            asset.uri,
            asset.fileName || `camera_${Date.now()}.jpg`,
            asset.mimeType || 'image/jpeg',
            folder
          );
          const finalUrl = uploadedUrl || asset.uri;
          if (multiple) {
            emitChange([...fileList, finalUrl]);
          } else {
            emitChange([finalUrl]);
          }
        } finally {
          setUploading(false);
        }
      }
    } catch (err) {
      setUploading(false);
      Alert.alert('Camera Error', err.message || 'Failed to open camera');
    }
  };

  // 2. Photo Gallery Selection (Supports multiple when multiple=true)
  const handleLaunchGallery = async () => {
    try {
      setPickerModalVisible(false);
      const permissionResult = await ImagePicker.requestMediaLibraryPermissionsAsync();

      if (!permissionResult.granted) {
        Alert.alert(
          'Permission Required',
          'Photo gallery access is required to select images.'
        );
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: !multiple,
        allowsMultipleSelection: Boolean(multiple),
        quality: 0.8,
      });

      if (!result.canceled && result.assets && result.assets.length > 0) {
        setUploading(true);
        try {
          const uploadedUrls = [];
          for (const asset of result.assets) {
            try {
              const url = await uploadService.uploadImage(
                asset.uri,
                asset.fileName || `gallery_${Date.now()}.jpg`,
                asset.mimeType || 'image/jpeg',
                folder
              );
              uploadedUrls.push(url || asset.uri);
            } catch (uErr) {
              console.warn('Image upload error:', uErr.message);
              uploadedUrls.push(asset.uri);
            }
          }
          if (multiple) {
            emitChange([...fileList, ...uploadedUrls]);
          } else {
            emitChange(uploadedUrls.slice(0, 1));
          }
        } finally {
          setUploading(false);
        }
      }
    } catch (err) {
      setUploading(false);
      Alert.alert('Gallery Error', err.message || 'Failed to select image from gallery');
    }
  };

  // 3. Document / File Selection (Supports multiple when multiple=true)
  const handleLaunchDocumentPicker = async () => {
    try {
      setPickerModalVisible(false);
      const result = await DocumentPicker.getDocumentAsync({
        type: [
          'application/pdf',
          'application/msword',
          'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          'application/vnd.ms-excel',
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'image/*',
        ],
        copyToCacheDirectory: true,
        multiple: Boolean(multiple),
      });

      if (!result.canceled && result.assets && result.assets.length > 0) {
        setUploading(true);
        try {
          const uploadedUrls = [];
          for (const asset of result.assets) {
            try {
              const isImg = asset.mimeType?.startsWith('image/') || asset.name?.match(/\.(jpg|jpeg|png|webp)$/i);
              let url = '';
              if (isImg) {
                url = await uploadService.uploadImage(asset.uri, asset.name, asset.mimeType || 'image/jpeg', folder);
              } else {
                url = await uploadService.uploadFile(asset.uri, asset.name, asset.mimeType || 'application/octet-stream', folder);
              }
              uploadedUrls.push(url || asset.uri);
            } catch (uErr) {
              console.warn('Doc upload error:', uErr.message);
              uploadedUrls.push(asset.uri);
            }
          }
          if (multiple) {
            emitChange([...fileList, ...uploadedUrls]);
          } else {
            emitChange(uploadedUrls.slice(0, 1));
          }
        } finally {
          setUploading(false);
        }
      }
    } catch (err) {
      setUploading(false);
      Alert.alert('Document Error', err.message || 'Failed to select document');
    }
  };

  // Download / Open Handler on File Click
  const handleDownloadOrOpen = async (fileUrl) => {
    if (!fileUrl) return;
    const resolvedUrl = resolveMediaUrl(fileUrl);
    if (!resolvedUrl) return;

    if (Platform.OS === 'web') {
      window.open(resolvedUrl, '_blank');
      return;
    }

    setDownloadingUrl(fileUrl);
    try {
      const rawName = fileUrl.split('/').pop().split('?')[0] || `attachment_${Date.now()}`;
      const localUri = `${FileSystem.documentDirectory}${Date.now()}_${rawName}`;

      const downloadRes = await FileSystem.downloadAsync(resolvedUrl, localUri);
      if (downloadRes?.uri) {
        if (await Sharing.isAvailableAsync()) {
          const ext = rawName.split('.').pop()?.toLowerCase();
          const mimeType = ext === 'pdf' ? 'application/pdf' : ext === 'png' ? 'image/png' : (ext === 'jpg' || ext === 'jpeg') ? 'image/jpeg' : undefined;
          await Sharing.shareAsync(downloadRes.uri, {
            dialogTitle: `Download ${rawName}`,
            mimeType,
          });
        } else {
          await Linking.openURL(resolvedUrl);
        }
      } else {
        await Linking.openURL(resolvedUrl);
      }
    } catch (err) {
      console.warn('Download error, falling back to openURL:', err.message);
      try {
        await Linking.openURL(resolvedUrl);
      } catch (openErr) {
        Alert.alert('Download Error', 'Could not open or download file.');
      }
    } finally {
      setDownloadingUrl(null);
    }
  };

  // Remove single item from list
  const handleRemoveItem = (index) => {
    const updated = fileList.filter((_, i) => i !== index);
    emitChange(updated);
  };

  return (
    <View style={[styles.container, style]}>
      {label ? (
        <Text style={[styles.label, { color: colors.textSecondary }]}>
          {label}
        </Text>
      ) : null}

      {/* Upload Trigger Button */}
      {!disabled ? (
        <TouchableOpacity
          style={[
            styles.uploadButton,
            {
              backgroundColor: isDark ? 'rgba(255, 255, 255, 0.06)' : colors.surfaceSecondary,
              borderColor: colors.border,
            },
          ]}
          onPress={() => setPickerModalVisible(true)}
          disabled={uploading}
          activeOpacity={0.7}
        >
          {uploading ? (
            <ActivityIndicator size="small" color={colors.primary} style={{ marginRight: 8 }} />
          ) : (
            <MaterialCommunityIcons
              name="tray-arrow-up"
              size={18}
              color={colors.text}
              style={{ marginRight: 6 }}
            />
          )}
          <Text style={[styles.buttonText, { color: colors.text }]}>
            {uploading ? 'Uploading...' : buttonText}
          </Text>
        </TouchableOpacity>
      ) : fileList.length === 0 ? (
        <Text style={{ fontSize: 13, color: colors.textTertiary, fontStyle: 'italic', marginVertical: 2 }}>
          No attachment uploaded
        </Text>
      ) : null}

      {/* Supported Files Hint */}
      {hint && !disabled ? (
        <Text style={[styles.hintText, { color: colors.textTertiary }]}>
          {hint}
        </Text>
      ) : null}

      {/* Attached Files List (1:1 Web Parity) */}
      {fileList.length > 0 && (
        <View style={styles.filesListContainer}>
          {fileList.map((fileUrl, index) => {
            const rawFileName = fileUrl ? fileUrl.split('/').pop().split('?')[0] : '';
            const isImg = fileUrl && (fileUrl.match(/\.(jpg|jpeg|png|webp|gif)$/i) || fileUrl.startsWith('file:') || fileUrl.startsWith('data:image'));
            const resolvedImg = isImg ? resolveMediaUrl(fileUrl) : null;
            const isDownloadingThis = downloadingUrl === fileUrl;

            return (
              <View key={`att_${index}_${fileUrl}`} style={styles.fileCard}>
                <TouchableOpacity
                  style={styles.fileLinkRow}
                  onPress={() => handleDownloadOrOpen(fileUrl)}
                  activeOpacity={0.7}
                >
                  {isImg && resolvedImg ? (
                    <Image source={{ uri: resolvedImg }} style={styles.thumbnail} resizeMode="cover" />
                  ) : (
                    <MaterialCommunityIcons name="paperclip" size={18} color={colors.primary} style={{ marginRight: 8 }} />
                  )}

                  <Text
                    style={[styles.fileNameText, { color: colors.primary }]}
                    numberOfLines={1}
                    ellipsizeMode="middle"
                  >
                    {rawFileName || `Attachment #${index + 1}`}
                  </Text>
                </TouchableOpacity>

                <View style={styles.actionsRow}>
                  {/* Download Action Button */}
                  <TouchableOpacity
                    onPress={() => handleDownloadOrOpen(fileUrl)}
                    activeOpacity={0.7}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    style={styles.actionBtn}
                    disabled={isDownloadingThis}
                  >
                    {isDownloadingThis ? (
                      <ActivityIndicator size={14} color={colors.primary} />
                    ) : (
                      <MaterialCommunityIcons name="tray-arrow-down" size={18} color={colors.primary} />
                    )}
                  </TouchableOpacity>

                  {/* Remove Button */}
                  {!disabled && (
                    <TouchableOpacity
                      onPress={() => handleRemoveItem(index)}
                      activeOpacity={0.7}
                      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      style={styles.removeBtn}
                    >
                      <MaterialCommunityIcons name="close-circle" size={19} color="#ef4444" />
                    </TouchableOpacity>
                  )}
                </View>
              </View>
            );
          })}
        </View>
      )}

      {/* Media Picker Action Bottom Sheet Modal */}
      <Modal
        visible={pickerModalVisible}
        transparent={true}
        animationType="fade"
        onRequestClose={() => setPickerModalVisible(false)}
      >
        <TouchableWithoutFeedback onPress={() => setPickerModalVisible(false)}>
          <View style={styles.modalOverlay}>
            <TouchableWithoutFeedback>
              <View
                style={[
                  styles.sheetContainer,
                  {
                    backgroundColor: isDark ? colors.card : colors.surface,
                    borderColor: colors.border,
                  },
                ]}
              >
                {/* Header */}
                <View style={styles.sheetHeader}>
                  <Text style={[styles.sheetTitle, { color: colors.text }]}>
                    Choose Media Source
                  </Text>
                  <TouchableOpacity
                    onPress={() => setPickerModalVisible(false)}
                    activeOpacity={0.7}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  >
                    <MaterialCommunityIcons name="close" size={20} color={colors.textTertiary} />
                  </TouchableOpacity>
                </View>

                {/* Option 1: Take Photo */}
                <TouchableOpacity
                  style={[styles.optionRow, { borderBottomColor: colors.border }]}
                  onPress={handleLaunchCamera}
                  activeOpacity={0.7}
                >
                  <View style={[styles.iconContainer, { backgroundColor: isDark ? 'rgba(59, 130, 246, 0.15)' : '#eff6ff' }]}>
                    <MaterialCommunityIcons name="camera" size={22} color="#3b82f6" />
                  </View>
                  <View style={styles.optionTextContainer}>
                    <Text style={[styles.optionTitle, { color: colors.text }]}>Take Photo</Text>
                    <Text style={[styles.optionSubtitle, { color: colors.textTertiary }]}>Capture using device camera</Text>
                  </View>
                  <MaterialCommunityIcons name="chevron-right" size={20} color={colors.textTertiary} />
                </TouchableOpacity>

                {/* Option 2: Gallery */}
                <TouchableOpacity
                  style={[styles.optionRow, { borderBottomColor: colors.border }]}
                  onPress={handleLaunchGallery}
                  activeOpacity={0.7}
                >
                  <View style={[styles.iconContainer, { backgroundColor: isDark ? 'rgba(168, 85, 247, 0.15)' : '#faf5ff' }]}>
                    <MaterialCommunityIcons name="image-multiple" size={22} color="#a855f7" />
                  </View>
                  <View style={styles.optionTextContainer}>
                    <Text style={[styles.optionTitle, { color: colors.text }]}>Choose from Gallery</Text>
                    <Text style={[styles.optionSubtitle, { color: colors.textTertiary }]}>
                      {multiple ? 'Select one or more images' : 'Select an image from photo library'}
                    </Text>
                  </View>
                  <MaterialCommunityIcons name="chevron-right" size={20} color={colors.textTertiary} />
                </TouchableOpacity>

                {/* Option 3: Document */}
                <TouchableOpacity
                  style={styles.optionRow}
                  onPress={handleLaunchDocumentPicker}
                  activeOpacity={0.7}
                >
                  <View style={[styles.iconContainer, { backgroundColor: isDark ? 'rgba(16, 185, 129, 0.15)' : '#ecfdf5' }]}>
                    <MaterialCommunityIcons name="file-document-outline" size={22} color="#10b981" />
                  </View>
                  <View style={styles.optionTextContainer}>
                    <Text style={[styles.optionTitle, { color: colors.text }]}>Browse Documents</Text>
                    <Text style={[styles.optionSubtitle, { color: colors.textTertiary }]}>
                      {multiple ? 'Select one or more PDF, DOCX, or files' : 'Select PDF, DOCX, or file'}
                    </Text>
                  </View>
                  <MaterialCommunityIcons name="chevron-right" size={20} color={colors.textTertiary} />
                </TouchableOpacity>
              </View>
            </TouchableWithoutFeedback>
          </View>
        </TouchableWithoutFeedback>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    marginBottom: 16,
  },
  label: {
    fontSize: 13,
    fontWeight: '600',
    marginBottom: 6,
  },
  uploadButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'flex-start',
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 8,
    borderWidth: 1,
  },
  buttonText: {
    fontSize: 13,
    fontWeight: '600',
  },
  hintText: {
    fontSize: 11,
    marginTop: 5,
  },
  filesListContainer: {
    marginTop: 10,
    gap: 8,
  },
  fileCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 6,
    paddingHorizontal: 0,
    borderWidth: 0,
    width: '100%',
  },
  fileLinkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    marginRight: 10,
  },
  thumbnail: {
    width: 26,
    height: 26,
    borderRadius: 4,
    marginRight: 8,
  },
  fileNameText: {
    fontSize: 12.5,
    fontWeight: '600',
    flexShrink: 1,
    textDecorationLine: 'underline',
  },
  actionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  actionBtn: {
    padding: 3,
  },
  removeBtn: {
    padding: 3,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.6)',
    justifyContent: 'flex-end',
  },
  sheetContainer: {
    width: '100%',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderWidth: 1,
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: Platform.OS === 'ios' ? 36 : 24,
    elevation: 12,
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.15,
    shadowRadius: 10,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 16,
    paddingBottom: 8,
  },
  sheetTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  iconContainer: {
    width: 44,
    height: 44,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 14,
  },
  optionTextContainer: {
    flex: 1,
  },
  optionTitle: {
    fontSize: 14,
    fontWeight: '600',
    marginBottom: 2,
  },
  optionSubtitle: {
    fontSize: 11,
  },
});
