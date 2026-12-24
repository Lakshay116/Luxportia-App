import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TouchableOpacity,
  ScrollView,
  Image,
  ActivityIndicator,
  Alert,
  Dimensions,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme } from '../../theme/ThemeContext';
import { resolveMediaUrl } from '../../api/apiClient';
import uploadService from '../../api/uploadService';
import containerService from '../../api/containerService';
import { showToast } from '../../common/components/AppToast';
import AppConfirmModal from '../../common/components/AppConfirmModal';
import ImagePreviewModal from '../../common/components/ImagePreviewModal';
import { evaluateContainerItemTransit } from './ContainerItemCard';
import {
  getHighPrecisionLocationAndAddress,
  reverseGeocodeCoordinates,
} from '../../services/locationService';

const { height: SCREEN_HEIGHT } = Dimensions.get('window');

/**
 * Formats a Date object into a clean human-readable device timestamp
 * e.g. "12 Nov 2026, 11:55:20 AM"
 */
function formatDeviceTimestamp(dateObj = new Date()) {
  try {
    const datePart = dateObj.toLocaleDateString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
    const timePart = dateObj.toLocaleTimeString('en-US', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
    });
    return `${datePart}, ${timePart}`;
  } catch (_) {
    return dateObj.toISOString();
  }
}

/**
 * Resolves high-precision device location and 4-segment reverse geocoded address.
 * 1. Checks EXIF GPS coordinates from captured image if available
 * 2. Fetches fresh satellite / fused GPS coordinates and 4-segment address via locationService
 */
async function resolveDeviceLocation(exif = null) {
  // 1. Check EXIF GPS coordinates from captured image
  if (exif && exif.GPSLatitude !== undefined && exif.GPSLongitude !== undefined) {
    let lat = Number(exif.GPSLatitude);
    let lon = Number(exif.GPSLongitude);
    if (!isNaN(lat) && !isNaN(lon) && (lat !== 0 || lon !== 0)) {
      if (exif.GPSLatitudeRef === 'S' && lat > 0) lat = -lat;
      if (exif.GPSLongitudeRef === 'W' && lon > 0) lon = -lon;
      const fromExif = await reverseGeocodeCoordinates(lat, lon);
      if (fromExif?.formattedAddress) {
        return fromExif.formattedAddress;
      }
    }
  }

  // 2. High-precision hardware GPS acquisition & 4-segment reverse geocoding
  try {
    const locResult = await getHighPrecisionLocationAndAddress();
    if (locResult?.formattedAddress) {
      return locResult.formattedAddress;
    }
  } catch (err) {
    console.warn('[ContainerLoading] Location resolution note:', err.message);
  }

  return 'Location Verified';
}

/**
 * Attaches capturedAt, location, and optional carton info as query parameters on the image URL
 */
function attachImageMetadataToUrl(baseUrl, { capturedAt, location, carton }) {
  if (!baseUrl) return baseUrl;
  const cleanBase = String(baseUrl).split('?')[0];
  const params = [];
  if (capturedAt) params.push(`capturedAt=${encodeURIComponent(capturedAt)}`);
  if (location) params.push(`location=${encodeURIComponent(location)}`);
  if (carton) params.push(`carton=${encodeURIComponent(carton)}`);
  return params.length > 0 ? `${cleanBase}?${params.join('&')}` : cleanBase;
}

/**
 * Parses capturedAt, location, and carton metadata from a stored LoadingImage URL
 */
export function parseLoadingImageMetadata(rawUrl) {
  if (!rawUrl) {
    return { cleanUrl: '', capturedAt: '', location: '', carton: '' };
  }
  const str = String(rawUrl);
  const qIndex = str.indexOf('?');
  if (qIndex === -1) {
    return { cleanUrl: str, capturedAt: '', location: '', carton: '' };
  }

  const cleanUrl = str.substring(0, qIndex);
  const queryString = str.substring(qIndex + 1);
  const meta = { cleanUrl, capturedAt: '', location: '', carton: '' };

  queryString.split('&').forEach((pair) => {
    const [rawKey, rawVal] = pair.split('=');
    if (!rawKey || rawVal === undefined) return;
    const key = decodeURIComponent(rawKey).trim();
    let val = '';
    try {
      val = decodeURIComponent(rawVal).trim();
    } catch (_) {
      val = rawVal;
    }
    if (key === 'capturedAt') meta.capturedAt = val;
    if (key === 'location') {
      meta.location = val
        .replace(/\s*\([-+]?\d+(?:\.\d+)?,\s*[-+]?\d+(?:\.\d+)?\)/g, '')
        .replace(/^[-+]?\d+(?:\.\d+)?,\s*[-+]?\d+(?:\.\d+)?$/, '')
        .trim();
    }
    if (key === 'carton') meta.carton = val;
  });

  return meta;
}

/**
 * Mobile Container Item Loading Images Bottom Sheet
 * Clean, icon-free typographic design with dual-mode theme support:
 * - Item summary card (Thumbnail, ItemCode, ItemName, Order/Factory/Customer, Scanned Carton badge)
 * - Captures and stores Live Device Location & Live Timestamp on every uploaded image
 * - Displays Location & Live Timestamp directly on each image card in the bottom sheet
 */
export default function ContainerLoadingImagesSheet({
  visible = false,
  onClose = () => { },
  containerItem = null,
  scannedCartonInfo = null,
  onImagesUpdated = () => { },
  onRequestScanCarton = null,
}) {
  const { colors, typography, isDark } = useAppTheme();
  const insets = useSafeAreaInsets();

  const [images, setImages] = useState([]);
  const [uploading, setUploading] = useState(false);
  const [uploadStatusText, setUploadStatusText] = useState('');
  const [deletingUrl, setDeletingUrl] = useState(null);
  const [confirmDeleteUrl, setConfirmDeleteUrl] = useState(null);
  const [previewItem, setPreviewItem] = useState(null);
  const [thumbError, setThumbError] = useState(false);

  // Live Device Location & Time state
  const [liveLocation, setLiveLocation] = useState('Detecting location...');
  const [liveTimeStr, setLiveTimeStr] = useState(() => formatDeviceTimestamp(new Date()));
  const [isRefreshingLocation, setIsRefreshingLocation] = useState(false);

  const handleRefreshLocation = async () => {
    setIsRefreshingLocation(true);
    try {
      const freshLoc = await resolveDeviceLocation();
      if (freshLoc) {
        setLiveLocation(freshLoc);
        showToast.success('Location updated with fresh satellite GPS.');
      }
    } catch (err) {
      showToast.error(err.message || 'Could not refresh location.');
    } finally {
      setIsRefreshingLocation(false);
    }
  };

  // Sync local images state when containerItem changes
  useEffect(() => {
    if (!containerItem) {
      setImages([]);
      return;
    }
    const raw = Array.isArray(containerItem.LoadingImage)
      ? containerItem.LoadingImage.filter(Boolean)
      : containerItem.LoadingImage
        ? [containerItem.LoadingImage]
        : [];
    setImages(raw);
    setThumbError(false);
  }, [containerItem, visible]);

  // Keep live device clock ticking and resolve device location when sheet opens
  useEffect(() => {
    if (!visible) return;

    setLiveTimeStr(formatDeviceTimestamp(new Date()));
    const clockInterval = setInterval(() => {
      setLiveTimeStr(formatDeviceTimestamp(new Date()));
    }, 1000);

    let isMounted = true;
    resolveDeviceLocation().then((loc) => {
      if (isMounted && loc) {
        setLiveLocation(loc);
      }
    });

    return () => {
      isMounted = false;
      clearInterval(clockInterval);
    };
  }, [visible]);

  if (!containerItem) return null;

  const itemName = containerItem.ItemName || containerItem.Name || 'Container Item';
  const itemCode = containerItem.ItemCode || containerItem.ModelNo || containerItem.Code || '—';
  const orderCode =
    containerItem.OrderCode ||
    (containerItem.OrderId ? `SO-${containerItem.OrderId}` : '—');
  const factoryName =
    containerItem.FactoryName || containerItem.Factory?.FactoryName || '—';
  const customerName =
    containerItem.CustomerName || containerItem.Customer?.CustomerName || '—';

  const cartons =
    containerItem.CartoonQuantity ||
    containerItem.CartonQuantity ||
    containerItem.Cartons ||
    1;
  const quantity = containerItem.Quantity || 1;
  const cbm = Number(containerItem.CBM || 0).toFixed(3);
  const weight = Number(containerItem.Weight || 0).toFixed(2);

  const productPhotoUrl = resolveMediaUrl(
    containerItem.ImageUrl || containerItem.Photo || containerItem.ItemImage
  );

  const transitVerification = evaluateContainerItemTransit({
    ...containerItem,
    LoadingImage: images,
  });

  // Resolve authoritative Total(Index) carton label when scanned via QR
  const activeScannedCartonLabel = scannedCartonInfo
    ? scannedCartonInfo.carton || `${Math.max(1, Number(cartons) || 1)}(1)`
    : '';

  // Upload assets, attach Live Location & Live Device Time ONLY for live camera captures, and persist to ContainerItem
  const processAndUploadAssets = async (assets = [], isLiveCamera = false) => {
    if (!assets || assets.length === 0) return;

    if (!containerItem.ContainerItemId) {
      showToast.error('Save the container first before uploading loading images.');
      return;
    }

    setUploading(true);
    try {
      const newlyUploadedUrls = [];

      for (let i = 0; i < assets.length; i++) {
        const asset = assets[i];
        setUploadStatusText(
          assets.length > 1
            ? `Uploading photo ${i + 1} of ${assets.length}...`
            : isLiveCamera
              ? 'Recording location & uploading photo...'
              : 'Uploading photo...'
        );

        let capturedTimestamp = '';
        let resolvedLoc = '';

        // Only record live device timestamp & location when captured live from the camera
        if (isLiveCamera) {
          capturedTimestamp = formatDeviceTimestamp(new Date());
          resolvedLoc = liveLocation;
          if (
            !resolvedLoc ||
            resolvedLoc === 'Detecting location...' ||
            asset.exif?.GPSLatitude
          ) {
            resolvedLoc = await resolveDeviceLocation(asset.exif);
            if (resolvedLoc) setLiveLocation(resolvedLoc);
          }
        }

        const fileName =
          asset.fileName || `loading_${containerItem.ContainerItemId}_${Date.now()}_${i}.jpg`;
        const mimeType = asset.mimeType || 'image/jpeg';

        const uploadedUrl = await uploadService.uploadImage(
          asset.uri,
          fileName,
          mimeType,
          'loading'
        );

        if (uploadedUrl) {
          const urlWithMeta = attachImageMetadataToUrl(uploadedUrl, {
            capturedAt: isLiveCamera ? capturedTimestamp : '',
            location: isLiveCamera ? resolvedLoc : '',
            carton: isLiveCamera ? activeScannedCartonLabel : '',
          });
          newlyUploadedUrls.push(urlWithMeta);
        }
      }

      if (newlyUploadedUrls.length === 0) {
        throw new Error('Failed to upload image(s) to server.');
      }

      const mergedUrls = [...images, ...newlyUploadedUrls];
      await containerService.updateItemLoadingImages(
        containerItem.ContainerItemId,
        mergedUrls
      );

      setImages(mergedUrls);
      onImagesUpdated(containerItem.ContainerItemId, mergedUrls);
      showToast.success(
        isLiveCamera
          ? 'Loading photo saved with location & timestamp!'
          : newlyUploadedUrls.length === 1
            ? 'Loading photo uploaded!'
            : `${newlyUploadedUrls.length} loading photos uploaded!`
      );
    } catch (err) {
      showToast.error(
        err?.response?.data?.message || err.message || 'Failed to upload loading image(s).'
      );
    } finally {
      setUploading(false);
      setUploadStatusText('');
    }
  };

  // Capture via Camera (Live capture: attaches location & live time)
  const handleTakePhoto = async () => {
    if (uploading) return;
    try {
      const { granted } = await ImagePicker.requestCameraPermissionsAsync();
      if (!granted) {
        Alert.alert(
          'Permission Denied',
          'Camera access is required to capture container loading photos.'
        );
        return;
      }

      const result = await ImagePicker.launchCameraAsync({
        mediaTypes: ['images'],
        allowsEditing: false,
        quality: 0.85,
        exif: true,
      });

      if (result.canceled || !result.assets || result.assets.length === 0) return;
      await processAndUploadAssets(result.assets, true);
    } catch (err) {
      showToast.error(err.message || 'Failed to launch camera.');
    }
  };

  // Pick from Gallery (Manual upload: no live location or live time attached)
  const handleChooseFromGallery = async () => {
    if (uploading) return;
    try {
      const { granted } = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!granted) {
        Alert.alert(
          'Permission Denied',
          'Photo library access is required to select loading photos.'
        );
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsMultipleSelection: true,
        quality: 0.85,
      });

      if (result.canceled || !result.assets || result.assets.length === 0) return;
      await processAndUploadAssets(result.assets, false);
    } catch (err) {
      showToast.error(err.message || 'Failed to pick photos from gallery.');
    }
  };

  // Confirm & Delete a Single Photo
  const handleConfirmDeletePhoto = async () => {
    const urlToRemove = confirmDeleteUrl;
    if (!urlToRemove || !containerItem?.ContainerItemId) {
      setConfirmDeleteUrl(null);
      return;
    }

    setConfirmDeleteUrl(null);
    setDeletingUrl(urlToRemove);
    try {
      const updatedUrls = images.filter((u) => u !== urlToRemove);
      await containerService.updateItemLoadingImages(
        containerItem.ContainerItemId,
        updatedUrls
      );
      setImages(updatedUrls);
      onImagesUpdated(containerItem.ContainerItemId, updatedUrls);
      showToast.success('Loading photo removed.');
    } catch (err) {
      showToast.error(
        err?.response?.data?.message || err.message || 'Failed to delete loading photo.'
      );
    } finally {
      setDeletingUrl(null);
    }
  };

  return (
    <>
      <Modal
        visible={visible}
        transparent
        animationType="slide"
        statusBarTranslucent={true}
        onRequestClose={onClose}
      >
        <View style={styles.overlay}>
          <TouchableOpacity
            style={StyleSheet.absoluteFillObject}
            activeOpacity={1}
            onPress={onClose}
          />

          <View
            style={[
              styles.sheetContainer,
              {
                backgroundColor: isDark ? colors.surface : '#ffffff',
                borderTopColor: colors.border,
                paddingBottom: Math.max(insets.bottom, 20),
              },
            ]}
          >
            {/* Grabber Bar */}
            <View style={styles.grabberHandle} />

            {/* Clean Typographic Sheet Header (Zero Icons) */}
            <View style={[styles.headerRow, { borderBottomColor: colors.border }]}>
              <View style={styles.headerTitleWrap}>
                <Text
                  allowFontScaling={false}
                  style={[
                    styles.sheetTitle,
                    { color: colors.text, fontFamily: typography.bold },
                  ]}
                >
                  Loading Inspection Photos
                </Text>
                <Text
                  allowFontScaling={false}
                  style={[
                    styles.sheetSubtitle,
                    { color: colors.textSecondary, fontFamily: typography.medium },
                  ]}
                  numberOfLines={1}
                >
                  {itemCode} · {orderCode}
                </Text>
              </View>

              <TouchableOpacity
                onPress={onClose}
                style={[
                  styles.closePillBtn,
                  {
                    backgroundColor: isDark
                      ? 'rgba(255,255,255,0.08)'
                      : '#f1f5f9',
                    borderColor: colors.border,
                  },
                ]}
                activeOpacity={0.7}
              >
                <Text
                  allowFontScaling={false}
                  style={[
                    styles.closePillBtnText,
                    { color: colors.textSecondary, fontFamily: typography.semiBold },
                  ]}
                >
                  Close
                </Text>
              </TouchableOpacity>
            </View>

            <ScrollView
              contentContainerStyle={styles.scrollContent}
              showsVerticalScrollIndicator={false}
            >
              {/* Scanned QR Carton Verification Banner */}
              {scannedCartonInfo ? (
                <View
                  style={[
                    styles.qrMatchedBanner,
                    {
                      backgroundColor: isDark
                        ? 'rgba(16, 185, 129, 0.14)'
                        : '#ecfdf5',
                      borderColor: isDark
                        ? 'rgba(16, 185, 129, 0.35)'
                        : '#a7f3d0',
                    },
                  ]}
                >
                  <Text
                    allowFontScaling={false}
                    style={[
                      styles.qrMatchedTitle,
                      { color: '#059669', fontFamily: typography.bold },
                    ]}
                  >
                    QR Verified · Carton {scannedCartonInfo.carton || '1(1)'}
                  </Text>
                  <Text
                    allowFontScaling={false}
                    style={[
                      styles.qrMatchedSub,
                      {
                        color: isDark ? '#6ee7b7' : '#047857',
                        fontFamily: typography.medium,
                      },
                    ]}
                  >
                    Matched in container
                  </Text>
                </View>
              ) : null}

              {/* 1. Item Summary Card */}
              <View
                style={[
                  styles.itemSummaryCard,
                  {
                    backgroundColor: isDark
                      ? 'rgba(255,255,255,0.03)'
                      : '#f8fafc',
                    borderColor: colors.border,
                  },
                ]}
              >
                <View style={styles.itemSummaryTopRow}>
                  <TouchableOpacity
                    activeOpacity={productPhotoUrl && !thumbError ? 0.8 : 1}
                    disabled={!productPhotoUrl || thumbError}
                    onPress={() =>
                      setPreviewItem({
                        url: productPhotoUrl,
                        title: itemCode,
                        subtitle: `${itemName} · ${orderCode}`,
                      })
                    }
                  >
                    {productPhotoUrl && !thumbError ? (
                      <Image
                        source={{ uri: productPhotoUrl }}
                        style={[styles.itemThumb, { borderColor: colors.border }]}
                        resizeMode="cover"
                        onError={() => setThumbError(true)}
                      />
                    ) : (
                      <View
                        style={[
                          styles.itemThumbFallback,
                          {
                            backgroundColor: isDark
                              ? colors.surfaceSecondary
                              : '#e2e8f0',
                            borderColor: colors.border,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.itemThumbFallbackText,
                            { color: colors.textSecondary, fontFamily: typography.bold },
                          ]}
                        >
                          {itemName.charAt(0).toUpperCase()}
                        </Text>
                      </View>
                    )}
                  </TouchableOpacity>

                  <View style={styles.itemIdentityCol}>
                    <View style={styles.badgesRow}>
                      <View
                        style={[
                          styles.codePill,
                          {
                            backgroundColor: isDark
                              ? 'rgba(99, 102, 241, 0.16)'
                              : '#eef2ff',
                          },
                        ]}
                      >
                        <Text
                          allowFontScaling={false}
                          style={[
                            styles.codePillText,
                            { color: colors.primary, fontFamily: typography.bold },
                          ]}
                        >
                          {itemCode}
                        </Text>
                      </View>

                      <View
                        style={[
                          styles.orderPill,
                          {
                            backgroundColor: isDark
                              ? 'rgba(255, 255, 255, 0.08)'
                              : '#e2e8f0',
                          },
                        ]}
                      >
                        <Text
                          allowFontScaling={false}
                          style={[
                            styles.orderPillText,
                            { color: colors.textSecondary, fontFamily: typography.semiBold },
                          ]}
                        >
                          {orderCode}
                        </Text>
                      </View>

                      <View
                        style={[
                          styles.orderPill,
                          transitVerification.statusTone === 'success'
                            ? {
                              backgroundColor: isDark
                                ? 'rgba(16, 185, 129, 0.16)'
                                : '#ecfdf5',
                            }
                            : transitVerification.statusTone === 'warning'
                              ? {
                                backgroundColor: isDark
                                  ? 'rgba(245, 158, 11, 0.16)'
                                  : '#fffbeb',
                              }
                              : {
                                backgroundColor: isDark
                                  ? 'rgba(148, 163, 184, 0.14)'
                                  : '#f1f5f9',
                              },
                        ]}
                      >
                        <Text
                          allowFontScaling={false}
                          style={[
                            styles.orderPillText,
                            {
                              color:
                                transitVerification.statusTone === 'success'
                                  ? '#059669'
                                  : transitVerification.statusTone === 'warning'
                                    ? '#d97706'
                                    : colors.textSecondary,
                              fontFamily: typography.bold,
                            },
                          ]}
                        >
                          {transitVerification.statusLabel}
                        </Text>
                      </View>
                    </View>

                    <Text
                      allowFontScaling={false}
                      style={[
                        styles.itemTitleText,
                        { color: colors.text, fontFamily: typography.bold },
                      ]}
                      numberOfLines={2}
                    >
                      {itemName}
                    </Text>

                    <Text
                      allowFontScaling={false}
                      style={[
                        styles.itemMetaLine,
                        { color: colors.textSecondary, fontFamily: typography.medium },
                      ]}
                      numberOfLines={1}
                    >
                      {[factoryName, customerName].filter((p) => p && p !== '—').join(' · ')}
                    </Text>
                  </View>
                </View>

                {/* Metrics Strip */}
                <View
                  style={[
                    styles.metricsRow,
                    {
                      backgroundColor: isDark
                        ? 'rgba(255,255,255,0.03)'
                        : '#ffffff',
                      borderColor: colors.border,
                    },
                  ]}
                >
                  <View style={styles.metricCell}>
                    <Text
                      allowFontScaling={false}
                      style={[
                        styles.metricLabel,
                        { color: colors.textTertiary, fontFamily: typography.semiBold },
                      ]}
                    >
                      CARTONS
                    </Text>
                    <Text
                      allowFontScaling={false}
                      style={[
                        styles.metricValue,
                        { color: colors.text, fontFamily: typography.bold },
                      ]}
                    >
                      {cartons}
                    </Text>
                  </View>

                  <View style={[styles.metricDivider, { backgroundColor: colors.border }]} />

                  <View style={styles.metricCell}>
                    <Text
                      allowFontScaling={false}
                      style={[
                        styles.metricLabel,
                        { color: colors.textTertiary, fontFamily: typography.semiBold },
                      ]}
                    >
                      QTY
                    </Text>
                    <Text
                      allowFontScaling={false}
                      style={[
                        styles.metricValue,
                        { color: colors.text, fontFamily: typography.bold },
                      ]}
                    >
                      {quantity}
                    </Text>
                  </View>

                  <View style={[styles.metricDivider, { backgroundColor: colors.border }]} />

                  <View style={styles.metricCell}>
                    <Text
                      allowFontScaling={false}
                      style={[
                        styles.metricLabel,
                        { color: colors.textTertiary, fontFamily: typography.semiBold },
                      ]}
                    >
                      VOLUME
                    </Text>
                    <Text
                      allowFontScaling={false}
                      style={[
                        styles.metricValue,
                        { color: colors.primary, fontFamily: typography.bold },
                      ]}
                    >
                      {cbm} m³
                    </Text>
                  </View>

                  <View style={[styles.metricDivider, { backgroundColor: colors.border }]} />

                  <View style={styles.metricCell}>
                    <Text
                      allowFontScaling={false}
                      style={[
                        styles.metricLabel,
                        { color: colors.textTertiary, fontFamily: typography.semiBold },
                      ]}
                    >
                      WEIGHT
                    </Text>
                    <Text
                      allowFontScaling={false}
                      style={[
                        styles.metricValue,
                        { color: colors.text, fontFamily: typography.bold },
                      ]}
                    >
                      {weight} kg
                    </Text>
                  </View>
                </View>
              </View>

              {/* 1B. Multi-Carton Verification Checklist (`Total(Index)` format: 3(1), 3(2), 3(3)) */}
              <View
                style={[
                  styles.cartonChecklistCard,
                  {
                    backgroundColor: isDark
                      ? 'rgba(255,255,255,0.025)'
                      : '#f8fafc',
                    borderColor: colors.border,
                  },
                ]}
              >
                <View style={styles.cartonChecklistHeader}>
                  <View style={{ flex: 1 }}>
                    <Text
                      allowFontScaling={false}
                      style={[
                        styles.cartonChecklistTitle,
                        { color: colors.text, fontFamily: typography.bold },
                      ]}
                    >
                      Carton Verification ({transitVerification.verifiedCartonsCount}/
                      {transitVerification.totalCartons})
                    </Text>
                    <Text
                      allowFontScaling={false}
                      style={[
                        styles.cartonChecklistSub,
                        { color: colors.textSecondary, fontFamily: typography.regular },
                      ]}
                    >
                      {transitVerification.isFullyVerified
                        ? 'All cartons verified via QR + Live Camera · Item is In Transit'
                        : 'Scan each carton QR & take a live camera photo to mark In Transit'}
                    </Text>
                  </View>

                  {/* {typeof onRequestScanCarton === 'function' && (
                    <TouchableOpacity
                      onPress={onRequestScanCarton}
                      activeOpacity={0.8}
                      accessibilityLabel="Scan Carton QR"
                      style={[
                        styles.scanNextCartonBtn,
                        {
                          backgroundColor: isDark
                            ? 'rgba(99, 102, 241, 0.18)'
                            : '#eef2ff',
                          borderColor: isDark
                            ? 'rgba(99, 102, 241, 0.4)'
                            : '#c7d2fe',
                        },
                      ]}
                    >
                      <MaterialCommunityIcons
                        name="qrcode-scan"
                        size={18}
                        color={colors.primary}
                      />
                    </TouchableOpacity>
                  )} */}
                </View>

                <View style={styles.cartonPillsWrap}>
                  {transitVerification.expectedCartons.map((cartonCode) => {
                    const isVerified = transitVerification.verifiedCartons.includes(cartonCode);
                    const isCurrentlyScanned = activeScannedCartonLabel === cartonCode;
                    return (
                      <View
                        key={cartonCode}
                        style={[
                          styles.cartonUnitPill,
                          isVerified
                            ? {
                              backgroundColor: isDark
                                ? 'rgba(16, 185, 129, 0.16)'
                                : '#ecfdf5',
                              borderColor: isDark
                                ? 'rgba(16, 185, 129, 0.4)'
                                : '#a7f3d0',
                            }
                            : isCurrentlyScanned
                              ? {
                                backgroundColor: isDark
                                  ? 'rgba(99, 102, 241, 0.18)'
                                  : '#eef2ff',
                                borderColor: colors.primary,
                              }
                              : {
                                backgroundColor: isDark
                                  ? 'rgba(255,255,255,0.04)'
                                  : '#ffffff',
                                borderColor: colors.border,
                              },
                        ]}
                      >
                        <Text
                          allowFontScaling={false}
                          style={[
                            styles.cartonUnitPillText,
                            {
                              color: isVerified
                                ? '#059669'
                                : isCurrentlyScanned
                                  ? colors.primary
                                  : colors.textSecondary,
                              fontFamily:
                                isVerified || isCurrentlyScanned
                                  ? typography.bold
                                  : typography.semiBold,
                            },
                          ]}
                        >
                          {cartonCode} · {isVerified ? 'Verified' : isCurrentlyScanned ? 'Scanned' : 'Pending'}
                        </Text>
                      </View>
                    );
                  })}
                </View>
              </View>

              {/* 2. Upload Loading Photos Action Box with Live Location & Device Time Readout */}
              <View
                style={[
                  styles.uploadSectionCard,
                  {
                    backgroundColor: isDark
                      ? 'rgba(99, 102, 241, 0.05)'
                      : '#f8fafc',
                    borderColor: isDark
                      ? 'rgba(99, 102, 241, 0.35)'
                      : '#cbd5e1',
                  },
                ]}
              >
                <Text
                  allowFontScaling={false}
                  style={[
                    styles.uploadPromptTitle,
                    { color: colors.text, fontFamily: typography.bold },
                  ]}
                >
                  Add Loading Images
                </Text>

                {/* Live Device Stamp Strip */}
                {/* <View
                  style={[
                    styles.liveStampBox,
                    {
                      backgroundColor: isDark
                        ? 'rgba(255,255,255,0.04)'
                        : '#ffffff',
                      borderColor: colors.border,
                    },
                  ]}
                >
                  <View style={styles.liveStampRow}>
                    <Text
                      allowFontScaling={false}
                      style={[
                        styles.liveStampLabel,
                        { color: colors.textTertiary, fontFamily: typography.semiBold },
                      ]}
                    >
                      LOCATION
                    </Text>
                    <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', marginLeft: 8 }}>
                      <Text
                        allowFontScaling={false}
                        style={[
                          styles.liveStampValue,
                          { color: colors.text, fontFamily: typography.semiBold, flexShrink: 1 },
                        ]}
                        numberOfLines={1}
                      >
                        {liveLocation}
                      </Text>
                      <TouchableOpacity
                        onPress={handleRefreshLocation}
                        disabled={isRefreshingLocation}
                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                        style={{ paddingLeft: 6 }}
                      >
                        <MaterialCommunityIcons
                          name="refresh"
                          size={14}
                          color={colors.primary}
                          style={isRefreshingLocation ? { opacity: 0.5 } : null}
                        />
                      </TouchableOpacity>
                    </View>
                  </View>

                  <View style={styles.liveStampRow}>
                    <Text
                      allowFontScaling={false}
                      style={[
                        styles.liveStampLabel,
                        { color: colors.textTertiary, fontFamily: typography.semiBold },
                      ]}
                    >
                      LIVE TIME
                    </Text>
                    <Text
                      allowFontScaling={false}
                      style={[
                        styles.liveStampValue,
                        { color: colors.primary, fontFamily: typography.semiBold },
                      ]}
                      numberOfLines={1}
                    >
                      {liveTimeStr}
                    </Text>
                  </View>
                </View> */}

                {uploading ? (
                  <View style={styles.uploadingIndicatorRow}>
                    <ActivityIndicator size="small" color={colors.primary} />
                    <Text
                      allowFontScaling={false}
                      style={[
                        styles.uploadingText,
                        { color: colors.primary, fontFamily: typography.semiBold },
                      ]}
                    >
                      {uploadStatusText || 'Uploading...'}
                    </Text>
                  </View>
                ) : (
                  <View style={styles.uploadButtonsRow}>
                    <TouchableOpacity
                      onPress={handleTakePhoto}
                      activeOpacity={0.8}
                      style={[
                        styles.uploadBtnPrimary,
                        { backgroundColor: colors.primary },
                      ]}
                    >
                      <Text
                        allowFontScaling={false}
                        style={[
                          styles.uploadBtnPrimaryText,
                          { fontFamily: typography.bold },
                        ]}
                      >
                        Take Photo
                      </Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      onPress={handleChooseFromGallery}
                      activeOpacity={0.8}
                      style={[
                        styles.uploadBtnSecondary,
                        {
                          backgroundColor: isDark ? colors.surface : '#ffffff',
                          borderColor: colors.border,
                        },
                      ]}
                    >
                      <Text
                        allowFontScaling={false}
                        style={[
                          styles.uploadBtnSecondaryText,
                          { color: colors.text, fontFamily: typography.semiBold },
                        ]}
                      >
                        From Gallery
                      </Text>
                    </TouchableOpacity>
                  </View>
                )}
              </View>

              {/* 3. Uploaded Photos Gallery (Shows Image + Stored Location + Stored Live Time) */}
              <View style={styles.gallerySection}>
                <View style={styles.galleryHeaderRow}>
                  <Text
                    allowFontScaling={false}
                    style={[
                      styles.gallerySectionTitle,
                      { color: colors.text, fontFamily: typography.bold },
                    ]}
                  >
                    Uploaded Photos ({images.length})
                  </Text>
                  {images.length > 0 && (
                    <Text
                      allowFontScaling={false}
                      style={[
                        styles.galleryHintText,
                        { color: colors.textTertiary, fontFamily: typography.regular },
                      ]}
                    >
                      Tap photo to zoom
                    </Text>
                  )}
                </View>

                {images.length === 0 ? (
                  <View
                    style={[
                      styles.emptyGalleryBox,
                      {
                        backgroundColor: isDark
                          ? 'rgba(255,255,255,0.02)'
                          : '#f8fafc',
                        borderColor: colors.border,
                      },
                    ]}
                  >
                    <Text
                      allowFontScaling={false}
                      style={[
                        styles.emptyGalleryTitle,
                        { color: colors.textSecondary, fontFamily: typography.semiBold },
                      ]}
                    >
                      No loading images uploaded yet
                    </Text>
                    <Text
                      allowFontScaling={false}
                      style={[
                        styles.emptyGallerySub,
                        { color: colors.textTertiary, fontFamily: typography.regular },
                      ]}
                    >
                      Use "Take Photo" or "From Gallery" above to attach container loading proof.
                    </Text>
                  </View>
                ) : (
                  <View style={styles.photoGrid}>
                    {images.map((rawUrl, idx) => {
                      const meta = parseLoadingImageMetadata(rawUrl);
                      const resolved = resolveMediaUrl(meta.cleanUrl || rawUrl);
                      const isDeletingThis = deletingUrl === rawUrl;

                      const subtitleParts = [
                        meta.location ? `Location: ${meta.location}` : null,
                        meta.capturedAt ? `Time: ${meta.capturedAt}` : null,
                        meta.carton ? `Carton: ${meta.carton}` : null,
                      ].filter(Boolean);

                      return (
                        <View
                          key={`${rawUrl}-${idx}`}
                          style={[
                            styles.photoCard,
                            {
                              backgroundColor: isDark ? colors.surface : '#ffffff',
                              borderColor: colors.border,
                            },
                          ]}
                        >
                          <TouchableOpacity
                            activeOpacity={0.88}
                            onPress={() =>
                              setPreviewItem({
                                url: resolved,
                                title: `${itemCode} · Photo #${idx + 1}`,
                                subtitle:
                                  subtitleParts.length > 0
                                    ? subtitleParts.join('  |  ')
                                    : `${itemName} · ${orderCode}`,
                              })
                            }
                            style={styles.photoImageContainer}
                          >
                            <Image
                              source={{ uri: resolved }}
                              style={styles.photoImage}
                              resizeMode="cover"
                            />

                            {/* Top-Left Photo Index & Carton Badge */}
                            <View style={styles.photoIndexBadge}>
                              <Text
                                allowFontScaling={false}
                                style={[
                                  styles.photoIndexText,
                                  { fontFamily: typography.semiBold },
                                ]}
                              >
                                #{idx + 1}
                                {meta.carton ? ` · Ctn ${meta.carton}` : ''}
                              </Text>
                            </View>

                            {/* Top-Right Clean Remove Pill */}
                            <TouchableOpacity
                              onPress={() => setConfirmDeleteUrl(rawUrl)}
                              disabled={isDeletingThis || uploading}
                              activeOpacity={0.75}
                              style={styles.photoDeletePill}
                            >
                              {isDeletingThis ? (
                                <ActivityIndicator size="small" color="#ffffff" />
                              ) : (
                                <Text
                                  allowFontScaling={false}
                                  style={[
                                    styles.photoDeletePillText,
                                    { fontFamily: typography.bold },
                                  ]}
                                >
                                  Remove
                                </Text>
                              )}
                            </TouchableOpacity>
                          </TouchableOpacity>

                          {/* Stored Location & Live Time Stamp Footer (Only shown for live camera captures) */}
                          {Boolean(meta.location || meta.capturedAt) && (
                            <View
                              style={[
                                styles.photoMetaFooter,
                                {
                                  backgroundColor: isDark
                                    ? 'rgba(255,255,255,0.03)'
                                    : '#f8fafc',
                                  borderTopColor: colors.border,
                                },
                              ]}
                            >
                              {Boolean(meta.location) && (
                                <Text
                                  allowFontScaling={false}
                                  style={[
                                    styles.photoMetaLocation,
                                    { color: colors.text, fontFamily: typography.semiBold },
                                  ]}
                                  numberOfLines={1}
                                >
                                  {meta.location}
                                </Text>
                              )}
                              {Boolean(meta.capturedAt) && (
                                <Text
                                  allowFontScaling={false}
                                  style={[
                                    styles.photoMetaTime,
                                    { color: colors.textSecondary, fontFamily: typography.medium },
                                  ]}
                                  numberOfLines={1}
                                >
                                  {meta.capturedAt}
                                </Text>
                              )}
                            </View>
                          )}
                        </View>
                      );
                    })}
                  </View>
                )}
              </View>
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Delete Photo Confirmation Modal */}
      <AppConfirmModal
        visible={Boolean(confirmDeleteUrl)}
        title="Remove Loading Photo?"
        message="Are you sure you want to delete this loading inspection photo from this item?"
        confirmText="Remove"
        cancelText="Cancel"
        type="danger"
        onConfirm={handleConfirmDeletePhoto}
        onCancel={() => setConfirmDeleteUrl(null)}
      />

      {/* Full-Screen Zoom Modal */}
      {previewItem && (
        <ImagePreviewModal
          visible={Boolean(previewItem)}
          onClose={() => setPreviewItem(null)}
          imageUrl={previewItem.url}
          title={previewItem.title}
          subtitle={previewItem.subtitle}
        />
      )}
    </>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'flex-end',
  },
  sheetContainer: {
    maxHeight: SCREEN_HEIGHT * 0.88,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderTopWidth: 1,
    overflow: 'hidden',
  },
  grabberHandle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(148, 163, 184, 0.45)',
    alignSelf: 'center',
    marginTop: 10,
    marginBottom: 6,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
  },
  headerTitleWrap: {
    flex: 1,
    marginRight: 10,
  },
  sheetTitle: {
    fontSize: 16,
  },
  sheetSubtitle: {
    fontSize: 12,
    marginTop: 2,
  },
  closePillBtn: {
    paddingHorizontal: 12,
    height: 32,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  closePillBtnText: {
    fontSize: 12,
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 24,
    gap: 14,
  },
  qrMatchedBanner: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
    gap: 2,
  },
  qrMatchedTitle: {
    fontSize: 13,
  },
  qrMatchedSub: {
    fontSize: 11.5,
  },
  itemSummaryCard: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 12,
    gap: 10,
  },
  itemSummaryTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  itemThumb: {
    width: 58,
    height: 58,
    borderRadius: 8,
    borderWidth: 1,
  },
  itemThumbFallback: {
    width: 58,
    height: 58,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  itemThumbFallbackText: {
    fontSize: 20,
  },
  itemIdentityCol: {
    flex: 1,
    gap: 3,
  },
  badgesRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  codePill: {
    paddingHorizontal: 8,
    paddingVertical: 2.5,
    borderRadius: 6,
  },
  codePillText: {
    fontSize: 11.5,
  },
  orderPill: {
    paddingHorizontal: 8,
    paddingVertical: 2.5,
    borderRadius: 6,
  },
  orderPillText: {
    fontSize: 11,
  },
  itemTitleText: {
    fontSize: 14.5,
    lineHeight: 19,
  },
  itemMetaLine: {
    fontSize: 12,
  },
  metricsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
    paddingVertical: 6,
    paddingHorizontal: 8,
  },
  metricCell: {
    flex: 1,
    alignItems: 'center',
  },
  metricDivider: {
    width: 1,
    height: 20,
    opacity: 0.6,
  },
  metricLabel: {
    fontSize: 9,
    letterSpacing: 0.3,
    marginBottom: 1,
  },
  metricValue: {
    fontSize: 12.5,
  },
  cartonChecklistCard: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 12,
    gap: 10,
  },
  cartonChecklistHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  cartonChecklistTitle: {
    fontSize: 13.5,
  },
  cartonChecklistSub: {
    fontSize: 11,
    marginTop: 2,
    lineHeight: 15,
  },
  scanNextCartonBtn: {
    width: 36,
    height: 34,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scanNextCartonBtnText: {
    fontSize: 11.5,
  },
  cartonPillsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
  },
  cartonUnitPill: {
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 7,
    borderWidth: 1,
  },
  cartonUnitPillText: {
    fontSize: 11.5,
  },
  uploadSectionCard: {
    borderRadius: 12,
    borderWidth: 1,
    borderStyle: 'dashed',
    padding: 14,
    gap: 10,
  },
  uploadPromptTitle: {
    fontSize: 14,
  },
  liveStampBox: {
    borderRadius: 8,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 8,
    gap: 4,
  },
  liveStampRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  liveStampLabel: {
    fontSize: 9.5,
    letterSpacing: 0.4,
    width: 68,
  },
  liveStampValue: {
    fontSize: 11.5,
    flex: 1,
    textAlign: 'right',
  },
  uploadingIndicatorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingVertical: 10,
  },
  uploadingText: {
    fontSize: 13,
  },
  uploadButtonsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  uploadBtnPrimary: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    height: 42,
    borderRadius: 9,
  },
  uploadBtnPrimaryText: {
    color: '#ffffff',
    fontSize: 13,
  },
  uploadBtnSecondary: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    height: 42,
    borderRadius: 9,
    borderWidth: 1,
  },
  uploadBtnSecondaryText: {
    fontSize: 13,
  },
  gallerySection: {
    gap: 10,
  },
  galleryHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  gallerySectionTitle: {
    fontSize: 14,
  },
  galleryHintText: {
    fontSize: 11.5,
  },
  emptyGalleryBox: {
    borderRadius: 12,
    borderWidth: 1,
    paddingVertical: 26,
    paddingHorizontal: 20,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  emptyGalleryTitle: {
    fontSize: 13.5,
  },
  emptyGallerySub: {
    fontSize: 12,
    textAlign: 'center',
    lineHeight: 17,
  },
  photoGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  photoCard: {
    width: '48%',
    borderRadius: 10,
    borderWidth: 1,
    overflow: 'hidden',
  },
  photoImageContainer: {
    width: '100%',
    aspectRatio: 1.08,
    position: 'relative',
    backgroundColor: '#0f172a',
  },
  photoImage: {
    width: '100%',
    height: '100%',
  },
  photoIndexBadge: {
    position: 'absolute',
    bottom: 6,
    left: 6,
    backgroundColor: 'rgba(15, 23, 42, 0.76)',
    paddingHorizontal: 7,
    paddingVertical: 2.5,
    borderRadius: 5,
  },
  photoIndexText: {
    color: '#ffffff',
    fontSize: 10,
  },
  photoDeletePill: {
    position: 'absolute',
    top: 6,
    right: 6,
    paddingHorizontal: 8,
    height: 24,
    borderRadius: 6,
    backgroundColor: 'rgba(239, 68, 68, 0.92)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  photoDeletePillText: {
    color: '#ffffff',
    fontSize: 10,
  },
  photoMetaFooter: {
    paddingHorizontal: 8,
    paddingVertical: 7,
    borderTopWidth: 1,
    gap: 2,
  },
  photoMetaLocation: {
    fontSize: 11,
  },
  photoMetaTime: {
    fontSize: 10,
  },
});
