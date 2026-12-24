import React, { useState, useEffect, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TouchableOpacity,
  ScrollView,
  Image,
  Dimensions,
  Alert,
  ActivityIndicator,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme } from '../../theme/ThemeContext';
import apiClient, { resolveMediaUrl } from '../../api/apiClient';
import uploadService from '../../api/uploadService';
import { showToast, AppToastContainer } from '../../common/components/AppToast';
import { getCurrencySymbol } from '../../utils/currencyHelper';
import AppStatusBadge from '../../common/components/AppStatusBadge';
import ImagePreviewModal from '../../common/components/ImagePreviewModal';
import { resolveOrderItemCbm } from '../../utils/cbmHelper';
import { evaluateContainerItemTransit } from '../container/ContainerItemCard';

const { height: SCREEN_HEIGHT } = Dimensions.get('window');

/**
 * ItemInfoBottomSheet Component for Mobile
 * Mirrors Web's ItemInfoModal - displays interactive multi-image product gallery,
 * single authoritative item status badge, commercial breakdown, complete technical specs,
 * and uploaded QC Inspection Photos with direct add capability at the bottom.
 */
export const isContainerLoadingPhoto = (att, containerItem = null, orderItem = null) => {
  if (!att) return false;
  if (att.Type === 'CONTAINER_IMAGE') return true;
  if (att.AiInsight?.type === 'CONTAINER_LOADING') return true;
  if (att.AttachmentType === 'Loading' || att.AttachmentType === 'ContainerLoading') return true;
  const url = String(att.FileUrl || att.url || att.previewUrl || '');
  const fileName = String(att.FileName || att.name || '');
  if (
    url.includes('capturedAt=') ||
    url.includes('carton=') ||
    url.includes('/loading/') ||
    fileName.startsWith('Loading_Photo_') ||
    fileName.startsWith('loading_')
  ) {
    return true;
  }
  const cleanUrl = url.split('?')[0];
  const loadingImgs = Array.isArray(containerItem?.LoadingImage)
    ? containerItem.LoadingImage
    : Array.isArray(orderItem?.LoadingImage)
      ? orderItem.LoadingImage
      : [];
  if (loadingImgs.some((lUrl) => String(lUrl).split('?')[0] === cleanUrl)) {
    return true;
  }
  return false;
};

export default function ItemInfoBottomSheet({
  visible = false,
  onClose = () => { },
  orderItem = null,
  attachments = [],
  onPhotosUpdated = () => { },
  isOrderFinalized = false,
  serviceChargePercent = null,
  logisticChargePercent = null,
  exchangeRate = null,
}) {
  const { colors, isDark } = useAppTheme();
  const insets = useSafeAreaInsets();
  const [activeImageIndex, setActiveImageIndex] = useState(0);
  const [previewModalVisible, setPreviewModalVisible] = useState(false);
  const [selectedZoomPhoto, setSelectedZoomPhoto] = useState(null);
  const [fetchedAttachments, setFetchedAttachments] = useState([]);
  const [loadingAttachments, setLoadingAttachments] = useState(false);
  const [isUploadingQc, setIsUploadingQc] = useState(false);
  const [deletedPhotoKeys, setDeletedPhotoKeys] = useState(new Set());

  const isFinalized = Boolean(
    isOrderFinalized ||
    (orderItem?.Order?.OrderStatus && orderItem.Order.OrderStatus !== 'Draft')
  );

  const item = orderItem?.Item || {};
  const itemCode = item?.ItemCode || `ITM-${orderItem?.ItemId || '000'}`;
  const productName = item?.ItemName || 'Unnamed Item';
  const category = item?.Category || 'General';
  const factory = orderItem?.Factory || item?.Factory || {};
  const factoryName = factory?.FactoryName || (orderItem?.FactoryId ? `Factory #${orderItem.FactoryId}` : '—');
  const factoryCurrency = factory?.Currency || item?.Factory?.Currency || 'CNY';
  const curSym = getCurrencySymbol(factoryCurrency);

  // Normalize multi-images list mirroring Web's ItemImageGallery
  const galleryImages = useMemo(() => {
    let rawList = item?.ItemImages;
    if (typeof rawList === 'string') {
      try {
        rawList = JSON.parse(rawList);
      } catch (e) {
        rawList = [];
      }
    }
    const list = [];
    if (Array.isArray(rawList)) {
      rawList.forEach((entry) => {
        if (typeof entry === 'string' && entry.trim()) {
          list.push(entry.trim());
        } else if (entry && typeof entry === 'object') {
          const u = entry.url || entry.ImageUrl || entry.uri;
          if (u && typeof u === 'string' && u.trim()) {
            list.push(u.trim());
          }
        }
      });
    }
    const primaryImg = item?.ImageUrl || item?.Image;
    if (primaryImg && typeof primaryImg === 'string' && primaryImg.trim()) {
      const cleanPrimary = primaryImg.trim();
      if (!list.includes(cleanPrimary)) {
        list.unshift(cleanPrimary);
      }
    }
    return list;
  }, [item?.ItemImages, item?.ImageUrl, item?.Image]);

  const [heroImgError, setHeroImgError] = useState(false);

  // Reset active image index on item change
  useEffect(() => {
    setActiveImageIndex(0);
    setHeroImgError(false);
  }, [orderItem?.OrderItemId, orderItem?.ItemId, visible]);

  useEffect(() => {
    setHeroImgError(false);
  }, [activeImageIndex]);

  // Load item-specific attachments when bottom sheet opens
  useEffect(() => {
    let isMounted = true;
    const fetchItemAttachments = async () => {
      const oItemId = orderItem?.OrderItemId;
      if (!visible || !oItemId || String(oItemId).startsWith('draft_')) {
        setFetchedAttachments([]);
        return;
      }
      setLoadingAttachments(true);
      try {
        const res = await apiClient.get(`/attachments/getAllByOrderItemId/${oItemId}`);
        if (isMounted && res.data?.data) {
          setFetchedAttachments(Array.isArray(res.data.data) ? res.data.data : []);
        }
      } catch (err) {
        // silent fallback to prop attachments
      } finally {
        if (isMounted) setLoadingAttachments(false);
      }
    };

    fetchItemAttachments();
    return () => {
      isMounted = false;
    };
  }, [visible, orderItem?.OrderItemId]);

  // Combine and deduplicate QC photos (excluding Container Loading photos)
  const qcPhotos = useMemo(() => {
    const oItemId = String(orderItem?.OrderItemId || '');
    const ci = orderItem?.ContainerItem || (Array.isArray(orderItem?.ContainerItems) ? orderItem.ContainerItems[0] : null);
    const pool = [];
    const seen = new Set();

    const addPhoto = (att) => {
      if (!att) return;
      if (att.Type && att.Type !== 'QC_IMAGE') return;
      if (isContainerLoadingPhoto(att, ci, orderItem)) return;
      const url = att.FileUrl || att.url || att.previewUrl;
      if (!url) return;
      const key = String(att.AttachmentId || url);
      if (deletedPhotoKeys.has(key)) return;
      if (!seen.has(key)) {
        seen.add(key);
        pool.push({
          AttachmentId: att.AttachmentId,
          FileName: att.FileName || 'QC Inspection Image',
          FileUrl: url,
        });
      }
    };

    // 1. Check orderItem.Attachments
    if (Array.isArray(orderItem?.Attachments)) {
      orderItem.Attachments.forEach(addPhoto);
    }

    // 2. Check props attachments
    if (Array.isArray(attachments)) {
      attachments
        .filter((a) => a && String(a.OrderItemId) === oItemId)
        .forEach(addPhoto);
    }

    // 3. Check fetchedAttachments
    if (Array.isArray(fetchedAttachments)) {
      fetchedAttachments.forEach(addPhoto);
    }

    return pool;
  }, [orderItem?.Attachments, orderItem?.OrderItemId, orderItem?.ContainerItem, orderItem?.ContainerItems, attachments, fetchedAttachments, deletedPhotoKeys]);

  // Combine and deduplicate Container Loading photos
  const loadingPhotos = useMemo(() => {
    const ci = orderItem?.ContainerItem || (Array.isArray(orderItem?.ContainerItems) ? orderItem.ContainerItems[0] : null);
    const directUrls = Array.isArray(orderItem?.LoadingImage)
      ? orderItem.LoadingImage
      : Array.isArray(ci?.LoadingImage)
        ? ci.LoadingImage
        : [];

    const oItemId = String(orderItem?.OrderItemId || '');
    const pool = [];
    const seen = new Set();

    const addLoadingPhoto = (urlOrAtt) => {
      if (!urlOrAtt) return;
      const url = typeof urlOrAtt === 'string' ? urlOrAtt : (urlOrAtt.FileUrl || urlOrAtt.url || urlOrAtt.previewUrl);
      if (!url) return;
      const cleanUrl = url.split('?')[0];
      if (seen.has(cleanUrl)) return;
      seen.add(cleanUrl);

      let carton = '';
      let capturedAt = '';
      let location = '';
      const qIdx = url.indexOf('?');
      if (qIdx !== -1) {
        url.substring(qIdx + 1).split('&').forEach((p) => {
          const [k, v] = p.split('=');
          if (!k || v === undefined) return;
          const key = decodeURIComponent(k).trim();
          let val = '';
          try { val = decodeURIComponent(v).trim(); } catch (_) { val = v; }
          if (key === 'carton') carton = val;
          if (key === 'capturedAt') capturedAt = val;
          if (key === 'location') location = val;
        });
      }

      pool.push({
        id: cleanUrl,
        FileUrl: url,
        displayUrl: cleanUrl,
        carton,
        capturedAt,
        location,
      });
    };

    directUrls.forEach(addLoadingPhoto);

    // Also check attachments for any tagged loading photos
    const allAtts = (Array.isArray(orderItem?.Attachments) ? orderItem.Attachments : [])
      .concat(Array.isArray(attachments) ? attachments.filter((a) => a && String(a.OrderItemId) === oItemId) : [])
      .concat(Array.isArray(fetchedAttachments) ? fetchedAttachments : []);

    allAtts.forEach((att) => {
      if (isContainerLoadingPhoto(att, ci)) {
        addLoadingPhoto(att);
      }
    });

    return pool;
  }, [orderItem?.LoadingImage, orderItem?.ContainerItem, orderItem?.ContainerItems, orderItem?.Attachments, orderItem?.OrderItemId, attachments, fetchedAttachments]);

  // Delete QC inspection photo
  const handleDeleteQcPhoto = (photo) => {
    if (!photo) return;
    Alert.alert(
      'Delete QC Photo',
      `Are you sure you want to delete ${photo.FileName || 'this QC photo'}?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            const key = String(photo.AttachmentId || photo.FileUrl);
            setDeletedPhotoKeys((prev) => new Set(prev).add(key));
            setFetchedAttachments((prev) =>
              prev.filter((a) => String(a.AttachmentId || a.FileUrl) !== key)
            );
            if (
              selectedZoomPhoto &&
              String(selectedZoomPhoto.AttachmentId || selectedZoomPhoto.FileUrl) === key
            ) {
              setSelectedZoomPhoto(null);
            }

            if (photo.AttachmentId) {
              try {
                await apiClient.delete(`/attachments/delete/${photo.AttachmentId}`);
              } catch (e) {
                console.warn('Failed to delete attachment on server:', e);
              }
            }
            showToast.success('QC photo deleted.');
            onPhotosUpdated();
          },
        },
      ]
    );
  };

  // Direct QC photo capture / gallery upload for this specific line item
  const handleAddQcPhoto = () => {
    const oItemId = orderItem?.OrderItemId;
    if (!oItemId || String(oItemId).startsWith('draft_')) {
      showToast.warning('Please save or finalize the order first.');
      return;
    }

    Alert.alert('Add QC Photo', 'Choose photo source for this item:', [
      {
        text: 'Take Photo (Camera)',
        onPress: async () => {
          try {
            const { granted } = await ImagePicker.requestCameraPermissionsAsync();
            if (!granted) {
              Alert.alert('Permission Denied', 'Camera permission is required.');
              return;
            }
            const res = await ImagePicker.launchCameraAsync({ quality: 0.85 });
            if (res.canceled || !res.assets || res.assets.length === 0) return;
            await processAndUploadQcAssets(res.assets);
          } catch (e) {
            showToast.error(e.message || 'Failed to capture photo.');
          }
        },
      },
      {
        text: 'Choose from Gallery',
        onPress: async () => {
          try {
            const { granted } = await ImagePicker.requestMediaLibraryPermissionsAsync();
            if (!granted) {
              Alert.alert('Permission Denied', 'Gallery permission is required.');
              return;
            }
            const res = await ImagePicker.launchImageLibraryAsync({
              allowsMultipleSelection: true,
              quality: 0.85,
            });
            if (res.canceled || !res.assets || res.assets.length === 0) return;
            await processAndUploadQcAssets(res.assets);
          } catch (e) {
            showToast.error(e.message || 'Failed to pick photos.');
          }
        },
      },
      { text: 'Cancel', style: 'cancel' },
    ]);
  };

  const processAndUploadQcAssets = async (assets = []) => {
    const oItemId = orderItem?.OrderItemId;
    const currentOrderId = orderItem?.OrderId;
    if (!oItemId || assets.length === 0) return;

    setIsUploadingQc(true);
    showToast.info(`Uploading ${assets.length} QC photo(s)...`);

    try {
      const newAttList = [];
      for (const asset of assets) {
        const fileName = asset.fileName || `qc_${Date.now()}.jpg`;
        const fileUrl = await uploadService.uploadImage(
          asset.uri,
          fileName,
          asset.mimeType || 'image/jpeg',
          'qc'
        );

        if (fileUrl) {
          const res = await apiClient.post('/attachments/create', {
            OrderId: currentOrderId,
            OrderItemId: oItemId,
            FileName: fileName,
            FileUrl: fileUrl,
            Type: 'QC_IMAGE',
            AttachmentType: 'QC',
          });
          const createdAtt = res?.data?.data || res?.data;
          newAttList.push(createdAtt || {
            AttachmentId: Date.now(),
            OrderId: currentOrderId,
            OrderItemId: oItemId,
            FileName: fileName,
            FileUrl: fileUrl,
          });
        }
      }

      // Check if already approved; if not, set QCStatus = 'Uploaded'
      const isAlreadyApproved = (orderItem?.QCStatus || '').toLowerCase() === 'approved';
      if (!isAlreadyApproved) {
        await apiClient.put(`/order-items/update/${oItemId}`, {
          QCStatus: 'Uploaded',
        }).catch(() => {});
      }

      setFetchedAttachments((prev) => [...newAttList, ...prev]);
      showToast.success(`Added ${newAttList.length} QC photo(s)!`);
      onPhotosUpdated();
    } catch (err) {
      console.warn('Upload QC photo error:', err);
      showToast.error(err.message || 'Failed to upload QC photo.');
    } finally {
      setIsUploadingQc(false);
    }
  };

  const activeImageRaw = galleryImages[activeImageIndex] || galleryImages[0] || null;
  const resolvedActiveImage = resolveMediaUrl(activeImageRaw);

  const dimensions =
    orderItem?.Dimension ||
    (orderItem?.DimensionLength || orderItem?.DimensionWidth || orderItem?.DimensionHeight
      ? `${orderItem.DimensionLength || 0} × ${orderItem.DimensionWidth || 0} × ${orderItem.DimensionHeight || 0} mm`
      : item?.Dimension ||
        (item?.DimensionLength || item?.DimensionWidth || item?.DimensionHeight
          ? `${item.DimensionLength || 0} × ${item.DimensionWidth || 0} × ${item.DimensionHeight || 0} mm`
          : '—'));

  const packingText =
    item?.Packing ||
    (item?.PackingPc || item?.PackingCtns
      ? `${item.PackingPc || 1} Pc(s) / ${item.PackingCtns || 1} Ctn(s)`
      : '—');

  const material = item?.Material || '—';
  const colorFinish = orderItem?.Color || item?.ColorFinish || '—';
  const placement = orderItem?.Placement || '—';

  // Authoritative Expected & Actual CBM resolution (1:1 Web parity)
  const {
    qty,
    unitCbm,
    expectedTotalCbm,
    actualCbm,
    hasActualCbm,
    sourceLabel: cbmSourceLabel,
  } = resolveOrderItemCbm(orderItem, true);
  const totalCbm = expectedTotalCbm.toFixed(3);

  const grossWeight = item?.GrossWeight ? `${Number(item.GrossWeight).toFixed(2)} kg` : '—';
  const hsnCode = item?.HSNSACCode || '—';

  const unitRate = Number(orderItem?.Rate || item?.MRP || 0);
  const mrpUnitRate = orderItem?.MRP !== undefined && orderItem?.MRP !== null ? Number(orderItem.MRP) : unitRate;
  const totalMrp = mrpUnitRate * qty;
  const isNetPrice = (orderItem?.PricePolicy || orderItem?.Factory?.PricePolicy || item?.Factory?.PricePolicy || 'MRP') === 'Net Price';
  const marginPct = Number(orderItem?.MarginPercent ?? orderItem?.Factory?.MarginPercent ?? item?.Factory?.MarginPercent ?? 0);
  const factoryDisc = isNetPrice ? 0 : Number(orderItem?.FactoryDiscountPercent || 0);
  const custDisc = isNetPrice ? 0 : Number(orderItem?.CustomerDiscountPercent || 0);

  const ownerTotal =
    orderItem?.TotalPrice !== undefined && orderItem?.TotalPrice !== null
      ? Number(orderItem.TotalPrice)
      : Math.round((isNetPrice ? unitRate : unitRate * (1 - factoryDisc / 100)) * qty * 100) / 100;

  const fallbackCustUnit = isNetPrice
    ? (marginPct > 0 && marginPct < 100 ? mrpUnitRate / (1 - marginPct / 100) : mrpUnitRate)
    : mrpUnitRate * (1 - custDisc / 100);
  const customerTotal =
    orderItem?.CustomerPrice !== undefined && orderItem?.CustomerPrice !== null
      ? Number(orderItem.CustomerPrice) * qty
      : Math.round(fallbackCustUnit * qty * 100) / 100;

  // Authoritative financial charges matching Web ERP
  const effectiveServicePercent = Number(
    serviceChargePercent ?? orderItem?.Order?.ServiceChargePercent ?? 5.0
  );
  const effectiveLogisticPercent = Number(
    logisticChargePercent ?? orderItem?.Order?.LogisticChargePercent ?? 25.0
  );
  const effectiveExchangeRate = Number(
    exchangeRate ?? orderItem?.Order?.ExchangeRate ?? 0
  );

  const serviceCharge = customerTotal * (effectiveServicePercent / 100);
  const logisticCharge = customerTotal * (effectiveLogisticPercent / 100);
  const finalTotalPrice = customerTotal + serviceCharge + logisticCharge;

  const customerTotalInr = effectiveExchangeRate > 0 ? customerTotal * effectiveExchangeRate : 0;
  const serviceChargeInr = effectiveExchangeRate > 0 ? serviceCharge * effectiveExchangeRate : 0;
  const logisticChargeInr = effectiveExchangeRate > 0 ? logisticCharge * effectiveExchangeRate : 0;
  const finalTotalPriceInr = effectiveExchangeRate > 0 ? finalTotalPrice * effectiveExchangeRate : 0;

  // Single authoritative actual item status matching OrderItemCard logic
  const overallStatus = useMemo(() => {
    if (orderItem?.IsDeleted || orderItem?.isDeleted) {
      return { label: 'Removed', type: 'error' };
    }
    const rawStatus = String(orderItem?.Status || '').trim();
    if (rawStatus === 'Ready for Dispatch') {
      return { label: 'Ready for Dispatch', type: 'success' };
    }
    if (rawStatus === 'In Transit') {
      return { label: 'In Transit', type: 'success' };
    }

    const linkedCi =
      orderItem?.ContainerItem ||
      (Array.isArray(orderItem?.ContainerItems) ? orderItem.ContainerItems[0] : null);
    if (linkedCi) {
      const linkedPl =
        orderItem?.PackingListItem ||
        (Array.isArray(orderItem?.OrderItemPackingListItems) ? orderItem.OrderItemPackingListItems[0] : null);
      const verification = evaluateContainerItemTransit({
        LoadingImage: linkedCi.LoadingImage,
        CartoonQuantity: linkedPl?.CartoonQuantity || 1,
      });
      if (verification.isFullyVerified) {
        return { label: 'In Transit', type: 'success' };
      }
    }

    if (rawStatus === 'Container Allocated') {
      return { label: 'Container Allocated', type: 'info' };
    }
    if (rawStatus === 'Packing List Approved') {
      return { label: 'Packing List Approved', type: 'info' };
    }
    if (rawStatus === 'Packing List Assigned') {
      return { label: 'Packing List Assigned', type: 'info' };
    }
    if (rawStatus === 'QC Approved') {
      return { label: 'QC Approved', type: 'purple' };
    }

    const containerStatus = (orderItem?.ContainerStatus || '').toLowerCase();
    const packingStatus = (orderItem?.PackingStatus || '').toLowerCase();
    const qcStatus = (orderItem?.QCStatus || '').toLowerCase();

    if (containerStatus === 'shipped') {
      return { label: 'Shipped', type: 'success' };
    }
    if (packingStatus === 'packed') {
      return { label: 'Packed', type: 'info' };
    }
    if (qcStatus === 'approved') {
      return { label: 'QC Approved', type: 'purple' };
    }
    if (qcStatus === 'uploaded' || qcStatus === 'qcuploaded' || qcStatus === 'qc uploaded') {
      return { label: 'QC Uploaded', type: 'info' };
    }
    return { label: rawStatus || 'QC Pending', type: 'warning' };
  }, [
    orderItem?.IsDeleted,
    orderItem?.isDeleted,
    orderItem?.Status,
    orderItem?.ContainerItem,
    orderItem?.ContainerItems,
    orderItem?.PackingListItem,
    orderItem?.OrderItemPackingListItems,
    orderItem?.ContainerStatus,
    orderItem?.PackingStatus,
    orderItem?.QCStatus,
  ]);

  const containerCode =
    orderItem?.Container?.ContainerCode ||
    orderItem?.ContainerCode ||
    orderItem?.ContainerItem?.Container?.ContainerCode ||
    null;

  if (!orderItem) return null;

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
                paddingBottom: Math.max(insets.bottom, 24),
              },
            ]}
          >
            {/* Grabber Bar */}
            <View style={styles.grabberHandle} />

            {/* Header Row */}
            <View style={[styles.headerRow, { borderBottomColor: colors.border }]}>
              <View style={styles.headerTitleWrap}>
                <Text style={[styles.sheetTitle, { color: colors.text }]}>Item Specifications</Text>
              </View>

              <TouchableOpacity
                onPress={onClose}
                style={[styles.closeBtn, { backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : '#f1f5f9' }]}
                activeOpacity={0.7}
              >
                <MaterialCommunityIcons name="close" size={18} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            <ScrollView
              contentContainerStyle={styles.scrollContent}
              showsVerticalScrollIndicator={false}
            >
              {/* 1. Multi-Image Product Gallery (Interactive with Tap to Zoom) */}
              {galleryImages.length > 0 ? (
                <View
                  style={[
                    styles.galleryWrapper,
                    {
                      backgroundColor: isDark ? 'rgba(255,255,255,0.03)' : '#f8fafc',
                      borderColor: colors.border,
                    },
                  ]}
                >
                  {/* Main Display Canvas */}
                  <TouchableOpacity
                    activeOpacity={heroImgError ? 1 : 0.9}
                    onPress={() => {
                      if (!heroImgError) setPreviewModalVisible(true);
                    }}
                    style={[
                      styles.mainCanvasContainer,
                      {
                        backgroundColor: isDark ? '#0f172a' : '#ffffff',
                        borderColor: colors.border,
                      },
                    ]}
                  >
                    {heroImgError ? (
                      <View style={styles.emptyImagePlaceholder}>
                        <MaterialCommunityIcons name="image-off-outline" size={38} color={colors.textTertiary} />
                        <Text style={[styles.emptyImageText, { color: colors.textTertiary }]}>
                          Image unavailable
                        </Text>
                      </View>
                    ) : (
                      <Image
                        source={{ uri: resolvedActiveImage }}
                        style={styles.mainCanvasImage}
                        resizeMode="contain"
                        onError={() => setHeroImgError(true)}
                      />
                    )}

                    {/* Top-Right: Tap to Zoom Badge */}
                    {!heroImgError && (
                      <View style={styles.zoomBadge}>
                        <MaterialCommunityIcons name="magnify-plus-outline" size={12} color="#ffffff" />
                        <Text style={styles.zoomBadgeText}>Zoom</Text>
                      </View>
                    )}

                    {/* Bottom-Right: Photo Counter */}
                    {galleryImages.length > 1 && (
                      <View style={styles.counterPill}>
                        <MaterialCommunityIcons name="image-multiple-outline" size={12} color="#ffffff" />
                        <Text style={styles.counterPillText}>
                          {activeImageIndex + 1} / {galleryImages.length}
                        </Text>
                      </View>
                    )}
                  </TouchableOpacity>

                  {/* Horizontal Thumbnails (Only when multiple images available) */}
                  {galleryImages.length > 1 && (
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      contentContainerStyle={styles.thumbnailStrip}
                    >
                      {galleryImages.map((imgUri, idx) => {
                        const isSelected = idx === activeImageIndex;
                        const thumbUrl = resolveMediaUrl(imgUri);
                        return (
                          <TouchableOpacity
                            key={`thumb-${idx}`}
                            activeOpacity={0.8}
                            onPress={() => setActiveImageIndex(idx)}
                            style={[
                              styles.thumbnailBtn,
                              {
                                borderColor: isSelected ? colors.primary : colors.border,
                                borderWidth: isSelected ? 2 : 1,
                                backgroundColor: isDark ? '#1e293b' : '#ffffff',
                              },
                            ]}
                          >
                            <Image
                              source={{ uri: thumbUrl }}
                              style={styles.thumbnailImg}
                              resizeMode="cover"
                            />
                            {idx === 0 && (
                              <View style={styles.primaryCoverDot}>
                                <MaterialCommunityIcons name="star" size={8} color="#ffffff" />
                              </View>
                            )}
                          </TouchableOpacity>
                        );
                      })}
                    </ScrollView>
                  )}
                </View>
              ) : (
                <View
                  style={[
                    styles.noImagesNotice,
                    {
                      backgroundColor: isDark ? 'rgba(255,255,255,0.03)' : '#f8fafc',
                      borderColor: colors.border,
                    },
                  ]}
                >
                  <MaterialCommunityIcons name="image-off-outline" size={26} color={colors.textTertiary} />
                  <Text style={[styles.noImagesText, { color: colors.textSecondary }]}>
                    No product photos attached for this item
                  </Text>
                </View>
              )}

              {/* 2. Product Identity Card: Code + Actual Status Badge + Name + Factory Subtitle */}
              <View
                style={[
                  styles.identityCard,
                  {
                    backgroundColor: isDark ? 'rgba(255,255,255,0.03)' : '#f8fafc',
                    borderColor: colors.border,
                  },
                ]}
              >
                {/* Top Row: Item Code Tag & Authoritative Status Badge */}
                <View style={styles.codeStatusRow}>
                  <View style={[styles.codeTag, { backgroundColor: isDark ? 'rgba(99,102,241,0.15)' : '#eef2ff' }]}>
                    <Text style={[styles.itemCodeText, { color: colors.primary }]}>{itemCode}</Text>
                  </View>
                  <View style={styles.topBadgesWrap}>
                    <AppStatusBadge label={overallStatus.label} type={overallStatus.type} />
                    {containerCode && (overallStatus.label === 'Container Allocated' || overallStatus.label === 'In Transit') ? (
                      <AppStatusBadge
                        label={containerCode}
                        type="info"
                        icon={
                          <MaterialCommunityIcons
                            name="cube-outline"
                            size={12}
                            color={isDark ? '#60a5fa' : '#2563eb'}
                          />
                        }
                      />
                    ) : null}
                  </View>
                </View>

                {/* Product Name */}
                <Text style={[styles.productNameText, { color: colors.text }]} numberOfLines={2}>
                  {productName}
                </Text>

                {/* Subtitle: Factory & Category (Clean typography, no chip) */}
                <View style={styles.metaRow}>
                  <MaterialCommunityIcons name="factory" size={14} color={colors.textTertiary} />
                  <Text style={[styles.metaText, { color: colors.textSecondary }]} numberOfLines={1}>
                    Factory: <Text style={{ color: colors.text, fontWeight: '600' }}>{factoryName}</Text> ({factoryCurrency})
                  </Text>
                </View>
              </View>

              {/* 3. Commercial Breakdown Card */}
              <View
                style={[
                  styles.sectionBox,
                  {
                    backgroundColor: isDark ? 'rgba(255,255,255,0.03)' : '#f8fafc',
                    borderColor: colors.border,
                  },
                ]}
              >
                {/* <View style={styles.sectionHeaderRow}>
                  <Text style={[styles.sectionTitle, { color: colors.textSecondary }]}>
                    COMMERCIAL BREAKDOWN
                  </Text>
                </View> */}

                <View style={styles.commercialGrid}>
                  {/* Quantity */}
                  <View
                    style={[
                      styles.commCard,
                      {
                        backgroundColor: isDark ? 'rgba(255,255,255,0.04)' : '#ffffff',
                        borderColor: colors.border,
                      },
                    ]}
                  >
                    <Text style={[styles.specLabel, { color: colors.textTertiary }]}>QUANTITY</Text>
                    <Text style={[styles.commVal, { color: colors.text }]}>{qty} Units</Text>
                  </View>

                  {/* PI Rate */}
                  <View
                    style={[
                      styles.commCard,
                      {
                        backgroundColor: isDark ? 'rgba(255,255,255,0.04)' : '#ffffff',
                        borderColor: colors.border,
                      },
                    ]}
                  >
                    <Text style={[styles.specLabel, { color: colors.textTertiary }]}>PI RATE</Text>
                    <Text style={[styles.commVal, { color: colors.text }]}>
                      {curSym} {unitRate.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </Text>
                    {effectiveExchangeRate > 0 ? (
                      <Text style={[styles.inrConversionText, { color: colors.textTertiary }]}>
                        (₹ {(unitRate * effectiveExchangeRate).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })})
                      </Text>
                    ) : null}
                  </View>

                  {/* MRP */}
                  <View
                    style={[
                      styles.commCard,
                      {
                        backgroundColor: isDark ? 'rgba(255,255,255,0.04)' : '#ffffff',
                        borderColor: colors.border,
                      },
                    ]}
                  >
                    <Text style={[styles.specLabel, { color: colors.textTertiary }]}>MRP</Text>
                    <Text style={[styles.commVal, { color: colors.text }]}>
                      {curSym} {mrpUnitRate.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </Text>
                    {effectiveExchangeRate > 0 ? (
                      <Text style={[styles.inrConversionText, { color: colors.textTertiary }]}>
                        (₹ {(mrpUnitRate * effectiveExchangeRate).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })})
                      </Text>
                    ) : null}
                  </View>

                  {/* Customer Price */}
                  <View
                    style={[
                      styles.commCard,
                      {
                        backgroundColor: isDark ? 'rgba(255,255,255,0.04)' : '#ffffff',
                        borderColor: colors.border,
                      },
                    ]}
                  >
                    <View style={styles.labelWithPillRow}>
                      <Text style={[styles.specLabel, { color: colors.textTertiary }]}>CUSTOMER PRICE</Text>
                      {Boolean(custDisc) && (
                        <Text style={styles.discountPill}>-{custDisc}%</Text>
                      )}
                    </View>
                    <Text style={[styles.commVal, { color: '#10b981' }]}>
                      {curSym} {customerTotal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </Text>
                    {effectiveExchangeRate > 0 ? (
                      <Text style={[styles.inrConversionText, { color: colors.textTertiary }]}>
                        (₹ {customerTotalInr.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })})
                      </Text>
                    ) : null}
                  </View>

                  {/* Factory / Owner Price */}
                  <View
                    style={[
                      styles.commCard,
                      {
                        backgroundColor: isDark ? 'rgba(255,255,255,0.04)' : '#ffffff',
                        borderColor: colors.border,
                      },
                    ]}
                  >
                    <View style={styles.labelWithPillRow}>
                      <Text style={[styles.specLabel, { color: colors.textTertiary }]}>FACTORY PRICE</Text>
                      {Boolean(factoryDisc) && (
                        <Text style={[styles.discountPill, { color: colors.primary, backgroundColor: isDark ? 'rgba(99,102,241,0.15)' : '#eef2ff' }]}>
                          -{factoryDisc}%
                        </Text>
                      )}
                    </View>
                    <Text style={[styles.commVal, { color: colors.primary }]}>
                      {curSym} {ownerTotal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </Text>
                    {effectiveExchangeRate > 0 ? (
                      <Text style={[styles.inrConversionText, { color: colors.textTertiary }]}>
                        (₹ {(ownerTotal * effectiveExchangeRate).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })})
                      </Text>
                    ) : null}
                  </View>

                  {/* Service Charge */}
                  <View
                    style={[
                      styles.commCard,
                      {
                        backgroundColor: isDark ? 'rgba(255,255,255,0.04)' : '#ffffff',
                        borderColor: colors.border,
                      },
                    ]}
                  >
                    <View style={styles.labelWithPillRow}>
                      <Text style={[styles.specLabel, { color: colors.textTertiary }]}>SERVICE CHARGE</Text>
                      <Text style={[styles.discountPill, { color: colors.primary, backgroundColor: isDark ? 'rgba(99,102,241,0.15)' : '#eef2ff' }]}>
                        {effectiveServicePercent}%
                      </Text>
                    </View>
                    <Text style={[styles.commVal, { color: colors.text }]}>
                      {curSym} {serviceCharge.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </Text>
                    {effectiveExchangeRate > 0 ? (
                      <Text style={[styles.inrConversionText, { color: colors.textTertiary }]}>
                        (₹ {serviceChargeInr.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })})
                      </Text>
                    ) : null}
                  </View>

                  {/* Logistic Charge */}
                  <View
                    style={[
                      styles.commCard,
                      {
                        backgroundColor: isDark ? 'rgba(255,255,255,0.04)' : '#ffffff',
                        borderColor: colors.border,
                      },
                    ]}
                  >
                    <View style={styles.labelWithPillRow}>
                      <Text style={[styles.specLabel, { color: colors.textTertiary }]}>LOGISTIC CHARGE</Text>
                      <Text style={[styles.discountPill, { color: '#0ea5e9', backgroundColor: isDark ? 'rgba(14,165,233,0.15)' : '#e0f2fe' }]}>
                        {effectiveLogisticPercent}%
                      </Text>
                    </View>
                    <Text style={[styles.commVal, { color: colors.text }]}>
                      {curSym} {logisticCharge.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </Text>
                    {effectiveExchangeRate > 0 ? (
                      <Text style={[styles.inrConversionText, { color: colors.textTertiary }]}>
                        (₹ {logisticChargeInr.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })})
                      </Text>
                    ) : null}
                  </View>

                  {/* Expected CBM Card */}
                  <View
                    style={[
                      styles.commCard,
                      {
                        backgroundColor: isDark ? 'rgba(255,255,255,0.04)' : '#ffffff',
                        borderColor: colors.border,
                      },
                    ]}
                  >
                    <Text style={[styles.specLabel, { color: colors.textTertiary }]}>EXPECTED CBM</Text>
                    <Text style={[styles.commVal, { color: colors.text }]}>
                      {totalCbm} m³
                    </Text>
                    <Text style={[styles.inrConversionText, { color: colors.textTertiary }]}>
                      {unitCbm > 0 ? `@ ${unitCbm.toFixed(3)} m³/pc × ${qty} (${cbmSourceLabel})` : 'Based on item specs'}
                    </Text>
                  </View>

                  {/* Actual CBM Card (From Packing List - 1:1 Web Parity) */}
                  <View
                    style={[
                      styles.commCard,
                      {
                        backgroundColor: isDark ? 'rgba(255,255,255,0.04)' : '#ffffff',
                        borderColor: colors.border,
                      },
                    ]}
                  >
                    <View style={styles.labelWithPillRow}>
                      <Text style={[styles.specLabel, { color: colors.textTertiary }]}>ACTUAL CBM</Text>
                      {hasActualCbm && (
                        <AppStatusBadge
                          label="Packing List"
                          type="success"
                          style={{ paddingHorizontal: 6, paddingVertical: 1 }}
                          textStyle={{ fontSize: 10 }}
                        />
                      )}
                    </View>
                    <Text style={[styles.commVal, { color: hasActualCbm ? '#059669' : colors.textTertiary }]}>
                      {hasActualCbm ? `${actualCbm.toFixed(3)} m³` : '—'}
                    </Text>
                    <Text style={[styles.inrConversionText, { color: colors.textTertiary }]}>
                      {hasActualCbm ? 'From matched packing list' : 'Not packed yet'}
                    </Text>
                  </View>

                  {/* Final Total Price Full-Width Banner */}
                  <View
                    style={[
                      styles.totalPriceBanner,
                      {
                        backgroundColor: isDark ? 'rgba(16, 185, 129, 0.12)' : '#ecfdf5',
                        borderColor: isDark ? 'rgba(16, 185, 129, 0.25)' : '#a7f3d0',
                      },
                    ]}
                  >
                    <View style={styles.totalPriceHeaderRow}>
                      <Text style={[styles.totalPriceLabel, { color: '#059669' }]}>TOTAL PRICE</Text>
                      <Text style={[styles.totalPriceFormula, { color: colors.textTertiary }]} numberOfLines={1}>
                        Customer Price + Service + Logistic
                      </Text>
                    </View>
                    <View style={styles.totalPriceAmountRow}>
                      <Text style={[styles.totalPriceAmount, { color: '#047857' }]}>
                        {curSym} {finalTotalPrice.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </Text>
                      {effectiveExchangeRate > 0 ? (
                        <Text style={[styles.totalPriceInr, { color: '#059669' }]}>
                          (₹ {finalTotalPriceInr.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })})
                        </Text>
                      ) : null}
                    </View>
                  </View>
                </View>
              </View>

              {/* 4. Technical Specifications */}
              <View
                style={[
                  styles.sectionBox,
                  {
                    backgroundColor: isDark ? 'rgba(255,255,255,0.03)' : '#f8fafc',
                    borderColor: colors.border,
                  },
                ]}
              >
                {/* <View style={styles.sectionHeaderRow}>
                  <MaterialCommunityIcons name="tune-variant" size={15} color={colors.primary} />
                  <Text style={[styles.sectionTitle, { color: colors.textSecondary }]}>
                    TECHNICAL SPECIFICATIONS
                  </Text>
                </View> */}

                <View style={styles.specsContainer}>
                  {/* Material (Full Width for multiline clarity) */}
                  <View style={styles.fullWidthSpecItem}>
                    <Text style={[styles.specLabel, { color: colors.textTertiary }]}>MATERIAL</Text>
                    <Text style={[styles.specValue, { color: colors.text }]}>{material}</Text>
                  </View>

                  <View style={[styles.specDivider, { backgroundColor: colors.border }]} />

                  {/* Dimensions (Full Width for clarity) */}
                  <View style={styles.fullWidthSpecItem}>
                    <Text style={[styles.specLabel, { color: colors.textTertiary }]}>DIMENSIONS (L × W × H)</Text>
                    <Text style={[styles.specValue, { color: colors.text }]}>{dimensions}</Text>
                  </View>

                  <View style={[styles.specDivider, { backgroundColor: colors.border }]} />

                  {/* 2-Column Grid for Standard Attributes */}
                  <View style={styles.specsGrid}>
                    <View style={styles.specItem}>
                      <Text style={[styles.specLabel, { color: colors.textTertiary }]}>PLACEMENT / ROOM</Text>
                      <Text style={[styles.specValue, { color: colors.text, fontWeight: '700' }]}>{placement}</Text>
                    </View>

                    <View style={styles.specItem}>
                      <Text style={[styles.specLabel, { color: colors.textTertiary }]}>COLOR / FINISH</Text>
                      <Text style={[styles.specValue, { color: colors.text }]}>{colorFinish}</Text>
                    </View>

                    <View style={styles.specItem}>
                      <Text style={[styles.specLabel, { color: colors.textTertiary }]}>VOLUME / CBM</Text>
                      <Text style={[styles.specValue, { color: colors.text }]}>
                        {unitCbm > 0 ? `${unitCbm.toFixed(3)} m³ · ${totalCbm} m³ total (${cbmSourceLabel})` : '—'}
                      </Text>
                    </View>

                    <View style={styles.specItem}>
                      <Text style={[styles.specLabel, { color: colors.textTertiary }]}>PACKING TYPE</Text>
                      <Text style={[styles.specValue, { color: colors.text }]}>{packingText}</Text>
                    </View>

                    <View style={styles.specItem}>
                      <Text style={[styles.specLabel, { color: colors.textTertiary }]}>GROSS WEIGHT</Text>
                      <Text style={[styles.specValue, { color: colors.text }]}>{grossWeight}</Text>
                    </View>

                    <View style={styles.specItem}>
                      <Text style={[styles.specLabel, { color: colors.textTertiary }]}>HSN / SAC CODE</Text>
                      <Text style={[styles.specValue, { color: colors.text }]}>{hsnCode}</Text>
                    </View>

                    <View style={styles.specItem}>
                      <Text style={[styles.specLabel, { color: colors.textTertiary }]}>CATEGORY</Text>
                      <Text style={[styles.specValue, { color: colors.text }]}>{category}</Text>
                    </View>
                  </View>
                </View>
              </View>

              {/* 5. Quality Control (QC) Inspection Photos (Visible after Order Finalization) */}
              {isFinalized && (
                <View
                  style={[
                    styles.sectionBox,
                    {
                      backgroundColor: isDark ? 'rgba(255,255,255,0.03)' : '#f8fafc',
                      borderColor: colors.border,
                    },
                  ]}
                >
                  <View style={styles.qcSectionHeaderRow}>
                    <View style={styles.sectionHeaderRow}>
                      <Text style={[styles.sectionTitle, { color: colors.textSecondary }]}>
                        QC INSPECTION PHOTOS
                      </Text>
                    </View>
                    <View
                      style={[
                        styles.qcCountTag,
                        {
                          backgroundColor:
                            qcPhotos.length > 0
                              ? isDark
                                ? 'rgba(99, 102, 241, 0.2)'
                                : '#e0e7ff'
                              : isDark
                                ? 'rgba(255, 255, 255, 0.05)'
                                : '#f1f5f9',
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.qcCountText,
                          { color: qcPhotos.length > 0 ? colors.primary : colors.textTertiary },
                        ]}
                      >
                        {qcPhotos.length} Photo{qcPhotos.length === 1 ? '' : 's'}
                      </Text>
                    </View>
                  </View>

                  {qcPhotos.length > 0 ? (
                    <View style={styles.qcGrid}>
                      {qcPhotos.map((photo, index) => {
                        const resolvedUrl = resolveMediaUrl(photo.FileUrl);
                        return (
                          <TouchableOpacity
                            key={photo.AttachmentId || photo.FileUrl || index}
                            activeOpacity={0.8}
                            onPress={() => setSelectedZoomPhoto(photo)}
                            style={[
                              styles.qcPhotoCard,
                              {
                                backgroundColor: isDark ? 'rgba(255,255,255,0.05)' : '#ffffff',
                                borderColor: colors.border,
                              },
                            ]}
                          >
                            <Image
                              source={{ uri: resolvedUrl }}
                              style={styles.qcPhotoImg}
                              resizeMode="cover"
                            />
                            <View style={styles.qcZoomIconBadge}>
                              <MaterialCommunityIcons name="magnify-plus-outline" size={12} color="#ffffff" />
                            </View>

                            {/* Delete Button on thumbnail */}
                            <TouchableOpacity
                              style={styles.qcDeleteBtn}
                              onPress={(e) => {
                                e?.stopPropagation?.();
                                handleDeleteQcPhoto(photo);
                              }}
                              hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                              activeOpacity={0.8}
                            >
                              <MaterialCommunityIcons name="close" size={12} color="#ffffff" />
                            </TouchableOpacity>

                            <Text
                              style={[styles.qcPhotoLabel, { color: colors.textSecondary }]}
                              numberOfLines={1}
                            >
                              {photo.FileName || `Photo #${index + 1}`}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}

                      {/* Add QC Photo Tile inside grid */}
                      <TouchableOpacity
                        activeOpacity={0.8}
                        onPress={handleAddQcPhoto}
                        disabled={isUploadingQc}
                        style={[
                          styles.qcAddCard,
                          {
                            borderColor: colors.primary,
                            backgroundColor: isDark ? 'rgba(59, 130, 246, 0.08)' : 'rgba(59, 130, 246, 0.04)',
                          },
                        ]}
                      >
                        {isUploadingQc ? (
                          <ActivityIndicator size="small" color={colors.primary} />
                        ) : (
                          <>
                            <MaterialCommunityIcons name="camera-plus-outline" size={24} color={colors.primary} />
                            <Text style={[styles.qcAddCardText, { color: colors.primary }]}>+ Add Photo</Text>
                          </>
                        )}
                      </TouchableOpacity>
                    </View>
                  ) : (
                    <View
                      style={[
                        styles.qcEmptyBox,
                        {
                          backgroundColor: isDark ? 'rgba(255,255,255,0.02)' : 'rgba(0,0,0,0.02)',
                          borderColor: colors.border,
                        },
                      ]}
                    >
                      <MaterialCommunityIcons
                        name="camera-outline"
                        size={26}
                        color={colors.textTertiary}
                      />
                      <Text style={[styles.qcEmptyTitle, { color: colors.text }]}>
                        No QC photos uploaded yet
                      </Text>
                      <Text style={[styles.qcEmptySubtitle, { color: colors.textSecondary }]}>
                        Upload inspection photos using the button below or the QC Upload screen.
                      </Text>
                      <TouchableOpacity
                        activeOpacity={0.8}
                        onPress={handleAddQcPhoto}
                        disabled={isUploadingQc}
                        style={[
                          styles.addQcEmptyBtn,
                          {
                            backgroundColor: colors.primary,
                            opacity: isUploadingQc ? 0.7 : 1,
                          },
                        ]}
                      >
                        {isUploadingQc ? (
                          <ActivityIndicator size="small" color="#ffffff" />
                        ) : (
                          <>
                            <MaterialCommunityIcons name="camera-plus-outline" size={16} color="#ffffff" />
                            <Text style={styles.addQcEmptyBtnText}>Add QC Photo</Text>
                          </>
                        )}
                      </TouchableOpacity>
                    </View>
                  )}
                </View>
              )}
            </ScrollView>
          </View>
        </View>

        {/* In-Modal Toast Container ensures toasts float on top of this bottom sheet Modal */}
        {visible && <AppToastContainer />}
      </Modal>

      {/* Main Item Gallery Full-Screen Zoom Modal */}
      <ImagePreviewModal
        visible={previewModalVisible}
        onClose={() => setPreviewModalVisible(false)}
        imageUrl={resolvedActiveImage}
        title={itemCode}
        subtitle={productName}
      />

      {/* QC Photo Full-Screen Zoom Modal */}
      {selectedZoomPhoto && (
        <ImagePreviewModal
          visible={Boolean(selectedZoomPhoto)}
          onClose={() => setSelectedZoomPhoto(null)}
          imageUrl={selectedZoomPhoto.FileUrl}
          title={itemCode}
          subtitle={selectedZoomPhoto.FileName || 'QC Inspection Image'}
          onDelete={() => handleDeleteQcPhoto(selectedZoomPhoto)}
        />
      )}
    </>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
  },
  sheetContainer: {
    maxHeight: SCREEN_HEIGHT * 0.88,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderTopWidth: 1,
    paddingTop: 8,
    width: '100%',
  },
  grabberHandle: {
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(156, 163, 175, 0.4)',
    alignSelf: 'center',
    marginBottom: 8,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingBottom: 12,
    borderBottomWidth: 1,
  },
  headerTitleWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  sheetTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  closeBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 28,
    gap: 14,
  },
  // Multi-Image Gallery Styles
  galleryWrapper: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 10,
    gap: 10,
  },
  mainCanvasContainer: {
    height: 190,
    borderRadius: 12,
    borderWidth: 1,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  mainCanvasImage: {
    width: '100%',
    height: '100%',
  },
  zoomBadge: {
    position: 'absolute',
    top: 8,
    right: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(0, 0, 0, 0.6)',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 12,
  },
  zoomBadgeText: {
    color: '#ffffff',
    fontSize: 10,
    fontWeight: '600',
  },
  counterPill: {
    position: 'absolute',
    bottom: 8,
    right: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(0, 0, 0, 0.65)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 12,
  },
  counterPillText: {
    color: '#ffffff',
    fontSize: 10,
    fontWeight: '700',
  },
  thumbnailStrip: {
    flexDirection: 'row',
    gap: 8,
    paddingVertical: 2,
  },
  thumbnailBtn: {
    width: 52,
    height: 52,
    borderRadius: 10,
    overflow: 'hidden',
    position: 'relative',
  },
  thumbnailImg: {
    width: '100%',
    height: '100%',
  },
  primaryCoverDot: {
    position: 'absolute',
    top: 3,
    left: 3,
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: '#f59e0b',
    alignItems: 'center',
    justifyContent: 'center',
  },
  noImagesNotice: {
    padding: 20,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  noImagesText: {
    fontSize: 12,
    fontWeight: '600',
  },
  // Identity Card Styles
  identityCard: {
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
    gap: 6,
  },
  codeStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    flexWrap: 'wrap',
  },
  topBadgesWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    flex: 1,
    minWidth: 0,
  },
  codeTag: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  itemCodeText: {
    fontSize: 13,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  productNameText: {
    fontSize: 15,
    fontWeight: '700',
    lineHeight: 20,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: 2,
  },
  metaText: {
    fontSize: 12,
    fontWeight: '500',
  },
  // Commercial Breakdown Styles
  sectionBox: {
    padding: 13,
    borderRadius: 14,
    borderWidth: 1,
    gap: 12,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  sectionTitle: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.6,
  },
  commercialGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  commCard: {
    width: '48.5%',
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
    gap: 3,
  },
  labelWithPillRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 2,
    flexWrap: 'wrap',
  },
  discountPill: {
    fontSize: 9,
    fontWeight: '700',
    color: '#10b981',
    backgroundColor: 'rgba(16, 185, 129, 0.12)',
    paddingHorizontal: 4,
    paddingVertical: 1,
    borderRadius: 4,
    flexShrink: 0,
  },
  commVal: {
    fontSize: 13.5,
    fontWeight: '700',
  },
  inrConversionText: {
    fontSize: 11,
    fontWeight: '500',
    marginTop: 2,
  },
  totalPriceBanner: {
    width: '100%',
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    marginTop: 4,
  },
  totalPriceHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 4,
    marginBottom: 4,
  },
  totalPriceLabel: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.5,
    flexShrink: 0,
  },
  totalPriceFormula: {
    fontSize: 10,
    fontWeight: '500',
    flexShrink: 1,
  },
  totalPriceAmountRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 8,
  },
  totalPriceAmount: {
    fontSize: 17,
    fontWeight: '800',
  },
  totalPriceInr: {
    fontSize: 12,
    fontWeight: '700',
  },
  // Technical Specifications Styles
  specsContainer: {
    gap: 10,
  },
  fullWidthSpecItem: {
    gap: 3,
  },
  specDivider: {
    height: StyleSheet.hairlineWidth,
    width: '100%',
  },
  specsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  specItem: {
    width: '48%',
    gap: 3,
  },
  specLabel: {
    fontSize: 9.5,
    fontWeight: '700',
    letterSpacing: 0.3,
    flexShrink: 1,
  },
  specValue: {
    fontSize: 12,
    fontWeight: '600',
    lineHeight: 17,
  },
  // QC Inspection Photos Styles
  qcSectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  qcCountTag: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
  qcCountText: {
    fontSize: 11,
    fontWeight: '700',
  },
  qcGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginTop: 4,
  },
  qcPhotoCard: {
    width: '30.5%',
    borderRadius: 10,
    borderWidth: 1,
    overflow: 'hidden',
    padding: 4,
    gap: 4,
    position: 'relative',
  },
  qcPhotoImg: {
    width: '100%',
    height: 82,
    borderRadius: 8,
    backgroundColor: 'rgba(0,0,0,0.04)',
  },
  qcZoomIconBadge: {
    position: 'absolute',
    top: 7,
    right: 7,
    backgroundColor: 'rgba(0,0,0,0.6)',
    padding: 3,
    borderRadius: 6,
  },
  qcPhotoLabel: {
    fontSize: 10,
    fontWeight: '600',
    textAlign: 'center',
    paddingHorizontal: 2,
  },
  qcEmptyBox: {
    paddingVertical: 20,
    paddingHorizontal: 16,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  qcEmptyTitle: {
    fontSize: 13,
    fontWeight: '700',
    marginTop: 2,
  },
  qcEmptySubtitle: {
    fontSize: 11,
    fontWeight: '500',
    textAlign: 'center',
  },
  qcDeleteBtn: {
    position: 'absolute',
    top: 5,
    right: 5,
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: 'rgba(239, 68, 68, 0.92)',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 10,
    elevation: 3,
  },
  qcAddCard: {
    width: '30.5%',
    height: 105,
    borderRadius: 10,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  qcAddCardText: {
    fontSize: 10,
    fontWeight: '700',
  },
  addQcEmptyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
    marginTop: 8,
  },
  addQcEmptyBtnText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '700',
  },
  loadingCartonBadge: {
    position: 'absolute',
    top: 5,
    left: 5,
    paddingHorizontal: 5,
    paddingVertical: 1.5,
    borderRadius: 4,
    zIndex: 10,
  },
  loadingCartonBadgeText: {
    color: '#ffffff',
    fontSize: 9,
    fontWeight: '800',
  },
});
