import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  FlatList,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAppTheme } from '../../theme/ThemeContext';
import AppTextInput from '../../common/components/AppTextInput';
import AppDateInput from '../../common/components/AppDateInput';
import AppButton from '../../common/components/AppButton';
import AppCard from '../../common/components/AppCard';
import AppStatusBadge from '../../common/components/AppStatusBadge';
import AppConfirmModal from '../../common/components/AppConfirmModal';
import { showToast, showConfirm } from '../../common/components';
import containerService from '../../api/containerService';
import authService from '../../api/authService';
import ContainerItemCard from './ContainerItemCard';
import AddContainerItemsModal from './AddContainerItemsModal';
import ContainerLoadingImagesSheet from './ContainerLoadingImagesSheet';
import ContainerQRScannerModal from './ContainerQRScannerModal';

const CONTAINER_MAX_CAPACITY_CBM = 68.0;

/**
 * Enterprise Mobile Container Form Screen
 * Clean, icon-free typographic layout with dual-mode theme support.
 * Strict 1:1 parity with Web ERP ContainerForm.js (payload, validation, 4-tier CBM logic, approval).
 */
export default function ContainerFormScreen({ route, navigation }) {
  const { colors, typography, isDark } = useAppTheme();

  const containerParam = route.params?.container;
  const containerId = route.params?.containerId || containerParam?.ContainerId;
  const isCreate = route.params?.mode === 'create' || !containerId;

  // Active Tab: 'info' | 'items'
  const [activeTab, setActiveTab] = useState('info');

  // Loading States
  const [initialLoading, setInitialLoading] = useState(!isCreate);
  const [isSaving, setIsSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isReopening, setIsReopening] = useState(false);
  const [isConfirmReopenVisible, setIsConfirmReopenVisible] = useState(false);
  const [isAutoAllocating, setIsAutoAllocating] = useState(false);
  const [isApproving, setIsApproving] = useState(false);
  const [isAddModalVisible, setIsAddModalVisible] = useState(false);
  const [currentUser, setCurrentUser] = useState(null);

  // Loading Images Bottom Sheet & QR Scanner State
  const [selectedItemForLoading, setSelectedItemForLoading] = useState(null);
  const [scannedCartonInfo, setScannedCartonInfo] = useState(null);
  const [isQrScannerVisible, setIsQrScannerVisible] = useState(false);

  // Form State - Strict 1:1 Parity with Web ContainerForm
  const [containerCode, setContainerCode] = useState('');
  const [containerName, setContainerName] = useState('');
  const [containerLoadingDate, setContainerLoadingDate] = useState('');
  const [vesselShippingDate, setVesselShippingDate] = useState('');
  const [arrivalDate, setArrivalDate] = useState('');
  const [doorstepDeliveryDate, setDoorstepDeliveryDate] = useState('');
  const [status, setStatus] = useState('Pending');
  const [containerItems, setContainerItems] = useState([]);
  const [itemSearchText, setItemSearchText] = useState('');
  const [errors, setErrors] = useState({});
  const [existingContainers, setExistingContainers] = useState([]);
  const [containerRecord, setContainerRecord] = useState(containerParam || null);

  // Role & Approval Status Checks (1:1 with Web ContainerForm.js lines 51, 209)
  const isApproved = status === 'Approved' || status === 'Partially Approved';
  const isAdmin = String(currentUser?.role || currentUser?.Role || '').toUpperCase() === 'ADMIN';

  // Load current user for role-based Reopen permission
  useEffect(() => {
    authService.getCurrentUser().then(setCurrentUser);
    const unsubscribe = authService.onAuthStateChanged((user) => {
      setCurrentUser(user);
    });
    return unsubscribe;
  }, []);

  // Load existing containers for code uniqueness and auto-generation
  useEffect(() => {
    containerService
      .getAll()
      .then((data) => {
        const list = Array.isArray(data) ? data : data?.data || [];
        setExistingContainers(list);
      })
      .catch((err) => {
        console.warn('Error fetching containers pool:', err.message);
      });
  }, []);

  // Fetch Container details on edit
  const fetchContainerDetails = useCallback(async () => {
    if (isCreate || !containerId) return;
    setInitialLoading(true);
    try {
      const data = await containerService.getById(containerId);
      const c = data?.data || data;
      setContainerRecord(c);
      setContainerCode(c.ContainerCode || '');
      setContainerName(c.ContainerName || '');
      setContainerLoadingDate(c.ContainerLoadingDate ? c.ContainerLoadingDate.split('T')[0] : '');
      setVesselShippingDate(c.VesselShippingDate ? c.VesselShippingDate.split('T')[0] : '');
      setArrivalDate(c.ArrivalDate ? c.ArrivalDate.split('T')[0] : '');
      setDoorstepDeliveryDate(c.DoorstepDeliveryDate ? c.DoorstepDeliveryDate.split('T')[0] : '');
      setStatus(c.Status || 'Pending');
      setContainerItems(Array.isArray(c.ContainerItems) ? c.ContainerItems : []);
    } catch (err) {
      console.warn('Error loading container:', err.message);
      showToast.error(err.message || 'Failed to load container');
    } finally {
      setInitialLoading(false);
    }
  }, [containerId, isCreate]);

  useEffect(() => {
    if (!isCreate) {
      fetchContainerDetails();
    } else {
      // Auto-generate Cont-XXX for create mode
      containerService
        .getAll()
        .then((data) => {
          const pool = Array.isArray(data) ? data : data?.data || [];
          let maxNum = 0;
          pool.forEach((c) => {
            const match = String(c.ContainerCode || '').match(/(\d+)$/);
            if (match) {
              const num = parseInt(match[1], 10);
              if (num > maxNum) maxNum = num;
            }
          });
          const nextNum = maxNum > 0 ? maxNum + 1 : (pool.length || 0) + 1;
          const defaultCode = `Cont-${String(nextNum).padStart(3, '0')}`;
          setContainerCode((prev) => (prev && prev.trim() ? prev : defaultCode));
        })
        .catch(() => {
          setContainerCode('Cont-001');
        });
      setStatus('Pending');
      setContainerItems([]);
    }
  }, [isCreate, fetchContainerDetails]);

  // Capacity & Allocation Metrics (1:1 with Web ContainerForm lines 183-205)
  const metrics = useMemo(() => {
    const totalAllocatedCBM =
      Math.round(containerItems.reduce((sum, it) => sum + (Number(it.CBM) || 0), 0) * 1000) / 1000;
    const totalCartons = containerItems.reduce(
      (sum, it) => sum + (Number(it.CartoonQuantity || it.CartonQuantity || it.Cartons) || 0),
      0
    );
    const totalQty = containerItems.reduce((sum, it) => sum + (Number(it.Quantity) || 0), 0);
    const totalWeight =
      Math.round(containerItems.reduce((sum, it) => sum + (Number(it.Weight) || 0), 0) * 100) / 100;
    const maxCap = CONTAINER_MAX_CAPACITY_CBM;
    const utilizationPercent = Math.min(100, Math.round((totalAllocatedCBM / maxCap) * 1000) / 10);
    const isOverCapacity = totalAllocatedCBM > maxCap;
    const remainingCBM = Math.round((maxCap - totalAllocatedCBM) * 1000) / 1000;
    const isFullyOccupied = totalAllocatedCBM >= 68.0 || utilizationPercent >= 100;

    return {
      totalAllocatedCBM,
      totalCartons,
      totalQty,
      totalWeight,
      maxCap,
      utilizationPercent,
      isOverCapacity,
      remainingCBM,
      isFullyOccupied,
    };
  }, [containerItems]);

  // Allocate items from AddContainerItemsModal
  const handleAllocateItems = (newItems) => {
    setContainerItems((prev) => {
      const existingIds = new Set(
        prev.map((it) => String(it.PackingListItemId || it.OrderItemId || it.id))
      );
      const toAdd = newItems.filter(
        (it) => !existingIds.has(String(it.PackingListItemId || it.OrderItemId || it.id))
      );
      return [...prev, ...toAdd];
    });
    showToast.success(`Added ${newItems.length} item(s) to container allocation`);
  };

  // Remove single item from allocation
  const handleRemoveItem = (itemToRemove, index) => {
    setContainerItems((prev) => {
      if (itemToRemove) {
        const targetId = itemToRemove.ContainerItemId || itemToRemove.PackingListItemId || itemToRemove.OrderItemId;
        if (targetId !== undefined && targetId !== null) {
          return prev.filter(
            (it) =>
              String(it.ContainerItemId || it.PackingListItemId || it.OrderItemId) !== String(targetId)
          );
        }
      }
      return prev.filter((_, idx) => idx !== index);
    });
    showToast.info('Item removed from container');
  };

  // Filtered items by search text
  const filteredContainerItems = useMemo(() => {
    if (!itemSearchText.trim()) return containerItems;
    const q = itemSearchText.toLowerCase().trim();
    return containerItems.filter((it) => {
      const name = (it.ItemName || it.Name || '').toLowerCase();
      const code = (it.ItemCode || it.ModelNo || it.Code || '').toLowerCase();
      const factory = (it.FactoryName || it.Factory?.FactoryName || '').toLowerCase();
      const customer = (it.CustomerName || it.Customer?.CustomerName || '').toLowerCase();
      const order = (it.OrderCode || (it.OrderId ? `so-${it.OrderId}` : '')).toLowerCase();
      return (
        name.includes(q) ||
        code.includes(q) ||
        factory.includes(q) ||
        customer.includes(q) ||
        order.includes(q)
      );
    });
  }, [containerItems, itemSearchText]);

  const getStatusType = (st) => {
    const s = String(st || '').toLowerCase();
    if (s.includes('approve') || s.includes('deliver') || s.includes('arrive') || s.includes('complete')) return 'success';
    if (s.includes('ship') || s.includes('transit') || s.includes('allocate')) return 'info';
    if (s.includes('load')) return 'purple';
    if (s.includes('pend')) return 'warning';
    return 'neutral';
  };

  // Clear all items with confirmation
  const handleClearAllItems = () => {
    if (containerItems.length === 0) return;
    showConfirm.delete({
      title: 'Clear Container Items',
      message: 'Are you sure you want to remove all allocated items from this container?',
      confirmText: 'Clear All',
      cancelText: 'Cancel',
      onConfirm: () => {
        setContainerItems([]);
        showToast.info('All container items cleared');
      },
    });
  };

  // 4-Tier Auto-Allocation Trigger (1:1 with Web ContainerForm lines 232-257)
  const handleAutoAllocate = async () => {
    setIsAutoAllocating(true);
    try {
      const res = await containerService.autoAllocate({
        maxCapacityCBM: CONTAINER_MAX_CAPACITY_CBM,
        containerId: isCreate ? null : containerId,
      });

      const responseData = res?.data || res;
      const allocated = responseData?.allocatedItems || (Array.isArray(responseData) ? responseData : []);

      setContainerItems(allocated);
      if (allocated.length > 0) {
        showToast.success(
          res?.message ||
            `Auto-allocated ${allocated.length} item(s) (${responseData?.totalAllocatedCBM || 0} CBM)!`
        );
      } else {
        showToast.info('No open approved packing list items available for allocation.');
      }
    } catch (err) {
      console.warn('Auto-Allocate error:', err);
      showToast.error(err.message || 'Auto-allocation failed');
    } finally {
      setIsAutoAllocating(false);
    }
  };

  // Approve Container Trigger (1:1 with Web lines 271-353)
  const handleApproveClick = () => {
    if (containerItems.length === 0) {
      showToast.warning('Please add packing list approved items before approving container.');
      return;
    }
    if (metrics.totalAllocatedCBM > 68.0) {
      showToast.error(`Allocated CBM (${metrics.totalAllocatedCBM} m³) exceeds maximum capacity of 68.0 m³.`);
      return;
    }

    if (metrics.isFullyOccupied) {
      executeApproval('Approved');
    } else {
      // Partial approval prompt
      Alert.alert(
        'Partial Container Approval',
        `Container is not fully occupied (${metrics.totalAllocatedCBM} / 68.0 m³ - ${metrics.utilizationPercent}%). Do you want to approve it as Partially Approved?`,
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Approve as Partially Approved',
            onPress: () => executeApproval('Partially Approved'),
          },
        ]
      );
    }
  };

  const executeApproval = async (targetStatus) => {
    const code = containerCode.trim();
    if (!code) {
      showToast.error('Container Code is required');
      return;
    }

    // Unique code check
    const currentId = containerId || containerRecord?.ContainerId;
    const isDuplicate = existingContainers.some(
      (c) =>
        c.ContainerCode?.trim().toLowerCase() === code.toLowerCase() &&
        String(c.ContainerId) !== String(currentId)
    );
    if (isDuplicate) {
      showToast.error('Container Code must be unique');
      return;
    }

    setIsApproving(true);
    try {
      const payload = {
        ContainerCode: code,
        ContainerName: containerName ? containerName.trim() : null,
        ContainerLoadingDate: containerLoadingDate || null,
        VesselShippingDate: vesselShippingDate || null,
        ArrivalDate: arrivalDate || null,
        DoorstepDeliveryDate: doorstepDeliveryDate || null,
        MaxCapacityCBM: CONTAINER_MAX_CAPACITY_CBM,
        Status: targetStatus,
        ContainerItems: containerItems.map((it) => ({
          OrderId: it.OrderId,
          OrderItemId: it.OrderItemId,
          PackingListItemId: it.PackingListItemId || null,
          CBM: Number(it.CBM) || 0,
          LoadingStatus: it.LoadingStatus || 'Pending',
          LoadingImage: it.LoadingImage || null,
        })),
      };

      if (isCreate) {
        await containerService.create(payload);
      } else {
        await containerService.update(containerId, payload);
      }

      setStatus(targetStatus);
      showToast.success(targetStatus === 'Approved' ? 'Container approved!' : 'Container partially approved!');
      navigation.goBack();
    } catch (err) {
      showToast.error(err.message || 'Failed to approve container');
    } finally {
      setIsApproving(false);
    }
  };

  // Save / Update Container (1:1 with Web lines 355-410)
  const handleSave = async () => {
    if (metrics.totalAllocatedCBM > 68.0) {
      showToast.error('Volume cannot exceed 68.0 CBM.');
      return;
    }

    const code = containerCode.trim();
    if (!code) {
      setErrors({ containerCode: 'Container Code is required' });
      showToast.error('Container Code is required');
      if (activeTab !== 'info') setActiveTab('info');
      return;
    }
    setErrors({});

    const currentId = containerId || containerRecord?.ContainerId;
    const isDuplicate = existingContainers.some(
      (c) =>
        c.ContainerCode?.trim().toLowerCase() === code.toLowerCase() &&
        String(c.ContainerId) !== String(currentId)
    );
    if (isDuplicate) {
      showToast.error('Container Code must be unique');
      return;
    }

    setIsSaving(true);
    try {
      const payload = {
        ContainerCode: code,
        ContainerName: containerName ? containerName.trim() : null,
        ContainerLoadingDate: containerLoadingDate || null,
        VesselShippingDate: vesselShippingDate || null,
        ArrivalDate: arrivalDate || null,
        DoorstepDeliveryDate: doorstepDeliveryDate || null,
        MaxCapacityCBM: CONTAINER_MAX_CAPACITY_CBM,
        Status: status || 'Pending',
        ContainerItems: containerItems.map((it) => ({
          OrderId: it.OrderId,
          OrderItemId: it.OrderItemId,
          PackingListItemId: it.PackingListItemId || null,
          CBM: Number(it.CBM) || 0,
          LoadingStatus: it.LoadingStatus || 'Pending',
          LoadingImage: it.LoadingImage || null,
        })),
      };

      if (isCreate) {
        await containerService.create(payload);
        showToast.success('Container created successfully!');
      } else {
        await containerService.update(containerId, payload);
        showToast.success('Container updated successfully!');
      }

      navigation.goBack();
    } catch (err) {
      console.warn('Save container error:', err);
      showToast.error(err.message || 'Failed to save container');
    } finally {
      setIsSaving(false);
    }
  };

  // Reopen Approved / Partially Approved Container to Pending (Admin Only - 1:1 with Web lines 459-473)
  const handleReopenContainer = async () => {
    if (!containerId) return;
    setIsConfirmReopenVisible(false);
    setIsReopening(true);
    try {
      await containerService.update(containerId, { Status: 'Pending' });
      setStatus('Pending');
      showToast.success('Container reopened to Pending status!');
      await fetchContainerDetails();
    } catch (err) {
      showToast.error(err?.response?.data?.message || err.message || 'Failed to reopen container');
    } finally {
      setIsReopening(false);
    }
  };

  // Open Loading Images Bottom Sheet for an item
  const handleOpenLoadingSheet = (item, cartonInfo = null) => {
    if (!isApproved || !item) return;
    setScannedCartonInfo(cartonInfo);
    setSelectedItemForLoading(item);
  };

  // Sync updated LoadingImage array back to containerItems state
  const handleItemLoadingImagesUpdated = (targetContainerItemId, updatedUrls) => {
    setContainerItems((prev) =>
      prev.map((it) =>
        String(it.ContainerItemId) === String(targetContainerItemId)
          ? { ...it, LoadingImage: updatedUrls }
          : it
      )
    );
    setSelectedItemForLoading((prev) =>
      prev && String(prev.ContainerItemId) === String(targetContainerItemId)
        ? { ...prev, LoadingImage: updatedUrls }
        : prev
    );
  };

  // Match scanned Packing List Carton Label QR payload against containerItems and auto-open Bottom Sheet
  const handleQrScanned = (parsedQr) => {
    setIsQrScannerVisible(false);
    if (!parsedQr) return;

    const norm = (v) => String(v || '').trim().toLowerCase();
    const qrItemCode = norm(parsedQr.itemCode);
    const qrOrderNo = norm(parsedQr.orderNo);
    const qrFactory = norm(parsedQr.factory);
    const qrCustomer = norm(parsedQr.customer);
    const qrPlId = parsedQr.packingListId ? String(parsedQr.packingListId).trim() : '';
    const qrPlItemId = parsedQr.packingListItemId ? String(parsedQr.packingListItemId).trim() : '';
    const qrOrderItemId = parsedQr.orderItemId ? String(parsedQr.orderItemId).trim() : '';

    let matchedItem = null;

    // Priority 1: Exact PackingListItemId match
    if (qrPlItemId) {
      matchedItem = containerItems.find(
        (it) => it.PackingListItemId && String(it.PackingListItemId) === qrPlItemId
      );
    }

    // Priority 2: Exact OrderItemId match
    if (!matchedItem && qrOrderItemId) {
      matchedItem = containerItems.find(
        (it) => it.OrderItemId && String(it.OrderItemId) === qrOrderItemId
      );
    }

    // Priority 3: Exact ItemCode + OrderCode match
    if (!matchedItem && qrItemCode && qrOrderNo && qrOrderNo !== '—') {
      matchedItem = containerItems.find((it) => {
        const itCode = norm(it.ItemCode || it.ModelNo || it.Code);
        const itOrder = norm(it.OrderCode || (it.OrderId ? `SO-${it.OrderId}` : ''));
        return itCode === qrItemCode && itOrder === qrOrderNo;
      });
    }

    // Priority 4: Exact ItemCode + PackingListId match
    if (!matchedItem && qrItemCode && qrPlId) {
      matchedItem = containerItems.find((it) => {
        const itCode = norm(it.ItemCode || it.ModelNo || it.Code);
        return itCode === qrItemCode && it.PackingListId && String(it.PackingListId) === qrPlId;
      });
    }

    // Priority 5: Exact ItemCode + FactoryName (and/or CustomerName) match
    if (!matchedItem && qrItemCode && (qrFactory || qrCustomer)) {
      matchedItem = containerItems.find((it) => {
        const itCode = norm(it.ItemCode || it.ModelNo || it.Code);
        if (itCode !== qrItemCode) return false;
        const itFactory = norm(it.FactoryName || it.Factory?.FactoryName);
        const itCustomer = norm(it.CustomerName || it.Customer?.CustomerName);
        if (qrFactory && qrFactory !== '—' && itFactory === qrFactory) return true;
        if (qrCustomer && qrCustomer !== '—' && itCustomer === qrCustomer) return true;
        return false;
      });
    }

    // Priority 6: Exact ItemCode match within this container
    if (!matchedItem && qrItemCode) {
      matchedItem = containerItems.find(
        (it) => norm(it.ItemCode || it.ModelNo || it.Code) === qrItemCode
      );
    }

    if (matchedItem) {
      if (activeTab !== 'items') {
        setActiveTab('items');
      }
      showToast.success(
        `Matched ${matchedItem.ItemCode || matchedItem.ItemName}${
          parsedQr.carton ? ` · Carton ${parsedQr.carton}` : ''
        }`
      );
      setTimeout(() => {
        handleOpenLoadingSheet(matchedItem, parsedQr);
      }, 120);
    } else {
      const labelDesc = [
        parsedQr.itemCode || 'Scanned Item',
        parsedQr.orderNo && parsedQr.orderNo !== '—' ? parsedQr.orderNo : null,
      ]
        .filter(Boolean)
        .join(' · ');
      showToast.error(`Item "${labelDesc}" is not allocated in this container.`);
    }
  };

  // Delete Container (Only allowed when status === 'Pending')
  const handleDelete = () => {
    if (!containerId || status !== 'Pending') return;
    showConfirm.delete({
      title: 'Delete Container',
      message: `Are you sure you want to delete container "${containerCode || 'this container'}"? This action cannot be undone.`,
      confirmText: 'Delete',
      cancelText: 'Cancel',
      onConfirm: async () => {
        setIsDeleting(true);
        try {
          await containerService.delete(containerId);
          showToast.success('Container deleted successfully');
          navigation.goBack();
        } catch (err) {
          showToast.error(err.message || 'Failed to delete container');
        } finally {
          setIsDeleting(false);
        }
      },
    });
  };

  // Subtitle metadata
  const createdDateVal =
    containerRecord?.CreatedDate || containerRecord?.CreatedAt || containerRecord?.createdAt;
  const createdDateStr = createdDateVal
    ? new Date(createdDateVal).toLocaleDateString('en-GB', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      })
    : '—';
  const createdByName =
    containerRecord?.CreatedByName ||
    containerRecord?.Creator?.FullName ||
    containerRecord?.User?.FullName ||
    '—';

  if (initialLoading) {
    return (
      <View style={[styles.centerLoading, { backgroundColor: colors.background }]}>
        <ActivityIndicator size="large" color={colors.primary} />
        <Text
          allowFontScaling={false}
          style={[styles.loadingText, { color: colors.textSecondary, fontFamily: typography.medium }]}
        >
          Loading Container...
        </Text>
      </View>
    );
  }

  if (isQrScannerVisible) {
    return (
      <ContainerQRScannerModal
        visible={true}
        onClose={() => setIsQrScannerVisible(false)}
        onQrScanned={handleQrScanned}
        containerCode={containerCode}
      />
    );
  }

  return (
    <SafeAreaView edges={['top']} style={[styles.safeArea, { backgroundColor: colors.background }]}>
      {/* 1. SCREEN HEADER (Back Arrow + QR Scanner + Role-Based Reopen / Pending Delete) */}
      <View
        style={[
          styles.headerBar,
          {
            backgroundColor: isDark ? colors.surface : '#ffffff',
            borderBottomColor: colors.border,
          },
        ]}
      >
        <View style={styles.headerLeft}>
          <TouchableOpacity
            onPress={() => navigation.goBack()}
            style={styles.backBtn}
            activeOpacity={0.7}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <MaterialCommunityIcons name="arrow-left" size={22} color={colors.text} />
          </TouchableOpacity>

          <View style={styles.headerTitleCol}>
            <View style={styles.codeAndBadgeRow}>
              <Text
                allowFontScaling={false}
                style={[styles.containerCodeTitle, { color: colors.text, fontFamily: typography.bold }]}
                numberOfLines={1}
              >
                {containerCode || (isCreate ? 'New Container' : 'Container')}
              </Text>
              <AppStatusBadge label={status} type={getStatusType(status)} />
            </View>

            {!isCreate && (
              <Text
                allowFontScaling={false}
                style={[styles.headerSubtitle, { color: colors.textSecondary, fontFamily: typography.regular }]}
                numberOfLines={1}
              >
                Created on {createdDateStr} · By {createdByName}
              </Text>
            )}
          </View>
        </View>

        {!isCreate && (
          <View style={styles.headerRight}>
            {/* Top QR Scanner Button (Shown when Approved or Partially Approved - QR icon only with primary color) */}
            {isApproved && (
              <TouchableOpacity
                onPress={() => setIsQrScannerVisible(true)}
                activeOpacity={0.75}
                hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                accessibilityLabel="Scan QR"
                style={[
                  styles.qrHeaderBtn,
                  {
                    backgroundColor: isDark ? 'rgba(99, 102, 241, 0.18)' : '#eef2ff',
                    borderColor: isDark ? 'rgba(99, 102, 241, 0.4)' : '#c7d2fe',
                  },
                ]}
              >
                <MaterialCommunityIcons
                  name="qrcode-scan"
                  size={18}
                  color={colors.primary}
                />
              </TouchableOpacity>
            )}

            {/* Role-Based Reopen Button (Admin Only when Approved or Partially Approved - 1:1 with Web) */}
            {isApproved && isAdmin && (
              <TouchableOpacity
                onPress={() => setIsConfirmReopenVisible(true)}
                disabled={isReopening}
                activeOpacity={0.75}
                style={[
                  styles.reopenHeaderBtn,
                  {
                    backgroundColor: isDark ? 'rgba(245, 158, 11, 0.16)' : '#fffbeb',
                    borderColor: isDark ? 'rgba(245, 158, 11, 0.4)' : '#fde68a',
                  },
                ]}
              >
                {isReopening ? (
                  <ActivityIndicator size="small" color="#d97706" />
                ) : (
                  <Text
                    allowFontScaling={false}
                    style={[
                      styles.reopenHeaderBtnText,
                      { color: '#d97706', fontFamily: typography.semiBold },
                    ]}
                  >
                    Reopen
                  </Text>
                )}
              </TouchableOpacity>
            )}

            {/* Delete Container Button (Strictly Pending Status Only - 1:1 with Web line 827) */}
            {status === 'Pending' && (
              <TouchableOpacity
                onPress={handleDelete}
                disabled={isDeleting}
                activeOpacity={0.7}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                style={[
                  styles.deleteIconBtn,
                  {
                    backgroundColor: isDark ? 'rgba(239, 68, 68, 0.15)' : '#fee2e2',
                  },
                ]}
              >
                {isDeleting ? (
                  <ActivityIndicator size="small" color="#ef4444" />
                ) : (
                  <MaterialCommunityIcons name="delete-outline" size={20} color="#ef4444" />
                )}
              </TouchableOpacity>
            )}
          </View>
        )}
      </View>

      {/* 2. BI-SEGMENT TAB BAR: Info | Items */}
      <View
        style={[
          styles.segmentedTabBar,
          {
            backgroundColor: isDark ? colors.surface : '#ffffff',
            borderBottomColor: colors.border,
          },
        ]}
      >
        <TouchableOpacity
          onPress={() => setActiveTab('info')}
          style={[
            styles.segmentTab,
            activeTab === 'info' && {
              borderBottomColor: colors.primary,
              borderBottomWidth: 2.5,
            },
          ]}
          activeOpacity={0.7}
        >
          <Text
            allowFontScaling={false}
            style={[
              styles.tabLabel,
              {
                color: activeTab === 'info' ? colors.primary : colors.textSecondary,
                fontFamily: activeTab === 'info' ? typography.bold : typography.medium,
              },
            ]}
          >
            Info
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          onPress={() => setActiveTab('items')}
          style={[
            styles.segmentTab,
            activeTab === 'items' && {
              borderBottomColor: colors.primary,
              borderBottomWidth: 2.5,
            },
          ]}
          activeOpacity={0.7}
        >
          <Text
            allowFontScaling={false}
            style={[
              styles.tabLabel,
              {
                color: activeTab === 'items' ? colors.primary : colors.textSecondary,
                fontFamily: activeTab === 'items' ? typography.bold : typography.medium,
              },
            ]}
          >
            Items ({containerItems.length})
          </Text>
        </TouchableOpacity>
      </View>

      {/* 3. TAB CONTENT */}
      {activeTab === 'info' ? (
        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={styles.infoScrollContent}
          keyboardShouldPersistTaps="handled"
        >
          <AppCard
            variant="outlined"
            style={[
              styles.formCard,
              {
                backgroundColor: isDark ? colors.surface : '#ffffff',
                borderColor: colors.border,
              },
            ]}
          >
            {/* Container Code */}
            <AppTextInput
              label="Container Code *"
              value={containerCode}
              onChangeText={setContainerCode}
              placeholder="e.g. Cont-001"
              error={errors.containerCode}
              editable={!isApproved}
            />

            {/* Container Name */}
            <AppTextInput
              label="Container Name"
              value={containerName}
              onChangeText={setContainerName}
              placeholder="e.g. 40ft High Cube #1"
              editable={!isApproved}
            />

            {/* Container Loading Date */}
            <AppDateInput
              label="Container Loading Date"
              value={containerLoadingDate}
              onChange={setContainerLoadingDate}
              placeholder="YYYY-MM-DD"
              disabled={isApproved}
            />

            {/* Vessel Shipping Date */}
            <AppDateInput
              label="Vessel Shipping Date"
              value={vesselShippingDate}
              onChange={setVesselShippingDate}
              placeholder="YYYY-MM-DD"
              disabled={isApproved}
            />

            {/* Arrival Date */}
            <AppDateInput
              label="Arrival Date"
              value={arrivalDate}
              onChange={setArrivalDate}
              placeholder="YYYY-MM-DD"
              disabled={isApproved}
            />

            {/* Doorstep Delivery Date */}
            <AppDateInput
              label="Doorstep Delivery Date"
              value={doorstepDeliveryDate}
              onChange={setDoorstepDeliveryDate}
              placeholder="YYYY-MM-DD"
              disabled={isApproved}
            />

            {/* Max Capacity (Fixed Enterprise CBM) */}
            <AppTextInput
              label="Maximum Capacity"
              value={`${CONTAINER_MAX_CAPACITY_CBM.toFixed(2)} CBM`}
              editable={false}
            />
          </AppCard>
        </ScrollView>
      ) : (
        /* ITEMS TAB */
        <View style={styles.itemsTabContainer}>
          {/* Search Bar + Toolbar Actions */}
          <View
            style={[
              styles.itemsToolbarBar,
              {
                backgroundColor: isDark ? colors.surface : '#ffffff',
                borderBottomColor: colors.border,
              },
            ]}
          >
            <View style={styles.searchInputWrap}>
              <AppTextInput
                placeholder="Search item, code, factory..."
                icon="magnify"
                value={itemSearchText}
                onChangeText={setItemSearchText}
                style={{ marginBottom: 0 }}
                autoCapitalize="none"
              />
            </View>

            {!isApproved && (
              <View style={styles.toolbarButtonsRight}>
                <TouchableOpacity
                  onPress={handleAutoAllocate}
                  disabled={isAutoAllocating}
                  style={[
                    styles.actionButton,
                    {
                      backgroundColor: isDark ? 'rgba(59, 130, 246, 0.2)' : '#eff6ff',
                      borderColor: colors.primary,
                    },
                  ]}
                  activeOpacity={0.7}
                >
                  {isAutoAllocating ? (
                    <ActivityIndicator size="small" color={colors.primary} />
                  ) : (
                    <Text
                      allowFontScaling={false}
                      style={[styles.actionButtonText, { color: colors.primary, fontFamily: typography.semiBold }]}
                    >
                      Auto-Allocate
                    </Text>
                  )}
                </TouchableOpacity>

                <TouchableOpacity
                  onPress={handleApproveClick}
                  disabled={isApproving || containerItems.length === 0}
                  style={[
                    styles.actionButton,
                    {
                      backgroundColor: isDark ? 'rgba(16, 185, 129, 0.2)' : '#ecfdf5',
                      borderColor: '#10b981',
                      opacity: containerItems.length === 0 ? 0.55 : 1,
                    },
                  ]}
                  activeOpacity={0.7}
                >
                  {isApproving ? (
                    <ActivityIndicator size="small" color="#059669" />
                  ) : (
                    <Text
                      allowFontScaling={false}
                      style={[styles.actionButtonText, { color: '#059669', fontFamily: typography.semiBold }]}
                    >
                      Approve
                    </Text>
                  )}
                </TouchableOpacity>
              </View>
            )}
          </View>

          {/* List of Allocated Items */}
          {filteredContainerItems.length === 0 ? (
            <View style={styles.centerEmpty}>
              <Text
                allowFontScaling={false}
                style={[styles.emptyHeader, { color: colors.text, fontFamily: typography.bold }]}
              >
                {itemSearchText.trim() ? 'No Matching Items' : 'No Items Allocated'}
              </Text>
              <Text
                allowFontScaling={false}
                style={[styles.emptyDescription, { color: colors.textSecondary, fontFamily: typography.regular }]}
              >
                {itemSearchText.trim()
                  ? 'No allocated items match your search filter.'
                  : 'Use the "+" button or "Auto-Allocate" to load approved packing list items into this container.'}
              </Text>
            </View>
          ) : (
            <FlatList
              data={filteredContainerItems}
              keyExtractor={(it, idx) => String(it.ContainerItemId || it.PackingListItemId || it.OrderItemId || idx)}
              renderItem={({ item, index }) => (
                <ContainerItemCard
                  item={item}
                  index={index}
                  isApproved={isApproved}
                  onRemove={!isApproved ? handleRemoveItem : null}
                  onPress={isApproved ? (tappedItem) => handleOpenLoadingSheet(tappedItem, null) : null}
                />
              )}
              contentContainerStyle={styles.itemsListContent}
            />
          )}

          {/* Floating Action Button (FAB) for Add Item (Strictly Pending Only) */}
          {!isApproved && (
            <TouchableOpacity
              onPress={() => setIsAddModalVisible(true)}
              style={[
                styles.fab,
                {
                  backgroundColor: colors.primary,
                  shadowColor: '#000000',
                },
              ]}
              activeOpacity={0.85}
            >
              <MaterialCommunityIcons name="plus" size={30} color="#ffffff" />
            </TouchableOpacity>
          )}
        </View>
      )}

      {/* 4. STICKY BOTTOM SAVE CHANGES DOCK (Hidden when Approved or Partially Approved) */}
      {!isApproved && (
        <View
          style={[
            styles.bottomDock,
            {
              backgroundColor: isDark ? colors.surface : '#ffffff',
              borderTopColor: colors.border,
            },
          ]}
        >
          <AppButton
            title={isSaving ? 'Saving...' : 'Save Changes'}
            onPress={handleSave}
            loading={isSaving}
            variant="primary"
            style={{ width: '100%' }}
          />
        </View>
      )}

      {/* 5. ADD ITEMS MODAL */}
      <AddContainerItemsModal
        visible={isAddModalVisible}
        onClose={() => setIsAddModalVisible(false)}
        allocatedItemIds={containerItems.map((it) => it.PackingListItemId || it.OrderItemId || it.id)}
        currentAllocatedCBM={metrics.totalAllocatedCBM}
        maxCapacityCBM={CONTAINER_MAX_CAPACITY_CBM}
        onAllocate={handleAllocateItems}
      />

      {/* 6. LOADING IMAGES BOTTOM SHEET (For Approved / Partially Approved Containers) */}
      <ContainerLoadingImagesSheet
        visible={Boolean(selectedItemForLoading)}
        onClose={() => {
          setSelectedItemForLoading(null);
          setScannedCartonInfo(null);
        }}
        containerItem={selectedItemForLoading}
        scannedCartonInfo={scannedCartonInfo}
        onImagesUpdated={handleItemLoadingImagesUpdated}
        onRequestScanCarton={() => {
          setSelectedItemForLoading(null);
          setScannedCartonInfo(null);
          setTimeout(() => {
            setIsQrScannerVisible(true);
          }, 120);
        }}
      />

      {/* 7. REOPEN CONTAINER CONFIRMATION MODAL (Admin Only) */}
      <AppConfirmModal
        visible={isConfirmReopenVisible}
        title="Reopen Container?"
        message="Reopen this container to Pending status? This will allow adding or removing items again."
        confirmText="Yes, Reopen"
        cancelText="Cancel"
        type="warning"
        onConfirm={handleReopenContainer}
        onCancel={() => setIsConfirmReopenVisible(false)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
  },
  centerLoading: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  loadingText: {
    marginTop: 12,
    fontSize: 14,
  },
  headerBar: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: 1,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    marginRight: 8,
  },
  backBtn: {
    padding: 4,
    marginRight: 10,
  },
  headerTitleCol: {
    flex: 1,
  },
  codeAndBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  containerCodeTitle: {
    fontSize: 17,
  },
  headerSubtitle: {
    fontSize: 11,
    marginTop: 1,
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  qrHeaderBtn: {
    width: 36,
    height: 34,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  reopenHeaderBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    height: 34,
    borderRadius: 8,
    borderWidth: 1,
  },
  reopenHeaderBtnText: {
    fontSize: 12,
  },
  deleteIconBtn: {
    padding: 7,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentedTabBar: {
    flexDirection: 'row',
    borderBottomWidth: 1,
    paddingHorizontal: 16,
  },
  segmentTab: {
    paddingVertical: 12,
    marginRight: 24,
    borderBottomWidth: 2.5,
    borderBottomColor: 'transparent',
  },
  tabLabel: {
    fontSize: 14,
  },
  infoScrollContent: {
    padding: 16,
    paddingBottom: 28,
  },
  formCard: {
    padding: 16,
    borderRadius: 12,
    borderWidth: 1,
  },
  itemsTabContainer: {
    flex: 1,
  },
  itemsToolbarBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
    gap: 8,
  },
  searchInputWrap: {
    flex: 1,
  },
  toolbarButtonsRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  actionButton: {
    paddingHorizontal: 10,
    height: 38,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionButtonText: {
    fontSize: 12,
  },
  scanQrToolbarBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    height: 38,
    borderRadius: 8,
  },
  scanQrToolbarBtnText: {
    color: '#ffffff',
    fontSize: 12,
  },
  itemsListContent: {
    paddingTop: 10,
    paddingBottom: 88,
  },
  fab: {
    position: 'absolute',
    bottom: 18,
    right: 20,
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 6,
    elevation: 8,
    zIndex: 9999,
  },
  bottomDock: {
    padding: 14,
    borderTopWidth: 1,
  },
  centerEmpty: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
  },
  emptyHeader: {
    fontSize: 16,
    marginBottom: 6,
  },
  emptyDescription: {
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 18,
  },
});
