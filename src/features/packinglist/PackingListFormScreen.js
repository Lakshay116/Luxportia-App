import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  Modal,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import * as DocumentPicker from 'expo-document-picker';
import { useAppTheme } from '../../theme/ThemeContext';
import AppCard from '../../common/components/AppCard';
import AppButton from '../../common/components/AppButton';
import AppTextInput from '../../common/components/AppTextInput';
import AppDropdownInput from '../../common/components/AppDropdownInput';
import AppStatusBadge from '../../common/components/AppStatusBadge';
import { showToast, showConfirm } from '../../common/components';
import PackingListItemCard from './PackingListItemCard';
import PackingListItemInfoSheet, { getReconciliationStatus } from './PackingListItemInfoSheet';
import PackingListOrderItemsModal from './PackingListOrderItemsModal';
import ReconciliationInspectorModal from './ReconciliationInspectorModal';
import packingListService from '../../api/packingListService';
import uploadService from '../../api/uploadService';
import factoryService from '../../api/factoryService';
import orderService from '../../api/orderService';
import * as FileSystem from 'expo-file-system/legacy';
import { resolveMediaUrl } from '../../api/apiClient';

/**
 * Mobile Packing List Form & Workspace Screen
 * 100% Web Parity:
 * 1. Create Packing List modal (Screenshot 1) with clean inputs, exact order, dynamic factory filtering.
 * 2. Created Packing List detail workspace (Screenshot 2) with PL-XX header, created on/by subtitle,
 *    top KPI cards on Info tab, Item Labels PDF download, delete button, Save Changes.
 * 3. Items tab with 'Order Items' button, Reconcile button, and modern clean item cards without icons.
 * 4. Order Items modal (Screenshot 3) showing order items with live match status.
 * 5. AI Reconciliation Inspector Modal with '(i)' button, Issues, Checks Passed, and [Match] button.
 * 6. Inline Order Item dropdown mapping on each line item.
 * 7. Full 1:1 normalized submission payload on Save Changes.
 */
export default function PackingListFormScreen({ route, navigation }) {
  const { colors, isDark } = useAppTheme();
  const packingListId = route.params?.packingListId;
  const isEdit = Boolean(packingListId);

  // Form State
  const [packingListName, setPackingListName] = useState('');
  const [selectedFactoryId, setSelectedFactoryId] = useState(null);
  const [selectedOrderId, setSelectedOrderId] = useState(null);
  const [uploadedDocumentUrl, setUploadedDocumentUrl] = useState('');
  const [selectedDocumentFile, setSelectedDocumentFile] = useState(null); // { uri, name, mimeType, size }
  const [headers, setHeaders] = useState([]);
  const [items, setItems] = useState([]);
  const [packingListDetails, setPackingListDetails] = useState(null);

  // Option lists
  const [factories, setFactories] = useState([]);
  const [orders, setOrders] = useState([]);
  const [factoryOrderItems, setFactoryOrderItems] = useState([]);

  // Loading & Action States
  const [initialLoading, setInitialLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [isExtracting, setIsExtracting] = useState(false);
  const [isReconciling, setIsReconciling] = useState(false);
  const [isDownloadingPdf, setIsDownloadingPdf] = useState(false);
  const [itemsSearchText, setItemsSearchText] = useState('');
  const [activeTab, setActiveTab] = useState('info'); // 'info' | 'items'
  const [extractionStatus, setExtractionStatus] = useState('');

  // Modals
  const [isOrderItemsModalVisible, setIsOrderItemsModalVisible] = useState(false);
  const [isInspectorModalVisible, setIsInspectorModalVisible] = useState(false);
  const [selectedInspectorItem, setSelectedInspectorItem] = useState(null);

  // Item Edit / Manual Add Modal
  const [editingItemModalVisible, setEditingItemModalVisible] = useState(false);
  const [editingItemData, setEditingItemData] = useState(null);
  const [errors, setErrors] = useState({});
  const [modalErrors, setModalErrors] = useState({});

  // Item Info Bottom Sheet Modal & Why Analysis
  const [selectedInfoItem, setSelectedInfoItem] = useState(null);
  const [isInfoSheetVisible, setIsInfoSheetVisible] = useState(false);

  // Multi-item selection for Bulk Approve (1:1 Web Parity)
  const [selectedItemKeys, setSelectedItemKeys] = useState([]);

  // Fetch Order Items for the active Order and Factory to feed inline item dropdowns
  const fetchFactoryOrderItems = useCallback(async (ordId, factId) => {
    const oId = ordId || selectedOrderId;
    const fId = factId || selectedFactoryId;
    if (!oId) {
      setFactoryOrderItems([]);
      return;
    }
    try {
      const data = await packingListService.getOrderItems({
        orderId: oId,
        factoryId: fId || '',
        packingListId: packingListId || '',
      });
      const list = Array.isArray(data) ? data : data?.data || [];
      setFactoryOrderItems(list);
    } catch (err) {
      console.warn('Note fetching factory order items:', err.message);
    }
  }, [selectedOrderId, selectedFactoryId, packingListId]);

  // 1. Fetch initial metadata (Factories, Orders, Packing List details if editing)
  const loadInitialData = useCallback(async () => {
    setInitialLoading(true);
    try {
      const [factoriesRes, ordersRes] = await Promise.all([
        factoryService.getAll(),
        orderService.getAll(),
      ]);

      const factoryList = Array.isArray(factoriesRes) ? factoriesRes : factoriesRes?.data || [];
      const orderList = Array.isArray(ordersRes) ? ordersRes : ordersRes?.data || [];
      setFactories(factoryList);
      setOrders(orderList);

      if (isEdit) {
        const plData = await packingListService.getById(packingListId);
        if (plData) {
          setPackingListDetails(plData);
          setPackingListName(plData.PackingListName || '');
          setSelectedFactoryId(plData.FactoryId ? String(plData.FactoryId) : null);
          setSelectedOrderId(plData.OrderId ? String(plData.OrderId) : null);
          setUploadedDocumentUrl(plData.PackingListUrl || '');
          setExtractionStatus(plData.ExtractionStatus || 'Pending');

          if (Array.isArray(plData.Headers) && plData.Headers.length > 0) {
            setHeaders(plData.Headers);
          } else if (Array.isArray(plData.Items) && plData.Items.length > 0) {
            const firstRaw = plData.Items[0].raw || plData.Items[0].RawData;
            if (firstRaw && typeof firstRaw === 'object' && Object.keys(firstRaw).length > 0) {
              setHeaders(Object.keys(firstRaw));
            }
          }

          const plItems = Array.isArray(plData.Items) ? plData.Items : [];
          setItems(
            plItems.map((it) => ({
              ...it,
              raw: it.raw || it.RawData || {},
              IsMatched: Boolean(it.IsMatched),
              Status: it.Status || 'Pending',
            }))
          );

          if (plData.OrderId) {
            fetchFactoryOrderItems(plData.OrderId, plData.FactoryId);
          }
        }
      }
    } catch (err) {
      console.warn('Error loading packing list data:', err);
      showToast.error(err.message || 'Failed to load initial data');
    } finally {
      setInitialLoading(false);
    }
  }, [isEdit, packingListId, fetchFactoryOrderItems]);

  useEffect(() => {
    loadInitialData();
  }, [loadInitialData]);

  // Auto-polling when background extraction is in progress (1:1 Web Parity)
  useEffect(() => {
    if (!isEdit || !packingListId) return;

    const isPendingExtraction =
      items.length === 0 &&
      (extractionStatus === 'Pending' || extractionStatus === 'In Progress' || extractionStatus === '');

    if (!isPendingExtraction) return;

    let isMounted = true;
    const interval = setInterval(async () => {
      try {
        const plData = await packingListService.getById(packingListId);
        if (!isMounted || !plData) return;

        const currentStatus = plData.ExtractionStatus;
        const plItems = Array.isArray(plData.Items) ? plData.Items : [];

        if (plItems.length > 0 || currentStatus === 'Extracted' || currentStatus === 'Completed') {
          setExtractionStatus('Extracted');
          if (Array.isArray(plData.Headers) && plData.Headers.length > 0) {
            setHeaders(plData.Headers);
          }
          setItems(
            plItems.map((it) => ({
              ...it,
              raw: it.raw || it.RawData || {},
              IsMatched: Boolean(it.IsMatched),
              Status: it.Status || 'Pending',
            }))
          );
          clearInterval(interval);
          showToast.success(`AI Extraction complete! ${plItems.length} items loaded.`);
          setActiveTab('items');
        } else if (currentStatus === 'Failed') {
          setExtractionStatus('Failed');
          clearInterval(interval);
          showToast.error('AI extraction failed to extract items from the document.');
        }
      } catch (err) {
        console.warn('PL background extraction polling note:', err.message);
      }
    }, 3000);

    return () => {
      isMounted = false;
      clearInterval(interval);
    };
  }, [isEdit, packingListId, items.length, extractionStatus]);

  // Selected Order Object
  const selectedOrder = useMemo(() => {
    return (
      orders.find((o) => String(o.OrderId) === String(selectedOrderId)) ||
      packingListDetails?.Order ||
      null
    );
  }, [orders, selectedOrderId, packingListDetails?.Order]);

  // Dynamic Factory Options (Exact Web Parity: Only factories of selected order)
  const availableFactories = useMemo(() => {
    if (!selectedOrderId || !selectedOrder) {
      return [];
    }

    const orderItems = selectedOrder.OrderItems || [];
    const factoryIdSet = new Set();
    const result = [];

    for (const item of orderItems) {
      const fId = item.FactoryId || item.Factory?.FactoryId;
      if (fId && !factoryIdSet.has(String(fId))) {
        factoryIdSet.add(String(fId));
        const matched = factories.find((f) => String(f.FactoryId) === String(fId));
        if (matched) {
          result.push(matched);
        } else if (item.Factory?.FactoryName) {
          result.push({ FactoryId: fId, FactoryName: item.Factory.FactoryName });
        }
      }
    }

    if (isEdit && selectedFactoryId && !factoryIdSet.has(String(selectedFactoryId))) {
      const editFactory = factories.find((f) => String(f.FactoryId) === String(selectedFactoryId));
      if (editFactory) {
        result.push(editFactory);
      } else if (packingListDetails?.Factory) {
        result.push(packingListDetails.Factory);
      }
    }

    return result;
  }, [selectedOrderId, selectedOrder, factories, isEdit, selectedFactoryId, packingListDetails?.Factory]);

  // Factory Options for Dropdown
  // Packing List Overall Status (Extracted -> Approved)
  const isAllApproved = useMemo(() => {
    return (
      String(packingListDetails?.Status || '').toLowerCase() === 'approved' ||
      (Array.isArray(items) && items.length > 0 && items.every((it) => String(it.Status || '').toLowerCase() === 'approved'))
    );
  }, [packingListDetails?.Status, items]);

  const plHeaderStatus = useMemo(() => {
    if (isAllApproved) return { label: 'Approved', type: 'success' };
    const st = extractionStatus || packingListDetails?.ExtractionStatus;
    if (st === 'Failed') return { label: 'Failed', type: 'error' };
    if (items.length > 0 || st === 'Extracted' || st === 'Completed') return { label: 'Extracted', type: 'info' };
    return { label: 'In Progress', type: 'warning' };
  }, [isAllApproved, extractionStatus, packingListDetails?.ExtractionStatus, items.length]);

  const factoryOptions = useMemo(() => {
    return availableFactories.map((f) => ({
      label: f.FactoryName,
      value: String(f.FactoryId),
    }));
  }, [availableFactories]);

  // Order Options for Dropdown
  const orderOptions = useMemo(() => {
    return orders.map((o) => {
      const code = o.OrderCode || `SO-${String(o.OrderId).padStart(4, '0')}`;
      const proj = o.ProjectName ? ` - ${o.ProjectName}` : '';
      return {
        label: `${code}${proj}`,
        value: String(o.OrderId),
      };
    });
  }, [orders]);

  // Selected Factory Object
  const selectedFactory = useMemo(() => {
    return (
      factories.find((f) => String(f.FactoryId) === String(selectedFactoryId)) ||
      packingListDetails?.Factory ||
      null
    );
  }, [factories, selectedFactoryId, packingListDetails?.Factory]);

  // Order Change Handler (1:1 Web Parity with CreatePackingListDrawer.js)
  const handleOrderChange = async (newOrderId) => {
    setSelectedOrderId(newOrderId);
    if (errors.orderId) {
      setErrors((prev) => ({ ...prev, orderId: null }));
    }

    let targetOrder = orders.find((o) => String(o.OrderId) === String(newOrderId));

    if (targetOrder && (!targetOrder.OrderItems || targetOrder.OrderItems.length === 0)) {
      try {
        const fullOrder = await orderService.getById(newOrderId);
        if (fullOrder && Array.isArray(fullOrder.OrderItems)) {
          targetOrder = fullOrder;
          setOrders((prev) =>
            prev.map((o) => (String(o.OrderId) === String(newOrderId) ? fullOrder : o))
          );
        }
      } catch (err) {
        console.warn('Note fetching full order items:', err.message);
      }
    }

    const orderItems = targetOrder?.OrderItems || [];
    const relatedFactoryIds = new Set(
      orderItems.map((item) => String(item.FactoryId || item.Factory?.FactoryId)).filter(Boolean)
    );

    let nextFactoryId = selectedFactoryId;
    if (selectedFactoryId && !relatedFactoryIds.has(String(selectedFactoryId))) {
      nextFactoryId = null;
      setSelectedFactoryId(null);
    }

    const matching = factories.filter((f) => relatedFactoryIds.has(String(f.FactoryId)));
    if (matching.length === 1) {
      nextFactoryId = String(matching[0].FactoryId);
      setSelectedFactoryId(nextFactoryId);
      if (errors.factoryId) {
        setErrors((prev) => ({ ...prev, factoryId: null }));
      }
    }

    fetchFactoryOrderItems(newOrderId, nextFactoryId);
  };

  // Order Items Options for Dropdown on Each Line Item (Exact 1:1 Web Parity)
  const orderItemsOptions = useMemo(() => {
    const otherItemsClaimedMap = new Map();
    items.forEach((it) => {
      if (it.OrderItemId) {
        otherItemsClaimedMap.set(String(it.OrderItemId), String(it.PackingListItemId || it.id));
      }
    });

    return factoryOrderItems.map((oi) => {
      const oiIdStr = String(oi.OrderItemId);
      const claimedByItem = otherItemsClaimedMap.get(oiIdStr);
      const isClaimedInOtherPL = Boolean(oi.IsMatchedInOtherPL);

      let labelSuffix = '';
      let isDisabled = false;

      if (claimedByItem) {
        labelSuffix = ' (Mapped in this PL)';
        isDisabled = true;
      } else if (isClaimedInOtherPL) {
        labelSuffix = ` (In ${oi.OtherPackingListName || 'another PL'})`;
        isDisabled = true;
      }

      return {
        value: oiIdStr,
        label: `${oi.ItemCode || 'No Code'}${oi.ItemName ? ` - ${oi.ItemName}` : ''}${labelSuffix}`,
        disabled: isDisabled,
        claimedByItem,
      };
    });
  }, [factoryOrderItems, items]);

  // Handle manual selection / unmapping from Order Item dropdown (1:1 Web Parity)
  const handleOrderItemMappingChange = (record, selectedOrderItemId) => {
    if (record.Status === 'Approved' || record.ContainerStatus === 'Allocated' || record.ContainerCode) {
      showToast.warning('Cannot change mapping: Item is approved or allocated to a container.');
      return;
    }
    const rowKey = record.PackingListItemId || record.id;

    setItems((prev) =>
      prev.map((it) => {
        const itKey = it.PackingListItemId || it.id;
        if (itKey === rowKey) {
          if (!selectedOrderItemId) {
            return {
              ...it,
              OrderItemId: null,
              IsMatched: false,
              MatchScore: 0,
              MatchReason: null,
              AiReason: null,
              MatchedItemCode: null,
              MatchedItemName: null,
              MatchedDimensions: null,
              MatchedColor: null,
              MatchedMaterial: null,
              MatchedQuantity: null,
            };
          }

          const matchedOI = factoryOrderItems.find(
            (oi) => String(oi.OrderItemId) === String(selectedOrderItemId)
          );

          return {
            ...it,
            OrderItemId: matchedOI ? matchedOI.OrderItemId : selectedOrderItemId,
            IsMatched: true,
            IsConfirmedMatch: true,
            UserConfirmedMatch: true,
            MatchScore: 100,
            MatchReason: 'Manually Matched',
            AiReason: matchedOI
              ? `Manually mapped to Order Item: ${matchedOI.ItemCode}${matchedOI.ItemName ? ` - ${matchedOI.ItemName}` : ''}`
              : 'Manually mapped to Order Item',
            MatchedItemCode: matchedOI?.ItemCode || it.ItemCode,
            MatchedItemName: matchedOI?.ItemName || it.ItemName,
            MatchedDimensions: matchedOI?.Dimensions || it.Dimensions,
            MatchedColor: matchedOI?.Color || it.Color,
            MatchedMaterial: matchedOI?.Material || it.Material,
            MatchedQuantity: matchedOI?.Quantity || it.Quantity,
          };
        }
        return it;
      })
    );
    showToast.success(selectedOrderItemId ? 'Order Item mapped' : 'Order Item unmapped');
  };

  // Convert Potential to Matched from Inspector Modal (1:1 Web Parity)
  const handleConfirmMatch = (record) => {
    if (!record) return;
    const isAllocated = Boolean(
      record.ContainerId ||
      record.ContainerItemId ||
      record.ContainerStatus === 'Allocated' ||
      record.ContainerStatus === 'Shipped' ||
      record.ContainerCode
    );
    if (record.Status === 'Approved' || isAllocated) {
      showToast.warning('Cannot change match: Item is approved or allocated to a container.');
      return;
    }
    const recordId = record.PackingListItemId || record.id;
    setItems((prev) =>
      prev.map((it) => {
        const itKey = it.PackingListItemId || it.id;
        if (itKey === recordId) {
          return {
            ...it,
            IsMatched: true,
            IsConfirmedMatch: true,
            UserConfirmedMatch: true,
            MatchReason: 'Manually Matched',
            Status: it.Status || 'Pending',
            MatchScore: it.MatchScore ? Math.max(Number(it.MatchScore), 90) : 100,
          };
        }
        return it;
      })
    );
    showToast.success('Converted Potential to Matched');
  };

  // 2. Document Picker (Pick Excel / PDF from phone storage)
  const handlePickDocument = async () => {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: [
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'application/vnd.ms-excel',
          'application/pdf',
          'image/*',
        ],
        copyToCacheDirectory: true,
      });

      if (!result.canceled && result.assets && result.assets.length > 0) {
        const file = result.assets[0];
        setSelectedDocumentFile({
          uri: file.uri,
          name: file.name,
          mimeType: file.mimeType || 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          size: file.size,
        });
        if (errors.document) {
          setErrors((prev) => ({ ...prev, document: null }));
        }
        showToast.success(`Selected "${file.name}"`);
      }
    } catch (err) {
      console.warn('Document picker error:', err);
      showToast.error('Failed to pick document');
    }
  };

  // 3. Document Extraction (Python Gemini Extractor)
  const handleExtractItems = async () => {
    if (!selectedDocumentFile && !uploadedDocumentUrl) {
      showToast.warning('Please select or upload a Packing List document first.');
      return;
    }

    let fileUriToExtract = selectedDocumentFile?.uri;
    let fileNameToExtract = selectedDocumentFile?.name;
    let mimeTypeToExtract = selectedDocumentFile?.mimeType;

    if (!fileUriToExtract && uploadedDocumentUrl) {
      try {
        const resolvedUrl = resolveMediaUrl(uploadedDocumentUrl);
        if (resolvedUrl) {
          const fileName =
            (typeof uploadedDocumentUrl === 'string'
              ? uploadedDocumentUrl.split('/').pop()?.split('?')[0]
              : 'document.xlsx') || 'document.xlsx';
          const localPath = `${FileSystem.cacheDirectory}${Date.now()}_${fileName}`;
          const downloadRes = await FileSystem.downloadAsync(resolvedUrl, localPath);
          if (downloadRes?.uri) {
            fileUriToExtract = downloadRes.uri;
            fileNameToExtract = fileName;
            mimeTypeToExtract = fileName.endsWith('.pdf')
              ? 'application/pdf'
              : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
          }
        }
      } catch (err) {
        console.warn('Failed to download document for re-extraction:', err.message);
      }
    }

    if (!fileUriToExtract) {
      showToast.warning('Please select or upload a Packing List document first.');
      return;
    }

    setIsExtracting(true);
    try {
      const res = await packingListService.extract(
        fileUriToExtract,
        fileNameToExtract,
        mimeTypeToExtract,
        selectedFactory?.FactoryName || ''
      );

      if (res && res.success && res.data) {
        const extracted = res.data;
        const extractedHeaders = Array.isArray(extracted.headers) ? extracted.headers : [];
        const extractedItems = Array.isArray(extracted.items) ? extracted.items : [];

        if (extractedItems.length === 0) {
          showToast.warning('No line items found in document. Existing items preserved.');
          return;
        }

        if (extractedHeaders.length > 0) {
          setHeaders(extractedHeaders);
        } else if (extractedItems.length > 0 && extractedItems[0].raw) {
          setHeaders(Object.keys(extractedItems[0].raw));
        }

        const mappedItems = extractedItems.map((it, idx) => ({
          PackingListItemId: `extracted_${Date.now()}_${idx}`,
          ItemCode: it.ItemCode || it.ModelNo || '',
          ItemName: it.ItemName || it.Description || '',
          ChineseName: it.ChineseName || '',
          ImageUrl: it.ImageUrl || '',
          Dimensions: it.Dimensions || '',
          Color: it.Color || '',
          Material: it.Material || '',
          CartoonQuantity: Number(it.CartoonQuantity || it.PackingCtns || 1),
          Quantity: Number(it.Quantity || 1),
          CBM: Number(it.CBM || 0),
          Weight: it.Weight ? Number(it.Weight) : null,
          CustomerTag: it.CustomerTag || '',
          HSNSACCode: it.HSNSACCode || '',
          raw: it.raw || {},
          IsMatched: false,
          MatchScore: null,
          MatchReason: null,
          AiReason: null,
          Status: 'Pending',
        }));

        setItems(mappedItems);

        if (!packingListName.trim() && extracted.packingListName) {
          setPackingListName(extracted.packingListName);
        }

        showToast.success(`Extracted ${mappedItems.length} items from Packing List!`);
        if (isEdit) {
          setActiveTab('items');
        }
      } else {
        throw new Error(res?.message || 'Extraction failed');
      }
    } catch (err) {
      console.warn('Extraction error:', err);
      showToast.error(err.message || 'Failed to extract items from document');
    } finally {
      setIsExtracting(false);
    }
  };

  // 4. On-Demand QC Order Reconciliation (1:1 Web Parity)
  const handleReconcile = async () => {
    if (items.length === 0) {
      showToast.warning('No items to reconcile. Please extract or add items first.');
      return;
    }

    if (!selectedOrderId) {
      showToast.warning('Please select an Order before reconciling.');
      return;
    }

    // Exclude items that are container-allocated, already approved, or already matched (1:1 Web Parity)
    const itemsToReconcile = items.filter(
      (it) =>
        !it.ContainerId &&
        !it.ContainerItemId &&
        it.ContainerStatus !== 'Allocated' &&
        it.ContainerStatus !== 'Shipped' &&
        !it.ContainerCode &&
        it.Status !== 'Approved' &&
        !it.IsMatched &&
        !it.OrderItemId
    );

    if (itemsToReconcile.length === 0) {
      showToast.info('All items are already matched or approved.');
      return;
    }

    // Collect OrderItemIds already claimed by matched or approved items in this packing list
    const claimedOrderItemIds = items
      .filter((it) => (it.IsMatched || it.Status === 'Approved') && it.OrderItemId)
      .map((it) => it.OrderItemId);

    setIsReconciling(true);
    try {
      const res = await packingListService.reconcile(
        itemsToReconcile,
        selectedFactoryId,
        selectedOrderId,
        claimedOrderItemIds,
        packingListId
      );

      if (res && res.success && res.data) {
        const reconciledList = res.data.items || [];
        const reconciledMap = new Map();
        reconciledList.forEach((r, idx) => {
          const key = r.PackingListItemId || r.id || `idx_${idx}`;
          reconciledMap.set(String(key), r);
        });

        setItems((prev) =>
          prev.map((it, idx) => {
            const isAllocated = Boolean(
              it.ContainerId ||
              it.ContainerItemId ||
              it.ContainerStatus === 'Allocated' ||
              it.ContainerStatus === 'Shipped' ||
              it.ContainerCode
            );

            // Protect container-allocated, approved, and already-matched items: do not re-check or overwrite
            if (isAllocated || it.Status === 'Approved' || (it.IsMatched && it.OrderItemId)) {
              return it;
            }

            const itKey = String(it.PackingListItemId || it.id || `idx_${idx}`);
            const rec = reconciledMap.get(itKey);
            if (rec) {
              return {
                ...it,
                ...rec,
                IsMatched: Boolean(rec.IsMatched),
                Status: (rec.Status === 'Approved' || it.Status === 'Approved' || isAllocated) ? 'Approved' : 'Pending',
              };
            }
            return it;
          })
        );

        const newlyMatchedCount = reconciledList.filter((i) => i.IsMatched).length;
        showToast.success(res.message || `Reconciliation complete! ${newlyMatchedCount} items matched.`);
      } else {
        throw new Error(res?.message || 'Reconciliation failed');
      }
    } catch (err) {
      console.warn('Reconciliation error:', err);
      showToast.error(err.message || 'Failed to reconcile items');
    } finally {
      setIsReconciling(false);
    }
  };

  // 5. Item Labels PDF Download Action
  const handleDownloadCartonLabelsPdf = async () => {
    if (!items || items.length === 0) {
      showToast.warning('No items found in this packing list to generate carton labels.');
      return;
    }

    setIsDownloadingPdf(true);
    try {
      const filename = `Carton_Labels_PL_${packingListId || 'Export'}.pdf`;
      await packingListService.downloadCartonLabelsPdf(packingListId, filename);
      showToast.success('Carton labels PDF generated successfully!');
    } catch (err) {
      console.warn('Carton labels PDF error:', err);
      showToast.error(err.message || 'Failed to generate carton labels PDF');
    } finally {
      setIsDownloadingPdf(false);
    }
  };

  // 6. Manual Status Toggle (Matched <-> Pending)
  const handleToggleMatch = (itemToToggle) => {
    const targetKey = itemToToggle.PackingListItemId || itemToToggle.id;
    setItems((prev) =>
      prev.map((it) => {
        const key = it.PackingListItemId || it.id;
        if (key === targetKey) {
          const newMatched = !it.IsMatched;
          return {
            ...it,
            IsMatched: newMatched,
            MatchScore: newMatched ? 100 : null,
            MatchReason: newMatched ? 'Matched (Manual)' : 'Pending (Manual)',
            AiReason: newMatched ? 'Manually verified as Matched.' : 'Marked as Pending for review.',
          };
        }
        return it;
      })
    );
  };

  // 7. Delete Line Item
  const handleDeleteItem = (itemToDelete) => {
    const targetKey = itemToDelete.PackingListItemId || itemToDelete.id;
    setItems((prev) => prev.filter((it) => (it.PackingListItemId || it.id) !== targetKey));
    showToast.info('Item removed');
  };

  // Selection & Bulk Approve Handlers (Exact 1:1 Web Parity)
  const handleToggleSelectItem = (it) => {
    const key = String(it.PackingListItemId || it.id);
    const isInContainer =
      it.ContainerStatus === 'Allocated' ||
      it.ContainerStatus === 'Shipped' ||
      Boolean(it.ContainerCode);
    if (isInContainer) return;

    setSelectedItemKeys((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const handleToggleSelectAll = () => {
    const selectableKeys = items
      .filter(
        (it) =>
          !(
            it.ContainerStatus === 'Allocated' ||
            it.ContainerStatus === 'Shipped' ||
            Boolean(it.ContainerCode)
          )
      )
      .map((it) => String(it.PackingListItemId || it.id));

    if (selectedItemKeys.length === selectableKeys.length && selectableKeys.length > 0) {
      setSelectedItemKeys([]);
    } else {
      setSelectedItemKeys(selectableKeys);
    }
  };

  const handleBulkApprove = async () => {
    if (selectedItemKeys.length === 0) return;

    const selectedKeySet = new Set(selectedItemKeys.map(String));
    const currentFactoryContext = {
      FactoryId: selectedFactoryId || packingListDetails?.FactoryId,
      FactoryName: factoryName,
    };
    const matchedItems = items.filter((it) => {
      const itKey = String(it.PackingListItemId || it.id);
      return selectedKeySet.has(itKey) && getReconciliationStatus(it, currentFactoryContext) === 'Matched';
    });

    if (matchedItems.length === 0) {
      showToast.warning('Only strictly Matched items can be approved (confirm Potential matches first)');
      return;
    }

    const persistedIds = matchedItems
      .map((it) => Number(it.PackingListItemId))
      .filter((id) => Number.isFinite(id) && id > 0);

    if (persistedIds.length > 0) {
      try {
        await packingListService.bulkApprove(persistedIds);
      } catch (err) {
        showToast.error(err?.message || 'Failed to approve selected items');
        return;
      }
    }

    const approvedKeySet = new Set(matchedItems.map((it) => String(it.PackingListItemId || it.id)));
    setItems((prev) =>
      prev.map((it) => {
        const itKey = String(it.PackingListItemId || it.id);
        if (approvedKeySet.has(itKey)) {
          return {
            ...it,
            Status: 'Approved',
          };
        }
        return it;
      })
    );

    const nonMatchedCount = selectedItemKeys.length - matchedItems.length;
    if (nonMatchedCount > 0) {
      showToast.success(`Approved ${matchedItems.length} matched item(s)! (${nonMatchedCount} non-matched skipped)`);
    } else {
      showToast.success(`Approved ${matchedItems.length} matched item(s)!`);
    }

    setSelectedItemKeys([]);
  };

  // 8. Open Edit / Add Item Modal
  const handleOpenEditItem = (item) => {
    setEditingItemData(
      item
        ? { ...item }
        : {
          PackingListItemId: `manual_${Date.now()}`,
          ItemCode: '',
          ItemName: '',
          ChineseName: '',
          Dimensions: '',
          Color: '',
          Material: '',
          CartoonQuantity: '1',
          Quantity: '1',
          CBM: '0',
          Weight: '0',
          IsMatched: false,
        }
    );
    setModalErrors({});
    setEditingItemModalVisible(true);
  };

  const handleSaveModalItem = () => {
    if (!editingItemData?.ItemCode?.trim()) {
      setModalErrors({ itemCode: 'Please enter an Item Code / Model No' });
      return;
    }
    setModalErrors({});

    const payload = {
      ...editingItemData,
      CartoonQuantity: Number(editingItemData.CartoonQuantity || 1),
      Quantity: Number(editingItemData.Quantity || 1),
      CBM: Number(editingItemData.CBM || 0),
      Weight: Number(editingItemData.Weight || 0),
    };

    const targetKey = payload.PackingListItemId;
    const exists = items.some((it) => (it.PackingListItemId || it.id) === targetKey);

    if (exists) {
      setItems((prev) => prev.map((it) => ((it.PackingListItemId || it.id) === targetKey ? payload : it)));
    } else {
      setItems((prev) => [payload, ...prev]);
    }

    setEditingItemModalVisible(false);
    showToast.success('Item updated');
  };

  // 9. Delete Packing List with Confirmation
  const handleDeletePackingList = () => {
    showConfirm.delete({
      title: 'Delete Packing List',
      message: `Are you sure you want to delete "${packingListName || 'this packing list'}"? This action cannot be undone.`,
      confirmText: 'Delete',
      cancelText: 'Cancel',
      onConfirm: async () => {
        try {
          await packingListService.delete(packingListId);
          showToast.success('Packing list deleted successfully');
          navigation.goBack();
        } catch (err) {
          showToast.error(err.message || 'Failed to delete packing list');
        }
      },
    });
  };

  // 10. Save / Submit Packing List with 1:1 Payload Parity
  const handleSavePackingList = async () => {
    const errs = {};
    if (!packingListName.trim()) {
      errs.packingListName = 'Please enter packing list name';
    }
    if (!selectedOrderId) {
      errs.orderId = 'Please select an order';
    }
    if (!selectedFactoryId) {
      errs.factoryId = 'Please select factory supplier';
    }
    if (!isEdit && !selectedDocumentFile && !uploadedDocumentUrl) {
      errs.document = 'Please upload a packing list document';
    }

    if (Object.keys(errs).length > 0) {
      setErrors(errs);
      if (activeTab !== 'info') setActiveTab('info');
      return;
    }
    setErrors({});

    setIsSaving(true);
    try {
      if (!isEdit) {
        if (selectedDocumentFile?.uri) {
          const formData = new FormData();
          formData.append('PackingListName', packingListName.trim());
          formData.append('OrderId', String(selectedOrderId));
          formData.append('FactoryId', String(selectedFactoryId));

          const cleanUri =
            Platform.OS === 'android'
              ? selectedDocumentFile.uri
              : selectedDocumentFile.uri.replace('file://', '');

          formData.append('file', {
            uri: cleanUri,
            name: selectedDocumentFile.name || 'packing_list.xlsx',
            type:
              selectedDocumentFile.mimeType ||
              'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          });

          await packingListService.create(formData);
        } else {
          await packingListService.create({
            PackingListName: packingListName.trim(),
            OrderId: selectedOrderId,
            FactoryId: selectedFactoryId,
          });
        }

        showToast.success('Packing list created successfully!');
        navigation.goBack();
        return;
      } else {
        let finalDocUrl = uploadedDocumentUrl || null;
        if (selectedDocumentFile?.uri) {
          const uploadedUrl = await uploadService.uploadFile(
            selectedDocumentFile.uri,
            selectedDocumentFile.name,
            selectedDocumentFile.mimeType || 'application/octet-stream',
            'packing-lists'
          );
          if (!uploadedUrl) {
            throw new Error('Failed to upload replacement packing list document');
          }
          finalDocUrl = uploadedUrl;
          setUploadedDocumentUrl(uploadedUrl);
        }

        const currentFactoryContext = {
          FactoryId: selectedFactoryId || packingListDetails?.FactoryId,
          FactoryName: factoryName,
        };

        // 1:1 Web Parity Payload Normalization
        const normalizedItems = items.map((it) => {
          const isAllocated = Boolean(
            it.ContainerId ||
            it.ContainerItemId ||
            it.ContainerStatus === 'Allocated' ||
            it.ContainerStatus === 'Shipped' ||
            it.ContainerCode
          );
          const isConfirmed =
            it.IsConfirmedMatch ||
            it.UserConfirmedMatch ||
            it.MatchReason === 'Manually Matched' ||
            it.MatchReason === 'Matched (Manual)' ||
            it.MatchReason === 'Matched (Confirmed)';
          const reconStatus = getReconciliationStatus(it, currentFactoryContext);
          const parsedCtns = parseInt(it.CartoonQuantity ?? it.PackingCtns ?? 0, 10);
          const parsedQty = parseInt(it.Quantity ?? 0, 10);
          const parsedWeight = it.Weight !== undefined && it.Weight !== null && it.Weight !== '' ? parseFloat(it.Weight) : null;
          const parsedCbm = it.CBM !== undefined && it.CBM !== null && it.CBM !== '' ? parseFloat(it.CBM) : 0;

          return {
            ...it,
            PackingListItemId: it.PackingListItemId || it.id,
            OrderItemId: it.OrderItemId || null,
            ItemCode: it.ItemCode || it.ModelNo || '',
            ItemName: it.ItemName || it.Description || null,
            CartoonQuantity: Number.isFinite(parsedCtns) ? parsedCtns : 0,
            Quantity: Number.isFinite(parsedQty) ? parsedQty : 0,
            Dimensions: it.Dimensions || it.Dimension || null,
            Weight: Number.isFinite(parsedWeight) ? parsedWeight : null,
            CBM: Number.isFinite(parsedCbm) ? parsedCbm : 0,
            IsMatched: isAllocated ? true : Boolean(it.IsMatched),
            MatchReason: isAllocated
              ? (it.MatchReason || 'Manually Matched')
              : (isConfirmed
                ? 'Manually Matched'
                : (reconStatus === 'Potential' ? 'Potential' : (it.MatchReason || (it.IsMatched ? 'Matched' : 'Unmatched')))),
            Status: (it.Status === 'Approved' || isAllocated) ? 'Approved' : 'Pending',
            raw: it.raw || it.RawData || {},
          };
        });

        const payload = {
          PackingListName: packingListName.trim(),
          OrderId: selectedOrderId,
          FactoryId: selectedFactoryId,
          PackingListUrl: finalDocUrl,
          headers,
          items: normalizedItems,
        };

        await packingListService.update(packingListId, payload);
        showToast.success('Packing list updated successfully!');
      }

      navigation.goBack();
    } catch (err) {
      console.warn('Save packing list error:', err);
      showToast.error(err.message || 'Failed to save packing list');
    } finally {
      setIsSaving(false);
    }
  };

  // Filtered Line Items by search
  const filteredItems = items.filter((it) => {
    if (!itemsSearchText.trim()) return true;
    const q = itemsSearchText.toLowerCase().trim();
    const code = (it.ItemCode || it.ModelNo || it.raw?.['Item No.'] || '').toLowerCase();
    const name = (it.ItemName || it.Description || it.raw?.['Description'] || '').toLowerCase();
    const pi = (it.raw?.['PI No.'] || it.PINo || '').toLowerCase();
    const dim = (it.Dimensions || '').toLowerCase();
    const tag = (it.CustomerTag || '').toLowerCase();
    return code.includes(q) || name.includes(q) || pi.includes(q) || dim.includes(q) || tag.includes(q);
  });

  // Top KPI Card derived data
  const orderNo =
    packingListDetails?.Order?.OrderCode ||
    selectedOrder?.OrderCode ||
    (selectedOrderId ? `SO-${String(selectedOrderId).padStart(4, '0')}` : '—');
  const projectName =
    packingListDetails?.Order?.ProjectName || selectedOrder?.ProjectName || '—';
  const customerName =
    packingListDetails?.Order?.Customer?.CustomerName ||
    selectedOrder?.Customer?.CustomerName ||
    '—';
  const architectName =
    packingListDetails?.Order?.Architect?.Name ||
    selectedOrder?.Architect?.Name ||
    '—';
  const factoryName =
    packingListDetails?.Factory?.FactoryName ||
    selectedFactory?.FactoryName ||
    '—';

  // Subtitle date & creator
  const rawCreatedDate = packingListDetails?.CreatedDate || packingListDetails?.createdAt;
  const createdOnDate = rawCreatedDate
    ? new Date(rawCreatedDate).toLocaleDateString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    })
    : '—';
  const createdByName =
    packingListDetails?.CreatedBy ||
    packingListDetails?.User?.UserName ||
    '—';

  if (initialLoading) {
    return (
      <View style={[styles.centerContainer, { backgroundColor: colors.background }]}>
        <ActivityIndicator size="large" color={colors.primary} />
        <Text style={[styles.loadingText, { color: colors.textSecondary }]}>
          Loading Packing List...
        </Text>
      </View>
    );
  }

  return (
    <SafeAreaView edges={['top']} style={[styles.safeArea, { backgroundColor: colors.background }]}>
      {/* 1. SCREEN HEADER */}
      {!isEdit ? (
        // CREATE MODE HEADER: Matches Screenshot 1 (Close icon + Create Packing List)
        <View
          style={[
            styles.createNavBar,
            {
              backgroundColor: isDark ? colors.surface : '#ffffff',
              borderBottomColor: colors.border,
            },
          ]}
        >
          <TouchableOpacity
            onPress={() => navigation.goBack()}
            style={styles.navCloseBtn}
            activeOpacity={0.7}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <MaterialCommunityIcons name="close" size={24} color={colors.text} />
          </TouchableOpacity>
          <Text style={[styles.createNavTitle, { color: colors.text }]}>
            Create Packing List
          </Text>
          <View style={{ width: 32 }} />
        </View>
      ) : (
        // DETAIL / EDIT MODE HEADER: Matches Screenshot 2 (Back arrow + PL-XX + Actions)
        <View
          style={[
            styles.detailNavBar,
            {
              backgroundColor: isDark ? colors.surface : '#ffffff',
              borderBottomColor: colors.border,
            },
          ]}
        >
          <View style={styles.detailNavLeft}>
            <TouchableOpacity
              onPress={() => navigation.goBack()}
              style={styles.detailBackBtn}
              activeOpacity={0.7}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            >
              <MaterialCommunityIcons name="arrow-left" size={22} color={colors.text} />
            </TouchableOpacity>

            <View style={styles.detailNavTitles}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Text style={[styles.detailTitleText, { color: colors.text }]} numberOfLines={1}>
                  {`PL-${String(packingListId).padStart(2, '0')}`}
                </Text>
                <AppStatusBadge label={plHeaderStatus.label} type={plHeaderStatus.type} />
              </View>
              <Text style={[styles.detailSubtitleText, { color: colors.textSecondary }]} numberOfLines={1}>
                {`Created on ${createdOnDate} · Created by ${createdByName}`}
              </Text>
            </View>
          </View>

          {/* Header Right Actions: Item Labels PDF, Delete, Save Changes */}
          <View style={styles.detailNavRight}>
            <TouchableOpacity
              onPress={handleDownloadCartonLabelsPdf}
              disabled={isDownloadingPdf}
              style={[
                styles.actionPillBtn,
                {
                  backgroundColor: isDark ? colors.surface : '#ffffff',
                },
              ]}
              activeOpacity={0.7}
            >
              {isDownloadingPdf ? (
                <ActivityIndicator size="small" color={colors.primary} />
              ) : (
                <>
                  <MaterialCommunityIcons name="download" size={36} color={colors.primary} />
                  {/* <Text style={[styles.actionPillText, { color: colors.text }]}>
                  Item Labels
                  </Text> */}
                </>
              )}
            </TouchableOpacity>

            <TouchableOpacity
              onPress={handleDeletePackingList}
              style={[styles.deleteIconBtn, { backgroundColor: isDark ? 'rgba(239, 68, 68, 0.15)' : '#fee2e2' }]}
              activeOpacity={0.7}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            >
              <MaterialCommunityIcons name="delete-outline" size={20} color="#ef4444" />
            </TouchableOpacity>
          </View>
        </View>
      )}

      {/* 2. BI-SEGMENT TAB BAR (Only in Edit Mode: Info | Items) */}
      {isEdit && (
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
              style={[
                styles.tabLabel,
                {
                  color: activeTab === 'info' ? colors.primary : colors.textSecondary,
                  fontWeight: activeTab === 'info' ? '700' : '500',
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
              style={[
                styles.tabLabel,
                {
                  color: activeTab === 'items' ? colors.primary : colors.textSecondary,
                  fontWeight: activeTab === 'items' ? '700' : '500',
                },
              ]}
            >
              Items
            </Text>
            <View
              style={[
                styles.tabBadge,
                {
                  backgroundColor: isDark
                    ? 'rgba(99, 102, 241, 0.2)'
                    : '#ede9fe',
                },
              ]}
            >
              <Text style={[styles.tabBadgeText, { color: '#6366f1' }]}>
                {items.length}
              </Text>
            </View>
          </TouchableOpacity>
        </View>
      )}

      {/* 3. MAIN CONTENT CONTAINER */}
      <View style={styles.contentContainer}>
        {/* TAB 1: INFO TAB */}
        {(!isEdit || activeTab === 'info') && (
          <ScrollView
            style={{ flex: 1 }}
            contentContainerStyle={styles.listContent}
            showsVerticalScrollIndicator={false}
          >
            {/* Top KPI Cards (Screenshot 2 Parity) */}
            {isEdit && (
              <AppCard style={styles.kpiCard}>
                <View style={styles.kpiGrid}>
                  <View style={styles.kpiCol}>
                    <Text style={[styles.kpiLabel, { color: colors.textTertiary }]}>
                      ORDER NO
                    </Text>
                    <Text style={[styles.kpiVal, { color: colors.text }]} numberOfLines={1}>
                      {orderNo}
                    </Text>
                  </View>

                  <View style={styles.kpiCol}>
                    <Text style={[styles.kpiLabel, { color: colors.textTertiary }]}>
                      PROJECT NAME
                    </Text>
                    <Text style={[styles.kpiVal, { color: colors.text }]} numberOfLines={1}>
                      {projectName}
                    </Text>
                  </View>

                  <View style={styles.kpiCol}>
                    <Text style={[styles.kpiLabel, { color: colors.textTertiary }]}>
                      CUSTOMER
                    </Text>
                    <Text style={[styles.kpiVal, { color: colors.text }]} numberOfLines={1}>
                      {customerName}
                    </Text>
                  </View>

                  <View style={styles.kpiCol}>
                    <Text style={[styles.kpiLabel, { color: colors.textTertiary }]}>
                      ARCHITECT
                    </Text>
                    <Text style={[styles.kpiVal, { color: colors.text }]} numberOfLines={1}>
                      {architectName}
                    </Text>
                  </View>

                  <View style={styles.kpiCol}>
                    <Text style={[styles.kpiLabel, { color: colors.textTertiary }]}>
                      FACTORY
                    </Text>
                    <Text style={[styles.kpiVal, { color: colors.text }]} numberOfLines={1}>
                      {factoryName}
                    </Text>
                  </View>
                </View>
              </AppCard>
            )}

            {/* Form Inputs (Screenshot 1: Exact Sequence & Clean Styling) */}
            <AppCard style={styles.formCard}>
              {/* Field 1: Packing List Name (Mandatory) */}
              <AppTextInput
                label="Packing List Name *"
                placeholder="e.g. Batch A – Living Room Manifest"
                value={packingListName}
                onChangeText={(val) => {
                  setPackingListName(val);
                  if (errors.packingListName) {
                    setErrors((prev) => ({ ...prev, packingListName: null }));
                  }
                }}
                error={errors.packingListName}
              />

              {/* Field 2: Order (Mandatory, 2nd Input) */}
              <AppDropdownInput
                label="Order *"
                placeholder="Select order..."
                value={selectedOrderId}
                onSelect={isEdit ? () => { } : handleOrderChange}
                options={orderOptions}
                error={errors.orderId}
                searchable={true}
                disabled={isEdit}
              />
              {isEdit && (
                <Text style={[styles.lockedNote, { color: colors.textTertiary }]}>
                  Order is authoritatively linked and locked.
                </Text>
              )}

              {/* Field 3: Factory (Mandatory, Dynamically Filtered by Order) */}
              <AppDropdownInput
                label="Factory *"
                placeholder={
                  !selectedOrderId
                    ? 'Please select order first...'
                    : 'Select factory...'
                }
                value={selectedFactoryId}
                onSelect={
                  isEdit
                    ? () => { }
                    : (val) => {
                      setSelectedFactoryId(val);
                      if (errors.factoryId) {
                        setErrors((prev) => ({ ...prev, factoryId: null }));
                      }
                    }
                }
                options={factoryOptions}
                error={errors.factoryId}
                searchable={true}
                disabled={isEdit || !selectedOrderId}
              />
              {isEdit && (
                <Text style={[styles.lockedNote, { color: colors.textTertiary }]}>
                  Factory is authoritatively linked and locked.
                </Text>
              )}

              {/* Field 4: Upload Packing List (Button styled like Ant Design 'Click to Upload') */}
              <View style={styles.uploadSection}>
                <Text style={[styles.uploadLabel, { color: colors.text }]}>
                  Upload Packing List <Text style={{ color: '#ef4444' }}>*</Text>
                </Text>

                <TouchableOpacity
                  onPress={handlePickDocument}
                  style={[
                    styles.uploadBtn,
                    {
                      borderColor: errors.document ? '#ef4444' : colors.border,
                      backgroundColor: isDark ? 'rgba(255, 255, 255, 0.03)' : '#ffffff',
                    },
                  ]}
                  activeOpacity={0.7}
                >
                  <MaterialCommunityIcons name="file-upload-outline" size={18} color={colors.text} />
                  <Text style={[styles.uploadBtnText, { color: colors.text }]}>
                    Click to Upload
                  </Text>
                </TouchableOpacity>

                {errors.document && (
                  <Text style={styles.errorText}>{errors.document}</Text>
                )}

                {/* Display File Pill if Selected or Uploaded */}
                {(selectedDocumentFile || uploadedDocumentUrl) && (
                  <View
                    style={[
                      styles.filePill,
                      {
                        backgroundColor: isDark ? 'rgba(255, 255, 255, 0.06)' : '#f1f5f9',
                        borderColor: colors.border,
                      },
                    ]}
                  >
                    <MaterialCommunityIcons name="file-excel-outline" size={18} color="#10b981" />
                    <Text style={[styles.filePillText, { color: colors.text }]} numberOfLines={1}>
                      {selectedDocumentFile?.name ||
                        (typeof uploadedDocumentUrl === 'string'
                          ? uploadedDocumentUrl.split('/').pop()?.split('?')[0]
                          : 'packing_list.xlsx')}
                    </Text>
                    {selectedDocumentFile && (
                      <TouchableOpacity
                        onPress={() => setSelectedDocumentFile(null)}
                        style={{ padding: 2 }}
                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      >
                        <MaterialCommunityIcons name="close-circle" size={18} color={colors.textTertiary} />
                      </TouchableOpacity>
                    )}
                  </View>
                )}
              </View>
            </AppCard>
          </ScrollView>
        )}

        {/* TAB 2: ITEMS TAB (Screenshot 2 Parity) */}
        {isEdit && activeTab === 'items' && (
          <FlatList
            style={{ flex: 1 }}
            data={filteredItems}
            keyExtractor={(item, idx) => String(item.PackingListItemId || item.id || `it-${idx}`)}
            renderItem={({ item }) => (
              <PackingListItemCard
                item={item}
                factoryId={selectedFactoryId || packingListDetails?.FactoryId}
                factoryName={factoryName}
                orderItemsOptions={orderItemsOptions}
                onOrderItemChange={handleOrderItemMappingChange}
                onOpenInspector={(it) => {
                  setSelectedInspectorItem({
                    ...it,
                    FactoryId: it.FactoryId || selectedFactoryId || packingListDetails?.FactoryId,
                    FactoryName: it.FactoryName || factoryName,
                  });
                  setIsInspectorModalVisible(true);
                }}
                selectable={true}
                isSelected={selectedItemKeys.includes(String(item.PackingListItemId || item.id))}
                onToggleSelect={handleToggleSelectItem}
                onPress={(it) => {
                  setSelectedInfoItem({
                    ...it,
                    FactoryId: it.FactoryId || selectedFactoryId || packingListDetails?.FactoryId,
                    FactoryName: it.FactoryName || factoryName,
                  });
                  setIsInfoSheetVisible(true);
                }}
                onToggleMatch={handleToggleMatch}
                onEdit={handleOpenEditItem}
                onDelete={handleDeleteItem}
              />
            )}
            contentContainerStyle={styles.listContent}
            ListHeaderComponent={
              <View style={styles.itemsHeaderContainer}>
                {/* Header Row: Title + Count Badge + Search Bar */}
                <View style={styles.itemsSubHeaderRow}>
                  <View style={styles.itemsTitleBadgeRow}>
                    <Text style={[styles.itemsTitleText, { color: colors.text }]}>
                      Packing List Items
                    </Text>
                    <View
                      style={[
                        styles.itemsCountBadge,
                        {
                          backgroundColor: isDark ? 'rgba(255, 255, 255, 0.08)' : '#f1f5f9',
                          borderColor: colors.border,
                        },
                      ]}
                    >
                      <Text style={[styles.itemsCountBadgeText, { color: colors.textSecondary }]}>
                        {`${items.length} items`}
                      </Text>
                    </View>
                  </View>

                  {/* Buttons: Order Items & Reconcile */}
                  <View style={styles.itemsActionsRight}>
                    <TouchableOpacity
                      onPress={() => setIsOrderItemsModalVisible(true)}
                      style={[
                        styles.orderItemsBtn,
                        {
                          borderColor: colors.border,
                          backgroundColor: isDark ? colors.surface : '#ffffff',
                        },
                      ]}
                      activeOpacity={0.7}
                    >
                      <Text style={[styles.orderItemsBtnText, { color: colors.text }]}>
                        Order Items
                      </Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      onPress={handleReconcile}
                      disabled={isReconciling || items.length === 0}
                      style={[
                        styles.reconcileBtn,
                        {
                          backgroundColor:
                            isReconciling || items.length === 0
                              ? colors.border
                              : '#0284c7',
                          opacity: items.length === 0 ? 0.6 : 1,
                        },
                      ]}
                      activeOpacity={0.8}
                    >
                      {isReconciling ? (
                        <ActivityIndicator size="small" color="#ffffff" />
                      ) : (
                        <>
                          <MaterialCommunityIcons name="lightning-bolt" size={16} color="#ffffff" />
                          <Text style={styles.reconcileBtnText}>Reconcile</Text>
                        </>
                      )}
                    </TouchableOpacity>
                  </View>
                </View>

                {/* Search Bar Input */}
                <View style={{ marginTop: 8 }}>
                  <AppTextInput
                    placeholder="Search SKU, HSN, dimension, tag..."
                    icon="magnify"
                    value={itemsSearchText}
                    onChangeText={setItemsSearchText}
                    style={{ marginBottom: 0 }}
                  />
                </View>

                {/* Bulk Approve / Selection Bar */}
                {items.length > 0 && (
                  <View style={styles.selectionBar}>
                    <TouchableOpacity
                      onPress={handleToggleSelectAll}
                      style={styles.selectAllToggle}
                      activeOpacity={0.7}
                    >
                      <MaterialCommunityIcons
                        name={
                          selectedItemKeys.length > 0 &&
                            selectedItemKeys.length >=
                            items.filter(
                              (it) =>
                                !(
                                  it.ContainerStatus === 'Allocated' ||
                                  it.ContainerStatus === 'Shipped' ||
                                  Boolean(it.ContainerCode)
                                )
                            ).length
                            ? 'checkbox-marked'
                            : selectedItemKeys.length > 0
                              ? 'minus-box'
                              : 'checkbox-blank-outline'
                        }
                        size={18}
                        color={selectedItemKeys.length > 0 ? colors.primary : colors.textTertiary}
                      />
                      <Text style={[styles.selectAllText, { color: colors.textSecondary }]}>
                        {selectedItemKeys.length > 0
                          ? `${selectedItemKeys.length} selected`
                          : 'Select All'}
                      </Text>
                    </TouchableOpacity>

                    {selectedItemKeys.length > 0 && (
                      <TouchableOpacity
                        onPress={handleBulkApprove}
                        style={[styles.bulkApproveBtn, { backgroundColor: '#059669' }]}
                        activeOpacity={0.8}
                      >
                        <MaterialCommunityIcons name="check-circle-outline" size={15} color="#ffffff" />
                        <Text style={styles.bulkApproveBtnText}>
                          Approve ({selectedItemKeys.length})
                        </Text>
                      </TouchableOpacity>
                    )}
                  </View>
                )}
              </View>
            }
            ListEmptyComponent={
              <View style={styles.emptyItemsBox}>
                <MaterialCommunityIcons
                  name="package-variant-closed"
                  size={40}
                  color={colors.textTertiary}
                  style={{ marginBottom: 6, opacity: 0.6 }}
                />
                <Text style={[styles.emptyItemsTitle, { color: colors.text }]}>
                  No Items Found
                </Text>
                <Text style={[styles.emptyItemsSubtitle, { color: colors.textSecondary }]}>
                  {itemsSearchText
                    ? 'No line items match your search keyword.'
                    : 'Extract line items with AI from the attached document or add them manually.'}
                </Text>
              </View>
            }
          />
        )}
      </View>

      {/* 4. FIXED BOTTOM ACTION DOCK (Screenshot 1: Cancel & Submit | Screenshot 2: Save Changes) */}
      <View
        style={[
          styles.bottomDock,
          {
            backgroundColor: isDark ? colors.surface : '#ffffff',
            borderTopColor: colors.border,
          },
        ]}
      >
        {!isEdit ? (
          <View style={styles.createDockRow}>
            <View style={{ flex: 1, marginRight: 8 }}>
              <AppButton
                title="Cancel"
                variant="outline"
                onPress={() => navigation.goBack()}
              />
            </View>
            <View style={{ flex: 1, marginLeft: 8 }}>
              <AppButton
                title="Submit"
                variant="primary"
                onPress={handleSavePackingList}
                loading={isSaving}
              />
            </View>
          </View>
        ) : (
          <AppButton
            title="Save Changes"
            variant="primary"
            onPress={handleSavePackingList}
            loading={isSaving}
            style={{ width: '100%' }}
          />
        )}
      </View>

      {/* 5. ORDER ITEMS MODAL (Screenshot 3 Parity) */}
      {isOrderItemsModalVisible && (
        <PackingListOrderItemsModal
          visible={isOrderItemsModalVisible}
          onClose={() => setIsOrderItemsModalVisible(false)}
          orderId={selectedOrderId}
          factoryId={selectedFactoryId}
          packingListId={packingListId}
          orderCode={orderNo}
          factoryName={factoryName}
          existingPLItems={items}
        />
      )}

      {/* 6. AI RECONCILIATION INSPECTOR MODAL (User Screenshot Parity) */}
      {isInspectorModalVisible && selectedInspectorItem && (
        <ReconciliationInspectorModal
          visible={isInspectorModalVisible}
          onClose={() => {
            setIsInspectorModalVisible(false);
            setSelectedInspectorItem(null);
          }}
          item={selectedInspectorItem}
          factoryId={selectedFactoryId || packingListDetails?.FactoryId}
          factoryName={factoryName}
          onConfirmMatch={handleConfirmMatch}
        />
      )}

      {/* 7. MANUAL EDIT / ADD ITEM MODAL */}
      {editingItemModalVisible && (
        <Modal
          visible={editingItemModalVisible}
          transparent
          animationType="fade"
          onRequestClose={() => setEditingItemModalVisible(false)}
        >
          <View style={styles.modalBackdrop}>
            <View
              style={[
                styles.modalCard,
                {
                  backgroundColor: isDark ? colors.surface : '#ffffff',
                  borderColor: colors.border,
                },
              ]}
            >
              <View style={styles.modalHeader}>
                <Text style={[styles.modalTitle, { color: colors.text }]}>
                  {editingItemData?.ItemCode ? 'Edit Line Item' : 'Add Manual Line Item'}
                </Text>
                <TouchableOpacity onPress={() => setEditingItemModalVisible(false)}>
                  <MaterialCommunityIcons name="close" size={22} color={colors.textSecondary} />
                </TouchableOpacity>
              </View>

              <ScrollView style={{ maxHeight: 420 }} showsVerticalScrollIndicator={false}>
                <AppTextInput
                  label="Item Code / Model No *"
                  value={editingItemData?.ItemCode}
                  onChangeText={(val) => {
                    setEditingItemData((p) => ({ ...p, ItemCode: val }));
                    if (modalErrors.itemCode) {
                      setModalErrors((prev) => ({ ...prev, itemCode: null }));
                    }
                  }}
                  error={modalErrors.itemCode}
                  placeholder="e.g. CH-8812"
                />

                <AppTextInput
                  label="Item Name / Description"
                  value={editingItemData?.ItemName}
                  onChangeText={(val) => setEditingItemData((p) => ({ ...p, ItemName: val }))}
                  placeholder="e.g. Modern Dining Chair"
                />

                <View style={styles.modalTwoCol}>
                  <View style={{ flex: 1, marginRight: 6 }}>
                    <AppTextInput
                      label="Cartons"
                      value={String(editingItemData?.CartoonQuantity || '1')}
                      onChangeText={(val) => setEditingItemData((p) => ({ ...p, CartoonQuantity: val }))}
                      keyboardType="numeric"
                    />
                  </View>
                  <View style={{ flex: 1, marginLeft: 6 }}>
                    <AppTextInput
                      label="Quantity (pcs)"
                      value={String(editingItemData?.Quantity || '1')}
                      onChangeText={(val) => setEditingItemData((p) => ({ ...p, Quantity: val }))}
                      keyboardType="numeric"
                    />
                  </View>
                </View>

                <View style={styles.modalTwoCol}>
                  <View style={{ flex: 1, marginRight: 6 }}>
                    <AppTextInput
                      label="CBM (m³)"
                      value={String(editingItemData?.CBM || '0')}
                      onChangeText={(val) => setEditingItemData((p) => ({ ...p, CBM: val }))}
                      keyboardType="decimal-pad"
                    />
                  </View>
                  <View style={{ flex: 1, marginLeft: 6 }}>
                    <AppTextInput
                      label="Weight (kg)"
                      value={String(editingItemData?.Weight || '0')}
                      onChangeText={(val) => setEditingItemData((p) => ({ ...p, Weight: val }))}
                      keyboardType="decimal-pad"
                    />
                  </View>
                </View>

                <AppTextInput
                  label="Dimensions"
                  value={editingItemData?.Dimensions}
                  onChangeText={(val) => setEditingItemData((p) => ({ ...p, Dimensions: val }))}
                  placeholder="e.g. 560*580*820mm"
                />
              </ScrollView>

              <View style={styles.modalFooter}>
                <TouchableOpacity
                  onPress={() => setEditingItemModalVisible(false)}
                  style={[styles.modalCancelBtn, { borderColor: colors.border }]}
                >
                  <Text style={[styles.modalCancelText, { color: colors.textSecondary }]}>
                    Cancel
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  onPress={handleSaveModalItem}
                  style={[styles.modalConfirmBtn, { backgroundColor: colors.primary }]}
                >
                  <Text style={styles.modalConfirmText}>Save Item</Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </Modal>
      )}

      {/* 8. ITEM INFO BOTTOM SHEET MODAL */}
      {isInfoSheetVisible && selectedInfoItem && (
        <PackingListItemInfoSheet
          visible={isInfoSheetVisible}
          onClose={() => {
            setIsInfoSheetVisible(false);
            setSelectedInfoItem(null);
          }}
          item={selectedInfoItem}
          factoryId={selectedFactoryId || packingListDetails?.FactoryId}
          factoryName={factoryName}
          onConfirmMatch={handleConfirmMatch}
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
  },
  centerContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  loadingText: {
    marginTop: 12,
    fontSize: 13,
    fontFamily: 'Inter-Regular',
  },
  // CREATE MODE NAVBAR (Screenshot 1)
  createNavBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
  },
  navCloseBtn: {
    padding: 4,
  },
  createNavTitle: {
    fontSize: 16,
    fontFamily: 'Inter-Bold',
  },
  // DETAIL MODE NAVBAR (Screenshot 2)
  detailNavBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
  detailNavLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    marginRight: 8,
  },
  detailBackBtn: {
    padding: 4,
    marginRight: 10,
  },
  detailNavTitles: {
    flex: 1,
  },
  detailTitleText: {
    fontSize: 17,
    fontFamily: 'Inter-Bold',
  },
  detailSubtitleText: {
    fontSize: 11,
    fontFamily: 'Inter-Regular',
    marginTop: 1,
  },
  detailNavRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  actionPillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 6,

    gap: 5,
  },
  actionPillText: {
    fontSize: 12,
    fontFamily: 'Inter-SemiBold',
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
    paddingHorizontal: 8,
  },
  segmentTab: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    gap: 6,
  },
  tabLabel: {
    fontSize: 13.5,
    fontFamily: 'Inter-SemiBold',
  },
  tabBadge: {
    paddingHorizontal: 7,
    paddingVertical: 1.5,
    borderRadius: 10,
  },
  tabBadgeText: {
    fontSize: 11,
    fontFamily: 'Inter-Bold',
  },
  contentContainer: {
    flex: 1,
  },
  lockedNote: {
    fontSize: 11,
    fontFamily: 'Inter-Regular',
    marginTop: -4,
    marginBottom: 6,
  },
  listContent: {
    padding: 14,
    paddingBottom: 40,
  },
  // TOP KPI CARDS (Screenshot 2)
  kpiCard: {
    borderRadius: 10,
    padding: 12,
    marginBottom: 12,
  },
  kpiGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    rowGap: 10,
  },
  kpiCol: {
    width: '48%',
  },
  kpiLabel: {
    fontSize: 10,
    fontFamily: 'Inter-SemiBold',
    letterSpacing: 0.4,
    marginBottom: 2,
  },
  kpiVal: {
    fontSize: 13,
    fontFamily: 'Inter-Bold',
  },
  formCard: {
    borderRadius: 10,
    padding: 14,
    gap: 12,
    marginBottom: 12,
  },
  uploadSection: {
    gap: 6,
  },
  uploadLabel: {
    fontSize: 13,
    fontFamily: 'Inter-Medium',
  },
  uploadBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 8,
    borderWidth: 1,
    borderStyle: 'dashed',
    gap: 6,
  },
  uploadBtnText: {
    fontSize: 13,
    fontFamily: 'Inter-SemiBold',
  },
  errorText: {
    fontSize: 11,
    color: '#ef4444',
    fontFamily: 'Inter-Regular',
  },
  filePill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 6,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 8,
    marginTop: 4,
  },
  filePillText: {
    flex: 1,
    fontSize: 12,
    fontFamily: 'Inter-Medium',
  },
  reExtractBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 9,
    borderRadius: 8,
    gap: 6,
    marginTop: 6,
  },
  reExtractBtnText: {
    color: '#ffffff',
    fontSize: 12.5,
    fontFamily: 'Inter-Bold',
  },
  // ITEMS TAB SUBHEADER (Screenshot 2)
  itemsHeaderContainer: {
    marginBottom: 10,
  },
  itemsSubHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 8,
  },
  itemsTitleBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  itemsTitleText: {
    fontSize: 15,
    fontFamily: 'Inter-Bold',
  },
  itemsCountBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
  },
  itemsCountBadgeText: {
    fontSize: 11,
    fontFamily: 'Inter-SemiBold',
  },
  itemsActionsRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  orderItemsBtn: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
    borderWidth: 1,
  },
  orderItemsBtnText: {
    fontSize: 12.5,
    fontFamily: 'Inter-SemiBold',
  },
  reconcileBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
    gap: 4,
  },
  reconcileBtnText: {
    color: '#ffffff',
    fontSize: 12.5,
    fontFamily: 'Inter-Bold',
  },
  selectionBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 2,
    paddingVertical: 4,
    marginTop: 6,
  },
  selectAllToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  selectAllText: {
    fontSize: 12.5,
    fontFamily: 'Inter-Regular',
  },
  bulkApproveBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 6,
    gap: 4,
  },
  bulkApproveBtnText: {
    color: '#ffffff',
    fontSize: 11.5,
    fontFamily: 'Inter-Bold',
  },
  emptyItemsBox: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 60,
    paddingHorizontal: 20,
  },
  emptyItemsTitle: {
    fontSize: 15,
    fontFamily: 'Inter-Bold',
    marginBottom: 4,
  },
  emptyItemsSubtitle: {
    fontSize: 12.5,
    fontFamily: 'Inter-Regular',
    textAlign: 'center',
  },
  bottomDock: {
    padding: 14,
    borderTopWidth: 1,
  },
  createDockRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'center',
    padding: 16,
  },
  modalCard: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 16,
    maxHeight: '85%',
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  modalTitle: {
    fontSize: 16,
    fontFamily: 'Inter-Bold',
  },
  modalTwoCol: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  modalFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 10,
    marginTop: 14,
  },
  modalCancelBtn: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1,
  },
  modalCancelText: {
    fontSize: 13,
    fontFamily: 'Inter-Medium',
  },
  modalConfirmBtn: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 8,
  },
  modalConfirmText: {
    color: '#ffffff',
    fontSize: 13,
    fontFamily: 'Inter-Bold',
  },
});
