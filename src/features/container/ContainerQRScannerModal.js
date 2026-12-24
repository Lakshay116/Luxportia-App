import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  Dimensions,
  StatusBar,
  BackHandler,
} from 'react-native';
import { CameraView, Camera, scanFromURLAsync } from 'expo-camera';
import * as ImagePicker from 'expo-image-picker';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme } from '../../theme/ThemeContext';
import { showToast } from '../../common/components/AppToast';
import { getHighPrecisionLocationAndAddress } from '../../services/locationService';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const VIEWFINDER_SIZE = Math.min(SCREEN_WIDTH * 0.7, 264);

const BARCODE_SETTINGS = {
  barcodeTypes: ['qr'],
};

/**
 * Parses a raw QR code string into a structured object.
 * Supports JSON payloads from generate_carton_labels_pdf.py as well as key-value or plain ItemCode strings.
 */
export function parseCartonQrPayload(rawText) {
  if (!rawText || typeof rawText !== 'string') return null;
  const trimmed = rawText.trim();
  if (!trimmed) return null;

  // 1. Standard JSON payload from Luxportia Carton Label PDF
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed && typeof parsed === 'object') {
        return {
          itemCode: String(parsed.itemCode || parsed.ItemCode || parsed.modelNo || '').trim(),
          itemName: String(parsed.itemName || parsed.ItemName || '').trim(),
          orderNo: String(parsed.orderNo || parsed.OrderCode || parsed.orderCode || '').trim(),
          factory: String(parsed.factory || parsed.FactoryName || parsed.factoryName || '').trim(),
          customer: String(parsed.customer || parsed.CustomerName || parsed.customerName || '').trim(),
          carton: String(parsed.carton || '').trim(),
          cartonIndex: parsed.cartonIndex || null,
          totalCartons: parsed.totalCartons || null,
          packingListId: parsed.packingListId || parsed.PackingListId || null,
          packingListName: parsed.packingListName || parsed.PackingListName || null,
          packingListItemId: parsed.packingListItemId || parsed.PackingListItemId || null,
          orderItemId: parsed.orderItemId || parsed.OrderItemId || null,
          raw: trimmed,
        };
      }
    } catch (_) {
      // Fall through to text parsing
    }
  }

  // 2. Fallback plain text or key:value format
  return {
    itemCode: trimmed,
    itemName: '',
    orderNo: '',
    factory: '',
    customer: '',
    carton: '',
    packingListId: null,
    packingListItemId: null,
    orderItemId: null,
    raw: trimmed,
  };
}

/**
 * Decodes a QR code from a local image URI using expo-camera's native scanFromURLAsync
 */
async function decodeQrFromImageUri(uri) {
  const scanFn = scanFromURLAsync || Camera?.scanFromURLAsync;
  if (typeof scanFn === 'function') {
    const results = await scanFn(uri, ['qr']);
    if (Array.isArray(results) && results.length > 0 && results[0]?.data) {
      return results[0].data;
    }
  }
  return null;
}

/**
 * ContainerQRScannerModal
 * Full-screen live Camera QR Scanner rendered directly in the main Activity window
 * (avoids Android Dialog/Modal SurfaceView occlusion so camera preview renders cleanly).
 */
export default function ContainerQRScannerModal({
  visible = false,
  onClose = () => {},
  onQrScanned = () => {},
  containerCode = '',
}) {
  const { colors, typography } = useAppTheme();
  const insets = useSafeAreaInsets();

  const [hasCameraPermission, setHasCameraPermission] = useState(null);
  const [cameraError, setCameraError] = useState(null);
  const [torchEnabled, setTorchEnabled] = useState(false);
  const [decodingImage, setDecodingImage] = useState(false);
  const [layoutPass, setLayoutPass] = useState(0);
  const [currentLocation, setCurrentLocation] = useState(null);
  const [isResolvingLocation, setIsResolvingLocation] = useState(false);

  const scanLockRef = useRef(false);
  const readyTimersRef = useRef([]);
  const onQrScannedRef = useRef(onQrScanned);
  onQrScannedRef.current = onQrScanned;

  const requestCameraAccess = useCallback(async () => {
    setCameraError(null);
    try {
      const current = await Camera.getCameraPermissionsAsync();
      if (current?.granted || current?.status === 'granted') {
        setHasCameraPermission(true);
        return true;
      }
      const res = await Camera.requestCameraPermissionsAsync();
      const granted = Boolean(res?.granted || res?.status === 'granted');
      setHasCameraPermission(granted);
      return granted;
    } catch (_) {
      try {
        const fallback = await ImagePicker.requestCameraPermissionsAsync();
        const granted = Boolean(fallback?.granted);
        setHasCameraPermission(granted);
        return granted;
      } catch (__) {
        setHasCameraPermission(false);
        return false;
      }
    }
  }, []);

  useEffect(() => {
    if (!visible) {
      scanLockRef.current = false;
      setCameraError(null);
      setTorchEnabled(false);
      setDecodingImage(false);
      setLayoutPass(0);
      setCurrentLocation(null);
      setIsResolvingLocation(false);
      readyTimersRef.current.forEach(clearTimeout);
      readyTimersRef.current = [];
      return;
    }

    scanLockRef.current = false;
    setLayoutPass(0);
    requestCameraAccess();

    // Pre-fetch fresh high-precision GPS coordinates & 4-segment address in background
    let isCancelled = false;
    setIsResolvingLocation(true);
    getHighPrecisionLocationAndAddress()
      .then((loc) => {
        if (!isCancelled && loc) {
          setCurrentLocation(loc);
        }
      })
      .catch((err) => {
        console.warn('[Scanner] Location pre-fetch note:', err.message);
      })
      .finally(() => {
        if (!isCancelled) setIsResolvingLocation(false);
      });

    const backSub = BackHandler.addEventListener('hardwareBackPress', () => {
      onClose();
      return true;
    });

    return () => {
      isCancelled = true;
      backSub.remove();
      readyTimersRef.current.forEach(clearTimeout);
      readyTimersRef.current = [];
    };
  }, [visible, onClose, requestCameraAccess]);

  const handleCameraReady = useCallback(() => {
    readyTimersRef.current.forEach(clearTimeout);
    const t1 = setTimeout(() => setLayoutPass(1), 60);
    const t2 = setTimeout(() => setLayoutPass(2), 260);
    readyTimersRef.current = [t1, t2];
  }, []);

  const handleDetectedQrData = useCallback(async (rawData) => {
    if (scanLockRef.current) return;
    const parsed = parseCartonQrPayload(rawData);
    if (!parsed || (!parsed.itemCode && !parsed.packingListItemId && !parsed.orderItemId)) {
      showToast.warning('Invalid QR code format. Please scan a Luxportia Carton Label QR.');
      return;
    }

    scanLockRef.current = true;
    setIsResolvingLocation(true);

    let loc = currentLocation;
    // Always attempt fresh 0-cached satellite fix on scan
    try {
      loc = await getHighPrecisionLocationAndAddress();
      setCurrentLocation(loc);
    } catch (locErr) {
      console.warn('[Scanner] Live GPS capture note:', locErr.message);
    } finally {
      setIsResolvingLocation(false);
    }

    const enriched = {
      ...parsed,
      latitude: loc?.latitude || null,
      longitude: loc?.longitude || null,
      accuracy: loc?.accuracy || null,
      geoLocation: loc?.formattedAddress || null,
      address: loc?.formattedAddress || null,
      addressSegments: loc?.segments || null,
      scannedAt: new Date().toISOString(),
    };

    onQrScannedRef.current(enriched);
  }, [currentLocation]);

  const handleBarcodeScanned = useCallback(
    (scanningResult) => {
      const data = scanningResult?.data;
      if (data && !scanLockRef.current) {
        handleDetectedQrData(data);
      }
    },
    [handleDetectedQrData]
  );

  // Fallback 1: Capture photo of QR code using system camera and decode it
  const handleCaptureQrPhoto = async () => {
    if (decodingImage) return;
    try {
      const { granted } = await ImagePicker.requestCameraPermissionsAsync();
      if (!granted) {
        Alert.alert('Permission Required', 'Camera access is required to scan the QR label.');
        return;
      }

      const result = await ImagePicker.launchCameraAsync({
        mediaTypes: ['images'],
        allowsEditing: false,
        quality: 0.9,
      });

      if (result.canceled || !result.assets || result.assets.length === 0) return;

      setDecodingImage(true);
      const rawQr = await decodeQrFromImageUri(result.assets[0].uri);
      if (!rawQr) {
        showToast.error('Could not detect a QR code in the photo. Move closer to the QR label and try again.');
        return;
      }
      handleDetectedQrData(rawQr);
    } catch (_) {
      showToast.error('Failed to read QR code from photo.');
    } finally {
      setDecodingImage(false);
    }
  };

  // Fallback 2: Scan QR from a Gallery image / screenshot of the Packing List Label
  const handlePickQrFromGallery = async () => {
    if (decodingImage) return;
    try {
      const { granted } = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!granted) {
        Alert.alert('Permission Required', 'Gallery access is required to scan a label image.');
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        allowsMultipleSelection: false,
        quality: 1,
      });

      if (result.canceled || !result.assets || result.assets.length === 0) return;

      setDecodingImage(true);
      const rawQr = await decodeQrFromImageUri(result.assets[0].uri);
      if (!rawQr) {
        showToast.error('Could not detect a valid QR code in the selected image. Crop closer to the QR code.');
        return;
      }
      handleDetectedQrData(rawQr);
    } catch (_) {
      showToast.error('Failed to decode QR code from gallery image.');
    } finally {
      setDecodingImage(false);
    }
  };

  if (!visible) return null;

  return (
    <View style={styles.screenRoot}>
      <StatusBar barStyle="light-content" backgroundColor="#0f172a" />

      {/* Top Header Bar (Clean Typographic Buttons, Zero Icons) */}
      <View
        style={[
          styles.topHeader,
          { paddingTop: Math.max(insets.top, 12) + 6 },
        ]}
      >
        <TouchableOpacity
          onPress={onClose}
          activeOpacity={0.75}
          style={styles.headerPillBtn}
        >
          <Text
            allowFontScaling={false}
            style={[styles.headerPillBtnText, { fontFamily: typography.semiBold }]}
          >
            Close
          </Text>
        </TouchableOpacity>

        <View style={styles.headerCenter}>
          <Text
            allowFontScaling={false}
            style={[styles.headerTitle, { fontFamily: typography.bold }]}
          >
            Scan Carton QR
          </Text>
          {containerCode ? (
            <Text
              allowFontScaling={false}
              style={[styles.headerSubtitle, { fontFamily: typography.medium }]}
            >
              {containerCode}
            </Text>
          ) : null}
        </View>

        <TouchableOpacity
          onPress={() => setTorchEnabled((prev) => !prev)}
          activeOpacity={0.75}
          style={[
            styles.headerPillBtn,
            torchEnabled && {
              backgroundColor: 'rgba(245, 158, 11, 0.32)',
              borderColor: 'rgba(251, 191, 36, 0.6)',
            },
          ]}
        >
          <Text
            allowFontScaling={false}
            style={[
              styles.headerPillBtnText,
              {
                color: torchEnabled ? '#fbbf24' : '#ffffff',
                fontFamily: typography.semiBold,
              },
            ]}
          >
            {torchEnabled ? 'Torch On' : 'Torch'}
          </Text>
        </TouchableOpacity>
      </View>

      {/* Main Camera Viewport (Rendered directly in Activity Window so SurfaceView is visible) */}
      <View style={styles.cameraSection} collapsable={false}>
        {hasCameraPermission === null ? (
          <View style={styles.centerFallback}>
            <ActivityIndicator size="large" color={colors.primary} />
            <Text
              allowFontScaling={false}
              style={[styles.statusSubtitle, { fontFamily: typography.medium }]}
            >
              Starting camera...
            </Text>
          </View>
        ) : hasCameraPermission === false ? (
          <View style={styles.centerFallback}>
            <View style={styles.statusCard}>
              <Text
                allowFontScaling={false}
                style={[styles.statusTitle, { fontFamily: typography.bold }]}
              >
                Camera Permission Required
              </Text>
              <Text
                allowFontScaling={false}
                style={[styles.statusSubtitle, { fontFamily: typography.regular }]}
              >
                Grant camera access to scan the Packing List Carton Label QR code.
              </Text>
              <TouchableOpacity
                onPress={requestCameraAccess}
                activeOpacity={0.8}
                style={[styles.primaryActionBtn, { backgroundColor: colors.primary }]}
              >
                <Text
                  allowFontScaling={false}
                  style={[styles.primaryActionBtnText, { fontFamily: typography.bold }]}
                >
                  Allow Camera Access
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        ) : cameraError ? (
          <View style={styles.centerFallback}>
            <View style={styles.statusCard}>
              <Text
                allowFontScaling={false}
                style={[styles.statusTitle, { fontFamily: typography.bold }]}
              >
                Camera Unavailable
              </Text>
              <Text
                allowFontScaling={false}
                style={[styles.statusSubtitle, { fontFamily: typography.regular }]}
              >
                {cameraError}
              </Text>
              <TouchableOpacity
                onPress={handleCaptureQrPhoto}
                activeOpacity={0.8}
                style={[styles.primaryActionBtn, { backgroundColor: colors.primary }]}
              >
                <Text
                  allowFontScaling={false}
                  style={[styles.primaryActionBtnText, { fontFamily: typography.bold }]}
                >
                  Capture QR Photo
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        ) : (
          <View style={styles.cameraFill} collapsable={false}>
            <CameraView
              style={{
                position: 'absolute',
                top: 0,
                left: 0,
                right: 0,
                bottom: layoutPass === 0 ? 2 : layoutPass === 1 ? 1 : 0,
              }}
              facing="back"
              enableTorch={torchEnabled}
              barcodeScannerSettings={BARCODE_SETTINGS}
              onCameraReady={handleCameraReady}
              onBarcodeScanned={handleBarcodeScanned}
              onMountError={(e) => {
                setCameraError(e?.message || 'Could not start camera preview.');
              }}
            />

            {/* Viewfinder Frame Overlay */}
            <View style={styles.viewfinderOverlay} pointerEvents="none">
              <View style={styles.viewfinderBox}>
                <View style={[styles.corner, styles.cornerTL]} />
                <View style={[styles.corner, styles.cornerTR]} />
                <View style={[styles.corner, styles.cornerBL]} />
                <View style={[styles.corner, styles.cornerBR]} />
              </View>

              {/* Location HUD Badge */}
              <View style={styles.locationPill}>
                <Text
                  allowFontScaling={false}
                  style={[styles.locationPillText, { fontFamily: typography.medium }]}
                  numberOfLines={1}
                >
                  {isResolvingLocation
                    ? '📍 Acquiring Satellite GPS...'
                    : currentLocation?.formattedAddress
                    ? `📍 ${currentLocation.formattedAddress}`
                    : '📍 High-Precision GPS Active'}
                </Text>
              </View>

              <View style={styles.instructionPill}>
                <Text
                  allowFontScaling={false}
                  style={[styles.instructionText, { fontFamily: typography.semiBold }]}
                >
                  Align the Carton Label QR code inside the frame
                </Text>
              </View>
            </View>
          </View>
        )}
      </View>

      {/* Bottom Clean Actions Dock */}
      <View
        style={[
          styles.bottomActionsDock,
          { paddingBottom: Math.max(insets.bottom, 16) },
        ]}
      >
        <TouchableOpacity
          onPress={handleCaptureQrPhoto}
          disabled={decodingImage}
          activeOpacity={0.8}
          style={[styles.bottomPrimaryBtn, { backgroundColor: colors.primary }]}
        >
          <Text
            allowFontScaling={false}
            style={[styles.bottomPrimaryBtnText, { fontFamily: typography.bold }]}
          >
            Capture QR Photo
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          onPress={handlePickQrFromGallery}
          disabled={decodingImage}
          activeOpacity={0.8}
          style={styles.bottomSecondaryBtn}
        >
          <Text
            allowFontScaling={false}
            style={[styles.bottomSecondaryBtnText, { fontFamily: typography.semiBold }]}
          >
            Scan from Gallery
          </Text>
        </TouchableOpacity>
      </View>

      {/* Decoding Progress Overlay */}
      {decodingImage && (
        <View style={styles.decodingOverlay}>
          <View style={styles.decodingCard}>
            <ActivityIndicator size="large" color={colors.primary} />
            <Text
              allowFontScaling={false}
              style={[styles.decodingText, { fontFamily: typography.semiBold }]}
            >
              Reading Carton Label QR...
            </Text>
          </View>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screenRoot: {
    flex: 1,
    backgroundColor: 'transparent',
  },
  topHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingBottom: 12,
    backgroundColor: '#0f172a',
  },
  headerPillBtn: {
    paddingHorizontal: 14,
    height: 36,
    borderRadius: 8,
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.22)',
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: 68,
  },
  headerPillBtnText: {
    color: '#ffffff',
    fontSize: 13,
  },
  headerCenter: {
    alignItems: 'center',
    flex: 1,
    paddingHorizontal: 8,
  },
  headerTitle: {
    color: '#ffffff',
    fontSize: 16,
  },
  headerSubtitle: {
    color: '#94a3b8',
    fontSize: 11.5,
    marginTop: 1,
  },
  cameraSection: {
    flex: 1,
    backgroundColor: 'transparent',
    overflow: 'hidden',
  },
  cameraFill: {
    flex: 1,
    width: '100%',
    alignSelf: 'stretch',
    position: 'relative',
    backgroundColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
  },
  viewfinderOverlay: {
    flex: 1,
    width: '100%',
    alignSelf: 'stretch',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  viewfinderBox: {
    width: VIEWFINDER_SIZE,
    height: VIEWFINDER_SIZE,
    borderRadius: 18,
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.45)',
    backgroundColor: 'transparent',
    position: 'relative',
  },
  corner: {
    position: 'absolute',
    width: 30,
    height: 30,
    borderColor: '#38bdf8',
  },
  cornerTL: {
    top: -2,
    left: -2,
    borderTopWidth: 4,
    borderLeftWidth: 4,
    borderTopLeftRadius: 14,
  },
  cornerTR: {
    top: -2,
    right: -2,
    borderTopWidth: 4,
    borderRightWidth: 4,
    borderTopRightRadius: 14,
  },
  cornerBL: {
    bottom: -2,
    left: -2,
    borderBottomWidth: 4,
    borderLeftWidth: 4,
    borderBottomLeftRadius: 14,
  },
  cornerBR: {
    bottom: -2,
    right: -2,
    borderBottomWidth: 4,
    borderRightWidth: 4,
    borderBottomRightRadius: 14,
  },
  locationPill: {
    marginTop: 14,
    paddingHorizontal: 14,
    paddingVertical: 5,
    borderRadius: 20,
    backgroundColor: 'rgba(0, 0, 0, 0.72)',
    borderWidth: 1,
    borderColor: 'rgba(52, 211, 153, 0.45)', // subtle emerald border
    maxWidth: SCREEN_WIDTH * 0.85,
  },
  locationPillText: {
    fontSize: 11,
    color: '#a7f3d0', // subtle emerald/green
    textAlign: 'center',
  },
  instructionPill: {
    marginTop: 10,
    backgroundColor: 'rgba(15, 23, 42, 0.85)',
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.4)',
  },
  instructionText: {
    color: '#f8fafc',
    fontSize: 12.5,
    textAlign: 'center',
  },
  centerFallback: {
    flex: 1,
    backgroundColor: '#0f172a',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
    gap: 12,
  },
  statusCard: {
    backgroundColor: '#1e293b',
    borderRadius: 16,
    paddingHorizontal: 24,
    paddingVertical: 24,
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.14)',
    width: '100%',
    maxWidth: 340,
  },
  statusTitle: {
    color: '#ffffff',
    fontSize: 16,
    textAlign: 'center',
  },
  statusSubtitle: {
    color: '#cbd5e1',
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 19,
  },
  primaryActionBtn: {
    marginTop: 8,
    paddingHorizontal: 20,
    height: 42,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryActionBtnText: {
    color: '#ffffff',
    fontSize: 13,
  },
  bottomActionsDock: {
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: 16,
    paddingTop: 12,
    backgroundColor: '#0f172a',
  },
  bottomPrimaryBtn: {
    flex: 1,
    height: 44,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bottomPrimaryBtnText: {
    color: '#ffffff',
    fontSize: 13,
  },
  bottomSecondaryBtn: {
    flex: 1,
    height: 44,
    borderRadius: 10,
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.22)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  bottomSecondaryBtnText: {
    color: '#f8fafc',
    fontSize: 13,
  },
  decodingOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(15, 23, 42, 0.78)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  decodingCard: {
    backgroundColor: '#1e293b',
    paddingHorizontal: 24,
    paddingVertical: 20,
    borderRadius: 14,
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.14)',
  },
  decodingText: {
    color: '#ffffff',
    fontSize: 13.5,
  },
});
