import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TouchableOpacity,
  ScrollView,
  FlatList,
  Image,
  TextInput,
  ActivityIndicator,
  Alert,
  Dimensions,
  Animated,
  PanResponder,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import JSZip from 'jszip';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme } from '../../theme/ThemeContext';
import { showToast, AppToastContainer } from '../../common/components/AppToast';
import uploadService from '../../api/uploadService';
import orderService from '../../api/orderService';
import apiClient, { resolveMediaUrl } from '../../api/apiClient';
import ImagePreviewModal from '../../common/components/ImagePreviewModal';

const { width: SCREEN_WIDTH } = Dimensions.get('window');

/**
 * Checks if a file path or URL represents an image
 */
function isImageFile(urlOrName) {
  if (!urlOrName) return false;
  const clean = String(urlOrName).toLowerCase().split('?')[0];
  return /\.(png|jpe?g|webp|gif|bmp|svg)$/i.test(clean);
}

function getOrderItemImageUrl(oi) {
  if (!oi) return null;
  const raw =
    oi.Item?.ImageUrl ||
    oi.ImageUrl ||
    (Array.isArray(oi.Item?.ItemImages) && (oi.Item.ItemImages.find((x) => x?.url)?.url || oi.Item.ItemImages[0]?.url || oi.Item.ItemImages[0])) ||
    null;
  return raw ? resolveMediaUrl(raw) : null;
}

function getOrderItemSwatchUrl(oi) {
  if (!oi) return null;
  let raw = null;
  if (Array.isArray(oi.ColorImages) && oi.ColorImages.length > 0) {
    const first = oi.ColorImages[0];
    raw = typeof first === 'string' ? first : (first?.url || first?.ImageUrl || null);
  }
  if (!raw) {
    const cm = oi.ColorMaster || oi.Item?.ColorMaster;
    raw = cm?.ImageUrl || (Array.isArray(cm?.Images) ? (cm.Images[0]?.url || cm.Images[0]) : null) || null;
  }
  return raw ? resolveMediaUrl(raw) : null;
}

/**
 * Strict helper to identify Container Loading Inspection photos (1:1 Web Parity)
 * Excludes container loading photos from the QC area.
 */
export const isContainerLoadingPhoto = (att, containerItem = null, orderItem = null, allLoadingUrls = null) => {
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
  if (allLoadingUrls && allLoadingUrls.has(cleanUrl)) return true;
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

/**
 * Resolves 1:1 line item overall pipeline status matching Web ERP (OrderItemList.js / StatusChip.js)
 */
export const resolveItemStatus = (item) => {
  if (item?.IsDeleted || item?.isDeleted) {
    return {
      label: 'Removed',
      color: '#ef4444',
      bg: '#fee2e2',
      border: '#fca5a5',
      darkBg: 'rgba(239, 68, 68, 0.16)',
      darkText: '#f87171',
    };
  }

  const rawStatus = String(item?.Status || '').trim();
  if (rawStatus === 'Ready for Dispatch') {
    return {
      label: 'Ready for Dispatch',
      color: '#059669',
      bg: '#ecfdf5',
      border: '#a7f3d0',
      darkBg: 'rgba(16, 185, 129, 0.16)',
      darkText: '#6ee7b7',
    };
  }
  if (rawStatus === 'In Transit') {
    return {
      label: 'In Transit',
      color: '#16a34a',
      bg: '#f0fdf4',
      border: '#bbf7d0',
      darkBg: 'rgba(22, 163, 74, 0.16)',
      darkText: '#86efac',
    };
  }

  const linkedCi = item?.ContainerItem || (Array.isArray(item?.ContainerItems) ? item.ContainerItems[0] : null);
  if (linkedCi || rawStatus === 'Container Allocated') {
    return {
      label: 'Container Allocated',
      color: '#0f766e',
      bg: '#f0fdfa',
      border: '#99f6e4',
      darkBg: 'rgba(20, 184, 166, 0.16)',
      darkText: '#2dd4bf',
    };
  }

  if (rawStatus === 'Packing List Approved') {
    return {
      label: 'Packing List Approved',
      color: '#0284c7',
      bg: '#f0f9ff',
      border: '#bae6fd',
      darkBg: 'rgba(2, 132, 199, 0.16)',
      darkText: '#7dd3fc',
    };
  }

  if (rawStatus === 'Packing List Assigned') {
    return {
      label: 'Packing List Assigned',
      color: '#2563eb',
      bg: '#eff6ff',
      border: '#bfdbfe',
      darkBg: 'rgba(37, 99, 235, 0.16)',
      darkText: '#93c5fd',
    };
  }

  const qcStatus = (item?.QCStatus || '').toLowerCase();
  if (rawStatus === 'QC Approved' || qcStatus === 'approved') {
    return {
      label: 'QC Approved',
      color: '#7c3aed',
      bg: '#f5f3ff',
      border: '#ddd6fe',
      darkBg: 'rgba(124, 58, 237, 0.16)',
      darkText: '#c084fc',
    };
  }

  if (qcStatus === 'uploaded' || qcStatus === 'qcuploaded' || qcStatus === 'qc uploaded') {
    return {
      label: 'QC Uploaded',
      color: '#0284c7',
      bg: '#f0f9ff',
      border: '#bae6fd',
      darkBg: 'rgba(2, 132, 199, 0.16)',
      darkText: '#7dd3fc',
    };
  }

  return {
    label: 'QC Pending',
    color: '#d97706',
    bg: '#fffbeb',
    border: '#fde68a',
    darkBg: 'rgba(245, 158, 11, 0.16)',
    darkText: '#fcd34d',
  };
};

/**
 * Resolves 1:1 Order overall pipeline status matching Web ERP (StatusChip.js)
 */
export const resolveOrderStatus = (order, orderItems = []) => {
  const items = Array.isArray(orderItems)
    ? orderItems.filter((oi) => !oi.IsDeleted && oi.ContainerStatus !== 'Deleted' && oi.Status !== 'Deleted')
    : [];

  let status = order?.OrderStatus || 'Draft';

  // Evaluate progression identical to backend syncOrderStatus & Web ERP
  if (status !== 'Draft' && status !== 'In Progress' && items.length > 0) {
    const allShipped = items.every((i) => i.Status === 'Ready for Dispatch' || i.Status === 'In Transit');
    const allContainerized = items.every((i) =>
      i.Status === 'Container Allocated' ||
      i.Status === 'In Transit' ||
      i.Status === 'Ready for Dispatch' ||
      Boolean(i.ContainerId || i.ContainerItemId || i.ContainerItem || (Array.isArray(i.ContainerItems) && i.ContainerItems.length > 0))
    );
    const allPacked = items.every((i) =>
      i.Status === 'Packing List Approved' ||
      i.Status === 'Container Allocated' ||
      i.Status === 'In Transit' ||
      i.Status === 'Ready for Dispatch' ||
      Boolean(i.PackingListId || i.PackingListItemId || i.PackingListItem)
    );
    const allQCApproved = items.every((i) =>
      i.Status === 'QC Approved' ||
      (i.QCStatus || '').toLowerCase() === 'approved' ||
      i.Status === 'Packing List Assigned' ||
      i.Status === 'Packing List Approved' ||
      i.Status === 'Container Allocated' ||
      i.Status === 'In Transit' ||
      i.Status === 'Ready for Dispatch'
    );

    if (allShipped) status = 'Shipped';
    else if (allContainerized) status = 'Containerized';
    else if (allPacked) status = 'Packed';
    else if (allQCApproved) status = 'QCApproved';
    else status = 'Finalized';
  }

  switch (status) {
    case 'Draft':
      return {
        label: 'Draft',
        type: 'neutral',
        color: '#475569',
        bg: '#f1f5f9',
        border: '#cbd5e1',
        darkBg: 'rgba(148, 163, 184, 0.16)',
        darkText: '#cbd5e1',
      };
    case 'In Progress':
      return {
        label: 'Extracting PI',
        type: 'info',
        color: '#0284c7',
        bg: '#e0f2fe',
        border: '#bae6fd',
        darkBg: 'rgba(14, 165, 233, 0.16)',
        darkText: '#7dd3fc',
      };
    case 'Finalized':
    case 'In Production':
      return {
        label: 'In Production',
        type: 'info',
        color: '#2563eb',
        bg: '#eff6ff',
        border: '#bfdbfe',
        darkBg: 'rgba(37, 99, 235, 0.16)',
        darkText: '#93c5fd',
      };
    case 'QCApproved':
    case 'QC Approved':
      return {
        label: 'QC Approved',
        type: 'purple',
        color: '#7c3aed',
        bg: '#f5f3ff',
        border: '#ddd6fe',
        darkBg: 'rgba(124, 58, 237, 0.16)',
        darkText: '#c084fc',
      };
    case 'Packed':
      return {
        label: 'Packed',
        type: 'info',
        color: '#2563eb',
        bg: '#eff6ff',
        border: '#bfdbfe',
        darkBg: 'rgba(37, 99, 235, 0.16)',
        darkText: '#93c5fd',
      };
    case 'Containerized':
      return {
        label: 'Containerized',
        type: 'teal',
        color: '#0f766e',
        bg: '#f0fdfa',
        border: '#99f6e4',
        darkBg: 'rgba(20, 184, 166, 0.18)',
        darkText: '#2dd4bf',
      };
    case 'Shipped':
      return {
        label: 'Shipped',
        type: 'success',
        color: '#059669',
        bg: '#ecfdf5',
        border: '#a7f3d0',
        darkBg: 'rgba(16, 185, 129, 0.16)',
        darkText: '#6ee7b7',
      };
    default:
      return {
        label: status || 'In Production',
        type: 'info',
        color: '#2563eb',
        bg: '#eff6ff',
        border: '#bfdbfe',
        darkBg: 'rgba(37, 99, 235, 0.16)',
        darkText: '#93c5fd',
      };
  }
};

/**
 * Mobile Order QC Photos Screen & Modal
 * Mirrors 1:1 Web QC Upload Screen (OrderQCPhotosScreen.js)
 * Features:
 * - Header with status tag, order code, progress counter & bar
 * - 1. Add photos tray with Camera, Gallery, and ZIP file extraction
 * - Photos tray with Validate button & AI Background Allocation
 * - Filter tabs: Unassigned | All | Defects
 * - 2. Assign to items table with live search
 * - Tap-to-assign, drag-and-drop, and quick item-level photo capture
 * - Item QC Gallery review modal
 */
export default function OrderQCPhotosModal({
  visible = false,
  onClose = () => {},
  orderId = null,
  order = null,
  orderItems = [],
  attachments = [],
  onPhotosUpdated = () => {},
}) {
  const { colors, isDark } = useAppTheme();
  const insets = useSafeAreaInsets();

  const currentOrderId = orderId || order?.OrderId;

  // Staged photos list
  const [stagedPhotos, setStagedPhotos] = useState([]);
  const [activeFilterTab, setActiveFilterTab] = useState('unassigned'); // 'unassigned' | 'all' | 'defects'
  const [selectedPhotoIds, setSelectedPhotoIds] = useState([]);
  const [searchText, setSearchText] = useState('');

  // Processing & AI validation states
  const [isUploading, setIsUploading] = useState(false);
  const [isExtractingZip, setIsExtractingZip] = useState(false);
  const [isExtractingPdf, setIsExtractingPdf] = useState(false);
  const [isAutoProcessing, setIsAutoProcessing] = useState(false);
  const [autoProcessProgressText, setAutoProcessProgressText] = useState('');
  const [isGeneratingAiInsights, setIsGeneratingAiInsights] = useState(false);
  const [insightsProgressText, setInsightsProgressText] = useState('');
  const [isGeneratingPdf, setIsGeneratingPdf] = useState(false);

  // Modals
  const [zoomPhoto, setZoomPhoto] = useState(null);
  const [galleryItem, setGalleryItem] = useState(null);
  const [isPdfSheetOpen, setIsPdfSheetOpen] = useState(false);

  // Active Line Items
  const activeOrderItems = useMemo(() => {
    return Array.isArray(orderItems)
      ? orderItems.filter((oi) => !oi.IsDeleted && oi.ContainerStatus !== 'Deleted' && !String(oi.OrderItemId).startsWith('draft_'))
      : [];
  }, [orderItems]);

  // Local live attachments fetched directly when modal opens (fast fallback if parent order detail is still loading)
  const [liveAttachments, setLiveAttachments] = useState([]);

  const refreshLiveAttachments = async () => {
    if (!currentOrderId) return;
    try {
      const res = await apiClient.get(`/attachments/getAllByOrderId/${currentOrderId}`);
      const rows = res?.data?.data || res?.data || [];
      if (Array.isArray(rows)) setLiveAttachments(rows);
    } catch (_) {}
  };

  useEffect(() => {
    if (!visible || !currentOrderId) return;
    refreshLiveAttachments();
  }, [visible, currentOrderId]);

  const effectiveAttachments = useMemo(() => {
    if (Array.isArray(liveAttachments) && liveAttachments.length > 0) return liveAttachments;
    return Array.isArray(attachments) ? attachments : [];
  }, [liveAttachments, attachments]);

  // Populate existing attachments into stagedPhotos on open (excluding container loading photos)
  useEffect(() => {
    if (!visible) return;

    const existingList = [];
    const activeItemIds = new Set(activeOrderItems.map((oi) => String(oi.OrderItemId)));

    // Collect all container loading image URLs across all items in this order
    const allLoadingUrls = new Set();
    activeOrderItems.forEach((oi) => {
      const ci = oi.ContainerItem || (Array.isArray(oi.ContainerItems) ? oi.ContainerItems[0] : null);
      const oiLoads = Array.isArray(oi.LoadingImage) ? oi.LoadingImage : [];
      const ciLoads = Array.isArray(ci?.LoadingImage) ? ci.LoadingImage : [];
      [...oiLoads, ...ciLoads].forEach((u) => {
        if (u) allLoadingUrls.add(String(u).split('?')[0]);
      });
    });

    // 1. Line item attachments (filter out container loading photos)
    activeOrderItems.forEach((oi) => {
      const oId = String(oi.OrderItemId);
      const ci = oi.ContainerItem || (Array.isArray(oi.ContainerItems) ? oi.ContainerItems[0] : null);
      const allItemAtts = (Array.isArray(oi.Attachments) ? oi.Attachments : []).concat(
        effectiveAttachments.filter((att) => att && String(att.OrderItemId) === oId)
      );

      allItemAtts.forEach((att) => {
        if (!att || !att.FileUrl) return;
        if (att.Type && att.Type !== 'QC_IMAGE') return;
        if (isContainerLoadingPhoto(att, ci, oi, allLoadingUrls)) return;
        const fileUrl = att.FileUrl;
        const isManualAssigned = Boolean(att.AiInsight?.manualAssigned);
        const insightUpper = String(att.AiInsight?.status || '').toUpperCase();
        const isNonMatch = insightUpper.includes('MISMATCH') || insightUpper.includes('VARIATION');
        if (isNonMatch && !isManualAssigned) return;
        if (isImageFile(fileUrl) || isImageFile(att.FileName) || att.AttachmentType === 'QC') {
          if (!existingList.some((p) => p.FileUrl === fileUrl || (att.AttachmentId && p.AttachmentId === att.AttachmentId))) {
            existingList.push({
              id: `existing_${att.AttachmentId || Math.random().toString(36).substring(2, 8)}`,
              AttachmentId: att.AttachmentId,
              FileName: att.FileName || 'QC Photo',
              FileUrl: fileUrl,
              previewUrl: resolveMediaUrl(fileUrl),
              assignedOrderItemId: oId,
              matchedItemCode: oi.Item?.ItemCode || att.AiInsight?.comparedItemCode || null,
              matchedItemName: oi.Item?.ItemName || att.AiInsight?.comparedItemName || null,
              AiInsight: att.AiInsight || null,
              isExisting: true,
            });
          }
        }
      });
    });

    // 2. Unassigned attachments (filter out container loading photos)
    effectiveAttachments.forEach((att) => {
      if (!att || !att.FileUrl) return;
      if (att.Type && att.Type !== 'QC_IMAGE') return;
      if (isContainerLoadingPhoto(att, null, null, allLoadingUrls)) return;
      const fileUrl = att.FileUrl;
      if (isImageFile(fileUrl) || isImageFile(att.FileName) || att.AttachmentType === 'QC') {
        const isManualAssigned = Boolean(att.AiInsight?.manualAssigned);
        const insightUpper = String(att.AiInsight?.status || '').toUpperCase();
        const isVariation = insightUpper.includes('VARIATION');
        const isMismatchStatus = insightUpper.includes('MISMATCH');
        const isNonMatch = isVariation || isMismatchStatus;
        const isLinked = (!isNonMatch || isManualAssigned) && att.OrderItemId && activeItemIds.has(String(att.OrderItemId));
        if (isLinked) return;

        const alreadyAdded = existingList.some(
          (p) => (att.AttachmentId && p.AttachmentId === att.AttachmentId) || p.FileUrl === fileUrl
        );
        if (!alreadyAdded) {
          existingList.push({
            id: `existing_att_${att.AttachmentId || Math.random().toString(36).substring(2, 8)}`,
            AttachmentId: att.AttachmentId,
            FileName: att.FileName || 'QC Photo',
            FileUrl: fileUrl,
            previewUrl: resolveMediaUrl(fileUrl),
            assignedOrderItemId: null,
            isMismatch: isNonMatch,
            isVariation,
            matchedItemCode: att.AiInsight?.comparedItemCode || null,
            matchedItemName: att.AiInsight?.comparedItemName || null,
            AiInsight: att.AiInsight || null,
            isExisting: true,
          });
        }
      }
    });

    setStagedPhotos((prev) => {
      const existingUrls = new Set(existingList.map((p) => p.FileUrl).filter(Boolean));
      const localUnassigned = prev.filter(
        (p) => !p.isExisting && !p.assignedOrderItemId && (!p.FileUrl || !existingUrls.has(p.FileUrl))
      );
      return [...existingList, ...localUnassigned];
    });
    setSelectedPhotoIds([]);
  }, [visible, activeOrderItems, effectiveAttachments]);

  // Derived Photo Subsets
  const unassignedPhotos = useMemo(() => {
    return stagedPhotos.filter((p) => !p.assignedOrderItemId);
  }, [stagedPhotos]);

  // Only plain unassigned photos (not flagged as Mismatch/Variation by AI Insights) are eligible for Validate
  const eligibleForValidatePhotos = useMemo(() => {
    return unassignedPhotos.filter((p) => {
      const st = String(p.AiInsight?.status || '').toUpperCase();
      return !p.isMismatch && !p.isVariation && !st.includes('MISMATCH') && !st.includes('VARIATION');
    });
  }, [unassignedPhotos]);

  const assignedPhotos = useMemo(() => {
    return stagedPhotos.filter((p) => Boolean(p.assignedOrderItemId));
  }, [stagedPhotos]);

  const defectPhotos = useMemo(() => {
    return stagedPhotos.filter((p) => p.hasQcIssue);
  }, [stagedPhotos]);

  const displayedPoolPhotos = useMemo(() => {
    if (activeFilterTab === 'defects') return defectPhotos;
    if (activeFilterTab === 'assigned') return assignedPhotos;
    return activeFilterTab === 'unassigned' ? unassignedPhotos : stagedPhotos;
  }, [activeFilterTab, unassignedPhotos, assignedPhotos, stagedPhotos, defectPhotos]);

  // Map assigned photos by OrderItemId
  const assignedPhotosByItem = useMemo(() => {
    const map = {};
    activeOrderItems.forEach((oi) => {
      map[String(oi.OrderItemId)] = [];
    });
    stagedPhotos.forEach((p) => {
      if (p.assignedOrderItemId && map[String(p.assignedOrderItemId)]) {
        map[String(p.assignedOrderItemId)].push(p);
      }
    });
    return map;
  }, [activeOrderItems, stagedPhotos]);

  // Filtered line items by search query
  const filteredOrderItems = useMemo(() => {
    if (!searchText.trim()) return activeOrderItems;
    const q = searchText.toLowerCase().trim();
    return activeOrderItems.filter((oi) => {
      const code = (oi.Item?.ItemCode || '').toLowerCase();
      const name = (oi.Item?.ItemName || '').toLowerCase();
      const cat = (oi.Item?.Category || '').toLowerCase();
      const fact = (oi.Factory?.FactoryName || oi.Item?.Factory?.FactoryName || '').toLowerCase();
      return code.includes(q) || name.includes(q) || cat.includes(q) || fact.includes(q);
    });
  }, [activeOrderItems, searchText]);

  // Progress computation
  const itemsWithPhotosCount = useMemo(() => {
    return activeOrderItems.filter((oi) => {
      const photos = assignedPhotosByItem[String(oi.OrderItemId)] || [];
      return photos.length > 0;
    }).length;
  }, [activeOrderItems, assignedPhotosByItem]);

  const totalItemsCount = activeOrderItems.length;
  const progressRatio = totalItemsCount > 0 ? itemsWithPhotosCount / totalItemsCount : 0;

  const hasQcApprovedItems = useMemo(() => {
    return activeOrderItems.some((oi) => {
      const s = String(oi.Status || '').trim().toLowerCase();
      const q = String(oi.QCStatus || '').trim().toLowerCase();
      return s === 'qc approved' || s === 'approved' || q === 'approved';
    });
  }, [activeOrderItems]);

  // Background AI Match & AI Insights Polling (1:1 Web Parity)
  const pollingRef = useRef(null);
  const lastAppliedJobIdRef = useRef(null);
  const lastAppliedInsightsIdRef = useRef(null);
  const isStartingInsightsRef = useRef(false);

  const applyCompletedJobResults = (jobData, showNotification = false) => {
    if (!jobData || !Array.isArray(jobData.photos)) return;
    const matchMap = new Map();
    jobData.photos.forEach((rp) => matchMap.set(rp.id, rp));

    setStagedPhotos((prev) =>
      prev.map((photo) => {
        const matchResult = matchMap.get(photo.id);
        if (matchResult) {
          return {
            ...photo,
            AttachmentId: matchResult.AttachmentId || photo.AttachmentId,
            FileUrl: matchResult.FileUrl || matchResult.url || photo.FileUrl,
            assignedOrderItemId: matchResult.assignedOrderItemId !== undefined ? matchResult.assignedOrderItemId : (photo.assignedOrderItemId || null),
            isAutoMatched: Boolean(matchResult.isAutoMatched),
            matchedItemCode: matchResult.matchedItemCode || photo.matchedItemCode || null,
            matchedItemName: matchResult.matchedItemName || photo.matchedItemName || null,
            hasQcIssue: Boolean(matchResult.hasQcIssue),
            qcIssueDescription: matchResult.qcIssueDescription,
            isMismatch: Boolean(matchResult.isMismatch),
            isVariation: Boolean(matchResult.isVariation),
            AiInsight: matchResult.AiInsight !== undefined ? matchResult.AiInsight : photo.AiInsight,
            isExisting: true,
          };
        }
        return photo;
      })
    );

    if (showNotification) {
      const autoCount = jobData.autoMatchedCount || 0;
      const defectCount = jobData.defectCount || 0;

      if (autoCount > 0) {
        showToast.success(`Auto-allocation complete: ${autoCount} photo(s) assigned.`);
      } else {
        showToast.info('AI Validation finished. No new automatic matches found.');
      }
      if (defectCount > 0) {
        showToast.warning(`Flagged ${defectCount} potential defect(s) for review.`);
      }
    }

    refreshLiveAttachments();
    onPhotosUpdated();
  };

  // Continuous background status polling for BOTH Validate & AI Insights while modal is open
  useEffect(() => {
    if (!visible || !currentOrderId) return;
    let isMounted = true;

    const pollStatus = async () => {
      try {
        const res = await apiClient.get(`/orders/${currentOrderId}/qc-ai-status`);
        if (!isMounted) return;
        const data = res?.data?.data || res?.data;

        // 1. Validate Job Status
        if (data?.isProcessing) {
          setIsAutoProcessing(true);
          setAutoProcessProgressText(data.progressText || 'Gemini Vision AI is processing & allocating...');
        } else {
          const wasProcessing = isAutoProcessing;
          if (isAutoProcessing) {
            setIsAutoProcessing(false);
            setAutoProcessProgressText('');
          }
          if (data?.status === 'COMPLETED') {
            const completedKey = data.completedAt || JSON.stringify(data.photos?.map((p) => p.id));
            if (lastAppliedJobIdRef.current !== completedKey) {
              lastAppliedJobIdRef.current = completedKey;
              applyCompletedJobResults(data, wasProcessing);
            }
          } else if (data?.status === 'FAILED' && wasProcessing) {
            showToast.error(data.error || 'AI validation encountered an error.');
          }
        }

        // 2. Background AI Insights Job Status
        const iJob = data?.insightsJob;
        if (iJob?.isProcessing) {
          setIsGeneratingAiInsights(true);
          setInsightsProgressText(iJob.progressText || 'AI Insights running in background...');
        } else if (!isStartingInsightsRef.current) {
          const wasRunningInsights = isGeneratingAiInsights;
          if (isGeneratingAiInsights) {
            setIsGeneratingAiInsights(false);
            setInsightsProgressText('');
          }
          if (iJob?.status === 'COMPLETED' && iJob.completedAt && lastAppliedInsightsIdRef.current !== iJob.completedAt) {
            lastAppliedInsightsIdRef.current = iJob.completedAt;
            if (wasRunningInsights) {
              if (iJob.mismatchedCount > 0) {
                showToast.warning(iJob.message);
                setActiveFilterTab('unassigned');
              } else {
                showToast.success(iJob.message || 'AI Insights completed.');
              }
            }
            refreshLiveAttachments();
            onPhotosUpdated();
          } else if (iJob?.status === 'FAILED' && iJob.completedAt && lastAppliedInsightsIdRef.current !== iJob.completedAt) {
            lastAppliedInsightsIdRef.current = iJob.completedAt;
            if (wasRunningInsights) {
              showToast.error(iJob.error || iJob.message || 'AI Insights failed.');
            }
          }
        }
      } catch (err) {
        console.warn('QC AI poll error:', err.message);
      }
    };

    pollStatus();
    pollingRef.current = setInterval(pollStatus, 3000);

    return () => {
      isMounted = false;
      if (pollingRef.current) clearInterval(pollingRef.current);
    };
  }, [visible, currentOrderId, isAutoProcessing, isGeneratingAiInsights]);

  // Execute Background Upload & AI Validation (skips Mismatch/Variation photos — 1:1 Web Parity)
  const handleValidateAiAllocation = async () => {
    if (!currentOrderId) {
      showToast.warning('Invalid Order ID.');
      return;
    }

    if (eligibleForValidatePhotos.length === 0) {
      showToast.info('No new unassigned photos to validate. Mismatch/Variation photos require manual assignment.');
      return;
    }

    setIsAutoProcessing(true);
    setAutoProcessProgressText(`Uploading ${eligibleForValidatePhotos.length} photo(s) to server...`);

    try {
      const uploadedPayloads = [];

      for (let i = 0; i < eligibleForValidatePhotos.length; i++) {
        const p = eligibleForValidatePhotos[i];
        let fileUrl = p.FileUrl;

        if (!fileUrl && p.uri) {
          setAutoProcessProgressText(`Uploading photo ${i + 1} of ${eligibleForValidatePhotos.length}...`);
          try {
            fileUrl = await uploadService.uploadImage(
              p.uri,
              p.name || `qc_${Date.now()}.jpg`,
              p.mimeType || 'image/jpeg',
              'qc'
            );
          } catch (upErr) {
            console.warn(`Failed to upload ${p.name}:`, upErr.message);
          }
        }

        uploadedPayloads.push({
          id: p.id,
          AttachmentId: p.AttachmentId || null,
          name: p.name || p.FileName || 'QC Photo',
          url: fileUrl || p.previewUrl,
          FileUrl: fileUrl,
          assignedOrderItemId: p.assignedOrderItemId || null,
        });
      }

      setAutoProcessProgressText('Gemini Vision AI is processing & allocating in background...');

      // Dispatch Background AI Job (no percentage thresholds — 1:1 Web Parity)
      await apiClient.post(`/orders/${currentOrderId}/qc-background-match`, {
        photos: uploadedPayloads,
        autoSave: true,
      });

      showToast.info('Validate started in background — you can continue other tasks.');
    } catch (err) {
      console.error('Validation error:', err);
      showToast.error(err.message || 'Failed to start AI validation.');
      setIsAutoProcessing(false);
      setAutoProcessProgressText('');
    }
  };

  // Trigger Non-Blocking Background AI Insights Analysis (1:1 Web Parity)
  const handleGenerateAiInsights = async () => {
    if (assignedPhotos.length === 0) {
      showToast.info('Please assign QC photos to line items before generating AI Insights.');
      return;
    }

    isStartingInsightsRef.current = true;
    setIsGeneratingAiInsights(true);
    setInsightsProgressText(`AI Insights: starting (${assignedPhotos.length} photo(s))...`);
    try {
      const res = await orderService.generateQcAiInsights(currentOrderId);
      if (res && res.success) {
        if (res.isProcessing) {
          showToast.info(res.message || `AI Insights running in background for ${assignedPhotos.length} photo(s). You can continue other tasks.`);
        } else {
          setIsGeneratingAiInsights(false);
          setInsightsProgressText('');
          showToast.info(res.message || 'No assigned photos to analyze.');
        }
      } else {
        setIsGeneratingAiInsights(false);
        setInsightsProgressText('');
        showToast.error(res?.message || 'Failed to start AI insights.');
      }
    } catch (err) {
      console.warn('AI Insights error:', err);
      setIsGeneratingAiInsights(false);
      setInsightsProgressText('');
      showToast.error(err.message || 'Failed to start AI insights.');
    } finally {
      isStartingInsightsRef.current = false;
    }
  };

  // Handle Export QC PDF (1:1 Web Parity with 2 Sub-options: 'approved' vs 'all')
  const handleDownloadQcPdf = async (filter = 'all') => {
    if (!activeOrderItems || activeOrderItems.length === 0) {
      showToast.warning('No items in this order to generate QC report.');
      return;
    }
    if (filter === 'approved' && !hasQcApprovedItems) {
      showToast.warning('No items in this order are QC approved.');
      return;
    }
    setIsGeneratingPdf(true);
    const hideLoading = showToast.loading(
      filter === 'approved'
        ? 'Generating QC PDF report for Approved items...'
        : 'Generating QC PDF report on server...',
      0
    );
    try {
      const res = await orderService.exportQCPdf(currentOrderId, { filter });
      if (typeof hideLoading === 'function') hideLoading();
      const filename = res?.filename || (filter === 'approved' ? `Order_${currentOrderId}_QC_Approved_Report.pdf` : `Order_${currentOrderId}_QC_Report.pdf`);
      if (res?.savedToDownloads) {
        showToast.success(`QC report downloaded to Downloads folder:\n${filename}`);
      } else {
        showToast.success(`QC report generated: ${filename}`);
      }
    } catch (err) {
      if (typeof hideLoading === 'function') hideLoading();
      console.warn('Failed to export QC PDF:', err);
      showToast.error(err.message || 'Failed to generate QC report PDF');
    } finally {
      setIsGeneratingPdf(false);
    }
  };

  // Capture Photo via Camera
  const handleCaptureCamera = async () => {
    try {
      const { granted } = await ImagePicker.requestCameraPermissionsAsync();
      if (!granted) {
        Alert.alert('Permission Denied', 'Camera access is required to take QC photos.');
        return;
      }

      const result = await ImagePicker.launchCameraAsync({
        mediaTypes: ['images'],
        allowsEditing: false,
        quality: 0.85,
      });

      if (result.canceled || !result.assets || result.assets.length === 0) return;

      const asset = result.assets[0];
      const newPhoto = {
        id: `photo_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`,
        name: asset.fileName || `qc_${Date.now()}.jpg`,
        uri: asset.uri,
        previewUrl: asset.uri,
        mimeType: asset.mimeType || 'image/jpeg',
        assignedOrderItemId: null,
        isExisting: false,
      };

      setStagedPhotos((prev) => [newPhoto, ...prev]);
      setActiveFilterTab('unassigned');
      showToast.success('Captured 1 QC photo.');
    } catch (err) {
      showToast.error(err.message || 'Failed to capture photo.');
    }
  };

  // Choose from Gallery
  const handleBrowseGallery = async () => {
    try {
      const { granted } = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!granted) {
        Alert.alert('Permission Denied', 'Gallery access is required to choose QC photos.');
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsMultipleSelection: true,
        quality: 0.85,
      });

      if (result.canceled || !result.assets || result.assets.length === 0) return;

      const newPhotos = result.assets.map((asset, idx) => ({
        id: `photo_${Date.now()}_${idx}_${Math.random().toString(36).substr(2, 6)}`,
        name: asset.fileName || `qc_${Date.now()}_${idx}.jpg`,
        uri: asset.uri,
        previewUrl: asset.uri,
        mimeType: asset.mimeType || 'image/jpeg',
        assignedOrderItemId: null,
        isExisting: false,
      }));

      setStagedPhotos((prev) => [...newPhotos, ...prev]);
      setActiveFilterTab('unassigned');
      showToast.success(`Added ${newPhotos.length} photo(s) to tray.`);
    } catch (err) {
      showToast.error(err.message || 'Failed to select photos.');
    }
  };

  // Upload & Extract ZIP archive
  const handlePickZip = async () => {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: ['application/zip', 'application/x-zip-compressed', 'application/octet-stream'],
        copyToCacheDirectory: true,
      });

      if (result.canceled || !result.assets || result.assets.length === 0) return;

      const asset = result.assets[0];
      if (!asset.name.toLowerCase().endsWith('.zip')) {
        showToast.warning('Please select a valid .zip archive file.');
        return;
      }

      setIsExtractingZip(true);
      showToast.info('Unpacking ZIP archive on device...');

      const base64Data = await FileSystem.readAsStringAsync(asset.uri, {
        encoding: FileSystem.EncodingType.Base64,
      });

      const zip = new JSZip();
      const unzipped = await zip.loadAsync(base64Data, { base64: true });
      const extractedList = [];

      for (const filePath of Object.keys(unzipped.files)) {
        const fileEntry = unzipped.files[filePath];
        if (fileEntry.dir || filePath.includes('__MACOSX/') || filePath.startsWith('.')) {
          continue;
        }

        const cleanName = filePath.split('/').pop() || filePath;
        if (isImageFile(cleanName)) {
          const imgBase64 = await fileEntry.async('base64');
          const cachePath = `${FileSystem.cacheDirectory}zip_${Date.now()}_${cleanName}`;
          await FileSystem.writeAsStringAsync(cachePath, imgBase64, {
            encoding: FileSystem.EncodingType.Base64,
          });

          extractedList.push({
            id: `zip_photo_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`,
            name: cleanName,
            uri: cachePath,
            previewUrl: cachePath,
            mimeType: 'image/jpeg',
            assignedOrderItemId: null,
            isExisting: false,
          });
        }
      }

      if (extractedList.length === 0) {
        showToast.warning('No valid image files found inside ZIP archive.');
      } else {
        setStagedPhotos((prev) => [...extractedList, ...prev]);
        setActiveFilterTab('unassigned');
        showToast.success(`Extracted ${extractedList.length} photo(s) from ZIP archive.`);
      }
    } catch (err) {
      console.error('ZIP extraction error:', err);
      showToast.error('Failed to extract ZIP archive.');
    } finally {
      setIsExtractingZip(false);
    }
  };

  // Upload & Extract PDF images (1:1 Web Parity via /upload/extract-pdf-images)
  const handlePickPdf = async () => {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: ['application/pdf'],
        copyToCacheDirectory: true,
      });

      if (result.canceled || !result.assets || result.assets.length === 0) return;

      const asset = result.assets[0];
      if (!String(asset.name || '').toLowerCase().endsWith('.pdf')) {
        showToast.warning('Please select a valid .pdf file.');
        return;
      }

      setIsExtractingPdf(true);
      showToast.info(`Extracting images from ${asset.name}...`);

      const extractedItems = await uploadService.extractPdfImages(asset.uri, asset.name);
      if (!Array.isArray(extractedItems) || extractedItems.length === 0) {
        showToast.warning(`No images found inside ${asset.name}.`);
        return;
      }

      const newPhotos = extractedItems.map((item, idx) => ({
        id: `pdf_photo_${Date.now()}_${idx}_${Math.random().toString(36).substr(2, 6)}`,
        name: item.originalName || item.fileName || `PDF Image ${idx + 1}`,
        FileName: item.originalName || item.fileName || `PDF Image ${idx + 1}`,
        FileUrl: item.url,
        url: item.url,
        previewUrl: resolveMediaUrl(item.url),
        assignedOrderItemId: null,
        isExisting: false,
      }));

      setStagedPhotos((prev) => [...newPhotos, ...prev]);
      setActiveFilterTab('unassigned');
      showToast.success(`Extracted ${newPhotos.length} photo(s) from ${asset.name}.`);
    } catch (err) {
      console.error('PDF extraction error:', err);
      showToast.error(err?.response?.data?.message || err?.message || 'Failed to extract images from PDF.');
    } finally {
      setIsExtractingPdf(false);
    }
  };

  // Unified Single Uploader (1:1 Web Parity: accepts Images, ZIP, and PDF in one picker)
  const handleUnifiedUpload = async () => {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: ['image/*', 'application/zip', 'application/x-zip-compressed', 'application/pdf'],
        multiple: true,
        copyToCacheDirectory: true,
      });

      if (result.canceled || !result.assets || result.assets.length === 0) return;

      const zipAssets = [];
      const pdfAssets = [];
      const imageAssets = [];

      for (const asset of result.assets) {
        const nameLower = String(asset.name || '').toLowerCase();
        const mimeLower = String(asset.mimeType || '').toLowerCase();
        if (nameLower.endsWith('.zip') || mimeLower.includes('zip')) {
          zipAssets.push(asset);
        } else if (nameLower.endsWith('.pdf') || mimeLower === 'application/pdf') {
          pdfAssets.push(asset);
        } else if (isImageFile(nameLower) || mimeLower.startsWith('image/')) {
          imageAssets.push(asset);
        }
      }

      if (imageAssets.length > 0) {
        const newPhotos = imageAssets.map((asset, idx) => ({
          id: `photo_${Date.now()}_${idx}_${Math.random().toString(36).substr(2, 6)}`,
          name: asset.name || `qc_${Date.now()}_${idx}.jpg`,
          uri: asset.uri,
          previewUrl: asset.uri,
          mimeType: asset.mimeType || 'image/jpeg',
          assignedOrderItemId: null,
          isExisting: false,
        }));
        setStagedPhotos((prev) => [...newPhotos, ...prev]);
        setActiveFilterTab('unassigned');
        showToast.success(`Added ${newPhotos.length} photo(s) to tray.`);
      }

      for (const zAsset of zipAssets) {
        setIsExtractingZip(true);
        try {
          showToast.info(`Unpacking ${zAsset.name || 'ZIP archive'}...`);
          const base64Data = await FileSystem.readAsStringAsync(zAsset.uri, {
            encoding: FileSystem.EncodingType.Base64,
          });
          const zip = new JSZip();
          const unzipped = await zip.loadAsync(base64Data, { base64: true });
          const extractedList = [];

          for (const filePath of Object.keys(unzipped.files)) {
            const fileEntry = unzipped.files[filePath];
            if (fileEntry.dir || filePath.includes('__MACOSX/') || filePath.startsWith('.')) continue;
            const cleanName = filePath.split('/').pop() || filePath;
            if (isImageFile(cleanName)) {
              const imgBase64 = await fileEntry.async('base64');
              const cachePath = `${FileSystem.cacheDirectory}zip_${Date.now()}_${cleanName}`;
              await FileSystem.writeAsStringAsync(cachePath, imgBase64, {
                encoding: FileSystem.EncodingType.Base64,
              });
              extractedList.push({
                id: `zip_photo_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`,
                name: cleanName,
                uri: cachePath,
                previewUrl: cachePath,
                mimeType: 'image/jpeg',
                assignedOrderItemId: null,
                isExisting: false,
              });
            }
          }

          if (extractedList.length === 0) {
            showToast.warning(`No valid images found inside ${zAsset.name || 'ZIP archive'}.`);
          } else {
            setStagedPhotos((prev) => [...extractedList, ...prev]);
            setActiveFilterTab('unassigned');
            showToast.success(`Extracted ${extractedList.length} photo(s) from ${zAsset.name || 'ZIP'}.`);
          }
        } catch (zipErr) {
          console.error('ZIP extraction error:', zipErr);
          showToast.error(`Failed to extract ${zAsset.name || 'ZIP archive'}.`);
        } finally {
          setIsExtractingZip(false);
        }
      }

      for (const pAsset of pdfAssets) {
        setIsExtractingPdf(true);
        try {
          showToast.info(`Extracting images from ${pAsset.name || 'PDF'}...`);
          const extractedItems = await uploadService.extractPdfImages(pAsset.uri, pAsset.name);
          if (!Array.isArray(extractedItems) || extractedItems.length === 0) {
            showToast.warning(`No images found inside ${pAsset.name || 'PDF'}.`);
          } else {
            const newPhotos = extractedItems.map((item, idx) => ({
              id: `pdf_photo_${Date.now()}_${idx}_${Math.random().toString(36).substr(2, 6)}`,
              name: item.originalName || item.fileName || `PDF Image ${idx + 1}`,
              FileName: item.originalName || item.fileName || `PDF Image ${idx + 1}`,
              FileUrl: item.url,
              url: item.url,
              previewUrl: resolveMediaUrl(item.url),
              assignedOrderItemId: null,
              isExisting: false,
            }));
            setStagedPhotos((prev) => [...newPhotos, ...prev]);
            setActiveFilterTab('unassigned');
            showToast.success(`Extracted ${newPhotos.length} photo(s) from ${pAsset.name || 'PDF'}.`);
          }
        } catch (pdfErr) {
          console.error('PDF extraction error:', pdfErr);
          showToast.error(pdfErr?.response?.data?.message || pdfErr?.message || `Failed to extract images from ${pAsset.name || 'PDF'}.`);
        } finally {
          setIsExtractingPdf(false);
        }
      }
    } catch (err) {
      showToast.error(err?.message || 'Failed to pick files.');
    }
  };

  // Toggle photo selection
  const handleTogglePhotoSelect = (photoId) => {
    setSelectedPhotoIds((prev) =>
      prev.includes(photoId) ? prev.filter((id) => id !== photoId) : [...prev, photoId]
    );
  };

  // Assign multiple photos to a specific line item with auto-save
  const handleAssignPhotosToItem = async (photoIds = [], targetOrderItemId, candidatePhotos = null) => {
    if (!photoIds || photoIds.length === 0 || !targetOrderItemId) return;

    const tId = String(targetOrderItemId);
    const photoPool = candidatePhotos || stagedPhotos;

    // Optimistically update stagedPhotos (mark manualAssigned so AI Insights won't flag/unassign it)
    setStagedPhotos((prev) =>
      prev.map((p) =>
        photoIds.includes(p.id)
          ? { ...p, assignedOrderItemId: tId, isMismatch: false, isVariation: false, AiInsight: { manualAssigned: true } }
          : p
      )
    );
    setSelectedPhotoIds([]);

    let savedCount = 0;
    const failedIds = new Set();

    // Persist to server
    for (const pId of photoIds) {
      const photo = photoPool.find((p) => p.id === pId);
      if (!photo) continue;

      let fileUrl = photo.FileUrl || photo.url || null;
      if (!fileUrl && photo.uri) {
        try {
          fileUrl = await uploadService.uploadImage(
            photo.uri,
            photo.name || `qc_${Date.now()}.jpg`,
            photo.mimeType || 'image/jpeg',
            'qc'
          );
        } catch (e) {
          console.warn('Upload failed during assignment:', e.message);
          failedIds.add(pId);
          continue;
        }
      }

      if (fileUrl && currentOrderId) {
        try {
          if (photo.AttachmentId) {
            await apiClient.put(`/attachments/update/${photo.AttachmentId}`, {
              OrderItemId: tId,
              AiInsight: { manualAssigned: true },
            });
          } else {
            const attRes = await apiClient.post('/attachments/create', {
              OrderId: currentOrderId,
              OrderItemId: tId,
              FileName: photo.name || photo.FileName || 'QC Photo',
              FileUrl: fileUrl,
              Type: 'QC_IMAGE',
              AiInsight: { manualAssigned: true },
            });
            const newAttId = attRes?.data?.data?.AttachmentId || attRes?.data?.AttachmentId;
            if (newAttId) {
              setStagedPhotos((prev) =>
                prev.map((p) => (p.id === pId ? { ...p, AttachmentId: newAttId, FileUrl: fileUrl, isExisting: true } : p))
              );
            }
          }

          savedCount += 1;

          const targetItem = activeOrderItems.find((oi) => String(oi.OrderItemId) === tId);
          const isAlreadyApproved = (targetItem?.QCStatus || '').toLowerCase() === 'approved';
          if (!isAlreadyApproved) {
            await apiClient.put(`/order-items/update/${tId}`, {
              QCStatus: 'Uploaded',
            }).catch(() => {});
          }
        } catch (err) {
          console.warn('Error saving attachment assignment:', err.message);
          failedIds.add(pId);
        }
      } else {
        failedIds.add(pId);
      }
    }

    if (failedIds.size > 0) {
      setStagedPhotos((prev) =>
        prev.map((p) => (failedIds.has(p.id) ? { ...p, assignedOrderItemId: null } : p))
      );
      showToast.error(`Failed to save ${failedIds.size} photo(s). Please try again.`);
    }
    if (savedCount > 0) {
      showToast.success(`Assigned ${savedCount} photo(s) to line item.`);
    }

    await refreshLiveAttachments();
    onPhotosUpdated();
  };

  // Direct upload and persistent attachment creation for single item (camera or gallery)
  const uploadAndAssignAssets = async (assets = [], targetOrderItemId) => {
    if (!assets || assets.length === 0 || !targetOrderItemId) return;
    const tId = String(targetOrderItemId);

    showToast.info(`Uploading ${assets.length} QC photo(s)...`);

    const newPhotos = [];
    for (const asset of assets) {
      const fileName = asset.fileName || `qc_${Date.now()}.jpg`;
      const mimeType = asset.mimeType || 'image/jpeg';
      let fileUrl = null;
      try {
        fileUrl = await uploadService.uploadImage(asset.uri, fileName, mimeType, 'qc');
      } catch (uploadErr) {
        console.warn('Upload error:', uploadErr);
      }

      if (fileUrl && currentOrderId) {
        try {
          const attRes = await apiClient.post('/attachments/create', {
            OrderId: currentOrderId,
            OrderItemId: tId,
            FileName: fileName,
            FileUrl: fileUrl,
            Type: 'QC_IMAGE',
            AiInsight: { manualAssigned: true },
          });
          const createdAtt = attRes?.data?.data || attRes?.data;
          const newAttId = createdAtt?.AttachmentId;
          newPhotos.push({
            id: `existing_${newAttId || Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
            AttachmentId: newAttId,
            FileName: fileName,
            FileUrl: fileUrl,
            previewUrl: resolveMediaUrl(fileUrl),
            assignedOrderItemId: tId,
            AiInsight: { manualAssigned: true },
            isExisting: true,
          });
        } catch (attErr) {
          console.warn('Failed to save attachment:', attErr);
        }
      }
    }

    if (newPhotos.length > 0) {
      setStagedPhotos((prev) => [...newPhotos, ...prev]);

      const targetItem = activeOrderItems.find((oi) => String(oi.OrderItemId) === tId);
      const isAlreadyApproved = (targetItem?.QCStatus || '').toLowerCase() === 'approved';
      if (!isAlreadyApproved) {
        await apiClient.put(`/order-items/update/${tId}`, {
          QCStatus: 'Uploaded',
        }).catch(() => {});
      }

      showToast.success(`Added & saved ${newPhotos.length} QC photo(s)!`);
      await refreshLiveAttachments();
      onPhotosUpdated();
    } else {
      showToast.error('Failed to upload photo(s).');
    }
  };

  // Unassign photo (moves back to unassigned tray and clears manual/AI insight flags)
  const handleUnassignPhoto = async (photo) => {
    if (!photo) return;

    if (photo.AttachmentId) {
      try {
        await apiClient.put(`/attachments/update/${photo.AttachmentId}`, {
          OrderItemId: null,
          AiInsight: null,
        });
      } catch (e) {
        showToast.error(e?.message || 'Failed to unassign photo');
        return;
      }
    }

    setStagedPhotos((prev) =>
      prev.map((p) =>
        p.id === photo.id
          ? { ...p, assignedOrderItemId: null, isMismatch: false, isVariation: false, AiInsight: null }
          : p
      )
    );

    showToast.info('Photo unassigned and moved to Unassigned tray.');
    await refreshLiveAttachments();
    onPhotosUpdated();
  };

  // Delete photo completely
  const handleDeletePhoto = (photo) => {
    Alert.alert('Delete Photo', 'Are you sure you want to remove this photo?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          if (photo.AttachmentId) {
            try {
              await apiClient.delete(`/attachments/delete/${photo.AttachmentId}`);
            } catch (e) {
              showToast.error(e?.message || 'Failed to delete photo');
              return;
            }
          }
          setStagedPhotos((prev) => prev.filter((p) => p.id !== photo.id));
          setSelectedPhotoIds((prev) => prev.filter((id) => id !== photo.id));
          showToast.success('Photo deleted.');
          await refreshLiveAttachments();
          onPhotosUpdated();
        },
      },
    ]);
  };

  // Quick Photo Add for specific item via (+) button or gallery modal
  const handleQuickAddForItem = (targetOrderItemId) => {
    // If photos are selected in tray, assign them
    if (selectedPhotoIds.length > 0) {
      handleAssignPhotosToItem(selectedPhotoIds, targetOrderItemId);
      return;
    }

    // Otherwise show actions prompt
    Alert.alert('Add QC Photo', 'Choose source for this item:', [
      {
        text: 'Take Photo (Camera)',
        onPress: async () => {
          try {
            const { granted } = await ImagePicker.requestCameraPermissionsAsync();
            if (!granted) {
              Alert.alert('Permission Denied', 'Camera access is required to take QC photos.');
              return;
            }
            const res = await ImagePicker.launchCameraAsync({ quality: 0.85 });
            if (res.canceled || !res.assets || res.assets.length === 0) return;
            await uploadAndAssignAssets(res.assets, targetOrderItemId);
          } catch (e) {
            console.warn('Camera error:', e);
            showToast.error('Failed to capture photo');
          }
        },
      },
      {
        text: 'Choose from Gallery',
        onPress: async () => {
          try {
            const { granted } = await ImagePicker.requestMediaLibraryPermissionsAsync();
            if (!granted) {
              Alert.alert('Permission Denied', 'Gallery access is required to choose QC photos.');
              return;
            }
            const res = await ImagePicker.launchImageLibraryAsync({
              allowsMultipleSelection: true,
              quality: 0.85,
            });
            if (res.canceled || !res.assets || res.assets.length === 0) return;
            await uploadAndAssignAssets(res.assets, targetOrderItemId);
          } catch (e) {
            console.warn('Gallery error:', e);
            showToast.error('Failed to pick photos');
          }
        },
      },
      { text: 'Cancel', style: 'cancel' },
    ]);
  };

  if (!visible) return null;

  const orderStatusConfig = resolveOrderStatus(order, activeOrderItems);

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="fullScreen"
      statusBarTranslucent={true}
      onRequestClose={onClose}
    >
      <View
        style={[
          styles.container,
          {
            backgroundColor: isDark ? colors.background : '#f8fafc',
            paddingTop: insets.top,
          },
        ]}
      >
        {/* Top Header Bar matching Web: Back arrow, Title, Status Tag, Order Number, Progress */}
        <View
          style={[
            styles.headerBar,
            {
              backgroundColor: isDark ? colors.surface : '#ffffff',
              borderBottomColor: colors.border,
            },
          ]}
        >
          {/* Top Row: Back button + Title on Left, Status Badge on Right */}
          <View style={styles.headerTopRow}>
            <View style={styles.headerLeftWrap}>
              <TouchableOpacity onPress={onClose} style={styles.backBtn} activeOpacity={0.7}>
                <MaterialCommunityIcons name="arrow-left" size={24} color={colors.text} />
              </TouchableOpacity>
              <Text style={[styles.mainHeaderTitle, { color: colors.text }]} numberOfLines={1}>
                Upload QC photos
              </Text>
            </View>
            <View
              style={[
                styles.statusTag,
                {
                  backgroundColor: isDark ? orderStatusConfig.darkBg : orderStatusConfig.bg,
                  borderColor: isDark ? 'transparent' : orderStatusConfig.border,
                  borderWidth: 1,
                },
              ]}
            >
              <Text
                style={[
                  styles.statusTagText,
                  { color: isDark ? orderStatusConfig.darkText : orderStatusConfig.color },
                ]}
                numberOfLines={1}
              >
                {orderStatusConfig.label}
              </Text>
            </View>
          </View>

          {/* Bottom Row: Order Number on Left, Progress Indicator on Right */}
          <View style={styles.headerBottomRow}>
            <Text style={[styles.orderSubCode, { color: colors.textSecondary }]} numberOfLines={1}>
              Order {order?.OrderNumber || (currentOrderId ? `SO-${String(currentOrderId).padStart(3, '0')}` : 'SO-000')}
            </Text>
            <View style={styles.headerRightWrap}>
              <Text style={[styles.progressText, { color: colors.textSecondary }]} numberOfLines={1}>
                {itemsWithPhotosCount} of {totalItemsCount} items have photos
              </Text>
              <View style={[styles.progressBarTrack, { backgroundColor: isDark ? 'rgba(255,255,255,0.1)' : '#e2e8f0' }]}>
                <View
                  style={[
                    styles.progressBarFill,
                    {
                      width: `${Math.round(progressRatio * 100)}%`,
                      backgroundColor: colors.primary,
                    },
                  ]}
                />
              </View>
            </View>
          </View>
        </View>

        {/* Main Body */}
        <ScrollView
          style={styles.mainScrollView}
          contentContainerStyle={[styles.mainScrollContent, { paddingBottom: Math.max(insets.bottom, 24) + 16 }]}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          {/* 1. Add photos Section */}
          <View
            style={[
              styles.sectionCard,
              {
                backgroundColor: isDark ? colors.surface : '#ffffff',
                borderColor: colors.border,
              },
            ]}
          >
            <View style={styles.sectionTitleRow}>
              <Text style={[styles.sectionTitleText, { color: colors.text }]}>
                1. Attachments
              </Text>
              <Text style={[styles.sectionSubtitleText, { color: colors.textSecondary }]}>
                Upload images, ZIP, or PDF in one place. Tap to select photos.
              </Text>
            </View>

            {/* Single Unified Uploader Box (1:1 Web Parity) */}
            <TouchableOpacity
              onPress={handleUnifiedUpload}
              disabled={isExtractingZip || isExtractingPdf}
              activeOpacity={0.75}
              style={[
                styles.uploadDashedBox,
                {
                  borderColor: isDark ? 'rgba(99, 102, 241, 0.4)' : '#cbd5e1',
                  backgroundColor: isDark ? 'rgba(99, 102, 241, 0.04)' : '#f8fafc',
                  opacity: isExtractingZip || isExtractingPdf ? 0.7 : 1,
                },
              ]}
            >
              <View style={[styles.uploadIconCircle, { backgroundColor: isDark ? 'rgba(99, 102, 241, 0.15)' : '#eef2ff' }]}>
                {isExtractingZip || isExtractingPdf ? (
                  <ActivityIndicator size="small" color={colors.primary} />
                ) : (
                  <MaterialCommunityIcons name="cloud-upload-outline" size={24} color={colors.primary} />
                )}
              </View>
              <Text style={[styles.uploadBoxTitle, { color: colors.text }]}>
                {isExtractingPdf
                  ? 'Extracting PDF...'
                  : isExtractingZip
                    ? 'Extracting ZIP...'
                    : 'Click to Upload'}
              </Text>
              <Text style={[styles.uploadBoxSubtitle, { color: colors.textTertiary }]}>
                Images (JPG, PNG, WEBP), ZIP or PDF
              </Text>
            </TouchableOpacity>

            {/* Photos Tray Header with Photos Count & Validate / AI Insights Buttons (1:1 Web Parity) */}
            <View style={styles.trayHeaderRow}>
              <Text style={[styles.trayTitleText, { color: colors.text }]}>
                Photos ({stagedPhotos.length})
              </Text>

              <View style={styles.trayActionButtonsRow}>
                {/* On-Demand AI Insights Button */}
                <TouchableOpacity
                  onPress={handleGenerateAiInsights}
                  disabled={isGeneratingAiInsights || assignedPhotos.length === 0}
                  style={[
                    styles.aiInsightsBtn,
                    {
                      backgroundColor: isDark ? 'rgba(245, 158, 11, 0.15)' : '#fffbeb',
                      borderColor: isDark ? 'rgba(245, 158, 11, 0.4)' : '#fde68a',
                      opacity: isGeneratingAiInsights || assignedPhotos.length === 0 ? 0.5 : 1,
                    },
                  ]}
                  activeOpacity={0.8}
                >
                  {isGeneratingAiInsights ? (
                    <ActivityIndicator size="small" color="#f59e0b" style={{ marginRight: 4 }} />
                  ) : (
                    <MaterialCommunityIcons
                      name="lightning-bolt"
                      size={14}
                      color="#f59e0b"
                      style={{ marginRight: 3 }}
                    />
                  )}
                  <Text style={[styles.aiInsightsBtnText, { color: isDark ? '#fbbf24' : '#d97706' }]}>
                    AI Insights
                  </Text>
                </TouchableOpacity>

                {/* Validate Button */}
                <TouchableOpacity
                  onPress={handleValidateAiAllocation}
                  disabled={isAutoProcessing || eligibleForValidatePhotos.length === 0}
                  style={[
                    styles.validateBtn,
                    {
                      backgroundColor: eligibleForValidatePhotos.length === 0 ? (isDark ? 'rgba(255,255,255,0.05)' : '#f1f5f9') : colors.primary,
                      borderColor: eligibleForValidatePhotos.length === 0 ? colors.border : colors.primary,
                      opacity: isAutoProcessing ? 0.75 : 1,
                    },
                  ]}
                  activeOpacity={0.8}
                >
                  {isAutoProcessing ? (
                    <ActivityIndicator size="small" color="#ffffff" style={{ marginRight: 6 }} />
                  ) : (
                    <MaterialCommunityIcons
                      name="auto-fix"
                      size={14}
                      color={eligibleForValidatePhotos.length === 0 ? colors.textTertiary : '#ffffff'}
                      style={{ marginRight: 3 }}
                    />
                  )}
                  <Text
                    style={[
                      styles.validateBtnText,
                      { color: eligibleForValidatePhotos.length === 0 ? colors.textTertiary : '#ffffff' },
                    ]}
                  >
                    Validate
                  </Text>
                </TouchableOpacity>
              </View>
            </View>

            {/* AI Progress Banners (Validate & Background AI Insights) */}
            {isAutoProcessing && (
              <View style={[styles.aiProgressBanner, { backgroundColor: isDark ? 'rgba(99, 102, 241, 0.15)' : '#eef2ff' }]}>
                <ActivityIndicator size="small" color={colors.primary} />
                <Text style={[styles.aiProgressText, { color: colors.primary }]}>
                  {autoProcessProgressText || 'Validating and auto-allocating with Gemini Vision AI...'}
                </Text>
              </View>
            )}
            {isGeneratingAiInsights && (
              <View style={[styles.aiProgressBanner, { backgroundColor: isDark ? 'rgba(245, 158, 11, 0.15)' : '#fffbeb' }]}>
                <ActivityIndicator size="small" color="#d97706" />
                <Text style={[styles.aiProgressText, { color: isDark ? '#fbbf24' : '#b45309' }]}>
                  {insightsProgressText || 'AI Insights running in background — you can continue other tasks...'}
                </Text>
              </View>
            )}

            {/* Filter Tabs Segmented */}
            <View style={[styles.filterSegmentBar, { backgroundColor: isDark ? 'rgba(255,255,255,0.05)' : '#f1f5f9' }]}>
              <TouchableOpacity
                onPress={() => setActiveFilterTab('unassigned')}
                style={[
                  styles.segmentTab,
                  activeFilterTab === 'unassigned' && [
                    styles.segmentTabActive,
                    { backgroundColor: isDark ? colors.surface : '#ffffff' },
                  ],
                ]}
              >
                <Text
                  style={[
                    styles.segmentTabText,
                    {
                      color: activeFilterTab === 'unassigned' ? colors.primary : colors.textSecondary,
                      fontWeight: activeFilterTab === 'unassigned' ? '700' : '500',
                    },
                  ]}
                >
                  Unassigned ({unassignedPhotos.length})
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => setActiveFilterTab('assigned')}
                style={[
                  styles.segmentTab,
                  activeFilterTab === 'assigned' && [
                    styles.segmentTabActive,
                    { backgroundColor: isDark ? colors.surface : '#ffffff' },
                  ],
                ]}
              >
                <Text
                  style={[
                    styles.segmentTabText,
                    {
                      color: activeFilterTab === 'assigned' ? colors.primary : colors.textSecondary,
                      fontWeight: activeFilterTab === 'assigned' ? '700' : '500',
                    },
                  ]}
                >
                  Assigned ({assignedPhotos.length})
                </Text>
              </TouchableOpacity>

              {defectPhotos.length > 0 && (
                <TouchableOpacity
                  onPress={() => setActiveFilterTab('defects')}
                  style={[
                    styles.segmentTab,
                    activeFilterTab === 'defects' && [
                      styles.segmentTabActive,
                      { backgroundColor: isDark ? colors.surface : '#ffffff' },
                    ],
                  ]}
                >
                  <Text
                    style={[
                      styles.segmentTabText,
                      {
                        color: activeFilterTab === 'defects' ? '#ef4444' : colors.textSecondary,
                        fontWeight: activeFilterTab === 'defects' ? '700' : '500',
                      },
                    ]}
                  >
                    Defects ({defectPhotos.length})
                  </Text>
                </TouchableOpacity>
              )}

              <TouchableOpacity
                onPress={() => setActiveFilterTab('all')}
                style={[
                  styles.segmentTab,
                  activeFilterTab === 'all' && [
                    styles.segmentTabActive,
                    { backgroundColor: isDark ? colors.surface : '#ffffff' },
                  ],
                ]}
              >
                <Text
                  style={[
                    styles.segmentTabText,
                    {
                      color: activeFilterTab === 'all' ? colors.primary : colors.textSecondary,
                      fontWeight: activeFilterTab === 'all' ? '700' : '500',
                    },
                  ]}
                >
                  All ({stagedPhotos.length})
                </Text>
              </TouchableOpacity>
            </View>

            {/* Photos Tray Card Grid / List */}
            {displayedPoolPhotos.length > 0 ? (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.photosTrayScroll}
              >
                {displayedPoolPhotos.map((photo) => {
                  const isSelected = selectedPhotoIds.includes(photo.id);
                  const isAssigned = Boolean(photo.assignedOrderItemId);
                  const displayUri = photo.previewUrl || photo.uri || resolveMediaUrl(photo.FileUrl);
                  const insightStatusUpper = String(photo.AiInsight?.status || '').toUpperCase();
                  const isVar = Boolean(photo.isVariation || insightStatusUpper.includes('VARIATION'));
                  const isMis = Boolean((photo.isMismatch && !isVar) || insightStatusUpper.includes('MISMATCH'));
                  const isNonMatch = isVar || isMis;

                  return (
                    <TouchableOpacity
                      key={photo.id}
                      activeOpacity={0.8}
                      onPress={() => handleTogglePhotoSelect(photo.id)}
                      style={[
                        styles.photoTrayCard,
                        {
                          borderColor: isSelected ? colors.primary : colors.border,
                          borderWidth: isSelected ? 2 : 1,
                          backgroundColor: isDark ? 'rgba(255,255,255,0.04)' : '#ffffff',
                        },
                      ]}
                    >
                      <Image source={{ uri: displayUri }} style={styles.trayCardImage} resizeMode="cover" />

                      {/* Selected Badge */}
                      {isSelected && (
                        <View style={[styles.selectedCheckmarkBadge, { backgroundColor: colors.primary }]}>
                          <MaterialCommunityIcons name="check" size={12} color="#ffffff" />
                        </View>
                      )}

                      {/* Top-Left Status Badges (1:1 Web Parity) */}
                      {!isSelected && (
                        <View style={styles.trayTopLeftBadges}>
                          {isAssigned && photo.isAutoMatched && (
                            <View style={[styles.trayMiniPill, { backgroundColor: '#059669' }]}>
                              <Text style={styles.trayMiniPillText}>Matched</Text>
                            </View>
                          )}
                          {isAssigned && !photo.isAutoMatched && (
                            <View
                              style={[
                                styles.trayMiniPill,
                                { backgroundColor: photo.AiInsight?.manualAssigned ? '#2563eb' : '#4f46e5' },
                              ]}
                            >
                              <Text style={styles.trayMiniPillText}>
                                {photo.AiInsight?.manualAssigned ? 'Manually Assigned' : 'Assigned'}
                              </Text>
                            </View>
                          )}
                          {isAssigned && photo.AiInsight?.status && (
                            <View
                              style={[
                                styles.trayMiniPill,
                                {
                                  backgroundColor:
                                    insightStatusUpper.includes('MISMATCH') || insightStatusUpper.includes('BLURRY')
                                      ? '#dc2626'
                                      : insightStatusUpper.includes('VARIATION')
                                        ? '#d97706'
                                        : '#059669',
                                },
                              ]}
                            >
                              <Text style={styles.trayMiniPillText} numberOfLines={1}>
                                AI: {photo.AiInsight.status}
                              </Text>
                            </View>
                          )}
                          {!isAssigned && isNonMatch && (
                            <View style={[styles.trayMiniPill, { backgroundColor: isVar ? '#d97706' : '#dc2626' }]}>
                              <Text style={styles.trayMiniPillText} numberOfLines={1}>
                                {isVar
                                  ? `Variation${photo.matchedItemCode ? ` (${photo.matchedItemCode})` : ''}`
                                  : `Mismatch${photo.matchedItemCode ? ` (${photo.matchedItemCode})` : ''}`}
                              </Text>
                            </View>
                          )}
                          {!isAssigned && !isNonMatch && (
                            <View style={[styles.trayMiniPill, { backgroundColor: 'rgba(28, 25, 23, 0.8)' }]}>
                              <Text style={styles.trayMiniPillText}>Unassigned</Text>
                            </View>
                          )}
                        </View>
                      )}

                      {/* Defect Indicator */}
                      {photo.hasQcIssue && (
                        <View style={styles.defectTagBadge}>
                          <MaterialCommunityIcons name="alert-circle" size={10} color="#ffffff" />
                          <Text style={styles.defectTagText}>Defect</Text>
                        </View>
                      )}

                      {/* 1-Click Assign / Move Button when AI suggested an item */}
                      {!isSelected && !isAssigned && photo.suggestedOrderItemId && (
                        <TouchableOpacity
                          onPress={(e) => {
                            e.stopPropagation();
                            handleAssignPhotosToItem([photo.id], photo.suggestedOrderItemId);
                          }}
                          style={[
                            styles.trayQuickAssignBar,
                            { backgroundColor: isNonMatch ? '#d97706' : colors.primary },
                          ]}
                          activeOpacity={0.85}
                        >
                          <Text style={styles.trayQuickAssignText} numberOfLines={1}>
                            {isNonMatch ? 'Move to' : 'Assign to'} {photo.matchedItemCode || 'Item'}
                          </Text>
                        </TouchableOpacity>
                      )}

                      {/* Top Action Overlay: Zoom, Unassign (when assigned), & Delete */}
                      <View style={styles.trayCardActions}>
                        <TouchableOpacity
                          onPress={(e) => {
                            e.stopPropagation();
                            setZoomPhoto(photo);
                          }}
                          style={styles.trayActionCircleBtn}
                        >
                          <MaterialCommunityIcons name="magnify-plus-outline" size={12} color="#ffffff" />
                        </TouchableOpacity>

                        {isAssigned && (
                          <TouchableOpacity
                            onPress={(e) => {
                              e.stopPropagation();
                              handleUnassignPhoto(photo);
                            }}
                            style={[styles.trayActionCircleBtn, { backgroundColor: 'rgba(217, 119, 6, 0.9)' }]}
                          >
                            <MaterialCommunityIcons name="link-variant-off" size={12} color="#ffffff" />
                          </TouchableOpacity>
                        )}

                        <TouchableOpacity
                          onPress={(e) => {
                            e.stopPropagation();
                            handleDeletePhoto(photo);
                          }}
                          style={[styles.trayActionCircleBtn, { backgroundColor: 'rgba(239, 68, 68, 0.85)' }]}
                        >
                          <MaterialCommunityIcons name="trash-can-outline" size={12} color="#ffffff" />
                        </TouchableOpacity>
                      </View>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            ) : (
              <View style={[styles.emptyTrayBox, { borderColor: colors.border }]}>
                <MaterialCommunityIcons name="image-outline" size={28} color={colors.textTertiary} />
                <Text style={[styles.emptyTrayText, { color: colors.textSecondary }]}>
                  No photos in this tray. Drop files or ZIP above.
                </Text>
              </View>
            )}

            {/* Selection Quick Action Banner */}
            {selectedPhotoIds.length > 0 && (
              <View
                style={[
                  styles.selectionBanner,
                  {
                    backgroundColor: isDark ? 'rgba(99, 102, 241, 0.15)' : '#eef2ff',
                    borderColor: colors.primary,
                  },
                ]}
              >
                <View style={styles.selectionBannerTextRow}>
                  <MaterialCommunityIcons name="check-circle" size={18} color={colors.primary} />
                  <Text style={[styles.selectionBannerText, { color: colors.text }]}>
                    <Text style={{ fontWeight: '700', color: colors.primary }}>
                      {selectedPhotoIds.length}
                    </Text>{' '}
                    photo(s) selected — Tap any item row below to assign
                  </Text>
                </View>
                <TouchableOpacity onPress={() => setSelectedPhotoIds([])}>
                  <Text style={[styles.clearSelectText, { color: colors.primary }]}>Clear</Text>
                </TouchableOpacity>
              </View>
            )}
          </View>

          {/* 2. Assign to items Section matching Web Table */}
          <View
            style={[
              styles.sectionCard,
              {
                backgroundColor: isDark ? colors.surface : '#ffffff',
                borderColor: colors.border,
              },
            ]}
          >
            <View style={styles.sectionTitleRow}>
              <Text style={[styles.sectionTitleText, { color: colors.text }]}>
                2. Assign to items
              </Text>
              <Text style={[styles.sectionSubtitleText, { color: colors.textSecondary }]}>
                Drag selected photos onto a row, or click a row to assign all selected photos.
              </Text>
            </View>

            {/* Search Input + QC PDF Button matching Web */}
            <View style={styles.searchQcRow}>
              <View
                style={[
                  styles.searchBox,
                  {
                    flex: 1,
                    backgroundColor: isDark ? 'rgba(255,255,255,0.05)' : '#f8fafc',
                    borderColor: colors.border,
                  },
                ]}
              >
                <MaterialCommunityIcons name="magnify" size={18} color={colors.textTertiary} />
                <TextInput
                  value={searchText}
                  onChangeText={setSearchText}
                  placeholder="Search item name, code..."
                  placeholderTextColor={colors.textTertiary}
                  style={[styles.searchInput, { color: colors.text }]}
                />
                {Boolean(searchText) && (
                  <TouchableOpacity onPress={() => setSearchText('')}>
                    <MaterialCommunityIcons name="close-circle" size={16} color={colors.textTertiary} />
                  </TouchableOpacity>
                )}
              </View>

              <TouchableOpacity
                onPress={() => setIsPdfSheetOpen(true)}
                disabled={isGeneratingPdf}
                style={[
                  styles.qcPdfBtn,
                  {
                    backgroundColor: isDark ? colors.primary : '#0066a1',
                    opacity: isGeneratingPdf ? 0.7 : 1,
                  },
                ]}
                activeOpacity={0.8}
              >
                {isGeneratingPdf ? (
                  <ActivityIndicator size="small" color="#ffffff" style={{ marginRight: 4 }} />
                ) : (
                  <MaterialCommunityIcons name="file-pdf-box" size={16} color="#ffffff" style={{ marginRight: 3 }} />
                )}
                <Text style={styles.qcPdfBtnText}>QC PDF</Text>
                <MaterialCommunityIcons name="chevron-down" size={13} color="#ffffff" style={{ marginLeft: 2 }} />
              </TouchableOpacity>
            </View>

            {/* Table Header Row matching Web */}
            <View style={[styles.tableHeaderRow, { borderBottomColor: colors.border }]}>
              <Text style={[styles.tableColHeader, { flex: 2, color: colors.textTertiary }]}>Item</Text>
              <Text
                style={[styles.tableColHeader, { width: 44, textAlign: 'center', color: colors.textTertiary }]}
                numberOfLines={1}
                adjustsFontSizeToFit={true}
              >
                Qty
              </Text>
              <Text style={[styles.tableColHeader, { width: 68, textAlign: 'right', color: colors.textTertiary }]}>
                CBM
              </Text>
              <Text style={[styles.tableColHeader, { width: 75, textAlign: 'right', color: colors.textTertiary }]}>
                QC Images
              </Text>
            </View>

            {/* Line Items Rows */}
            {filteredOrderItems.map((item) => {
              const oId = String(item.OrderItemId);
              const assignedPhotos = assignedPhotosByItem[oId] || [];
              const resolvedItemImg = getOrderItemImageUrl(item);
              const resolvedSwatchImg = getOrderItemSwatchUrl(item);
              const colorText =
                item.Color ||
                item.ColorMaster?.ColorName ||
                item.ColorMaster?.ColorCode ||
                item.Item?.Color ||
                item.Item?.ColorFinish ||
                null;
              const qty = Number(item.Quantity || 1);
              const unitCbm = Number(item.CBM || item.Item?.CBM || 0);
              const totalCbm = (unitCbm * qty).toFixed(3);
              const itemStatusConfig = resolveItemStatus(item);

              return (
                <TouchableOpacity
                  key={item.OrderItemId}
                  activeOpacity={0.85}
                  onPress={() => {
                    if (selectedPhotoIds.length > 0) {
                      handleAssignPhotosToItem(selectedPhotoIds, item.OrderItemId);
                    } else if (assignedPhotos.length > 0) {
                      setGalleryItem(item);
                    } else {
                      handleQuickAddForItem(item.OrderItemId);
                    }
                  }}
                  style={[
                    styles.itemTableRow,
                    {
                      borderBottomColor: colors.border,
                      backgroundColor:
                        selectedPhotoIds.length > 0
                          ? isDark
                            ? 'rgba(99, 102, 241, 0.05)'
                            : 'rgba(238, 242, 255, 0.6)'
                          : 'transparent',
                    },
                  ]}
                >
                  {/* Item Image + Details */}
                  <View style={styles.itemColWrap}>
                    <View
                      style={[
                        styles.itemThumbWrap,
                        {
                          backgroundColor: isDark ? 'rgba(255,255,255,0.05)' : '#f1f5f9',
                          borderColor: colors.border,
                        },
                      ]}
                    >
                      {resolvedItemImg ? (
                        <Image source={{ uri: resolvedItemImg }} style={styles.itemThumbImg} resizeMode="cover" />
                      ) : (
                        <MaterialCommunityIcons name="package-variant" size={20} color={colors.textTertiary} />
                      )}
                    </View>

                    <View style={styles.itemMetaWrap}>
                      <Text style={[styles.itemTitleText, { color: colors.text }]} numberOfLines={2}>
                        {item.Item?.ItemName || 'Line Item'}
                      </Text>
                      <View style={styles.itemCodeStatusRow}>
                        <Text style={[styles.itemCodeText, { color: colors.textSecondary }]} numberOfLines={1}>
                          {item.Item?.ItemCode || item.Item?.ModelNo || `ID #${item.OrderItemId}`}
                        </Text>
                        <View
                          style={[
                            styles.itemStatusPill,
                            {
                              backgroundColor: isDark ? itemStatusConfig.darkBg : itemStatusConfig.bg,
                              borderColor: isDark ? 'transparent' : itemStatusConfig.border,
                            },
                          ]}
                        >
                          <Text
                            style={[
                              styles.itemStatusPillText,
                              { color: isDark ? itemStatusConfig.darkText : itemStatusConfig.color },
                            ]}
                          >
                            {itemStatusConfig.label}
                          </Text>
                        </View>
                      </View>
                      {(resolvedSwatchImg || colorText) && (
                        <View style={styles.itemColorRow}>
                          {resolvedSwatchImg && (
                            <Image
                              source={{ uri: resolvedSwatchImg }}
                              style={[styles.itemSwatchMini, { borderColor: colors.border }]}
                              resizeMode="cover"
                            />
                          )}
                          <Text style={[styles.itemColorText, { color: colors.textSecondary }]} numberOfLines={1}>
                            {colorText || 'Swatch'}
                          </Text>
                        </View>
                      )}
                      <Text style={[styles.itemCatText, { color: colors.textTertiary }]} numberOfLines={1}>
                        {item.Item?.Category || 'General'} · {item.Factory?.FactoryName || item.Item?.Factory?.FactoryName || '—'}
                      </Text>
                    </View>
                  </View>

                  {/* Quantity */}
                  <Text
                    style={[styles.qtyCellText, { color: colors.text }]}
                    numberOfLines={1}
                    adjustsFontSizeToFit={true}
                  >
                    {qty}
                  </Text>

                  {/* CBM */}
                  <Text style={[styles.cbmCellText, { color: colors.textSecondary }]}>
                    {totalCbm} m³
                  </Text>

                  {/* QC Images Cell: Shows preview thumbnail + count or dashed (+) */}
                  <View style={styles.qcCellWrap}>
                    {assignedPhotos.length > 0 ? (
                      <TouchableOpacity
                        activeOpacity={0.8}
                        onPress={() => {
                          if (selectedPhotoIds.length > 0) {
                            handleAssignPhotosToItem(selectedPhotoIds, item.OrderItemId);
                          } else {
                            setGalleryItem(item);
                          }
                        }}
                        style={[styles.assignedThumbnailWrap, { borderColor: colors.border }]}
                      >
                        <Image
                          source={{
                            uri:
                              assignedPhotos[0].previewUrl ||
                              assignedPhotos[0].uri ||
                              resolveMediaUrl(assignedPhotos[0].FileUrl),
                          }}
                          style={styles.assignedThumbnailImg}
                          resizeMode="cover"
                        />
                        {assignedPhotos.length > 1 && (
                          <View style={styles.multiCountPill}>
                            <Text style={styles.multiCountPillText}>
                              +{assignedPhotos.length - 1}
                            </Text>
                          </View>
                        )}
                      </TouchableOpacity>
                    ) : (
                      <TouchableOpacity
                        activeOpacity={0.7}
                        onPress={() => handleQuickAddForItem(item.OrderItemId)}
                        style={[
                          styles.dashedAddBtn,
                          {
                            borderColor: colors.border,
                            backgroundColor: isDark ? 'rgba(255,255,255,0.03)' : '#f8fafc',
                          },
                        ]}
                      >
                        <MaterialCommunityIcons name="plus" size={16} color={colors.textTertiary} />
                      </TouchableOpacity>
                    )}
                  </View>
                </TouchableOpacity>
              );
            })}

            {filteredOrderItems.length === 0 && (
              <View style={styles.noItemsFoundBox}>
                <Text style={[styles.noItemsFoundText, { color: colors.textTertiary }]}>
                  No line items matched your search.
                </Text>
              </View>
            )}
          </View>
        </ScrollView>

        {/* Item QC Gallery Bottom Sheet (1:1 Web Parity) */}
        {galleryItem && (
          <Modal
            visible={Boolean(galleryItem)}
            transparent
            animationType="slide"
            statusBarTranslucent
            onRequestClose={() => setGalleryItem(null)}
          >
            <View style={styles.gallerySheetOverlay}>
              <TouchableOpacity
                style={StyleSheet.absoluteFillObject}
                activeOpacity={1}
                onPress={() => setGalleryItem(null)}
              />
              <View
                style={[
                  styles.gallerySheetContent,
                  {
                    backgroundColor: isDark ? colors.surface : '#ffffff',
                    borderTopColor: colors.border,
                  },
                ]}
              >
                {/* Grabber Bar */}
                <View style={styles.sheetGrabberWrap}>
                  <View style={[styles.sheetGrabber, { backgroundColor: isDark ? 'rgba(255,255,255,0.2)' : '#cbd5e1' }]} />
                </View>

                <View style={[styles.galleryModalHeader, { borderBottomColor: colors.border }]}>
                  <View style={{ flex: 1 }}>
                    <View style={styles.galleryTitleRow}>
                      <Text style={[styles.galleryModalTitle, { color: colors.text }]}>
                        QC Photos: {galleryItem.Item?.ItemName || 'Item'}
                      </Text>
                      {galleryItem && (
                        <View
                          style={[
                            styles.itemStatusPill,
                            {
                              backgroundColor: isDark
                                ? resolveItemStatus(galleryItem).darkBg
                                : resolveItemStatus(galleryItem).bg,
                              borderColor: isDark
                                ? 'transparent'
                                : resolveItemStatus(galleryItem).border,
                            },
                          ]}
                        >
                          <Text
                            style={[
                              styles.itemStatusPillText,
                              {
                                color: isDark
                                  ? resolveItemStatus(galleryItem).darkText
                                  : resolveItemStatus(galleryItem).color,
                              },
                            ]}
                          >
                            {resolveItemStatus(galleryItem).label}
                          </Text>
                        </View>
                      )}
                    </View>
                    <Text style={[styles.galleryModalSub, { color: colors.textSecondary }]}>
                      {galleryItem.Item?.ItemCode || `Item #${galleryItem.OrderItemId}`} ·{' '}
                      {(assignedPhotosByItem[String(galleryItem.OrderItemId)] || []).length} photo(s)
                    </Text>
                  </View>
                  <TouchableOpacity onPress={() => setGalleryItem(null)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                    <MaterialCommunityIcons name="close" size={22} color={colors.textSecondary} />
                  </TouchableOpacity>
                </View>

                <ScrollView contentContainerStyle={styles.galleryModalScroll}>
                  <View style={styles.galleryModalGrid}>
                    {(assignedPhotosByItem[String(galleryItem.OrderItemId)] || []).map((photo, pIdx) => {
                      const resolvedUri = photo.previewUrl || photo.uri || resolveMediaUrl(photo.FileUrl);
                      return (
                        <View
                          key={photo.id || pIdx}
                          style={[
                            styles.galleryItemCard,
                            {
                              backgroundColor: isDark ? 'rgba(255,255,255,0.05)' : '#f8fafc',
                              borderColor: colors.border,
                            },
                          ]}
                        >
                          <TouchableOpacity
                            activeOpacity={0.8}
                            onPress={() => setZoomPhoto(photo)}
                          >
                            <Image source={{ uri: resolvedUri }} style={styles.galleryCardImg} resizeMode="cover" />
                            <View style={styles.galleryTopLeftBadges}>
                              {photo.AiInsight?.manualAssigned && (
                                <View style={[styles.galleryBadgePill, { backgroundColor: '#2563eb' }]}>
                                  <Text style={styles.galleryAiBadgeText}>Manually Assigned</Text>
                                </View>
                              )}
                              {photo.AiInsight?.status ? (
                                <View
                                  style={[
                                    styles.galleryBadgePill,
                                    {
                                      backgroundColor:
                                        String(photo.AiInsight.status).toUpperCase().includes('MISMATCH')
                                          ? '#dc2626'
                                          : String(photo.AiInsight.status).toUpperCase().includes('VARIATION')
                                          ? '#d97706'
                                          : '#059669',
                                    },
                                  ]}
                                >
                                  <Text style={styles.galleryAiBadgeText}>AI: {photo.AiInsight.status}</Text>
                                </View>
                              ) : null}
                            </View>
                          </TouchableOpacity>

                          <View style={styles.galleryCardFooter}>
                            <Text style={[styles.galleryCardName, { color: colors.textSecondary }]} numberOfLines={1}>
                              {photo.name || photo.FileName || `Photo #${pIdx + 1}`}
                            </Text>
                            <View style={styles.galleryCardBtnsRow}>
                              <TouchableOpacity
                                onPress={() => handleUnassignPhoto(photo)}
                                style={[styles.unassignPillBtn, { borderColor: colors.border }]}
                              >
                                <Text style={[styles.unassignPillText, { color: colors.textSecondary }]}>
                                  Unassign
                                </Text>
                              </TouchableOpacity>

                              <TouchableOpacity
                                onPress={() => handleDeletePhoto(photo)}
                                style={styles.galleryDeleteBtn}
                              >
                                <MaterialCommunityIcons name="trash-can-outline" size={14} color="#ef4444" />
                              </TouchableOpacity>
                            </View>
                          </View>
                        </View>
                      );
                    })}
                  </View>
                </ScrollView>

                {/* Bottom Sheet Footer */}
                <View
                  style={[
                    styles.galleryModalFooter,
                    {
                      borderTopColor: colors.border,
                      paddingBottom: Math.max(insets.bottom, 16) + 4,
                    },
                  ]}
                >
                  <TouchableOpacity
                    onPress={() => {
                      const itmId = galleryItem.OrderItemId;
                      handleQuickAddForItem(itmId);
                    }}
                    style={[styles.addMorePhotosBtn, { backgroundColor: colors.primary }]}
                  >
                    <MaterialCommunityIcons name="plus" size={18} color="#ffffff" />
                    <Text style={styles.addMorePhotosText}>Add More Photos</Text>
                  </TouchableOpacity>
                </View>
              </View>
            </View>
          </Modal>
        )}

        {/* QC Photo Inspection Modal (1:1 Web Parity: Assigned/Compared Item + Reference Image + Swatch + AI Insight) */}
        {zoomPhoto && (() => {
          const targetItemId = zoomPhoto.assignedOrderItemId || zoomPhoto.AiInsight?.comparedOrderItemId || null;
          const targetOi = targetItemId
            ? activeOrderItems.find((oi) => String(oi.OrderItemId) === String(targetItemId))
            : null;
          const refItemCode = targetOi?.Item?.ItemCode || zoomPhoto.matchedItemCode || zoomPhoto.AiInsight?.comparedItemCode || null;
          const refItemName = targetOi?.Item?.ItemName || zoomPhoto.matchedItemName || zoomPhoto.AiInsight?.comparedItemName || null;
          const refColor = targetOi
            ? (targetOi.Color || targetOi.ColorMaster?.ColorName || targetOi.ColorMaster?.ColorCode || targetOi.Item?.ColorFinish || '—')
            : null;
          const refFactoryName = targetOi?.Factory?.FactoryName || targetOi?.Item?.Factory?.FactoryName || null;
          const refItemImg = getOrderItemImageUrl(targetOi);
          const refSwatchImg = getOrderItemSwatchUrl(targetOi);
          const statusUpper = String(zoomPhoto.AiInsight?.status || '').toUpperCase();
          const isInsightVar = Boolean(zoomPhoto.isVariation || statusUpper.includes('VARIATION'));
          const isInsightMis = Boolean((zoomPhoto.isMismatch && !isInsightVar) || statusUpper.includes('MISMATCH'));
          const statusColor = statusUpper.includes('MISMATCH')
            ? '#dc2626'
            : statusUpper.includes('VARIATION')
              ? '#d97706'
              : '#059669';

          return (
            <Modal
              visible={Boolean(zoomPhoto)}
              transparent
              animationType="fade"
              statusBarTranslucent
              onRequestClose={() => setZoomPhoto(null)}
            >
              <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.65)', justifyContent: 'center', padding: 16 }}>
                <View
                  style={{
                    backgroundColor: isDark ? colors.surface : '#ffffff',
                    borderRadius: 16,
                    maxHeight: '88%',
                    overflow: 'hidden',
                    borderWidth: 1,
                    borderColor: colors.border,
                  }}
                >
                  {/* Header */}
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 14, borderBottomWidth: 1, borderBottomColor: colors.border }}>
                    <Text style={{ fontSize: 14, fontWeight: '700', color: colors.text, flex: 1, marginRight: 8 }} numberOfLines={1}>
                      {zoomPhoto.name || zoomPhoto.FileName || 'QC Photo Inspection'}
                    </Text>
                    {zoomPhoto.AiInsight?.manualAssigned ? (
                      <View style={{ paddingHorizontal: 8, paddingVertical: 3, borderRadius: 12, backgroundColor: '#2563eb', marginRight: 6 }}>
                        <Text style={{ color: '#ffffff', fontSize: 10, fontWeight: '700' }}>Manually Assigned</Text>
                      </View>
                    ) : null}
                    {zoomPhoto.AiInsight?.status ? (
                      <View style={{ paddingHorizontal: 8, paddingVertical: 3, borderRadius: 12, backgroundColor: statusColor, marginRight: 8 }}>
                        <Text style={{ color: '#ffffff', fontSize: 10, fontWeight: '700' }}>{zoomPhoto.AiInsight.status}</Text>
                      </View>
                    ) : null}
                    <TouchableOpacity onPress={() => setZoomPhoto(null)}>
                      <MaterialCommunityIcons name="close" size={22} color={colors.textSecondary} />
                    </TouchableOpacity>
                  </View>

                  <ScrollView contentContainerStyle={{ padding: 14, gap: 12 }}>
                    <Image
                      source={{ uri: zoomPhoto.previewUrl || zoomPhoto.uri || resolveMediaUrl(zoomPhoto.FileUrl) }}
                      style={{ width: '100%', height: 240, borderRadius: 12, backgroundColor: isDark ? '#1e293b' : '#f1f5f9' }}
                      resizeMode="contain"
                    />

                    {/* Assigned / Compared Line Item (Color-Coded 1:1 with Web) */}
                    <View
                      style={{
                        padding: 10,
                        borderRadius: 10,
                        backgroundColor: zoomPhoto.assignedOrderItemId
                          ? isDark ? 'rgba(16, 185, 129, 0.14)' : '#ecfdf5'
                          : isInsightVar
                            ? isDark ? 'rgba(245, 158, 11, 0.14)' : '#fffbeb'
                            : isInsightMis
                              ? isDark ? 'rgba(239, 68, 68, 0.14)' : '#fef2f2'
                              : isDark ? 'rgba(255,255,255,0.05)' : '#f8fafc',
                        borderWidth: 1,
                        borderColor: zoomPhoto.assignedOrderItemId
                          ? isDark ? 'rgba(16, 185, 129, 0.35)' : '#a7f3d0'
                          : isInsightVar
                            ? isDark ? 'rgba(245, 158, 11, 0.35)' : '#fde68a'
                            : isInsightMis
                              ? isDark ? 'rgba(239, 68, 68, 0.35)' : '#fecaca'
                              : colors.border,
                      }}
                    >
                      <Text style={{ fontSize: 10, fontWeight: '700', color: colors.textTertiary, textTransform: 'uppercase', marginBottom: 4 }}>
                        {zoomPhoto.assignedOrderItemId ? 'Assigned Line Item' : (targetOi || refItemCode) ? 'Compared Line Item' : 'Photo Allocation'}
                      </Text>
                      {(targetOi || refItemCode) ? (
                        <>
                          <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>
                            {refItemName || 'Line Item'}{refItemCode ? ` (${refItemCode})` : ''}
                          </Text>
                          {(refColor || refFactoryName) && (
                            <Text style={{ fontSize: 11, color: colors.textSecondary, marginTop: 2 }}>
                              {refColor ? `Color: ${refColor}` : ''}{refColor && refFactoryName ? ' • ' : ''}{refFactoryName || ''}
                            </Text>
                          )}
                        </>
                      ) : (
                        <Text style={{ fontSize: 12, color: colors.textSecondary }}>Unassigned Photo</Text>
                      )}
                    </View>

                    {/* Compared Reference Images (Catalog + Swatch) */}
                    {(refItemImg || refSwatchImg) && (
                      <View style={{ flexDirection: 'row', gap: 10 }}>
                        {refItemImg && (
                          <View style={{ flex: 1, padding: 8, borderRadius: 10, borderWidth: 1, borderColor: colors.border, alignItems: 'center' }}>
                            <Image source={{ uri: refItemImg }} style={{ width: '100%', height: 90, borderRadius: 8 }} resizeMode="contain" />
                            <Text style={{ fontSize: 10, color: colors.textSecondary, marginTop: 4 }}>Catalog Image</Text>
                          </View>
                        )}
                        {refSwatchImg && (
                          <View style={{ width: 100, padding: 8, borderRadius: 10, borderWidth: 1, borderColor: colors.border, alignItems: 'center' }}>
                            <Image source={{ uri: refSwatchImg }} style={{ width: 80, height: 90, borderRadius: 8 }} resizeMode="cover" />
                            <Text style={{ fontSize: 10, color: colors.textSecondary, marginTop: 4 }}>Color Swatch</Text>
                          </View>
                        )}
                      </View>
                    )}

                    {/* AI Vision Insight */}
                    {zoomPhoto.AiInsight && (zoomPhoto.AiInsight.colorAnalysis || zoomPhoto.AiInsight.shapeAnalysis || zoomPhoto.AiInsight.conditionAnalysis) && (
                      <View style={{ padding: 10, borderRadius: 10, borderWidth: 1, borderColor: colors.border, backgroundColor: isDark ? 'rgba(255,255,255,0.03)' : '#ffffff', gap: 6 }}>
                        <Text style={{ fontSize: 10, fontWeight: '700', color: colors.textTertiary, textTransform: 'uppercase' }}>
                          AI Vision Insight
                        </Text>
                        {zoomPhoto.AiInsight.colorAnalysis ? (
                          <Text style={{ fontSize: 12, color: colors.text }}>{zoomPhoto.AiInsight.colorAnalysis}</Text>
                        ) : null}
                        {zoomPhoto.AiInsight.shapeAnalysis ? (
                          <Text style={{ fontSize: 12, color: colors.text }}>{zoomPhoto.AiInsight.shapeAnalysis}</Text>
                        ) : null}
                        {zoomPhoto.AiInsight.conditionAnalysis ? (
                          <Text style={{ fontSize: 12, color: colors.textSecondary }}>{zoomPhoto.AiInsight.conditionAnalysis}</Text>
                        ) : null}
                      </View>
                    )}

                    {/* Defect Detected Card */}
                    {zoomPhoto.hasQcIssue && (
                      <View style={{ padding: 10, borderRadius: 10, borderWidth: 1, borderColor: isDark ? 'rgba(239,68,68,0.4)' : '#fecaca', backgroundColor: isDark ? 'rgba(239,68,68,0.14)' : '#fef2f2', gap: 4 }}>
                        <Text style={{ fontSize: 10, fontWeight: '700', color: '#dc2626', textTransform: 'uppercase' }}>
                          Defect Detected
                        </Text>
                        <Text style={{ fontSize: 12, fontWeight: '700', color: isDark ? '#fca5a5' : '#991b1b' }}>
                          {zoomPhoto.qcIssueType || 'QC Issue'}{zoomPhoto.qcIssueSeverity ? ` (${zoomPhoto.qcIssueSeverity})` : ''}
                        </Text>
                        {zoomPhoto.qcIssueDescription ? (
                          <Text style={{ fontSize: 11, color: colors.textSecondary }}>{zoomPhoto.qcIssueDescription}</Text>
                        ) : null}
                      </View>
                    )}
                  </ScrollView>

                  {/* Footer Actions: Unassign (when assigned) + Delete Photo + Close */}
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: 12, borderTopWidth: 1, borderTopColor: colors.border }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                      {zoomPhoto.assignedOrderItemId ? (
                        <TouchableOpacity
                          onPress={async () => {
                            const target = zoomPhoto;
                            setZoomPhoto(null);
                            await handleUnassignPhoto(target);
                          }}
                          style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 7, borderRadius: 8, borderWidth: 1, borderColor: '#d97706', backgroundColor: isDark ? 'rgba(217, 119, 6, 0.15)' : '#fffbeb' }}
                        >
                          <MaterialCommunityIcons name="link-variant-off" size={14} color="#d97706" />
                          <Text style={{ fontSize: 12, fontWeight: '700', color: isDark ? '#fbbf24' : '#b45309' }}>Unassign</Text>
                        </TouchableOpacity>
                      ) : null}
                      <TouchableOpacity
                        onPress={() => {
                          const target = zoomPhoto;
                          setZoomPhoto(null);
                          handleDeletePhoto(target);
                        }}
                        style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 7, borderRadius: 8, borderWidth: 1, borderColor: '#ef4444', backgroundColor: isDark ? 'rgba(239, 68, 68, 0.15)' : '#fef2f2' }}
                      >
                        <MaterialCommunityIcons name="trash-can-outline" size={14} color="#ef4444" />
                        <Text style={{ fontSize: 12, fontWeight: '700', color: '#ef4444' }}>Delete</Text>
                      </TouchableOpacity>
                    </View>
                    <TouchableOpacity
                      onPress={() => setZoomPhoto(null)}
                      style={{ paddingHorizontal: 12, paddingVertical: 7, borderRadius: 8, borderWidth: 1, borderColor: colors.border }}
                    >
                      <Text style={{ fontSize: 12, fontWeight: '600', color: colors.text }}>Close</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              </View>
            </Modal>
          );
        })()}

        {/* Modern Download QC Report Bottom Sheet */}
        {isPdfSheetOpen && (() => {
          const approvedCount = activeOrderItems.filter((oi) => {
            const s = String(oi.Status || '').trim().toLowerCase();
            const q = String(oi.QCStatus || '').trim().toLowerCase();
            return s === 'qc approved' || s === 'approved' || q === 'approved';
          }).length;

          return (
            <Modal
              visible={isPdfSheetOpen}
              transparent
              animationType="slide"
              statusBarTranslucent
              onRequestClose={() => setIsPdfSheetOpen(false)}
            >
              <View style={styles.gallerySheetOverlay}>
                <TouchableOpacity
                  style={StyleSheet.absoluteFillObject}
                  activeOpacity={1}
                  onPress={() => setIsPdfSheetOpen(false)}
                />
                <View
                  style={[
                    styles.pdfSheetCard,
                    {
                      backgroundColor: isDark ? colors.surface : '#ffffff',
                      borderTopColor: colors.border,
                      paddingBottom: Math.max(insets.bottom, 16) + 8,
                    },
                  ]}
                >
                  <View style={styles.sheetGrabberWrap}>
                    <View style={[styles.sheetGrabber, { backgroundColor: isDark ? 'rgba(255,255,255,0.2)' : '#cbd5e1' }]} />
                  </View>

                  {/* Header */}
                  <View style={[styles.pdfSheetHeader, { borderBottomColor: colors.border }]}>
                    <View style={[styles.pdfSheetIconWrap, { backgroundColor: isDark ? 'rgba(239, 68, 68, 0.16)' : '#fef2f2' }]}>
                      <MaterialCommunityIcons name="file-pdf-box" size={22} color="#ef4444" />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.pdfSheetTitle, { color: colors.text }]}>
                        Download QC Report
                      </Text>
                      <Text style={[styles.pdfSheetSubtitle, { color: colors.textSecondary }]}>
                        Choose which items to include in the PDF
                      </Text>
                    </View>
                    <TouchableOpacity onPress={() => setIsPdfSheetOpen(false)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                      <MaterialCommunityIcons name="close" size={20} color={colors.textSecondary} />
                    </TouchableOpacity>
                  </View>

                  {/* Option Cards */}
                  <View style={styles.pdfSheetOptions}>
                    <TouchableOpacity
                      disabled={!hasQcApprovedItems}
                      activeOpacity={0.75}
                      onPress={() => {
                        setIsPdfSheetOpen(false);
                        handleDownloadQcPdf('approved');
                      }}
                      style={[
                        styles.pdfOptionCard,
                        {
                          backgroundColor: isDark ? 'rgba(16, 185, 129, 0.08)' : '#f0fdf4',
                          borderColor: isDark ? 'rgba(16, 185, 129, 0.3)' : '#bbf7d0',
                          opacity: hasQcApprovedItems ? 1 : 0.45,
                        },
                      ]}
                    >
                      <View style={[styles.pdfOptionIconCircle, { backgroundColor: isDark ? 'rgba(16, 185, 129, 0.2)' : '#dcfce7' }]}>
                        <MaterialCommunityIcons name="check-decagram" size={20} color="#10b981" />
                      </View>
                      <View style={{ flex: 1 }}>
                        <View style={styles.pdfOptionTitleRow}>
                          <Text style={[styles.pdfOptionTitle, { color: colors.text }]}>
                            QC Approved Items
                          </Text>
                          <View style={[styles.pdfCountBadge, { backgroundColor: isDark ? 'rgba(16, 185, 129, 0.2)' : '#dcfce7' }]}>
                            <Text style={[styles.pdfCountBadgeText, { color: isDark ? '#6ee7b7' : '#047857' }]}>
                              {approvedCount} {approvedCount === 1 ? 'item' : 'items'}
                            </Text>
                          </View>
                        </View>
                        <Text style={[styles.pdfOptionDesc, { color: colors.textSecondary }]}>
                          {hasQcApprovedItems
                            ? 'Export only items that have passed QC approval'
                            : 'No items are QC approved yet'}
                        </Text>
                      </View>
                      <MaterialCommunityIcons name="chevron-right" size={20} color={colors.textTertiary} />
                    </TouchableOpacity>

                    <TouchableOpacity
                      activeOpacity={0.75}
                      onPress={() => {
                        setIsPdfSheetOpen(false);
                        handleDownloadQcPdf('all');
                      }}
                      style={[
                        styles.pdfOptionCard,
                        {
                          backgroundColor: isDark ? 'rgba(99, 102, 241, 0.08)' : '#f8fafc',
                          borderColor: isDark ? 'rgba(99, 102, 241, 0.3)' : colors.border,
                        },
                      ]}
                    >
                      <View style={[styles.pdfOptionIconCircle, { backgroundColor: isDark ? 'rgba(99, 102, 241, 0.2)' : '#eef2ff' }]}>
                        <MaterialCommunityIcons name="file-document-multiple-outline" size={20} color={colors.primary} />
                      </View>
                      <View style={{ flex: 1 }}>
                        <View style={styles.pdfOptionTitleRow}>
                          <Text style={[styles.pdfOptionTitle, { color: colors.text }]}>
                            All Order Items
                          </Text>
                          <View style={[styles.pdfCountBadge, { backgroundColor: isDark ? 'rgba(99, 102, 241, 0.2)' : '#eef2ff' }]}>
                            <Text style={[styles.pdfCountBadgeText, { color: colors.primary }]}>
                              {totalItemsCount} {totalItemsCount === 1 ? 'item' : 'items'}
                            </Text>
                          </View>
                        </View>
                        <Text style={[styles.pdfOptionDesc, { color: colors.textSecondary }]}>
                          Complete QC inspection report for every line item
                        </Text>
                      </View>
                      <MaterialCommunityIcons name="chevron-right" size={20} color={colors.textTertiary} />
                    </TouchableOpacity>
                  </View>

                  {/* Cancel Button */}
                  <View style={styles.pdfSheetFooter}>
                    <TouchableOpacity
                      onPress={() => setIsPdfSheetOpen(false)}
                      activeOpacity={0.75}
                      style={[
                        styles.pdfCancelBtn,
                        {
                          backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : '#f1f5f9',
                          borderColor: colors.border,
                        },
                      ]}
                    >
                      <Text style={[styles.pdfCancelBtnText, { color: colors.textSecondary }]}>Cancel</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              </View>
            </Modal>
          );
        })()}

        {/* Floating Toast inside Modal Layer */}
        {visible && <AppToastContainer />}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  headerBar: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    gap: 8,
  },
  headerTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  headerLeftWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
    minWidth: 0,
  },
  backBtn: {
    padding: 4,
  },
  mainHeaderTitle: {
    fontSize: 16,
    fontWeight: '800',
    letterSpacing: -0.2,
    flexShrink: 1,
  },
  statusTag: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 8,
    flexShrink: 0,
  },
  statusTagText: {
    fontSize: 11,
    fontWeight: '700',
  },
  headerBottomRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  orderSubCode: {
    fontSize: 12,
    fontWeight: '500',
    flexShrink: 1,
  },
  headerRightWrap: {
    alignItems: 'flex-end',
    flexShrink: 0,
  },
  progressText: {
    fontSize: 11,
    fontWeight: '600',
    marginBottom: 4,
  },
  progressBarTrack: {
    width: 110,
    height: 6,
    borderRadius: 3,
    overflow: 'hidden',
  },
  progressBarFill: {
    height: '100%',
    borderRadius: 3,
  },
  mainScrollView: {
    flex: 1,
  },
  mainScrollContent: {
    padding: 14,
    gap: 14,
  },
  sectionCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 14,
    gap: 12,
  },
  sectionTitleRow: {
    gap: 2,
  },
  sectionTitleText: {
    fontSize: 15,
    fontWeight: '800',
  },
  sectionSubtitleText: {
    fontSize: 12,
    fontWeight: '500',
  },
  uploadDashedBox: {
    borderRadius: 14,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 16,
    paddingHorizontal: 12,
    gap: 4,
  },
  uploadIconCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  uploadBoxTitle: {
    fontSize: 13,
    fontWeight: '700',
  },
  uploadBoxSubtitle: {
    fontSize: 11,
    fontWeight: '500',
    marginBottom: 8,
  },
  uploadBtnsRow: {
    flexDirection: 'row',
    gap: 8,
    flexWrap: 'wrap',
    justifyContent: 'center',
  },
  uploadPillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 20,
    borderWidth: 1,
  },
  uploadPillText: {
    fontSize: 12,
    fontWeight: '600',
  },
  trayHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 4,
  },
  trayTitleText: {
    fontSize: 13,
    fontWeight: '700',
  },
  trayActionButtonsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  aiInsightsBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 18,
    borderWidth: 1,
  },
  aiInsightsBtnText: {
    fontSize: 12,
    fontWeight: '700',
  },
  validateBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 18,
    borderWidth: 1,
  },
  validateBtnText: {
    fontSize: 12,
    fontWeight: '700',
  },
  aiProgressBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderRadius: 10,
  },
  aiProgressText: {
    fontSize: 12,
    fontWeight: '600',
    flex: 1,
  },
  filterSegmentBar: {
    flexDirection: 'row',
    borderRadius: 10,
    padding: 3,
    gap: 4,
  },
  segmentTab: {
    flex: 1,
    paddingVertical: 6,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 8,
  },
  segmentTabActive: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 2,
    elevation: 2,
  },
  segmentTabText: {
    fontSize: 12,
  },
  photosTrayScroll: {
    gap: 10,
    paddingVertical: 4,
  },
  photoTrayCard: {
    width: 84,
    height: 84,
    borderRadius: 12,
    overflow: 'hidden',
    position: 'relative',
  },
  trayCardImage: {
    width: '100%',
    height: '100%',
  },
  selectedCheckmarkBadge: {
    position: 'absolute',
    top: 5,
    left: 5,
    width: 18,
    height: 18,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  defectTagBadge: {
    position: 'absolute',
    bottom: 4,
    left: 4,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    backgroundColor: 'rgba(239, 68, 68, 0.9)',
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 6,
  },
  defectTagText: {
    color: '#ffffff',
    fontSize: 9,
    fontWeight: '700',
  },
  assignedTagBadge: {
    position: 'absolute',
    bottom: 4,
    left: 4,
    backgroundColor: 'rgba(16, 185, 129, 0.9)',
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 6,
  },
  assignedTagText: {
    color: '#ffffff',
    fontSize: 9,
    fontWeight: '700',
  },
  trayAiBadge: {
    position: 'absolute',
    bottom: 4,
    left: 4,
    paddingHorizontal: 5,
    paddingVertical: 1.5,
    borderRadius: 5,
    zIndex: 5,
  },
  trayAiBadgeText: {
    color: '#ffffff',
    fontSize: 8.5,
    fontWeight: '700',
  },
  trayCardActions: {
    position: 'absolute',
    top: 4,
    right: 4,
    gap: 4,
  },
  trayActionCircleBtn: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: 'rgba(0,0,0,0.65)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyTrayBox: {
    borderWidth: 1,
    borderStyle: 'dashed',
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 24,
    gap: 6,
  },
  emptyTrayText: {
    fontSize: 12,
    fontWeight: '500',
  },
  selectionBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
  },
  selectionBannerTextRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flex: 1,
  },
  selectionBannerText: {
    fontSize: 12,
    flex: 1,
  },
  clearSelectText: {
    fontSize: 12,
    fontWeight: '700',
    paddingHorizontal: 6,
  },
  searchQcRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    height: 40,
  },
  searchInput: {
    flex: 1,
    fontSize: 13,
    padding: 0,
  },
  qcPdfBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 10,
    height: 40,
    gap: 2,
  },
  qcPdfBtnText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '700',
  },
  tableHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingBottom: 8,
    borderBottomWidth: 1,
    marginTop: 4,
  },
  tableColHeader: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.3,
  },
  itemTableRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  itemColWrap: {
    flex: 2,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  itemThumbWrap: {
    width: 44,
    height: 44,
    borderRadius: 8,
    borderWidth: 1,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  itemThumbImg: {
    width: '100%',
    height: '100%',
  },
  itemMetaWrap: {
    flex: 1,
    gap: 2,
  },
  itemTitleText: {
    fontSize: 13,
    fontWeight: '700',
  },
  itemCodeText: {
    fontSize: 11,
    fontWeight: '600',
  },
  itemCodeStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexWrap: 'wrap',
  },
  itemStatusPill: {
    paddingHorizontal: 6,
    paddingVertical: 1.5,
    borderRadius: 4,
    borderWidth: 1,
    alignSelf: 'flex-start',
  },
  itemStatusPillText: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.1,
  },
  galleryTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },
  itemCatText: {
    fontSize: 10,
    fontWeight: '500',
  },
  qtyCellText: {
    width: 44,
    textAlign: 'center',
    fontSize: 13,
    fontWeight: '600',
  },
  cbmCellText: {
    width: 68,
    textAlign: 'right',
    fontSize: 11,
    fontWeight: '500',
  },
  qcCellWrap: {
    width: 75,
    alignItems: 'flex-end',
    justifyContent: 'center',
  },
  assignedThumbnailWrap: {
    width: 42,
    height: 42,
    borderRadius: 8,
    borderWidth: 1,
    overflow: 'hidden',
    position: 'relative',
  },
  assignedThumbnailImg: {
    width: '100%',
    height: '100%',
  },
  multiCountPill: {
    position: 'absolute',
    top: 2,
    right: 2,
    backgroundColor: '#3b82f6',
    borderRadius: 8,
    paddingHorizontal: 4,
    paddingVertical: 1,
  },
  multiCountPillText: {
    color: '#ffffff',
    fontSize: 9,
    fontWeight: '800',
  },
  dashedAddBtn: {
    width: 36,
    height: 36,
    borderRadius: 8,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    alignItems: 'center',
    justifyContent: 'center',
  },
  noItemsFoundBox: {
    paddingVertical: 20,
    alignItems: 'center',
  },
  noItemsFoundText: {
    fontSize: 12,
    fontWeight: '500',
  },
  gallerySheetOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
    justifyContent: 'flex-end',
  },
  gallerySheetContent: {
    width: '100%',
    maxHeight: '88%',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderTopWidth: 1,
    overflow: 'hidden',
  },
  sheetGrabberWrap: {
    paddingVertical: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetGrabber: {
    width: 36,
    height: 4,
    borderRadius: 2,
  },
  galleryModalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
    borderBottomWidth: 1,
  },
  galleryModalTitle: {
    fontSize: 15,
    fontWeight: '800',
  },
  galleryModalSub: {
    fontSize: 12,
    fontWeight: '500',
    marginTop: 2,
  },
  galleryModalScroll: {
    padding: 16,
  },
  galleryModalGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  galleryItemCard: {
    width: '48%',
    borderRadius: 12,
    borderWidth: 1,
    overflow: 'hidden',
  },
  galleryCardImg: {
    width: '100%',
    height: 110,
  },
  galleryAiBadge: {
    position: 'absolute',
    top: 6,
    left: 6,
    paddingHorizontal: 5,
    paddingVertical: 2,
    borderRadius: 4,
  },
  galleryAiBadgeText: {
    color: '#ffffff',
    fontSize: 9,
    fontWeight: '700',
  },
  galleryCardFooter: {
    padding: 8,
    gap: 6,
  },
  galleryCardName: {
    fontSize: 11,
    fontWeight: '600',
  },
  galleryCardBtnsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  unassignPillBtn: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    borderWidth: 1,
  },
  unassignPillText: {
    fontSize: 10,
    fontWeight: '600',
  },
  galleryDeleteBtn: {
    padding: 4,
  },
  galleryModalFooter: {
    padding: 14,
    borderTopWidth: 1,
  },
  addMorePhotosBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: 10,
  },
  addMorePhotosText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '700',
  },
  trayTopLeftBadges: {
    position: 'absolute',
    top: 4,
    left: 4,
    right: 28,
    gap: 2,
    alignItems: 'flex-start',
    zIndex: 5,
  },
  trayMiniPill: {
    paddingHorizontal: 5,
    paddingVertical: 1.5,
    borderRadius: 4,
    maxWidth: '100%',
  },
  trayMiniPillText: {
    color: '#ffffff',
    fontSize: 8,
    fontWeight: '700',
  },
  trayQuickAssignBar: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    paddingHorizontal: 4,
    paddingVertical: 3,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 6,
  },
  trayQuickAssignText: {
    color: '#ffffff',
    fontSize: 8.5,
    fontWeight: '700',
  },
  itemColorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: 1,
  },
  itemSwatchMini: {
    width: 14,
    height: 14,
    borderRadius: 3,
    borderWidth: 1,
  },
  itemColorText: {
    fontSize: 10.5,
    fontWeight: '500',
    flex: 1,
  },
  galleryTopLeftBadges: {
    position: 'absolute',
    top: 6,
    left: 6,
    right: 6,
    gap: 3,
    alignItems: 'flex-start',
  },
  galleryBadgePill: {
    paddingHorizontal: 5,
    paddingVertical: 2,
    borderRadius: 4,
  },
  pdfSheetCard: {
    width: '100%',
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    borderTopWidth: 1,
    overflow: 'hidden',
  },
  pdfSheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 18,
    paddingBottom: 14,
    borderBottomWidth: 1,
  },
  pdfSheetIconWrap: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pdfSheetTitle: {
    fontSize: 16,
    fontWeight: '800',
  },
  pdfSheetSubtitle: {
    fontSize: 12,
    marginTop: 2,
  },
  pdfSheetOptions: {
    padding: 16,
    gap: 10,
  },
  pdfOptionCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
  },
  pdfOptionIconCircle: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pdfOptionTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },
  pdfOptionTitle: {
    fontSize: 14,
    fontWeight: '700',
  },
  pdfCountBadge: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 10,
  },
  pdfCountBadgeText: {
    fontSize: 10,
    fontWeight: '700',
  },
  pdfOptionDesc: {
    fontSize: 11.5,
    marginTop: 3,
  },
  pdfSheetFooter: {
    paddingHorizontal: 16,
    paddingTop: 2,
  },
  pdfCancelBtn: {
    height: 44,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pdfCancelBtnText: {
    fontSize: 13.5,
    fontWeight: '700',
  },
});
