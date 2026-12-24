import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  Modal,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
} from 'react-native';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import * as FileSystem from 'expo-file-system/legacy';
import { Ionicons } from '@expo/vector-icons';
import { useAppTheme } from '../../theme/ThemeContext';
import { AppButton, showToast } from '../../common/components';
import { layoutPlanService } from '../../api/layoutPlanService';
import { resolveMediaUrl } from '../../api/apiClient';
import { referenceFromReading } from './workspaceUtils';
import { fmtPrice } from './matchUtils';

/**
 * Mobile 1:1 equivalent of Web's PhotoModal (Workspace / View in Plan).
 * Supports BOTH Camera capture and Gallery upload via expo-image-picker,
 * runs AI dimension reading + Item Master visual search in parallel,
 * and allows selecting a matched Item Master product or placing as a reference photo.
 */
export default function WorkspacePhotoModal({
  visible,
  onClose,
  requirementName = '',
  extra = false,
  itemOnly = false,
  onPickMaster,
  onReference,
  onAddToMaster = null,
}) {
  const { colors } = useAppTheme();

  const [asset, setAsset] = useState(null);
  const [loading, setLoading] = useState(false);
  const [savingRef, setSavingRef] = useState(false);
  const [reading, setReading] = useState(null);
  const [matches, setMatches] = useState([]);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!visible) {
      setAsset(null);
      setLoading(false);
      setSavingRef(false);
      setReading(null);
      setMatches([]);
      setError(null);
    }
  }, [visible]);

  const analyzeAsset = async (picked) => {
    setAsset(picked);
    setLoading(true);
    setReading(null);
    setMatches([]);
    setError(null);
    try {
      const mime = picked.mimeType || 'image/jpeg';
      let b64 = picked.base64 || null;
      if (!b64 && picked.uri) {
        try {
          b64 = await FileSystem.readAsStringAsync(picked.uri, {
            encoding: FileSystem.EncodingType.Base64,
          });
        } catch {
          b64 = null;
        }
      }
      const dataUrl = b64 ? `data:${mime};base64,${b64}` : null;
      const [readRes, matchRes] = await Promise.allSettled([
        dataUrl ? layoutPlanService.readFurniturePhoto(dataUrl) : Promise.resolve(null),
        layoutPlanService.matchFurniturePhoto(picked),
      ]);
      if (readRes.status === 'fulfilled' && readRes.value) {
        setReading(readRes.value);
      } else if (readRes.status === 'rejected' && matchRes.status !== 'rejected') {
        showToast.warning('Could not read size from photo — you can enter size after placing.');
      }
      if (matchRes.status === 'fulfilled' && Array.isArray(matchRes.value)) {
        setMatches(matchRes.value);
      }
      if (readRes.status === 'rejected' && matchRes.status === 'rejected') {
        setError('Could not read or match this photo. Please try another photo.');
      }
    } catch (err) {
      setError(err?.message || 'Could not analyze photo');
    } finally {
      setLoading(false);
    }
  };

  const handleCaptureCamera = async () => {
    try {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) {
        showToast.warning('Camera permission is required to take a photo.');
        return;
      }
      const res = await ImagePicker.launchCameraAsync({
        mediaTypes: ['images'],
        quality: 0.75,
        base64: true,
      });
      if (!res.canceled && res.assets?.[0]) {
        await analyzeAsset(res.assets[0]);
      }
    } catch (err) {
      showToast.error(err?.message || 'Could not open camera');
    }
  };

  const handlePickGallery = async () => {
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        showToast.warning('Photo library permission is required to choose a photo.');
        return;
      }
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        quality: 0.75,
        base64: true,
      });
      if (!res.canceled && res.assets?.[0]) {
        await analyzeAsset(res.assets[0]);
      }
    } catch (err) {
      showToast.error(err?.message || 'Could not open gallery');
    }
  };

  const handleUseReference = async () => {
    if (!asset || !onReference) return;
    setSavingRef(true);
    try {
      let imageUrl = null;
      try {
        imageUrl = await layoutPlanService.uploadItemImage(asset);
      } catch {
        // Fallback to null image if upload fails; size reading is still preserved
      }
      const refPiece = referenceFromReading(reading, requirementName, { image: imageUrl || null });
      onReference(refPiece);
      onClose?.();
    } catch (err) {
      showToast.error(err?.message || 'Could not add reference photo');
    } finally {
      setSavingRef(false);
    }
  };

  const formatReadSize = (sz) => {
    if (!sz) return null;
    if (sz.DiameterMm && !sz.LengthMm) return `dia ${Math.round(sz.DiameterMm)} mm`;
    if (sz.LengthMm && sz.WidthMm) {
      return `${Math.round(sz.LengthMm)} × ${Math.round(sz.WidthMm)}${sz.HeightMm ? ` × ${Math.round(sz.HeightMm)}` : ''} mm`;
    }
    return null;
  };

  const readSizeLabel = formatReadSize(reading?.size);

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={[styles.backdrop, { backgroundColor: colors.backdrop }]}>
        <View
          style={[
            styles.sheet,
            {
              backgroundColor: colors.surface,
              borderColor: colors.border,
            },
          ]}
        >
          {/* Header */}
          <View style={[styles.header, { borderBottomColor: colors.border }]}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.title, { color: colors.text }]} numberOfLines={1}>
                {extra ? 'Add Extra from Photo' : `Upload Photo${requirementName ? ` · ${requirementName}` : ''}`}
              </Text>
              <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
                Take a photo or choose from gallery to match Item Master
              </Text>
            </View>
            <TouchableOpacity onPress={onClose} hitSlop={10} style={styles.closeBtn}>
              <Ionicons name="close" size={22} color={colors.textSecondary} />
            </TouchableOpacity>
          </View>

          <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
            {/* Camera + Gallery Picker */}
            <View style={styles.pickerRow}>
              <TouchableOpacity
                style={[
                  styles.pickerCard,
                  {
                    backgroundColor: colors.primaryLight,
                    borderColor: colors.primary,
                  },
                ]}
                onPress={handleCaptureCamera}
                disabled={loading || savingRef}
              >
                <Ionicons name="camera-outline" size={26} color={colors.primary} />
                <Text style={[styles.pickerLabel, { color: colors.primary }]}>
                  Take Photo
                </Text>
                <Text style={[styles.pickerHint, { color: colors.textSecondary }]}>
                  Use camera
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[
                  styles.pickerCard,
                  {
                    backgroundColor: colors.surfaceSecondary,
                    borderColor: colors.border,
                  },
                ]}
                onPress={handlePickGallery}
                disabled={loading || savingRef}
              >
                <Ionicons name="images-outline" size={26} color={colors.text} />
                <Text style={[styles.pickerLabel, { color: colors.text }]}>
                  Gallery
                </Text>
                <Text style={[styles.pickerHint, { color: colors.textSecondary }]}>
                  Choose photo
                </Text>
              </TouchableOpacity>
            </View>

            {/* Preview + AI reading */}
            {asset ? (
              <View
                style={[
                  styles.previewBox,
                  {
                    backgroundColor: colors.surfaceSecondary,
                    borderColor: colors.border,
                  },
                ]}
              >
                <Image source={{ uri: asset.uri }} style={styles.previewImg} contentFit="cover" />
                <View style={styles.previewMeta}>
                  <Text style={[styles.previewName, { color: colors.text }]} numberOfLines={2}>
                    {reading?.name || requirementName || 'Uploaded photo'}
                  </Text>
                  {loading ? (
                    <View style={styles.loadingRow}>
                      <ActivityIndicator size="small" color={colors.primary} />
                      <Text style={[styles.loadingTxt, { color: colors.textSecondary }]}>
                        Reading dimensions & searching Item Master…
                      </Text>
                    </View>
                  ) : readSizeLabel ? (
                    <Text style={[styles.previewSize, { color: colors.textSecondary }]}>
                      Estimated size: {readSizeLabel}
                    </Text>
                  ) : (
                    <Text style={[styles.previewSize, { color: colors.textTertiary }]}>
                      Size can be adjusted after placing on plan
                    </Text>
                  )}
                </View>
              </View>
            ) : null}

            {error ? (
              <View
                style={[
                  styles.alertBox,
                  { backgroundColor: colors.errorLight, borderColor: colors.error },
                ]}
              >
                <Ionicons name="alert-circle-outline" size={16} color={colors.error} />
                <Text style={[styles.alertTxt, { color: colors.error }]}>{error}</Text>
              </View>
            ) : null}

            {/* Matched Item Master items */}
            {!loading && asset ? (
              <View style={styles.section}>
                <Text style={[styles.sectionTitle, { color: colors.text }]}>
                  Item Master matches ({matches.length})
                </Text>

                {matches.length === 0 ? (
                  <Text style={[styles.emptyTxt, { color: colors.textSecondary }]}>
                    No close Item Master match found for this photo.
                  </Text>
                ) : (
                  matches.map((m) => {
                    const sz = formatReadSize(m.Size);
                    return (
                      <View
                        key={String(m.ItemId)}
                        style={[
                          styles.matchRow,
                          {
                            backgroundColor: colors.surface,
                            borderColor: colors.border,
                          },
                        ]}
                      >
                        {m.ImageUrl ? (
                          <Image
                            source={{ uri: resolveMediaUrl(m.ImageUrl) }}
                            style={[styles.matchThumb, { backgroundColor: colors.surfaceSecondary }]}
                            contentFit="cover"
                          />
                        ) : (
                          <View
                            style={[
                              styles.matchThumb,
                              styles.matchThumbEmpty,
                              { backgroundColor: colors.surfaceSecondary },
                            ]}
                          >
                            <Ionicons name="cube-outline" size={20} color={colors.textTertiary} />
                          </View>
                        )}
                        <View style={{ flex: 1, gap: 2 }}>
                          <View style={styles.matchTopRow}>
                            <Text style={[styles.matchName, { color: colors.text }]} numberOfLines={1}>
                              {m.ItemName || m.ItemCode}
                            </Text>
                            {m.Similarity ? (
                              <View
                                style={[
                                  styles.simBadge,
                                  { backgroundColor: colors.successLight },
                                ]}
                              >
                                <Text style={[styles.simTxt, { color: colors.success }]}>
                                  {Math.round(m.Similarity)}%
                                </Text>
                              </View>
                            ) : null}
                          </View>
                          <Text style={[styles.matchSub, { color: colors.textSecondary }]} numberOfLines={1}>
                            {[m.ItemCode, m.FactoryName].filter(Boolean).join(' · ')}
                          </Text>
                          <Text style={[styles.matchMeta, { color: colors.textTertiary }]} numberOfLines={1}>
                            {[sz, m.MRP ? fmtPrice(m.MRP, m.CurrencySymbol || '¥') : null].filter(Boolean).join(' · ')}
                          </Text>
                        </View>
                        <TouchableOpacity
                          style={[styles.useBtn, { backgroundColor: colors.primary }]}
                          onPress={() => {
                            onPickMaster?.(m);
                            onClose?.();
                          }}
                        >
                          <Text style={[styles.useBtnTxt, { color: colors.activeNavText }]}>
                            Use
                          </Text>
                        </TouchableOpacity>
                      </View>
                    );
                  })
                )}

                {!extra && !itemOnly && onReference ? (
                  <View style={styles.refWrap}>
                    <AppButton
                      title={savingRef ? 'Placing photo…' : 'Use as reference photo on plan'}
                      onPress={handleUseReference}
                      loading={savingRef}
                      disabled={savingRef}
                      variant="outline"
                    />
                  </View>
                ) : null}

                {onAddToMaster ? (
                  <View style={styles.refWrap}>
                    <AppButton
                      title={savingRef ? 'Uploading photo…' : 'Add to the Item Master'}
                      loading={savingRef}
                      disabled={savingRef}
                      variant="secondary"
                      onPress={async () => {
                        setSavingRef(true);
                        try {
                          let uploadedUrl = null;
                          try {
                            uploadedUrl = await layoutPlanService.uploadItemImage(asset);
                          } catch {
                            uploadedUrl = null;
                          }
                          onClose?.();
                          onAddToMaster({
                            name: reading?.name || requirementName || 'Furniture',
                            size: reading?.size || {},
                            imageUrl: uploadedUrl,
                            note: reading?.note || '',
                          });
                        } finally {
                          setSavingRef(false);
                        }
                      }}
                    />
                  </View>
                ) : null}
              </View>
            ) : null}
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
    backgroundColor: 'rgba(15, 23, 42, 0.5)',
  },
  sheet: {
    maxHeight: '88%',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderTopWidth: 1,
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
    gap: 10,
  },
  title: {
    fontSize: 16,
    fontWeight: '700',
  },
  subtitle: {
    fontSize: 12,
    marginTop: 2,
  },
  closeBtn: {
    padding: 4,
  },
  body: {
    padding: 16,
    paddingBottom: 28,
    gap: 14,
  },
  pickerRow: {
    flexDirection: 'row',
    gap: 12,
  },
  pickerCard: {
    flex: 1,
    borderRadius: 14,
    borderWidth: 1,
    paddingVertical: 16,
    paddingHorizontal: 12,
    alignItems: 'center',
    gap: 4,
  },
  pickerLabel: {
    fontSize: 14,
    fontWeight: '700',
    marginTop: 4,
  },
  pickerHint: {
    fontSize: 11,
  },
  previewBox: {
    flexDirection: 'row',
    borderRadius: 12,
    borderWidth: 1,
    padding: 10,
    gap: 12,
    alignItems: 'center',
  },
  previewImg: {
    width: 68,
    height: 68,
    borderRadius: 10,
  },
  previewMeta: {
    flex: 1,
    gap: 4,
  },
  previewName: {
    fontSize: 14,
    fontWeight: '700',
  },
  previewSize: {
    fontSize: 12,
  },
  loadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  loadingTxt: {
    fontSize: 12,
    flex: 1,
  },
  alertBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: 10,
    borderWidth: 1,
    padding: 10,
  },
  alertTxt: {
    fontSize: 12,
    flex: 1,
  },
  section: {
    gap: 10,
  },
  sectionTitle: {
    fontSize: 14,
    fontWeight: '700',
  },
  emptyTxt: {
    fontSize: 13,
  },
  matchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 12,
    borderWidth: 1,
    padding: 10,
    gap: 10,
  },
  matchThumb: {
    width: 52,
    height: 52,
    borderRadius: 8,
  },
  matchThumbEmpty: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  matchTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  matchName: {
    fontSize: 13,
    fontWeight: '700',
    flex: 1,
  },
  simBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  simTxt: {
    fontSize: 11,
    fontWeight: '700',
  },
  matchSub: {
    fontSize: 11,
  },
  matchMeta: {
    fontSize: 11,
  },
  useBtn: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
  },
  useBtnTxt: {
    fontSize: 12,
    fontWeight: '700',
  },
  refWrap: {
    marginTop: 6,
  },
});
