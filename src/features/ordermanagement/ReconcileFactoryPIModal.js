import React, { useState, useMemo, useEffect } from 'react';
import {
  Modal,
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Platform,
  Image,
  Linking,
  StatusBar,
  LayoutAnimation,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as DocumentPicker from 'expo-document-picker';
import { useAppTheme } from '../../theme/ThemeContext';
import AppDropdownInput from '../../common/components/AppDropdownInput';
import AppButton from '../../common/components/AppButton';
import AppCard from '../../common/components/AppCard';
import ImagePreviewModal from '../../common/components/ImagePreviewModal';
import { showToast } from '../../common/components/AppToast';
import orderService from '../../api/orderService';
import { resolveMediaUrl } from '../../api/apiClient';
import { getCurrencySymbol } from '../../utils/currencyHelper';

/**
 * Mobile Factory PI Reconciler Full-Screen Workspace
 * 1:1 Parity with Web ERP ReconcileFactoryPIModal
 * - Header: Clean `${orderCode} > Reconcile PI` without blank header space
 * - Persistent saved PI inspection anytime from Tbl_ReconcileOrderItem
 * - Multi-format upload (Excel, PDF, Images) powered by Python PIExtractor
 * - Dynamic status filtering (All, Matched, Unmatched, Missing, New) with consistent primary tab styling (zero orange)
 * - Collapsible Card Differences: compact by default showing changes counter, tap-to-expand granular Keep Saved / Override
 * - Edge-to-edge full-screen modal layout without peeking parent components
 */
/**
 * Extracts numbers from dimension string for robust comparison (e.g. 1200.00 x 1200.00 x 380.00 mm -> [1200, 1200, 380])
 */
function extractDimensionNumbers(dimStr) {
  if (!dimStr) return null;
  const matches = String(dimStr).match(/\d+(?:\.\d+)?/g);
  if (!matches || matches.length === 0) return null;
  return matches.map((n) => Math.round(parseFloat(n) * 100) / 100);
}

/**
 * Robust numeric and structural dimension equality check
 * Treats "1200.00 x 1200.00 x 380.00 mm" and "1200*1200*380" as identical
 */
function areDimensionsEqual(dim1, dim2) {
  if (!dim1 && !dim2) return true;
  if (!dim1 || !dim2) return false;
  const nums1 = extractDimensionNumbers(dim1);
  const nums2 = extractDimensionNumbers(dim2);
  if (nums1 && nums2 && nums1.length === nums2.length) {
    if (nums1.every((val, i) => Math.abs(val - nums2[i]) < 0.1)) return true;
    const s1 = [...nums1].sort((a, b) => a - b);
    const s2 = [...nums2].sort((a, b) => a - b);
    if (s1.every((val, i) => Math.abs(val - s2[i]) < 0.1)) return true;
  }
  const s1 = String(dim1).trim().toLowerCase().replace(/[\s\-_*×x/]+/g, '');
  const s2 = String(dim2).trim().toLowerCase().replace(/[\s\-_*×x/]+/g, '');
  return s1 === s2;
}

export default function ReconcileFactoryPIModal({
  visible = false,
  onClose = () => { },
  orderId = null,
  orderCode = '',
  orderItems = [],
  factories = [],
  currency = 'CNY',
  onReconciliationSuccess = () => { },
}) {
  const { colors, isDark } = useAppTheme();
  const insets = useSafeAreaInsets();

  // Factory Selection State
  const [selectedFactoryId, setSelectedFactoryId] = useState(null);

  // File & Upload States
  const [uploadedFile, setUploadedFile] = useState(null);
  const [savedFileName, setSavedFileName] = useState('');
  const [savedFileUrl, setSavedFileUrl] = useState('');
  const [isLoadingSaved, setIsLoadingSaved] = useState(false);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isApplying, setIsApplying] = useState(false);

  // Reconciliation Core Data
  const [reconciliationData, setReconciliationData] = useState(null);
  const [activeFilter, setActiveFilter] = useState('ALL'); // 'ALL' | 'MATCHED' | 'UNMATCHED' | 'MISSING' | 'NEW'
  const [selectedRowKeys, setSelectedRowKeys] = useState([]);
  const [fieldResolutions, setFieldResolutions] = useState({}); // { [rowKey]: { [field]: 'OVERRIDE' | 'KEEP_SAVED' } }
  const [checkedDiffs, setCheckedDiffs] = useState({}); // { [rowKey]: string[] of checked fields }

  // Accordion Expanded Rows State (differences shown on tap)
  const [expandedRowKeys, setExpandedRowKeys] = useState(new Set());

  // Image Preview Modal
  const [previewImageUrl, setPreviewImageUrl] = useState(null);

  // Extract distinct factories present in this order
  const orderFactories = useMemo(() => {
    const map = new Map();
    (orderItems || []).forEach((it) => {
      if (it.IsDeleted || it.Status === 'Deleted' || it.ContainerStatus === 'Deleted') return;
      const fId = it.FactoryId || it.Item?.FactoryId || it.Factory?.FactoryId;
      if (!fId) return;

      const fKey = String(fId);
      const fObj =
        (factories || []).find((f) => String(f.FactoryId) === fKey) ||
        it.Factory ||
        it.Item?.Factory;
      const fName = fObj?.FactoryName || it.FactoryName || `Factory #${fId}`;

      const fCurr = fObj?.Currency || it.Factory?.Currency || 'CNY';

      if (!map.has(fKey)) {
        map.set(fKey, {
          FactoryId: fId,
          FactoryName: fName,
          Currency: fCurr,
          itemsCount: 0,
        });
      }
      map.get(fKey).itemsCount += 1;
    });

    return Array.from(map.values()).sort((a, b) =>
      a.FactoryName.localeCompare(b.FactoryName)
    );
  }, [orderItems, factories]);

  // Derive active factory and currency
  const activeFactory = useMemo(() => {
    return (
      orderFactories.find((f) => String(f.FactoryId) === String(selectedFactoryId)) ||
      (factories || []).find((f) => String(f.FactoryId) === String(selectedFactoryId)) ||
      null
    );
  }, [orderFactories, factories, selectedFactoryId]);

  const activeCurrency = useMemo(() => {
    return reconciliationData?.currency || activeFactory?.Currency || currency || 'CNY';
  }, [reconciliationData, activeFactory, currency]);

  const currencySymbol = useMemo(() => getCurrencySymbol(activeCurrency), [activeCurrency]);

  const factoryDropdownOptions = useMemo(() => {
    return orderFactories.map((f) => ({
      label: `${f.FactoryName} (${f.itemsCount} items)`,
      value: f.FactoryId,
    }));
  }, [orderFactories]);

  // Set default first factory when modal opens
  useEffect(() => {
    if (visible && orderFactories.length > 0 && !selectedFactoryId) {
      setSelectedFactoryId(orderFactories[0].FactoryId);
    }
  }, [visible, orderFactories, selectedFactoryId]);

  // Reset state when modal closes
  useEffect(() => {
    if (!visible) {
      setSelectedFactoryId(null);
      setUploadedFile(null);
      setSavedFileName('');
      setSavedFileUrl('');
      setReconciliationData(null);
      setSelectedRowKeys([]);
      setFieldResolutions({});
      setCheckedDiffs({});
      setExpandedRowKeys(new Set());
      setActiveFilter('ALL');
    }
  }, [visible]);

  // Load saved reconciliation data whenever factory selection changes or modal opens
  useEffect(() => {
    if (!visible || !orderId || !selectedFactoryId) return;

    let isCancelled = false;
    setIsLoadingSaved(true);
    setUploadedFile(null);

    orderService
      .getSavedFactoryPIReconciliation(orderId, selectedFactoryId)
      .then((res) => {
        if (isCancelled) return;
        const data = res?.data || res;
        if (data && Array.isArray(data.items) && data.items.length > 0) {
          setReconciliationData(data);
          setSavedFileName(data.fileName || '');
          setSavedFileUrl(data.fileUrl || '');
          setSelectedRowKeys([]);
          setFieldResolutions({});
          setCheckedDiffs({});
          setExpandedRowKeys(new Set());
          if (data.summary?.unmatchedCount > 0) {
            setActiveFilter('UNMATCHED');
          } else if (data.summary?.newCount > 0) {
            setActiveFilter('NEW');
          } else {
            setActiveFilter('ALL');
          }
        } else {
          setReconciliationData(null);
          setSavedFileName('');
          setSavedFileUrl('');
          setSelectedRowKeys([]);
          setFieldResolutions({});
          setCheckedDiffs({});
          setExpandedRowKeys(new Set());
          setActiveFilter('ALL');
        }
      })
      .catch((err) => {
        if (!isCancelled) {
          console.warn('Failed to load saved factory PI reconciliation:', err);
          setReconciliationData(null);
          setSavedFileName('');
          setSavedFileUrl('');
        }
      })
      .finally(() => {
        if (!isCancelled) {
          setIsLoadingSaved(false);
        }
      });

    return () => {
      isCancelled = true;
    };
  }, [visible, orderId, selectedFactoryId]);

  // Row key generator
  const getRowKey = (item, idx) => {
    if (item.orderItemId) return `order_${item.orderItemId}`;
    return `new_${item.excelRowNumber || idx}_${item.itemCode || 'item'}`;
  };

  // Helper to extract deterministic differences list for a row
  const getItemDifferences = (r) => {
    if (!r) return [];
    const diffs = [];
    const hasRateDiff = Math.abs((Number(r.incomingRate || 0)) - (Number(r.savedRate || 0))) > 0.01;
    const hasQtyDiff = (Number(r.incomingQuantity || 0)) !== (Number(r.savedQuantity || 0));
    const hasDimDiff = Boolean(
      r.incomingDimension &&
      r.savedDimension &&
      !areDimensionsEqual(r.incomingDimension, r.savedDimension)
    );
    const hasMatDiff = Boolean(
      r.incomingMaterial &&
      r.savedMaterial &&
      r.incomingMaterial.trim().toLowerCase() !== r.savedMaterial.trim().toLowerCase()
    );
    const hasColorDiff = Boolean(
      r.diffFlags?.includes('COLOR') || (
        r.incomingColor &&
        r.savedColor &&
        r.incomingColor !== '—' &&
        r.savedColor !== '—' &&
        r.incomingColor.trim().toLowerCase() !== r.savedColor.trim().toLowerCase()
      )
    );

    if (hasRateDiff) {
      diffs.push({
        field: 'Rate',
        label: 'Rate',
        saved: `${currencySymbol}${Number(r.savedRate || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}`,
        incoming: `${currencySymbol}${Number(r.incomingRate || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}`,
        extra: r.rateDiffPercent ? `${r.rateDiffPercent > 0 ? '+' : ''}${r.rateDiffPercent}%` : null,
      });
    }
    if (hasQtyDiff) {
      diffs.push({
        field: 'Quantity',
        label: 'Quantity',
        saved: String(r.savedQuantity ?? 0),
        incoming: String(r.incomingQuantity ?? 0),
      });
    }
    if (hasDimDiff) {
      diffs.push({
        field: 'Dimension',
        label: 'Dimension',
        saved: r.savedDimension || '—',
        incoming: r.incomingDimension,
      });
    }
    if (hasColorDiff) {
      diffs.push({
        field: 'Color',
        label: 'Color',
        saved: r.savedColor || r.color || '—',
        incoming: r.incomingColor,
      });
    }
    if (hasMatDiff) {
      diffs.push({
        field: 'Material',
        label: 'Material',
        saved: r.savedMaterial || '—',
        incoming: r.incomingMaterial,
      });
    }
    return diffs;
  };

  // Helper to determine effective status and matched state considering granular resolutions
  const getRowEffectiveState = (r, idx) => {
    const key = getRowKey(r, idx);
    const diffs = getItemDifferences(r);
    const rowFieldRes = fieldResolutions[key];

    if (r.status === 'NEW_IN_PI') {
      return {
        effectiveStatus: 'NEW_IN_PI',
        isEffectiveMatched: false,
      };
    }

    if (r.status === 'MISSING_IN_PI') {
      const isSelectedForRemoval = selectedRowKeys.includes(key);
      return {
        effectiveStatus: isSelectedForRemoval ? 'REMOVED_FROM_ORDER' : 'MISSING_IN_PI',
        isEffectiveMatched: false,
      };
    }

    if (diffs.length === 0) {
      return {
        effectiveStatus: 'MATCHED',
        isEffectiveMatched: true,
      };
    }

    if (rowFieldRes && Object.keys(rowFieldRes).length > 0) {
      const hasAnyOverride = diffs.some((d) => rowFieldRes[d.field] === 'OVERRIDE');
      return {
        effectiveStatus: hasAnyOverride ? 'RESOLVED_OVERRIDE' : 'RESOLVED_KEPT',
        isEffectiveMatched: true,
      };
    }

    let effStatus = r.status;
    if (!effStatus || effStatus === 'MATCHED') {
      if (diffs.length === 1) {
        const f = diffs[0].field;
        effStatus =
          f === 'Rate' ? 'RATE_DIFF' :
            f === 'Quantity' ? 'QTY_DIFF' :
              f === 'Color' ? 'COLOR_DIFF' :
                f === 'Dimension' ? 'DIMENSION_DIFF' :
                  f === 'Material' ? 'MATERIAL_DIFF' : 'SPEC_DIFF';
      } else if (diffs.length > 1) {
        effStatus = 'MULTIPLE_DIFF';
      }
    }

    return {
      effectiveStatus: effStatus,
      isEffectiveMatched: false,
    };
  };

  // Dynamic Summary Counts
  const dynamicCounts = useMemo(() => {
    if (!reconciliationData?.items) {
      return { total: 0, matched: 0, unmatched: 0, missing: 0, newItems: 0 };
    }

    let matched = 0;
    let unmatched = 0;
    let missing = 0;
    let newItems = 0;

    reconciliationData.items.forEach((r, idx) => {
      const { isEffectiveMatched, effectiveStatus } = getRowEffectiveState(r, idx);
      if (r.status === 'MISSING_IN_PI') {
        missing++;
        unmatched++;
      } else if (effectiveStatus === 'NEW_IN_PI') {
        newItems++;
      } else if (isEffectiveMatched) {
        matched++;
      } else {
        unmatched++;
      }
    });

    return {
      total: reconciliationData.items.length,
      matched,
      unmatched,
      missing,
      newItems,
    };
  }, [reconciliationData, fieldResolutions, selectedRowKeys]);

  // Filter items based on active tab
  const displayedItems = useMemo(() => {
    if (!reconciliationData?.items) return [];
    return reconciliationData.items.filter((r, idx) => {
      const { isEffectiveMatched, effectiveStatus } = getRowEffectiveState(r, idx);

      if (activeFilter === 'MATCHED') {
        return isEffectiveMatched && effectiveStatus !== 'NEW_IN_PI';
      }
      if (activeFilter === 'UNMATCHED') {
        return !isEffectiveMatched && effectiveStatus !== 'NEW_IN_PI';
      }
      if (activeFilter === 'MISSING') {
        return r.status === 'MISSING_IN_PI';
      }
      if (activeFilter === 'NEW') {
        return effectiveStatus === 'NEW_IN_PI';
      }
      return true; // 'ALL'
    });
  }, [reconciliationData, activeFilter, fieldResolutions, selectedRowKeys]);

  // Document Picker for PI File
  const handlePickDocument = async () => {
    try {
      const res = await DocumentPicker.getDocumentAsync({
        type: [
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'application/vnd.ms-excel',
          'application/pdf',
          'image/*',
        ],
        copyToCacheDirectory: true,
      });

      if (!res.canceled && res.assets && res.assets.length > 0) {
        const file = res.assets[0];
        setUploadedFile(file);
      }
    } catch (err) {
      console.warn('Document picker error:', err);
    }
  };

  // Run Extraction via Python PIExtractor
  const handleStartReconciliation = async () => {
    if (!uploadedFile) {
      showToast.warning('Please select an Excel, PDF, or Image PI file');
      return;
    }

    setIsAnalyzing(true);
    const formData = new FormData();
    const cleanUri =
      Platform.OS === 'android' ? uploadedFile.uri : uploadedFile.uri.replace('file://', '');

    formData.append('file', {
      uri: cleanUri,
      name: uploadedFile.name,
      type:
        uploadedFile.mimeType ||
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });

    if (selectedFactoryId) {
      formData.append('factoryId', String(selectedFactoryId));
    }

    try {
      const res = await orderService.reconcileFactoryPI(orderId, formData);
      const data = res?.data || res;
      setReconciliationData(data);
      setSavedFileName(data.fileName || uploadedFile.name || '');
      setSavedFileUrl(data.fileUrl || '');
      setUploadedFile(null);

      // Auto-select items with differences by default
      const autoSelectedKeys = [];
      (data.items || []).forEach((it, idx) => {
        const key = getRowKey(it, idx);
        if (!it.isMatched && it.orderItemId) {
          autoSelectedKeys.push(key);
        }
      });

      setSelectedRowKeys(autoSelectedKeys);
      setFieldResolutions({});
      setCheckedDiffs({});
      setExpandedRowKeys(new Set());

      if (data.summary?.unmatchedCount > 0) {
        setActiveFilter('UNMATCHED');
      } else if (data.summary?.newCount > 0) {
        setActiveFilter('NEW');
      } else {
        setActiveFilter('ALL');
      }
      showToast.success('Factory PI parsed & reconciled successfully!');
    } catch (err) {
      console.warn('Reconciliation error:', err);
      showToast.error(err?.message || 'Failed to reconcile Factory PI');
    } finally {
      setIsAnalyzing(false);
    }
  };

  // Toggle row selection
  const toggleRowSelection = (rowKey) => {
    setSelectedRowKeys((prev) =>
      prev.includes(rowKey) ? prev.filter((k) => k !== rowKey) : [...prev, rowKey]
    );
  };

  // Select all or deselect all visible
  const handleToggleSelectAll = () => {
    const visibleKeys = displayedItems.map((r, idx) => getRowKey(r, idx));
    const allSelected = visibleKeys.every((k) => selectedRowKeys.includes(k));

    if (allSelected) {
      setSelectedRowKeys((prev) => prev.filter((k) => !visibleKeys.includes(k)));
    } else {
      setSelectedRowKeys((prev) => Array.from(new Set([...prev, ...visibleKeys])));
    }
  };

  // Toggle card expansion for viewing/resolving differences
  const toggleCardExpansion = (rowKey) => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setExpandedRowKeys((prev) => {
      const next = new Set(prev);
      if (next.has(rowKey)) {
        next.delete(rowKey);
      } else {
        next.add(rowKey);
      }
      return next;
    });
  };

  // Granular differences checkbox handlers
  const getCheckedDiffs = (rowKey, diffs) => {
    if (checkedDiffs[rowKey] !== undefined) {
      return checkedDiffs[rowKey];
    }
    const existingRes = fieldResolutions[rowKey];
    if (existingRes) {
      return diffs.filter((d) => existingRes[d.field] === 'OVERRIDE').map((d) => d.field);
    }
    return diffs.map((d) => d.field);
  };

  const handleToggleDiffCheck = (rowKey, field, isChecked, diffs) => {
    const current = getCheckedDiffs(rowKey, diffs);
    const next = isChecked
      ? Array.from(new Set([...current, field]))
      : current.filter((f) => f !== field);
    setCheckedDiffs((prev) => ({
      ...prev,
      [rowKey]: next,
    }));
  };

  // Inline "Keep Saved" action: marks all fields kept saved, closes accordion
  const handleKeepSavedAll = (rowKey, r) => {
    const diffs = getItemDifferences(r);
    const newRowRes = {};
    diffs.forEach((d) => {
      newRowRes[d.field] = 'KEEP_SAVED';
    });

    const updatedResolutions = {
      ...fieldResolutions,
      [rowKey]: newRowRes,
    };

    setFieldResolutions(updatedResolutions);
    setCheckedDiffs((prev) => ({
      ...prev,
      [rowKey]: [],
    }));
    setSelectedRowKeys((prev) => prev.filter((k) => k !== rowKey));

    // Collapse card after resolution
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setExpandedRowKeys((prev) => {
      const next = new Set(prev);
      next.delete(rowKey);
      return next;
    });

    showToast.info(`${r.itemCode || 'Item'}: Kept saved values. Moved to Matched.`);

    // If activeFilter is UNMATCHED, check if there are any remaining unmatched items
    if (activeFilter === 'UNMATCHED') {
      const remainingUnmatched = (reconciliationData?.items || []).filter((it, idx) => {
        const k = getRowKey(it, idx);
        if (k === rowKey) return false;
        const itDiffs = getItemDifferences(it);
        const itRes = updatedResolutions[k];
        if (it.status === 'NEW_IN_PI') return false;
        if (it.status === 'MISSING_IN_PI') return true;
        if (itDiffs.length === 0) return false;
        if (itRes && Object.keys(itRes).length > 0) return false;
        return true;
      });

      if (remainingUnmatched.length === 0) {
        setActiveFilter('MATCHED');
      }
    }
  };

  // Inline "Override" action: marks checked fields for override, closes accordion
  const handleOverrideChecked = (rowKey, r) => {
    const diffs = getItemDifferences(r);
    const currentChecked = getCheckedDiffs(rowKey, diffs);

    const newRowRes = {};
    diffs.forEach((d) => {
      newRowRes[d.field] = currentChecked.includes(d.field) ? 'OVERRIDE' : 'KEEP_SAVED';
    });

    setFieldResolutions((prev) => ({
      ...prev,
      [rowKey]: newRowRes,
    }));

    if (currentChecked.length > 0) {
      setSelectedRowKeys((prev) => Array.from(new Set([...prev, rowKey])));
      showToast.success(`${r.itemCode || 'Item'}: Marked for override.`);
    } else {
      setSelectedRowKeys((prev) => prev.filter((k) => k !== rowKey));
      showToast.info(`${r.itemCode || 'Item'}: No fields selected to override.`);
    }

    // Collapse card after resolution
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setExpandedRowKeys((prev) => {
      const next = new Set(prev);
      next.delete(rowKey);
      return next;
    });
  };

  // Submit Changes to Order
  const handleApplyChanges = async () => {
    const hasResolutions = Object.keys(fieldResolutions).length > 0;
    if (selectedRowKeys.length === 0 && !hasResolutions) {
      showToast.warning('Please select at least one item to apply or keep saved');
      return;
    }

    const overrides = [];
    const newItems = [];
    const removedItemIds = [];

    (reconciliationData?.items || []).forEach((it, idx) => {
      const key = getRowKey(it, idx);
      if (!selectedRowKeys.includes(key)) return;

      const fieldRes = fieldResolutions[key] || {};
      const isOverridden = (field) => {
        if (fieldRes[field] !== undefined) {
          return fieldRes[field] === 'OVERRIDE';
        }
        return true;
      };

      if (it.status === 'MISSING_IN_PI') {
        if (it.orderItemId) {
          removedItemIds.push(it.orderItemId);
        }
      } else if (it.orderItemId) {
        overrides.push({
          orderItemId: it.orderItemId,
          Rate: isOverridden('Rate') ? it.incomingRate : it.savedRate,
          Quantity: isOverridden('Quantity') ? it.incomingQuantity : it.savedQuantity,
          Dimension: isOverridden('Dimension') ? (it.incomingDimension || it.savedDimension) : it.savedDimension,
          Material: isOverridden('Material') ? (it.incomingMaterial || it.savedMaterial) : it.savedMaterial,
          Color: isOverridden('Color') ? (it.incomingColor || it.savedColor || it.color) : (it.savedColor || it.color),
          ColorImageUrl: isOverridden('Color') ? it.colorImageUrl : null,
          Remarks: it.incomingRemarks,
        });
      } else if (it.status === 'NEW_IN_PI') {
        newItems.push({
          itemCode: it.itemCode,
          itemName: it.itemName,
          Rate: it.incomingRate,
          Quantity: it.incomingQuantity,
          Dimension: it.incomingDimension,
          Material: it.incomingMaterial,
          Color: it.incomingColor,
          colorImageUrl: it.colorImageUrl,
          Remarks: it.incomingRemarks,
          factoryId: selectedFactoryId,
        });
      }
    });

    // If no overrides, new items, or removals exist (e.g. all items kept saved),
    // finalize cleanly without throwing error
    if (overrides.length === 0 && newItems.length === 0 && removedItemIds.length === 0) {
      showToast.success('Reconciliation completed. Saved specifications retained.');
      onReconciliationSuccess?.();
      onClose();
      return;
    }

    setIsApplying(true);
    try {
      await orderService.applyFactoryPIReconciliation(orderId, {
        overrides,
        newItems,
        removedItemIds,
        factoryId: selectedFactoryId,
      });

      showToast.success('Reconciliation applied successfully.');
      onReconciliationSuccess();
      onClose();
    } catch (err) {
      console.warn('Failed to apply reconciliation:', err);
      showToast.error(err?.message || 'Failed to update order items');
    } finally {
      setIsApplying(false);
    }
  };

  // Status Badge UI Renderer (1:1 parity with Web ERP)
  const renderStatusBadge = (status) => {
    let bg = '#ecfdf5';
    let text = '#059669';
    let label = 'Matched';

    switch (status) {
      case 'RESOLVED_KEPT':
        bg = '#ecfdf5';
        text = '#059669';
        label = 'Matched (Kept Saved)';
        break;
      case 'RESOLVED_OVERRIDE':
        bg = '#ecfdf5';
        text = '#059669';
        label = 'Matched (Override)';
        break;
      case 'MATCHED':
        bg = '#ecfdf5';
        text = '#059669';
        label = 'Matched';
        break;
      case 'RATE_DIFF':
        bg = '#fef3c7';
        text = '#d97706';
        label = 'Rate Changed';
        break;
      case 'QTY_DIFF':
        bg = '#e0f2fe';
        text = '#0284c7';
        label = 'Qty Changed';
        break;
      case 'COLOR_DIFF':
        bg = '#ffedd5';
        text = '#ea580c';
        label = 'Color Changed';
        break;
      case 'DIMENSION_DIFF':
      case 'SPEC_DIFF':
        bg = '#f3e8ff';
        text = '#9333ea';
        label = 'Dimension Changed';
        break;
      case 'MATERIAL_DIFF':
        bg = '#dbeafe';
        text = '#2563eb';
        label = 'Material Changed';
        break;
      case 'MULTIPLE_DIFF':
        bg = '#fce7f3';
        text = '#db2777';
        label = 'Multiple Changes';
        break;
      case 'NEW_IN_PI':
        bg = '#cffafe';
        text = '#0891b2';
        label = 'New in PI';
        break;
      case 'REMOVED_FROM_ORDER':
        bg = '#fee2e2';
        text = '#dc2626';
        label = 'Remove from Order';
        break;
      case 'MISSING_IN_PI':
        bg = '#fee2e2';
        text = '#ef4444';
        label = 'Missing in PI';
        break;
      default:
        bg = '#f1f5f9';
        text = '#64748b';
        label = status || 'Pending';
    }

    return (
      <View style={[styles.badgeContainer, { backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : bg }]}>
        <Text style={[styles.badgeText, { color: isDark ? '#ffffff' : text }]}>{label}</Text>
      </View>
    );
  };

  const headerTitleText = `${orderCode || ('SO-' + orderId)} > Reconcile PI`;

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
            backgroundColor: colors.background,
            paddingTop: insets.top,
          },
        ]}
      >
        <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} backgroundColor="transparent" translucent />

        {/* 1. Clean Top Header Bar */}
        <View
          style={[
            styles.headerBar,
            {
              backgroundColor: colors.surface,
              borderBottomColor: colors.border,
            },
          ]}
        >
          <TouchableOpacity onPress={onClose} style={styles.closeBtn} activeOpacity={0.7}>
            <MaterialCommunityIcons name="close" size={24} color={colors.text} />
          </TouchableOpacity>

          <Text style={[styles.headerTitle, { color: colors.text }]} numberOfLines={1}>
            {headerTitleText}
          </Text>
        </View>

        {/* 2. Top Controls: Factory Selection & File Upload Card */}
        <View style={[styles.topControlsCard, { backgroundColor: isDark ? colors.card : colors.surface, borderColor: colors.border }]}>
          {/* Factory Selector */}
          <AppDropdownInput
            label="Factory *"
            placeholder="Select factory..."
            options={factoryDropdownOptions}
            value={selectedFactoryId}
            onSelect={(val) => setSelectedFactoryId(val)}
            style={{ marginBottom: 10 }}
          />

          {/* File Status & Upload Trigger */}
          <View style={styles.uploadRow}>
            <View style={{ flex: 1, marginRight: 8 }}>
              {uploadedFile ? (
                <View style={[styles.savedFileChip, { backgroundColor: isDark ? 'rgba(16, 185, 129, 0.15)' : '#ecfdf5', borderColor: '#10b981' }]}>
                  <MaterialCommunityIcons name="file-outline" size={16} color="#10b981" style={{ marginRight: 6 }} />
                  <Text style={[styles.savedFileName, { color: colors.text }]} numberOfLines={1}>
                    {uploadedFile.name}
                  </Text>
                  <TouchableOpacity onPress={() => setUploadedFile(null)} activeOpacity={0.7}>
                    <MaterialCommunityIcons name="close-circle" size={16} color={colors.textSecondary} />
                  </TouchableOpacity>
                </View>
              ) : savedFileName ? (
                <View style={[styles.savedFileChip, { backgroundColor: isDark ? 'rgba(99, 102, 241, 0.15)' : '#eef2ff', borderColor: colors.primary }]}>
                  <MaterialCommunityIcons name="file-document-check" size={16} color={colors.primary} style={{ marginRight: 6 }} />
                  <TouchableOpacity
                    onPress={() => {
                      if (savedFileUrl) {
                        Linking.openURL(resolveMediaUrl(savedFileUrl)).catch(() => {
                          showToast.error('Unable to open document link');
                        });
                      }
                    }}
                    activeOpacity={savedFileUrl ? 0.7 : 1}
                    style={{ flex: 1 }}
                  >
                    <Text style={[styles.savedFileName, { color: colors.primary }]} numberOfLines={1}>
                      {savedFileName}
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity onPress={handlePickDocument} style={styles.replaceBtn} activeOpacity={0.7}>
                    <Text style={[styles.replaceBtnText, { color: colors.primary }]}>Change</Text>
                  </TouchableOpacity>
                </View>
              ) : (
                <TouchableOpacity
                  onPress={handlePickDocument}
                  style={[styles.pickFileBtn, { borderColor: colors.border, backgroundColor: isDark ? 'rgba(255,255,255,0.05)' : '#f8fafc' }]}
                  activeOpacity={0.7}
                >
                  <MaterialCommunityIcons name="upload" size={18} color={colors.textSecondary} style={{ marginRight: 6 }} />
                  <Text style={[styles.pickFileText, { color: colors.textSecondary }]}>
                    Choose PI File (Excel, PDF, Image)
                  </Text>
                </TouchableOpacity>
              )}
            </View>

            <TouchableOpacity
              onPress={handleStartReconciliation}
              disabled={isAnalyzing || !uploadedFile}
              style={[
                styles.reconcileBtn,
                {
                  backgroundColor: !uploadedFile || isAnalyzing ? (isDark ? '#334155' : '#cbd5e1') : colors.primary,
                },
              ]}
              activeOpacity={0.8}
            >
              {isAnalyzing ? (
                <ActivityIndicator size="small" color="#ffffff" />
              ) : (
                <Text style={styles.reconcileBtnText}>Reconcile PI</Text>
              )}
            </TouchableOpacity>
          </View>
        </View>

        {/* 3. Filter Segment Tabs (Consistent Primary Selection - Zero Orange) */}
        {reconciliationData && (
          <View style={styles.filterTabsWrapper}>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterTabsScroll}>
              <TouchableOpacity
                onPress={() => setActiveFilter('ALL')}
                style={[
                  styles.filterTabPill,
                  activeFilter === 'ALL' && [styles.filterTabPillActive, { backgroundColor: colors.primary }],
                  { borderColor: colors.border },
                ]}
                activeOpacity={0.7}
              >
                <Text style={[styles.filterTabPillText, { color: activeFilter === 'ALL' ? '#ffffff' : colors.textSecondary }]}>
                  {`All (${dynamicCounts.total})`}
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => setActiveFilter('MATCHED')}
                style={[
                  styles.filterTabPill,
                  activeFilter === 'MATCHED' && [styles.filterTabPillActive, { backgroundColor: colors.primary }],
                  { borderColor: colors.border },
                ]}
                activeOpacity={0.7}
              >
                <Text style={[styles.filterTabPillText, { color: activeFilter === 'MATCHED' ? '#ffffff' : colors.textSecondary }]}>
                  {`Matched (${dynamicCounts.matched})`}
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => setActiveFilter('UNMATCHED')}
                style={[
                  styles.filterTabPill,
                  activeFilter === 'UNMATCHED' && [styles.filterTabPillActive, { backgroundColor: colors.primary }],
                  { borderColor: colors.border },
                ]}
                activeOpacity={0.7}
              >
                <Text style={[styles.filterTabPillText, { color: activeFilter === 'UNMATCHED' ? '#ffffff' : colors.textSecondary }]}>
                  {`Unmatched (${dynamicCounts.unmatched})`}
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => setActiveFilter('MISSING')}
                style={[
                  styles.filterTabPill,
                  activeFilter === 'MISSING' && [styles.filterTabPillActive, { backgroundColor: colors.primary }],
                  { borderColor: colors.border },
                ]}
                activeOpacity={0.7}
              >
                <Text style={[styles.filterTabPillText, { color: activeFilter === 'MISSING' ? '#ffffff' : colors.textSecondary }]}>
                  {`Missing in PI (${dynamicCounts.missing})`}
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => setActiveFilter('NEW')}
                style={[
                  styles.filterTabPill,
                  activeFilter === 'NEW' && [styles.filterTabPillActive, { backgroundColor: colors.primary }],
                  { borderColor: colors.border },
                ]}
                activeOpacity={0.7}
              >
                <Text style={[styles.filterTabPillText, { color: activeFilter === 'NEW' ? '#ffffff' : colors.textSecondary }]}>
                  {`New Items (${dynamicCounts.newItems})`}
                </Text>
              </TouchableOpacity>
            </ScrollView>
          </View>
        )}

        {/* 4. Select All Bar */}
        {reconciliationData && displayedItems.length > 0 && (
          <View style={[styles.selectAllBar, { borderBottomColor: colors.border }]}>
            <TouchableOpacity onPress={handleToggleSelectAll} style={styles.selectAllToggle} activeOpacity={0.7}>
              <MaterialCommunityIcons
                name={
                  displayedItems.every((r, idx) => selectedRowKeys.includes(getRowKey(r, idx)))
                    ? 'checkbox-marked'
                    : selectedRowKeys.some((k) => displayedItems.map((r, idx) => getRowKey(r, idx)).includes(k))
                      ? 'minus-box'
                      : 'checkbox-blank-outline'
                }
                size={20}
                color={colors.primary}
              />
              <Text style={[styles.selectAllText, { color: colors.textSecondary }]}>
                {`Select visible (${displayedItems.length} records)`}
              </Text>
            </TouchableOpacity>
          </View>
        )}

        {/* 5. Main Reconciled Items Scroll View */}
        <ScrollView style={styles.itemsScroll} contentContainerStyle={styles.itemsScrollContent} showsVerticalScrollIndicator={false}>
          {isLoadingSaved ? (
            <View style={styles.centerContainer}>
              <ActivityIndicator size="large" color={colors.primary} />
              <Text style={[styles.loadingText, { color: colors.textSecondary }]}>
                Loading saved factory PI reconciliation...
              </Text>
            </View>
          ) : !reconciliationData ? (
            <View style={styles.emptyContainer}>
              <MaterialCommunityIcons name="file-sync-outline" size={54} color={colors.textTertiary} style={{ marginBottom: 12 }} />
              <Text style={[styles.emptyTitle, { color: colors.text }]}>
                {selectedFactoryId ? 'No Saved Reconciliation Found' : 'Select a Factory'}
              </Text>
              <Text style={[styles.emptySub, { color: colors.textSecondary }]}>
                {selectedFactoryId
                  ? 'Upload an Excel or PDF PI from this factory using the button above to run reconciliation.'
                  : 'Choose a factory above to view saved reconciliation or upload a new PI.'}
              </Text>
            </View>
          ) : displayedItems.length === 0 ? (
            <View style={styles.emptyContainer}>
              <MaterialCommunityIcons name="check-all" size={48} color="#10b981" style={{ marginBottom: 10 }} />
              <Text style={[styles.emptyTitle, { color: colors.text }]}>No Items In This Filter</Text>
              <Text style={[styles.emptySub, { color: colors.textSecondary }]}>
                All items have been reconciled or moved to another tab.
              </Text>
            </View>
          ) : (
            displayedItems.map((item, idx) => {
              const rowKey = getRowKey(item, idx);
              const isSelected = selectedRowKeys.includes(rowKey);
              const { isEffectiveMatched, effectiveStatus } = getRowEffectiveState(item, idx);
              const diffs = getItemDifferences(item);
              const isExpanded = expandedRowKeys.has(rowKey);
              const resolvedImageUrl = resolveMediaUrl(item.imageUrl || item.Item?.ImageUrl);

              return (
                <AppCard
                  key={rowKey}
                  style={[
                    styles.itemCard,
                    isSelected && { borderColor: colors.primary, borderWidth: 1.5 },
                  ]}
                >
                  <View style={styles.itemTopRow}>
                    {/* Checkbox */}
                    <TouchableOpacity
                      onPress={() => toggleRowSelection(rowKey)}
                      style={styles.checkboxTouch}
                      activeOpacity={0.7}
                    >
                      <MaterialCommunityIcons
                        name={isSelected ? 'checkbox-marked' : 'checkbox-blank-outline'}
                        size={22}
                        color={isSelected ? colors.primary : colors.textTertiary}
                      />
                    </TouchableOpacity>

                    {/* Thumbnail Image */}
                    <TouchableOpacity
                      onPress={() => resolvedImageUrl && setPreviewImageUrl(resolvedImageUrl)}
                      activeOpacity={resolvedImageUrl ? 0.8 : 1}
                      style={[
                        styles.thumbBox,
                        { backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : '#f1f5f9', borderColor: colors.border },
                      ]}
                    >
                      {resolvedImageUrl ? (
                        <Image source={{ uri: resolvedImageUrl }} style={styles.thumbImage} resizeMode="cover" />
                      ) : (
                        <MaterialCommunityIcons name="image-outline" size={20} color={colors.textTertiary} />
                      )}
                    </TouchableOpacity>

                    {/* Title & Code (Tapping card header toggles expansion) */}
                    <TouchableOpacity
                      onPress={() => toggleCardExpansion(rowKey)}
                      activeOpacity={0.7}
                      style={{ flex: 1, marginHorizontal: 8 }}
                    >
                      <Text style={[styles.itemTitle, { color: colors.text }]} numberOfLines={1}>
                        {item.itemName || item.itemCode || 'Order Item'}
                      </Text>
                      <Text style={[styles.itemCode, { color: colors.textSecondary }]} numberOfLines={1}>
                        {item.itemCode || '—'}
                      </Text>
                    </TouchableOpacity>

                    {/* Status Badge */}
                    <TouchableOpacity
                      onPress={() => toggleCardExpansion(rowKey)}
                      activeOpacity={0.7}
                      style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}
                    >
                      {renderStatusBadge(effectiveStatus)}
                    </TouchableOpacity>
                  </View>

                  {/* Specs & Pricing Comparison Grid */}
                  <TouchableOpacity
                    onPress={() => toggleCardExpansion(rowKey)}
                    activeOpacity={0.7}
                    style={[styles.specsGrid, { backgroundColor: isDark ? 'rgba(255,255,255,0.03)' : '#f8fafc', borderColor: colors.border }]}
                  >
                    {/* Rate Comparison */}
                    <View style={styles.specCol}>
                      <Text style={[styles.specColLabel, { color: colors.textTertiary }]}>Rate</Text>
                      <Text style={[styles.specColVal, { color: colors.text }]}>
                        {item.incomingRate !== undefined && item.incomingRate !== null
                          ? `${currencySymbol}${Number(item.incomingRate).toLocaleString('en-US', { minimumFractionDigits: 2 })}`
                          : `${currencySymbol}${Number(item.savedRate || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}`}
                      </Text>
                      {item.savedRate !== undefined && item.incomingRate !== undefined && Math.abs(Number(item.incomingRate) - Number(item.savedRate)) > 0.01 && (
                        <Text style={[styles.specColOldVal, { color: colors.textSecondary }]}>
                          {`Saved: ${currencySymbol}${Number(item.savedRate).toLocaleString('en-US', { minimumFractionDigits: 2 })}`}
                        </Text>
                      )}
                    </View>

                    {/* Qty Comparison */}
                    <View style={styles.specCol}>
                      <Text style={[styles.specColLabel, { color: colors.textTertiary }]}>Qty</Text>
                      <Text style={[styles.specColVal, { color: colors.text }]}>
                        {item.incomingQuantity !== undefined ? item.incomingQuantity : item.savedQuantity || 1}
                      </Text>
                      {item.savedQuantity !== undefined && item.incomingQuantity !== undefined && item.savedQuantity !== item.incomingQuantity && (
                        <Text style={[styles.specColOldVal, { color: colors.textSecondary }]}>
                          {`Saved: ${item.savedQuantity}`}
                        </Text>
                      )}
                    </View>

                    {/* Dimension */}
                    <View style={styles.specCol}>
                      <Text style={[styles.specColLabel, { color: colors.textTertiary }]}>Dimensions</Text>
                      <Text style={[styles.specColVal, { color: colors.text }]} numberOfLines={1}>
                        {item.incomingDimension || item.savedDimension || '—'}
                      </Text>
                    </View>

                    {/* Color */}
                    <View style={styles.specCol}>
                      <Text style={[styles.specColLabel, { color: colors.textTertiary }]}>Color</Text>
                      <Text style={[styles.specColVal, { color: colors.text }]} numberOfLines={1}>
                        {item.incomingColor || item.savedColor || item.color || '—'}
                      </Text>
                    </View>
                  </TouchableOpacity>

                  {/* Missing in PI Item Action: Remove from Order / Keep in Order */}
                  {item.status === 'MISSING_IN_PI' && (
                    <View style={[styles.inlineActionsRow, { marginTop: 8 }]}>
                      <TouchableOpacity
                        onPress={() => toggleRowSelection(rowKey)}
                        style={[
                          styles.inlineKeepSavedBtn,
                          {
                            borderColor: isSelected ? '#10b981' : '#ef4444',
                            backgroundColor: isSelected ? (isDark ? 'rgba(16,185,129,0.1)' : '#f0fdf4') : 'transparent',
                          },
                        ]}
                        activeOpacity={0.7}
                      >
                        <MaterialCommunityIcons
                          name={isSelected ? 'undo' : 'delete-outline'}
                          size={15}
                          color={isSelected ? '#10b981' : '#ef4444'}
                          style={{ marginRight: 4 }}
                        />
                        <Text style={[styles.inlineKeepSavedBtnText, { color: isSelected ? '#10b981' : '#ef4444' }]}>
                          {isSelected ? 'Keep in Order' : 'Remove from Order'}
                        </Text>
                      </TouchableOpacity>
                    </View>
                  )}

                  {/* Fully Matched Item: Tap to expand all matched specifications breakdown */}
                  {diffs.length === 0 && item.status !== 'MISSING_IN_PI' && item.status !== 'NEW_IN_PI' && (
                    !isExpanded ? (
                      <TouchableOpacity
                        onPress={() => toggleCardExpansion(rowKey)}
                        style={[
                          styles.diffCollapsedTrigger,
                          {
                            borderColor: isDark ? 'rgba(16, 185, 129, 0.35)' : '#d1fae5',
                            backgroundColor: isDark ? 'rgba(16, 185, 129, 0.08)' : '#f0fdf4',
                          },
                        ]}
                        activeOpacity={0.7}
                      >
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
                          <MaterialCommunityIcons name="check-circle-outline" size={16} color="#059669" />
                          <Text style={[styles.diffCollapsedCountText, { color: '#059669' }]}>
                            All Specifications Matched
                          </Text>
                        </View>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                          <Text style={[styles.diffCollapsedReviewText, { color: '#059669' }]}>Details</Text>
                          <MaterialCommunityIcons name="chevron-down" size={18} color="#059669" />
                        </View>
                      </TouchableOpacity>
                    ) : (
                      <View style={[styles.inlineDiffsBox, { borderColor: colors.border, backgroundColor: isDark ? 'rgba(255,255,255,0.02)' : '#ffffff' }]}>
                        <TouchableOpacity
                          onPress={() => toggleCardExpansion(rowKey)}
                          style={styles.inlineDiffsHeader}
                          activeOpacity={0.7}
                        >
                          <View style={{ flex: 1 }}>
                            <Text style={[styles.inlineDiffsTitle, { color: '#059669' }]}>
                              All Specifications Matched
                            </Text>
                            <Text style={[styles.inlineDiffsSubtitle, { color: colors.textSecondary }]}>
                              Factory PI matches saved order specifications
                            </Text>
                          </View>
                          <MaterialCommunityIcons name="chevron-up" size={20} color={colors.textSecondary} />
                        </TouchableOpacity>

                        <View style={{ marginTop: 6, gap: 6 }}>
                          <View style={styles.matchedDetailsRow}>
                            <Text style={[styles.matchedDetailLabel, { color: colors.textSecondary }]}>Rate:</Text>
                            <Text style={[styles.matchedDetailVal, { color: colors.text }]}>
                              {`${currencySymbol}${Number(item.savedRate || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })} = ${currencySymbol}${Number(item.incomingRate || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}`}
                            </Text>
                          </View>
                          <View style={styles.matchedDetailsRow}>
                            <Text style={[styles.matchedDetailLabel, { color: colors.textSecondary }]}>Quantity:</Text>
                            <Text style={[styles.matchedDetailVal, { color: colors.text }]}>
                              {`${item.savedQuantity ?? 0} = ${item.incomingQuantity ?? 0}`}
                            </Text>
                          </View>
                          <View style={styles.matchedDetailsRow}>
                            <Text style={[styles.matchedDetailLabel, { color: colors.textSecondary }]}>Dimension:</Text>
                            <Text style={[styles.matchedDetailVal, { color: colors.text }]}>
                              {item.incomingDimension || item.savedDimension || '—'}
                            </Text>
                          </View>
                          <View style={styles.matchedDetailsRow}>
                            <Text style={[styles.matchedDetailLabel, { color: colors.textSecondary }]}>Color:</Text>
                            <Text style={[styles.matchedDetailVal, { color: colors.text }]}>
                              {item.incomingColor || item.savedColor || item.color || '—'}
                            </Text>
                          </View>
                          {(item.incomingMaterial || item.savedMaterial) && (
                            <View style={styles.matchedDetailsRow}>
                              <Text style={[styles.matchedDetailLabel, { color: colors.textSecondary }]}>Material:</Text>
                              <Text style={[styles.matchedDetailVal, { color: colors.text }]}>
                                {item.incomingMaterial || item.savedMaterial}
                              </Text>
                            </View>
                          )}
                        </View>
                      </View>
                    )
                  )}

                  {/* Specification Differences Section: Collapsed Indicator vs Expanded List */}
                  {diffs.length > 0 && (
                    !isExpanded ? (
                      /* Collapsed View: Shows how many changes are detected with chevron to expand */
                      <TouchableOpacity
                        onPress={() => toggleCardExpansion(rowKey)}
                        style={[
                          styles.diffCollapsedTrigger,
                          {
                            borderColor: isDark ? 'rgba(99, 102, 241, 0.35)' : '#e0e7ff',
                            backgroundColor: isDark ? 'rgba(99, 102, 241, 0.08)' : '#f5f3ff',
                          },
                        ]}
                        activeOpacity={0.7}
                      >
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
                          <Text style={[styles.diffCollapsedCountText, { color: colors.primary }]}>
                            {`${diffs.length} ${diffs.length === 1 ? 'change' : 'changes'} detected`}
                          </Text>
                        </View>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                          <Text style={[styles.diffCollapsedReviewText, { color: colors.primary }]}>Review</Text>
                          <MaterialCommunityIcons name="chevron-down" size={18} color={colors.primary} />
                        </View>
                      </TouchableOpacity>
                    ) : (
                      /* Expanded View: Lists all differences with checkboxes and Keep Saved / Override buttons */
                      <View style={[styles.inlineDiffsBox, { borderColor: colors.border, backgroundColor: isDark ? 'rgba(255,255,255,0.02)' : '#ffffff' }]}>
                        <TouchableOpacity
                          onPress={() => toggleCardExpansion(rowKey)}
                          style={styles.inlineDiffsHeader}
                          activeOpacity={0.7}
                        >
                          <View style={{ flex: 1 }}>
                            <Text style={[styles.inlineDiffsTitle, { color: colors.text }]}>
                              {fieldResolutions[rowKey] ? 'Resolved Discrepancies' : 'Unmatched Discrepancies'}
                            </Text>
                            <Text style={[styles.inlineDiffsSubtitle, { color: colors.textSecondary }]}>
                              Select differences to override:
                            </Text>
                          </View>
                          <MaterialCommunityIcons name="chevron-up" size={20} color={colors.textSecondary} />
                        </TouchableOpacity>

                        {diffs.map((d) => {
                          const currentChecked = getCheckedDiffs(rowKey, diffs);
                          const isChecked = currentChecked.includes(d.field);

                          return (
                            <TouchableOpacity
                              key={d.field}
                              onPress={() => handleToggleDiffCheck(rowKey, d.field, !isChecked, diffs)}
                              style={[styles.inlineDiffRow, { borderBottomColor: colors.border }]}
                              activeOpacity={0.7}
                            >
                              <MaterialCommunityIcons
                                name={isChecked ? 'checkbox-marked' : 'checkbox-blank-outline'}
                                size={20}
                                color={isChecked ? colors.primary : colors.textTertiary}
                                style={{ marginRight: 8, marginTop: 2 }}
                              />

                              <View style={{ flex: 1 }}>
                                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                                  <Text style={[styles.inlineDiffField, { color: colors.text }]}>{d.label}</Text>
                                  {d.extra ? <Text style={styles.diffExtraBadge}>{d.extra}</Text> : null}
                                </View>
                                <View style={styles.diffComparison}>
                                  <Text style={[styles.diffValText, { color: colors.textSecondary }]}>
                                    {`Saved: ${d.saved}`}
                                  </Text>
                                  <MaterialCommunityIcons name="arrow-right" size={12} color={colors.textTertiary} style={{ marginHorizontal: 4 }} />
                                  <Text style={[styles.diffValText, { color: colors.primary, fontWeight: '700' }]}>
                                    {`Incoming: ${d.incoming}`}
                                  </Text>
                                </View>
                              </View>
                            </TouchableOpacity>
                          );
                        })}

                        {/* Inline Actions: Keep Saved vs Override (1:1 with Web ERP) */}
                        <View style={styles.inlineActionsRow}>
                          <TouchableOpacity
                            onPress={() => handleKeepSavedAll(rowKey, item)}
                            style={[styles.inlineKeepSavedBtn, { borderColor: '#10b981' }]}
                            activeOpacity={0.7}
                          >
                            <MaterialCommunityIcons name="check" size={15} color="#10b981" style={{ marginRight: 4 }} />
                            <Text style={[styles.inlineKeepSavedBtnText, { color: '#10b981' }]}>Keep Saved</Text>
                          </TouchableOpacity>

                          <TouchableOpacity
                            onPress={() => handleOverrideChecked(rowKey, item)}
                            style={[styles.inlineOverrideBtn, { backgroundColor: colors.primary }]}
                            activeOpacity={0.8}
                          >
                            <MaterialCommunityIcons name="swap-horizontal" size={15} color="#ffffff" style={{ marginRight: 4 }} />
                            <Text style={styles.inlineOverrideBtnText}>
                              {`Override (${getCheckedDiffs(rowKey, diffs).length})`}
                            </Text>
                          </TouchableOpacity>
                        </View>
                      </View>
                    )
                  )}
                </AppCard>
              );
            })
          )}
        </ScrollView>

        {/* 6. Clean Bottom Submission Dock */}
        {reconciliationData && (
          <View style={[styles.bottomDock, { backgroundColor: colors.surface, borderTopColor: colors.border, paddingBottom: Math.max(insets.bottom, 12) }]}>
            <View style={{ flex: 1, marginRight: 12 }}>
              <Text style={[styles.dockTitle, { color: colors.text }]}>
                {selectedRowKeys.length > 0
                  ? `${selectedRowKeys.length} items selected`
                  : `${Object.keys(fieldResolutions).length} items resolved`}
              </Text>
              <Text style={[styles.dockSub, { color: colors.textSecondary }]}>
                {selectedRowKeys.length > 0
                  ? 'to update, add, or remove from order'
                  : 'saved specifications retained'}
              </Text>
            </View>

            <TouchableOpacity onPress={onClose} style={[styles.dockCancelBtn, { borderColor: colors.border }]} activeOpacity={0.7}>
              <Text style={[styles.dockCancelText, { color: colors.textSecondary }]}>Cancel</Text>
            </TouchableOpacity>

            <AppButton
              title={isApplying ? 'Applying...' : 'Submit'}
              icon="check"
              onPress={handleApplyChanges}
              loading={isApplying}
              disabled={(selectedRowKeys.length === 0 && Object.keys(fieldResolutions).length === 0) || isApplying}
              style={{ minWidth: 110 }}
            />
          </View>
        )}

        {/* 7. Tap-to-Zoom Full-Screen Image Preview */}
        {previewImageUrl && (
          <ImagePreviewModal
            visible={Boolean(previewImageUrl)}
            onClose={() => setPreviewImageUrl(null)}
            imageUrl={previewImageUrl}
            title="Product Image"
          />
        )}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  headerBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 8,
  },
  headerTitle: {
    fontSize: 16,
    fontWeight: '700',
    letterSpacing: 0.3,
    flex: 1,
  },
  topControlsCard: {
    marginHorizontal: 12,
    marginTop: 10,
    marginBottom: 8,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  uploadRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  savedFileChip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 8,
    borderWidth: 1,
  },
  savedFileName: {
    fontSize: 12,
    fontWeight: '600',
  },
  replaceBtn: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    marginLeft: 6,
  },
  replaceBtnText: {
    fontSize: 11,
    fontWeight: '700',
  },
  pickFileBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderStyle: 'dashed',
  },
  pickFileText: {
    fontSize: 12,
    fontWeight: '500',
  },
  reconcileBtn: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: 100,
  },
  reconcileBtnText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '700',
  },
  filterTabsWrapper: {
    marginBottom: 6,
  },
  filterTabsScroll: {
    paddingHorizontal: 12,
    gap: 8,
  },
  filterTabPill: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    borderWidth: 1,
  },
  filterTabPillActive: {
    borderWidth: 0,
  },
  filterTabPillText: {
    fontSize: 12,
    fontWeight: '600',
  },
  selectAllBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  selectAllToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  selectAllText: {
    fontSize: 12,
    fontWeight: '600',
  },
  itemsScroll: {
    flex: 1,
  },
  itemsScrollContent: {
    padding: 12,
    paddingBottom: 24,
  },
  itemCard: {
    padding: 12,
    borderRadius: 12,
    marginBottom: 10,
  },
  itemTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
  },
  checkboxTouch: {
    marginRight: 8,
  },
  thumbBox: {
    width: 44,
    height: 44,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  thumbImage: {
    width: '100%',
    height: '100%',
  },
  itemTitle: {
    fontSize: 13,
    fontWeight: '700',
  },
  itemCode: {
    fontSize: 11,
    marginTop: 2,
  },
  badgeContainer: {
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 6,
  },
  badgeText: {
    fontSize: 10.5,
    fontWeight: '700',
  },
  specsGrid: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    padding: 8,
    borderRadius: 8,
    borderWidth: 1,
    marginTop: 2,
  },
  specCol: {
    flex: 1,
    paddingHorizontal: 2,
  },
  specColLabel: {
    fontSize: 9.5,
    fontWeight: '600',
    marginBottom: 2,
    textTransform: 'uppercase',
  },
  specColVal: {
    fontSize: 11.5,
    fontWeight: '700',
  },
  specColOldVal: {
    fontSize: 10,
    marginTop: 2,
    textDecorationLine: 'line-through',
  },
  diffCollapsedTrigger: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 8,
    borderWidth: 1,
    marginTop: 8,
  },
  diffCollapsedCountText: {
    fontSize: 12,
    fontWeight: '700',
  },
  diffCollapsedReviewText: {
    fontSize: 11.5,
    fontWeight: '700',
  },
  inlineDiffsBox: {
    marginTop: 10,
    padding: 10,
    borderRadius: 8,
    borderWidth: 1,
  },
  inlineDiffsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  inlineDiffsTitle: {
    fontSize: 12.5,
    fontWeight: '700',
  },
  inlineDiffsSubtitle: {
    fontSize: 10.5,
    marginTop: 1,
  },
  inlineDiffRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingVertical: 6,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  inlineDiffField: {
    fontSize: 12,
    fontWeight: '700',
  },
  diffExtraBadge: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#d97706',
  },
  diffComparison: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 2,
  },
  diffValText: {
    fontSize: 11,
  },
  matchedDetailsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 3,
  },
  matchedDetailLabel: {
    fontSize: 12,
  },
  matchedDetailVal: {
    fontSize: 12,
    fontWeight: '700',
  },
  inlineActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 10,
  },
  inlineKeepSavedBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 7,
    borderRadius: 6,
    borderWidth: 1.5,
    backgroundColor: 'transparent',
  },
  inlineKeepSavedBtnText: {
    fontSize: 12,
    fontWeight: '700',
  },
  inlineOverrideBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 7,
    borderRadius: 6,
  },
  inlineOverrideBtnText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '700',
  },
  centerContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 60,
  },
  loadingText: {
    marginTop: 12,
    fontSize: 13,
  },
  emptyContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 60,
    paddingHorizontal: 24,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '700',
    marginBottom: 6,
  },
  emptySub: {
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 18,
  },
  bottomDock: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingTop: 10,
    borderTopWidth: 1,
  },
  dockTitle: {
    fontSize: 13,
    fontWeight: '700',
  },
  dockSub: {
    fontSize: 11,
  },
  dockCancelBtn: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1,
    marginRight: 8,
  },
  dockCancelText: {
    fontSize: 13,
    fontWeight: '600',
  },
});
