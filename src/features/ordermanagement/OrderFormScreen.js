import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  FlatList,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  StatusBar,
  Modal,
  Platform,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAppTheme } from '../../theme/ThemeContext';
import AppButton from '../../common/components/AppButton';
import AppTextInput from '../../common/components/AppTextInput';
import AppDropdownInput from '../../common/components/AppDropdownInput';
import AppCard from '../../common/components/AppCard';
import AppStatusBadge from '../../common/components/AppStatusBadge';
import AppAttachmentInput from '../../common/components/AppAttachmentInput';
import { showToast, showConfirm } from '../../common/components';

import OrderItemCard from './OrderItemCard';
import NewOrderItemCard from './NewOrderItemCard';
import OrderFinancialSummarySheet from './OrderFinancialSummarySheet';
import OrderQCPhotosModal, { resolveOrderStatus } from './OrderQCPhotosModal';
import ImportPIModal from './ImportPIModal';
import ExportPlacementOrderModal from './ExportPlacementOrderModal';
import ExportFactoryPIBottomSheet from './ExportFactoryPIBottomSheet';
import OrderPaymentsWorkspace from './OrderPaymentsWorkspace';
import ReconcileFactoryPIModal from './ReconcileFactoryPIModal';
import { resolveOrderItemCbm } from '../../utils/cbmHelper';

import orderService from '../../api/orderService';
import itemService from '../../api/itemService';
import factoryService from '../../api/factoryService';
import customerService from '../../api/customerService';
import architectService from '../../api/architectService';
import colorService from '../../api/colorService';
import authService from '../../api/authService';
import apiClient from '../../api/apiClient';
import { getFormPermissions } from '../../utils/permissions';
import { exportReportToCSV } from '../../utils/exportHelper';
import { formatAddress } from '../../utils/addressHelper';
import { getCurrencySymbol } from '../../utils/currencyHelper';

export const parseNormalizedDimensionKey = (l, w, h, dimStr) => {
  const numL = l !== null && l !== undefined && l !== '' ? Number(l) : null;
  const numW = w !== null && w !== undefined && w !== '' ? Number(w) : null;
  const numH = h !== null && h !== undefined && h !== '' ? Number(h) : null;
  if ((numL !== null && !isNaN(numL)) || (numW !== null && !isNaN(numW)) || (numH !== null && !isNaN(numH))) {
    const arr = [numL, numW, numH].filter((n) => n !== null && !isNaN(n) && n > 0).map((n) => Math.round(n * 100) / 100);
    if (arr.length > 0) {
      return arr.sort((a, b) => a - b).join('*');
    }
  }
  const cleanStr = String(dimStr || '');
  const matches = (cleanStr.match(/\d+(?:\.\d+)?/g) || []).map(Number).filter((n) => !isNaN(n) && n > 0).slice(0, 3).map((n) => Math.round(n * 100) / 100).sort((a, b) => a - b);
  return matches.length > 0 ? matches.join('*') : '';
};

const isOrderGeneralAttachment = (a) => {
  if (!a) return false;
  if (a.Type) return a.Type === 'ORDER_ATTACHMENT';
  if (a.OrderItemId || a.ItemId) return false;
  if (a.AiInsight?.type === 'FACTORY_PI_RECONCILIATION') return false;
  if (a.AiInsight?.type === 'CONTAINER_LOADING') return false;
  if (a.AiInsight?.type === 'QC_INSPECTION' || a.AiInsight?.status) return false;
  const url = String(a.FileUrl || a.url || '');
  if (url.includes('/qc/') || url.includes('/loading/') || url.includes('capturedAt=')) return false;
  if (/^page_[0-9]+_img_/.test(a.FileName || '')) return false;
  return true;
};

export default function OrderFormScreen({ route, navigation }) {
  const { colors, isDark } = useAppTheme();
  const insets = useSafeAreaInsets();
  const itemsFlatListRef = useRef(null);

  const orderId = route.params?.orderId || route.params?.order?.OrderId || null;
  const isCreate = !orderId;
  const initialOrder = route.params?.order || null;

  const [currentUser, setCurrentUser] = useState(null);
  const [loading, setLoading] = useState(Boolean(orderId && !initialOrder));
  const [loadingItems, setLoadingItems] = useState(Boolean(orderId));
  const [saving, setSaving] = useState(false);
  const [actionLoading, setActionLoading] = useState(false);

  // Tabs: 'info' | 'items' (2 Tabs layout)
  const [activeTab, setActiveTab] = useState('info');

  // Form Fields - Instantly pre-hydrated from route.params.order (0ms initial render!)
  const [order, setOrder] = useState(initialOrder);
  const [customerId, setCustomerId] = useState(initialOrder?.CustomerId || null);
  const [architectId, setArchitectId] = useState(initialOrder?.ArchitectId || null);
  const [projectName, setProjectName] = useState(initialOrder?.ProjectName || '');
  const [serviceChargePercent, setServiceChargePercent] = useState(
    initialOrder?.ServiceChargePercent !== undefined && initialOrder?.ServiceChargePercent !== null
      ? String(initialOrder.ServiceChargePercent)
      : '5.0'
  );
  const [logisticChargePercent, setLogisticChargePercent] = useState(
    initialOrder?.LogisticChargePercent !== undefined && initialOrder?.LogisticChargePercent !== null
      ? String(initialOrder.LogisticChargePercent)
      : '25.0'
  );
  const [exchangeRate, setExchangeRate] = useState(
    initialOrder?.ExchangeRate !== undefined && initialOrder?.ExchangeRate !== null
      ? String(initialOrder.ExchangeRate)
      : ''
  );
  const [currencyRates, setCurrencyRates] = useState(
    initialOrder?.CurrencyRates && typeof initialOrder.CurrencyRates === 'object'
      ? initialOrder.CurrencyRates
      : {}
  );
  const [perCbmLogisticRate, setPerCbmLogisticRate] = useState(
    initialOrder?.PerCbmLogisticRate !== undefined && initialOrder?.PerCbmLogisticRate !== null
      ? String(initialOrder.PerCbmLogisticRate)
      : ''
  );
  const [orderStatus, setOrderStatus] = useState(initialOrder?.OrderStatus || 'Draft');
  const [remarks, setRemarks] = useState(initialOrder?.Remarks || '');
  const [attachmentsValue, setAttachmentsValue] = useState(
    Array.isArray(initialOrder?.Attachments)
      ? initialOrder.Attachments.filter(isOrderGeneralAttachment).map((a) => a.FileUrl || a.url).filter(Boolean).join(',')
      : ''
  );
  const [isRoundOff, setIsRoundOff] = useState(false);
  const [errors, setErrors] = useState({});

  // Order Items - Wait for authoritative getById response (prevents unsorted initialOrder jump)
  const [orderItems, setOrderItems] = useState(
    !orderId && Array.isArray(initialOrder?.OrderItems)
      ? initialOrder.OrderItems.filter((oi) => !oi.IsDeleted && oi.ContainerStatus !== 'Deleted')
      : []
  );
  const [deletedItems, setDeletedItems] = useState(
    !orderId && Array.isArray(initialOrder?.OrderItems)
      ? initialOrder.OrderItems.filter((oi) => oi.IsDeleted || oi.ContainerStatus === 'Deleted')
      : []
  );
  const [dbDeletedItemIds, setDbDeletedItemIds] = useState([]);
  const [activeItemSubTab, setActiveItemSubTab] = useState('active'); // 'active' | 'deleted'
  const [selectedItemIds, setSelectedItemIds] = useState([]);
  const [isBulkApprovingQC, setIsBulkApprovingQC] = useState(false);
  const [itemsSearch, setItemsSearch] = useState('');
  const [isItemFilterSheetOpen, setIsItemFilterSheetOpen] = useState(false);
  const [appliedItemFilters, setAppliedItemFilters] = useState({
    factoryId: null,
    status: null,
    placement: null,
  });
  const [draftItemFilters, setDraftItemFilters] = useState({
    factoryId: null,
    status: null,
    placement: null,
  });
  const [isAddingInlineItem, setIsAddingInlineItem] = useState(false);
  const [editingOrderItem, setEditingOrderItem] = useState(null);
  const [savingInlineItem, setSavingInlineItem] = useState(false);

  // Dropdown & Catalog Lists
  const [customers, setCustomers] = useState([]);
  const [rawCustomers, setRawCustomers] = useState([]);
  const [architects, setArchitects] = useState([]);
  const [masterItems, setMasterItems] = useState([]);
  const [factories, setFactories] = useState([]);
  const [colorMasterList, setColorMasterList] = useState([]);

  // Modals
  const [isFinancialSheetOpen, setIsFinancialSheetOpen] = useState(false);
  const [isQCModalOpen, setIsQCModalOpen] = useState(false);
  const [isImportPIModalOpen, setIsImportPIModalOpen] = useState(false);
  const [isPlacementOrderModalOpen, setIsPlacementOrderModalOpen] = useState(false);
  const [pendingPlacementPiType, setPendingPlacementPiType] = useState('LUXPORTIA');
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [selectedPiTypeForSubMenu, setSelectedPiTypeForSubMenu] = useState(null);
  const [isFactoryPIModalOpen, setIsFactoryPIModalOpen] = useState(false);
  const [isReconcileFactoryPIOpen, setIsReconcileFactoryPIOpen] = useState(false);
  const [isExportingPI, setIsExportingPI] = useState(false);

  useEffect(() => {
    authService.getCurrentUser().then(setCurrentUser);
  }, []);

  const permissions = getFormPermissions(currentUser, 'Orders');
  const isDraft = !orderStatus || orderStatus === 'Draft' || orderStatus === 'In Progress';
  const isAdmin = String(currentUser?.role || currentUser?.Role || '').toLowerCase() === 'admin';
  const hasItems = orderItems.length > 0;
  const canSave = isCreate ? permissions.canCreate : permissions.canUpdate;

  // Standardized RMB (CNY ¥) order base currency (Web parity)
  const orderCurrency = 'CNY';
  const orderCurSym = '¥';

  const isRmbCur = (cur) => {
    const c = (cur || 'CNY').toString().trim().toUpperCase();
    return !c || c === 'CNY' || c === 'RMB' || c === '¥' || c === '￥';
  };

  const activeForeignCurrencies = useMemo(() => {
    const set = new Set();
    for (const oi of orderItems) {
      const fId = oi.FactoryId || oi.Item?.FactoryId || oi.Factory?.FactoryId;
      const facObj = oi.Factory || oi.Item?.Factory || factories.find((f) => String(f.FactoryId) === String(fId));
      const cur = (facObj?.Currency || 'CNY').toString().trim().toUpperCase();
      if (cur && !isRmbCur(cur)) {
        set.add(cur);
      }
    }
    return Array.from(set);
  }, [orderItems, factories]);

  const handleForeignCurrencyRateChange = (curCode, newVal) => {
    const cleanCode = (curCode || '').toUpperCase();
    const numExRate = newVal === '' || newVal === null || isNaN(Number(newVal)) || Number(newVal) <= 0
      ? 0
      : Number(newVal);

    setCurrencyRates((prev) => ({
      ...prev,
      [cleanCode]: newVal,
    }));

    setOrderItems((prev) =>
      prev.map((item) => {
        const fId = item.FactoryId || item.Item?.FactoryId || item.Factory?.FactoryId;
        const facObj = item.Factory || item.Item?.Factory || factories.find((f) => String(f.FactoryId) === String(fId));
        const itemCur = (facObj?.Currency || 'CNY').toString().trim().toUpperCase();
        if (itemCur !== cleanCode) return item;

        const facRate = item.FactoryRate !== undefined && item.FactoryRate !== null
          ? Number(item.FactoryRate)
          : Number(item.Rate || item.Item?.MRP || 0);
        const effectiveExRate = numExRate > 0 ? numExRate : 1;
        const convertedRmbRate = Math.round(facRate * effectiveExRate * 100) / 100;

        const itemPolicy = item.PricePolicy || facObj?.PricePolicy || 'MRP';
        const isNetPrice = itemPolicy === 'Net Price';
        const marginPercent = Number(item.MarginPercent ?? facObj?.MarginPercent ?? 0);
        const custDisc = isNetPrice ? 0 : Number(item.CustomerDiscountPercent ?? 0);
        const factoryDisc = isNetPrice ? 0 : Number(item.FactoryDiscountPercent ?? 0);
        const qty = Number(item.Quantity || 1);

        const custPrice = isNetPrice
          ? (marginPercent > 0 && marginPercent < 100
              ? Math.round((convertedRmbRate / (1 - marginPercent / 100)) * 100) / 100
              : convertedRmbRate)
          : Math.round(convertedRmbRate * (1 - custDisc / 100) * 100) / 100;
        const ownerPrice = isNetPrice ? convertedRmbRate : convertedRmbRate * (1 - factoryDisc / 100);
        const totalPrice = Math.round(ownerPrice * qty * 100) / 100;

        return {
          ...item,
          FactoryRate: facRate,
          FactoryExchangeRate: effectiveExRate,
          Rate: convertedRmbRate,
          CustomerPrice: custPrice,
          TotalPrice: totalPrice,
        };
      })
    );
  };

  // Load Customers, Architects, Catalog Master Items, and Factories
  useEffect(() => {
    customerService.getAll().then((res) => {
      const list = Array.isArray(res) ? res : res.data || [];
      setRawCustomers(list);
      setCustomers(
        list.map((c) => ({
          label: `${c.CustomerName}${c.Phone ? ` (${c.Phone})` : ''}`,
          value: c.CustomerId,
        }))
      );
    }).catch(() => { });

    architectService.getAll().then((res) => {
      const list = Array.isArray(res) ? res : res.data || [];
      setArchitects(
        list.map((a) => ({
          label: a.ArchitectName || a.Name || `Architect #${a.ArchitectId}`,
          value: a.ArchitectId,
        }))
      );
    }).catch(() => { });

    itemService.getAll({ limit: 'all' }).then((res) => {
      const list = Array.isArray(res) ? res : res.data || [];
      setMasterItems(list);
    }).catch(() => { });

    factoryService.getAll({ limit: 'all' }).then((res) => {
      const list = Array.isArray(res) ? res : res.data || [];
      setFactories(list);
    }).catch(() => { });

    colorService.getAll().then((res) => {
      const list = Array.isArray(res) ? res : res.data || [];
      setColorMasterList(list);
    }).catch(() => { });
  }, []);

  // Fetch Order Details with optional silent background refresh (no blocking spinner flicker!)
  const fetchOrderDetails = useCallback(async (silent = false) => {
    if (!orderId) return;
    try {
      if (!silent && !order) {
        setLoading(true);
      }
      const data = await orderService.getById(orderId);
      if (data) {
        setOrder(data);
        setCustomerId(data.CustomerId || null);
        setArchitectId(data.ArchitectId || null);
        setProjectName(data.ProjectName || '');
        setServiceChargePercent(
          data.ServiceChargePercent !== undefined && data.ServiceChargePercent !== null
            ? String(data.ServiceChargePercent)
            : '5.0'
        );
        setLogisticChargePercent(
          data.LogisticChargePercent !== undefined && data.LogisticChargePercent !== null
            ? String(data.LogisticChargePercent)
            : '25.0'
        );
        setExchangeRate(
          data.ExchangeRate !== undefined && data.ExchangeRate !== null
            ? String(data.ExchangeRate)
            : ''
        );
        setPerCbmLogisticRate(
          data.PerCbmLogisticRate !== undefined && data.PerCbmLogisticRate !== null
            ? String(data.PerCbmLogisticRate)
            : ''
        );
        setOrderStatus(data.OrderStatus || 'Draft');
        setRemarks(data.Remarks || '');
        const hydratedRates = data.CurrencyRates && typeof data.CurrencyRates === 'object'
          ? { ...data.CurrencyRates }
          : {};
        const allApiItems = Array.isArray(data.OrderItems) ? data.OrderItems : [];
        const activeItems = [];
        allApiItems
          .filter((oi) => !oi.IsDeleted && oi.ContainerStatus !== 'Deleted' && oi.Status !== 'Deleted')
          .forEach((oi) => {
            const factoryId = String(oi.FactoryId || oi.Item?.FactoryId || '');
            const facObj = oi.Factory || oi.Item?.Factory;
            const facCur = (facObj?.Currency || 'CNY').toString().trim().toUpperCase();
            const isRmb = isRmbCur(facCur);
            const itemExRate = isRmb ? 1 : (Number(oi.FactoryExchangeRate || hydratedRates[facCur] || 1) || 1);
            if (!isRmb && itemExRate > 0 && !hydratedRates[facCur]) {
              hydratedRates[facCur] = itemExRate;
            }
            const itemFactoryRate = oi.FactoryRate !== undefined && oi.FactoryRate !== null
              ? Number(oi.FactoryRate)
              : Number(oi.Rate || 0);
            const resolvedRmbRate = isRmb
              ? itemFactoryRate
              : (oi.FactoryRate !== undefined && oi.FactoryRate !== null
                  ? Math.round(itemFactoryRate * itemExRate * 100) / 100
                  : Number(oi.Rate || 0));

            const qty = Number(oi.Quantity || 1);
            const effectivePolicy = oi.PricePolicy || facObj?.PricePolicy || 'MRP';
            const isNetPrice = effectivePolicy === 'Net Price';
            const factoryDisc = isNetPrice ? 0 : Number(oi.FactoryDiscountPercent ?? 0);
            const ownerUnitPrice = isNetPrice ? resolvedRmbRate : resolvedRmbRate * (1 - factoryDisc / 100);
            const resolvedTotalPrice = Math.round(ownerUnitPrice * qty * 100) / 100;

            const hydratedRow = {
              ...oi,
              FactoryRate: itemFactoryRate,
              FactoryExchangeRate: itemExRate,
              Rate: resolvedRmbRate,
              MRP: oi.MRP !== undefined && oi.MRP !== null ? Number(oi.MRP) : resolvedRmbRate,
              TotalPrice: resolvedTotalPrice,
            };
            activeItems.push(hydratedRow);
          });

        setCurrencyRates(hydratedRates);
        setOrderItems(activeItems);
        setDeletedItems(allApiItems.filter((oi) => oi.IsDeleted || oi.ContainerStatus === 'Deleted' || oi.Status === 'Deleted'));
        setSelectedItemIds([]);

        const atts = Array.isArray(data.Attachments)
          ? data.Attachments.filter(isOrderGeneralAttachment).map((a) => a.FileUrl || a.url).filter(Boolean).join(',')
          : '';
        setAttachmentsValue(atts);
      }
    } catch (err) {
      console.warn('Failed to load order:', err.message);
      if (!order) {
        showToast.error('Failed to load order details');
      }
    } finally {
      setLoading(false);
      setLoadingItems(false);
    }
  }, [orderId, order]);

  useEffect(() => {
    if (orderId) {
      fetchOrderDetails(Boolean(initialOrder));
    }
  }, [orderId]);

  useEffect(() => {
    const unsubscribe = navigation.addListener('focus', () => {
      if (orderId) {
        fetchOrderDetails(true);
      }
    });
    return unsubscribe;
  }, [navigation, orderId, fetchOrderDetails]);

  // Selected Customer Details for Contact Card
  const selectedCustomerObj = useMemo(() => {
    if (!customerId) return null;
    return rawCustomers.find((c) => String(c.CustomerId) === String(customerId)) || null;
  }, [customerId, rawCustomers]);

  // Derived existing room placements across order line items
  const existingPlacements = useMemo(() => {
    const set = new Set([
      'Living Room',
      'Dining Room',
      'Master Bedroom',
      'Bedroom 2',
      'Guest Room',
      'Balcony',
      'Foyer',
      'Kitchen',
      'Office',
    ]);
    (orderItems || []).forEach((it) => {
      const p = (it?.Placement || '').trim();
      if (p) set.add(p);
    });
    return Array.from(set);
  }, [orderItems]);

  // Financial Summary Formulas (1:1 with Web ERP)
  const summaryTotals = useMemo(() => {
    let subtotalBase = 0;
    let totalCustomerDiscount = 0;
    let totalCustomerMargin = 0;
    let totalCustomerPrice = 0;
    let totalFactoryDiscount = 0;
    let totalFactoryPrice = 0;
    let totalCBM = 0;

    for (const oi of orderItems) {
      const qty = Number(oi.Quantity || 1);
      const rate = Number(oi.Rate || oi.Item?.MRP || 0);
      const mrp = oi.MRP !== undefined && oi.MRP !== null ? Number(oi.MRP) : rate;
      const piBaseTotal = rate * qty;
      const mrpBaseTotal = mrp * qty;

      const isNetPrice = (oi.PricePolicy || oi.Factory?.PricePolicy || oi.Item?.Factory?.PricePolicy || 'MRP') === 'Net Price';
      const marginPercent = Number(oi.MarginPercent || 0);

      // Customer pricing (based on MRP)
      const custDisc = isNetPrice ? 0 : Number(
        oi.CustomerDiscountPercent ??
        oi.Factory?.CustomerDiscountPercent ??
        oi.Item?.Factory?.CustomerDiscountPercent ??
        0
      );
      const custRate = isNetPrice
        ? (marginPercent > 0 && marginPercent < 100 ? Math.round((mrp / (1 - marginPercent / 100)) * 100) / 100 : mrp)
        : Number(
          oi.CustomerPrice !== undefined && oi.CustomerPrice !== null
            ? oi.CustomerPrice
            : mrp * (1 - custDisc / 100)
        );
      const custLineTotal = custRate * qty;
      const custDiscountVal = isNetPrice ? 0 : Math.max(0, mrpBaseTotal - custLineTotal);
      const custMarginVal = isNetPrice ? Math.max(0, custLineTotal - mrpBaseTotal) : 0;

      // Factory pricing (based on PI Rate)
      const factoryDisc = isNetPrice ? 0 : Number(
        oi.FactoryDiscountPercent ??
        oi.Factory?.FactoryDiscountPercent ??
        oi.Factory?.DiscountPercentage ??
        oi.Item?.Factory?.FactoryDiscountPercent ??
        oi.Item?.Factory?.DiscountPercentage ??
        0
      );
      const factoryUnitPrice = isNetPrice ? rate : rate * (1 - factoryDisc / 100);
      const factoryLineTotal = Math.round(factoryUnitPrice * qty * 100) / 100;
      const factoryDiscountVal = isNetPrice ? 0 : Math.max(0, piBaseTotal - factoryLineTotal);

      const { effectiveCbm: cbm } = resolveOrderItemCbm(oi, isDraft);

      subtotalBase += mrpBaseTotal;
      totalCustomerDiscount += custDiscountVal;
      totalCustomerMargin += custMarginVal;
      totalCustomerPrice += custLineTotal;
      totalFactoryDiscount += factoryDiscountVal;
      totalFactoryPrice += factoryLineTotal;
      totalCBM += cbm;
    }

    const sPercent = parseFloat(serviceChargePercent) || 0;
    const lPercent = parseFloat(logisticChargePercent) || 0;
    const perCbmRate = parseFloat(perCbmLogisticRate) || 0;
    const exRate = parseFloat(exchangeRate) || 0;

    const totalServiceCharge = totalCustomerPrice * (sPercent / 100);
    const totalLogisticCharge = totalCustomerPrice * (lPercent / 100);
    const totalCustomerPayable = totalCustomerPrice + totalServiceCharge + totalLogisticCharge;
    const exactCustPayable = Math.round(totalCustomerPayable * 100) / 100;
    const roundOffDiffCust = 0;
    const exactFactoryTotal = Math.round(totalFactoryPrice * 100) / 100;
    const roundedTotalCbm = Math.round(totalCBM * 1000) / 1000;
    const totalFactoryLogisticCost = Math.round(roundedTotalCbm * perCbmRate * 100) / 100;
    const logisticVariance = Math.round((totalLogisticCharge - totalFactoryLogisticCost) * 100) / 100;

    return {
      subtotalBase,
      totalCustomerDiscount,
      totalCustomerMargin: Math.round(totalCustomerMargin * 100) / 100,
      totalCustomerPrice,
      totalServiceCharge,
      totalLogisticCharge,
      serviceChargePercent: sPercent,
      logisticChargePercent: lPercent,
      perCbmLogisticRate: perCbmRate,
      exchangeRate: exRate,
      totalFactoryLogisticCost,
      logisticVariance,
      totalCustomerPayable: exactCustPayable,
      totalFactoryDiscount,
      totalFactoryPrice: exactFactoryTotal,
      totalCBM: roundedTotalCbm,
      roundOffDiff: roundOffDiffCust,
      grandTotalCustomer: exactCustPayable,
      grandTotalFactory: exactFactoryTotal,
    };
  }, [orderItems, serviceChargePercent, logisticChargePercent, perCbmLogisticRate, exchangeRate]);

  const [plMatchesByItemId, setPlMatchesByItemId] = useState({});

  const activeItemsPlBatchKey = useMemo(() => {
    return (orderItems || [])
      .filter((oi) => oi && !oi.IsDeleted && oi.OrderItemId)
      .map((oi) => {
        const dl = oi.DimensionLength ?? oi.Item?.DimensionLength ?? '';
        const dw = oi.DimensionWidth ?? oi.Item?.DimensionWidth ?? '';
        const dh = oi.DimensionHeight ?? oi.Item?.DimensionHeight ?? '';
        const cat = oi.Item?.Category || oi.Category || '';
        return `${oi.OrderItemId}:${oi.FactoryId || ''}:${cat}:${dl}x${dw}x${dh}`;
      })
      .join('|');
  }, [orderItems]);

  useEffect(() => {
    if (!activeItemsPlBatchKey) return;
    let cancelled = false;
    const batchPayload = (orderItems || [])
      .filter((oi) => oi && !oi.IsDeleted && oi.OrderItemId)
      .map((oi) => ({
        key: String(oi.OrderItemId),
        category: oi.Item?.Category || oi.Category || null,
        itemName: oi.Item?.ItemName || oi.ItemName || '',
        factoryId: oi.FactoryId || oi.Item?.FactoryId || null,
        dimL: oi.DimensionLength ?? oi.Item?.DimensionLength ?? null,
        dimW: oi.DimensionWidth ?? oi.Item?.DimensionWidth ?? null,
        dimH: oi.DimensionHeight ?? oi.Item?.DimensionHeight ?? null,
        dimension: oi.Dimension || oi.Item?.Dimension || '',
      }));
    if (batchPayload.length === 0) return;

    apiClient
      .post('/orders/cbm-suggestions/batch', { items: batchPayload })
      .then((res) => {
        const map = res?.data?.data || res?.data || {};
        if (!cancelled && map && typeof map === 'object') {
          setPlMatchesByItemId((prev) => ({ ...prev, ...map }));
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [activeItemsPlBatchKey]);

  const itemFilterFactoryOptions = useMemo(() => {
    const map = new Map();
    orderItems.forEach((oi) => {
      const fId = oi.FactoryId || oi.Item?.FactoryId || oi.Factory?.FactoryId;
      const fName = oi.Factory?.FactoryName || oi.Item?.Factory?.FactoryName;
      if (fId && fName && !map.has(String(fId))) {
        map.set(String(fId), { label: fName, value: fId });
      }
    });
    return Array.from(map.values());
  }, [orderItems]);

  const itemFilterPlacementOptions = useMemo(() => {
    const set = new Set();
    orderItems.forEach((oi) => {
      const p = (oi.Placement || '').trim();
      if (p) set.add(p);
    });
    return Array.from(set).map((p) => ({ label: p, value: p }));
  }, [orderItems]);

  const activeItemFilterCount = useMemo(() => {
    let c = 0;
    if (appliedItemFilters.factoryId) c++;
    if (appliedItemFilters.status) c++;
    if (appliedItemFilters.placement) c++;
    return c;
  }, [appliedItemFilters]);

  const matchesItemFilters = useCallback(
    (oi) => {
      if (appliedItemFilters.factoryId) {
        const fId = oi.FactoryId || oi.Item?.FactoryId || oi.Factory?.FactoryId;
        if (String(fId) !== String(appliedItemFilters.factoryId)) return false;
      }
      if (appliedItemFilters.status) {
        const st = (oi.Status || (oi.QCStatus === 'Approved' ? 'QC Approved' : 'QC Pending')).toLowerCase();
        if (st !== String(appliedItemFilters.status).toLowerCase()) return false;
      }
      if (appliedItemFilters.placement) {
        if ((oi.Placement || '').trim().toLowerCase() !== String(appliedItemFilters.placement).trim().toLowerCase()) {
          return false;
        }
      }
      return true;
    },
    [appliedItemFilters]
  );

  // Filtered Line Items for Tab 1
  const filteredItems = useMemo(() => {
    const q = itemsSearch.toLowerCase().trim();
    return orderItems.filter((oi) => {
      if (!matchesItemFilters(oi)) return false;
      if (!q) return true;
      const code = (oi.Item?.ItemCode || '').toLowerCase();
      const name = (oi.Item?.ItemName || '').toLowerCase();
      const cat = (oi.Item?.Category || '').toLowerCase();
      const fact = (oi.Factory?.FactoryName || oi.Item?.Factory?.FactoryName || '').toLowerCase();
      const st = `${oi.Status || ''} ${oi.QCStatus || ''}`.toLowerCase();
      const pl = (oi.Placement || '').toLowerCase();
      return code.includes(q) || name.includes(q) || cat.includes(q) || fact.includes(q) || st.includes(q) || pl.includes(q);
    });
  }, [orderItems, itemsSearch, matchesItemFilters]);

  // Filtered Deleted Line Items for Removed Tab
  const filteredDeletedItems = useMemo(() => {
    const q = itemsSearch.toLowerCase().trim();
    return deletedItems.filter((oi) => {
      if (!matchesItemFilters(oi)) return false;
      if (!q) return true;
      const code = (oi.Item?.ItemCode || '').toLowerCase();
      const name = (oi.Item?.ItemName || '').toLowerCase();
      const cat = (oi.Item?.Category || '').toLowerCase();
      const fact = (oi.Factory?.FactoryName || oi.Item?.Factory?.FactoryName || '').toLowerCase();
      const st = `${oi.Status || ''} ${oi.QCStatus || ''}`.toLowerCase();
      const pl = (oi.Placement || '').toLowerCase();
      return code.includes(q) || name.includes(q) || cat.includes(q) || fact.includes(q) || st.includes(q) || pl.includes(q);
    });
  }, [deletedItems, itemsSearch, matchesItemFilters]);

  // Toggle between Master CBM and PI CBM on discrepancy (1:1 Web parity)
  const handleToggleCbmSource = useCallback(
    async (targetItem, newUnitCbm, newSource) => {
      if (!targetItem) return;
      const targetId = targetItem.OrderItemId;
      setOrderItems((prev) =>
        prev.map((oi) =>
          oi.OrderItemId === targetId
            ? {
                ...oi,
                piCBM: oi.piCBM || (oi.CbmSource === 'PI' ? oi.CBM : undefined),
                CBM: newUnitCbm,
                CbmSource: newSource,
              }
            : oi
        )
      );
      if (targetId && !String(targetId).startsWith('temp_') && !String(targetId).startsWith('draft_')) {
        try {
          await orderService.updateItem(targetId, { CBM: newUnitCbm, CbmSource: newSource });
        } catch (err) {
          console.warn('Failed to persist CBM source toggle:', err.message);
        }
      }
      showToast.success(`Switched CBM to ${newSource === 'MASTER' ? 'Master' : 'PI'} (${Number(newUnitCbm).toFixed(3)} m³/pc)`);
    },
    []
  );

  // Inline Item Addition & Update Handler (Pure State Management - Exact Web Parity)
  const handleSaveInlineItem = (itemData) => {
    const isEditing = Boolean(editingOrderItem);
    const targetFactoryId = itemData.FactoryId || itemData.Item?.FactoryId || itemData.Factory?.FactoryId;
    const isNetPrice = (itemData.PricePolicy || 'MRP') === 'Net Price';
    const newMargin = Number(itemData.MarginPercent ?? 0);
    const newFactDisc = isNetPrice ? 0 : Number(itemData.FactoryDiscountPercent ?? 0);
    const newCustDisc = isNetPrice ? 0 : Number(itemData.CustomerDiscountPercent ?? 0);

    const updateSameFactoryDiscounts = (list) => {
      if (!targetFactoryId) return list;
      return list.map((oi) => {
        const oiFactoryId = oi.FactoryId || oi.Item?.FactoryId || oi.Factory?.FactoryId;
        if (oiFactoryId && String(oiFactoryId) === String(targetFactoryId)) {
          const r = Number(oi.Rate || oi.Item?.MRP || 0);
          const m = oi.MRP !== undefined && oi.MRP !== null ? Number(oi.MRP) : r;
          const q = Number(oi.Quantity || 1);
          const oiIsNetPrice = (oi.PricePolicy || itemData.PricePolicy || 'MRP') === 'Net Price';
          const cp = oiIsNetPrice
            ? (newMargin > 0 && newMargin < 100 ? Math.round((m / (1 - newMargin / 100)) * 100) / 100 : m)
            : Math.round(m * (1 - newCustDisc / 100) * 100) / 100;
          const tp = oiIsNetPrice
            ? Math.round(r * q * 100) / 100
            : Math.round(r * (1 - newFactDisc / 100) * q * 100) / 100;
          return {
            ...oi,
            PricePolicy: oiIsNetPrice ? 'Net Price' : 'MRP',
            MarginPercent: oiIsNetPrice ? newMargin : 0,
            FactoryDiscountPercent: oiIsNetPrice ? 0 : newFactDisc,
            CustomerDiscountPercent: oiIsNetPrice ? 0 : newCustDisc,
            CustomerPrice: cp,
            TotalPrice: tp,
          };
        }
        return oi;
      });
    };

    if (isEditing) {
      setOrderItems((prev) => {
        const updated = prev.map((oi) =>
          oi.OrderItemId === editingOrderItem.OrderItemId ? { ...oi, ...itemData } : oi
        );
        return updateSameFactoryDiscounts(updated);
      });
      showToast.success('Line item and factory discounts updated!');
      setEditingOrderItem(null);
    } else {
      const tempId = `temp_inline_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`;
      const localItem = {
        ...itemData,
        OrderItemId: tempId,
      };
      setOrderItems((prev) => {
        const updated = [localItem, ...prev];
        return updateSameFactoryDiscounts(updated);
      });
      showToast.success('Line item added to order!');
      setIsAddingInlineItem(false);
    }
  };

  // Delete Line Item Handler (Pure State Management - Exact Web Parity)
  const handleDeleteItem = (itemToDelete) => {
    setOrderItems((prev) =>
      prev.filter((oi) => oi.OrderItemId !== itemToDelete.OrderItemId)
    );
    if (!String(itemToDelete.OrderItemId).startsWith('temp_') && !String(itemToDelete.OrderItemId).startsWith('draft')) {
      setDbDeletedItemIds((prev) => [...prev, itemToDelete.OrderItemId]);
    }
    setDeletedItems((prev) => [
      ...prev,
      { ...itemToDelete, IsDeleted: true, isDeleted: true },
    ]);
    setSelectedItemIds((prev) => prev.filter((id) => id !== itemToDelete.OrderItemId));
    showToast.success('Line item removed from order');
  };

  // Bulk Delete Line Items Handler in Draft Mode (1:1 Web Parity)
  const handleBulkDeleteItems = () => {
    if (selectedItemIds.length === 0) return;
    showConfirm.delete({
      title: 'Remove Selected Items',
      message: `Move ${selectedItemIds.length} selected line item(s) to the Removed tab?`,
      confirmText: 'Remove',
      cancelText: 'Cancel',
      onConfirm: () => {
        const idSet = new Set(selectedItemIds.map((id) => String(id)));
        const itemsToRemove = orderItems.filter((oi) => idSet.has(String(oi.OrderItemId)));
        if (itemsToRemove.length === 0) return;

        setOrderItems((prev) => prev.filter((oi) => !idSet.has(String(oi.OrderItemId))));

        const newDbIds = itemsToRemove
          .filter((it) => !String(it.OrderItemId).startsWith('temp_') && !String(it.OrderItemId).startsWith('draft'))
          .map((it) => it.OrderItemId);
        if (newDbIds.length > 0) {
          setDbDeletedItemIds((prev) => [...prev, ...newDbIds]);
        }

        setDeletedItems((prev) => [
          ...prev,
          ...itemsToRemove.map((it) => ({ ...it, IsDeleted: true, isDeleted: true })),
        ]);
        setSelectedItemIds([]);
        showToast.success(`Removed ${itemsToRemove.length} item(s) to Removed tab`);
      },
    });
  };

  // Restore Line Item Handler (Exact Web Parity with Real-Time DB Sync)
  const handleRestoreItem = async (itemToRestore) => {
    // Check if an active item with the same specification already exists in active items
    const resFactoryId = String(itemToRestore.FactoryId || itemToRestore.Factory?.FactoryId || itemToRestore.Item?.FactoryId || '');
    const resItemId = itemToRestore.ItemId || itemToRestore.Item?.ItemId;
    const resCode = (itemToRestore.Item?.ItemCode || itemToRestore.ItemCode || '').toString().toLowerCase().trim();
    const resColor = (itemToRestore.Color || itemToRestore.ColorMaster?.ColorName || '').toString().toLowerCase().trim();
    const resPlacement = (itemToRestore.Placement || '').toString().toLowerCase().trim();
    const resDimL = itemToRestore.DimensionLength !== null && itemToRestore.DimensionLength !== undefined ? Number(itemToRestore.DimensionLength) : null;
    const resDimW = itemToRestore.DimensionWidth !== null && itemToRestore.DimensionWidth !== undefined ? Number(itemToRestore.DimensionWidth) : null;
    const resDimH = itemToRestore.DimensionHeight !== null && itemToRestore.DimensionHeight !== undefined ? Number(itemToRestore.DimensionHeight) : null;
    const resDimKey = parseNormalizedDimensionKey(resDimL, resDimW, resDimH, itemToRestore.Dimension || itemToRestore.Item?.Dimension);

    const activeDuplicate = orderItems.find((active) => {
      const actFactoryId = String(active.FactoryId || active.Factory?.FactoryId || active.Item?.FactoryId || '');
      if (resFactoryId && actFactoryId && resFactoryId !== actFactoryId) return false;

      const actItemId = active.ItemId || active.Item?.ItemId;
      const actCode = (active.Item?.ItemCode || active.ItemCode || '').toString().toLowerCase().trim();
      const isSameItem = (resItemId && actItemId && String(resItemId) === String(actItemId)) ||
        (resCode && actCode && resCode === actCode);
      if (!isSameItem) return false;

      const actColor = (active.Color || active.ColorMaster?.ColorName || '').toString().toLowerCase().trim();
      if (resColor !== actColor) return false;

      const actPlacement = (active.Placement || '').toString().toLowerCase().trim();
      if (resPlacement !== actPlacement) return false;

      const actDimL = active.DimensionLength !== null && active.DimensionLength !== undefined ? Number(active.DimensionLength) : null;
      const actDimW = active.DimensionWidth !== null && active.DimensionWidth !== undefined ? Number(active.DimensionWidth) : null;
      const actDimH = active.DimensionHeight !== null && active.DimensionHeight !== undefined ? Number(active.DimensionHeight) : null;
      const actDimKey = parseNormalizedDimensionKey(actDimL, actDimW, actDimH, active.Dimension || active.Item?.Dimension);

      return resDimKey === actDimKey;
    });

    if (activeDuplicate) {
      showToast.warning('Item with same specification already exists in active items.');
      return;
    }

    setDeletedItems((prev) =>
      prev.filter((oi) => oi.OrderItemId !== itemToRestore.OrderItemId)
    );
    setDbDeletedItemIds((prev) =>
      prev.filter((id) => String(id) !== String(itemToRestore.OrderItemId))
    );
    setOrderItems((prev) => [
      ...prev,
      {
        ...itemToRestore,
        IsDeleted: false,
        isDeleted: false,
        Status: itemToRestore.Status === 'Deleted' ? 'QC Pending' : (itemToRestore.Status || 'QC Pending')
      },
    ]);

    if (orderId && !String(itemToRestore.OrderItemId).startsWith('temp_') && !String(itemToRestore.OrderItemId).startsWith('draft')) {
      try {
        await orderService.restoreItem(itemToRestore.OrderItemId);
        showToast.success('Line item restored successfully');
      } catch (err) {
        console.warn('Failed to restore item in DB:', err);
        showToast.error(err.message || 'Failed to restore item');
      }
    } else {
      showToast.success('Line item restored');
    }
  };

  // Bulk Approve QC Handler (Exact parity with Web ERP)
  const handleBulkApproveQC = async () => {
    if (selectedItemIds.length === 0) return;
    setIsBulkApprovingQC(true);
    try {
      for (const itemId of selectedItemIds) {
        if (!String(itemId).startsWith('temp_')) {
          await orderService.updateItem(itemId, { QCStatus: 'Approved' });
        }
      }

      // Check if all active items in the order are now QC Approved
      const remainingUnapproved = orderItems.filter(
        (oi) =>
          !selectedItemIds.includes(oi.OrderItemId) &&
          (oi.QCStatus || '').toLowerCase() !== 'approved'
      );

      if (remainingUnapproved.length === 0 && orderId) {
        await orderService.update(orderId, {
          OrderStatus: 'QCApproved',
          QCApprovedDate: new Date().toISOString(),
        });
        setOrderStatus('QCApproved');
      }

      showToast.success(`${selectedItemIds.length} item(s) QC Approved!`);
      setSelectedItemIds([]);
      await fetchOrderDetails();
    } catch (err) {
      console.error('Bulk Approve QC Error:', err);
      showToast.error(err.message || 'Failed to approve QC for selected items');
    } finally {
      setIsBulkApprovingQC(false);
    }
  };

  // Helper to commit pending uncataloged Master Items before order submission (1:1 Web Parity)
  const commitPendingMasterItems = async (items) => {
    const createdMasterMap = new Map();
    const committedItems = [];

    for (const item of items) {
      if (item.isPendingMasterCreation && !item.ItemId && item.pendingMasterData) {
        const itemCodeKey = (item.pendingMasterData.ItemCode || item.pendingMasterData.ModelNo || '').toLowerCase().trim();
        const dimKey = (item.pendingMasterData.Dimension || '').toLowerCase().trim();
        const effectiveFactoryId = item.FactoryId || item.pendingMasterData.FactoryId;
        const factoryKey = String(effectiveFactoryId || '');
        const masterDedupeKey = `${itemCodeKey}_${dimKey}_${factoryKey}`;

        let realItemId = createdMasterMap.get(masterDedupeKey);
        if (!realItemId) {
          try {
            const createdRes = await itemService.create({
              ...item.pendingMasterData,
              FactoryId: effectiveFactoryId,
              isFromPIExtraction: true,
              allowExisting: true,
            });
            realItemId = createdRes?.ItemId || createdRes?.data?.ItemId || createdRes?.id;
            if (realItemId) {
              createdMasterMap.set(masterDedupeKey, realItemId);
            }
          } catch (err) {
            try {
              let matchedItem = null;
              if (effectiveFactoryId) {
                const factoryItems = await itemService.getAllByFactoryId(effectiveFactoryId);
                const list = Array.isArray(factoryItems) ? factoryItems : factoryItems?.data || [];
                matchedItem = list.find((ex) => (ex.ItemCode || '').toLowerCase().trim() === itemCodeKey);
              }
              if (!matchedItem) {
                const searchRes = await itemService.getAll({
                  FactoryId: effectiveFactoryId,
                  search: item.pendingMasterData.ItemCode,
                });
                const existingList = searchRes?.data || searchRes?.items || (Array.isArray(searchRes) ? searchRes : []);
                matchedItem = Array.isArray(existingList)
                  ? existingList.find((ex) => (ex.ItemCode || '').toLowerCase().trim() === itemCodeKey)
                  : null;
              }
              if (matchedItem?.ItemId) {
                realItemId = matchedItem.ItemId;
                createdMasterMap.set(masterDedupeKey, realItemId);
              }
            } catch (lookupErr) {
              console.warn('Could not auto-resolve item in item master:', lookupErr);
            }

            if (!realItemId) {
              throw new Error(`Failed to map master item "${item.pendingMasterData?.ItemCode}": ${err.message}`);
            }
          }
        }

        committedItems.push({
          ...item,
          ItemId: realItemId,
          FactoryId: effectiveFactoryId || item.FactoryId || item.pendingMasterData?.FactoryId,
          isPendingMasterCreation: false,
        });
      } else {
        committedItems.push(item);
      }
    }
    return committedItems;
  };

  // Live Color Addition Handler (Exact Web Parity)
  const handleAddLocalColor = (newColorObj) => {
    if (!newColorObj || !newColorObj.FactoryId) return;
    setColorMasterList((prev) => {
      const codeOrName = (newColorObj.ColorCode || newColorObj.ColorName || '').toLowerCase().trim();
      const exists = prev.some(
        (c) =>
          String(c.FactoryId) === String(newColorObj.FactoryId) &&
          (c.ColorCode || c.ColorName || '').toLowerCase().trim() === codeOrName
      );
      if (exists) return prev;
      return [newColorObj, ...prev];
    });
  };

  // Helper to commit pending colors to Color Master DB before saving order (Exact Web Parity)
  const commitPendingColors = async (items) => {
    const createdColorMap = new Map();
    const committedItems = [];

    for (const item of items) {
      const colorName = (item.Color || '').trim();
      const factoryId = item.FactoryId || item.Factory?.FactoryId || item.Item?.FactoryId;

      if (colorName && factoryId && !item.ColorId) {
        const dedupeKey = `${factoryId}_${colorName.toLowerCase()}`;
        let realColorId = createdColorMap.get(dedupeKey);

        if (!realColorId) {
          const existingColor = colorMasterList.find(
            (c) =>
              String(c.FactoryId) === String(factoryId) &&
              (c.ColorName || c.ColorCode || '').toLowerCase().trim() === colorName.toLowerCase()
          );
          if (existingColor) {
            realColorId = existingColor.ColorId;
            createdColorMap.set(dedupeKey, realColorId);
          } else {
            try {
              const res = await colorService.create({
                ColorName: colorName,
                ColorCode: colorName,
                FactoryId: factoryId,
                ImageUrl: item.ColorImageUrl || item.Item?.ColorImageUrl || null,
                Images: Array.isArray(item.ColorImages) ? item.ColorImages : (Array.isArray(item.Item?.ColorImages) ? item.Item.ColorImages : []),
              });
              realColorId = res?.ColorId || res?.data?.ColorId || res?.id;
              if (realColorId) {
                createdColorMap.set(dedupeKey, realColorId);
                handleAddLocalColor({
                  ColorId: realColorId,
                  FactoryId: factoryId,
                  ColorName: colorName,
                  ColorCode: colorName,
                });
              }
            } catch (err) {
              console.warn('commitPendingColors auto-resolve note:', err?.message || err);
            }
          }
        }

        committedItems.push({
          ...item,
          ColorId: realColorId || item.ColorId || null,
        });
      } else {
        committedItems.push(item);
      }
    }

    return committedItems;
  };

  // Save Order Changes (Atomic Persistence on Save Changes - Exact Web Parity)
  const handleSaveOrder = async () => {
    if (!canSave) {
      showToast.error('You do not have permission to save orders.');
      return;
    }
    if (!customerId) {
      setErrors({ customerId: 'Please select a customer' });
      setActiveTab('info');
      return;
    }
    setErrors({});

    // Pre-save validation: 100% Web ERP Parity with Auto-Redirect to Invalid Line Item
    const redirectToInvalidItem = (invalidItem, errorMessage) => {
      setActiveTab('items');
      setActiveItemSubTab('active');
      setItemsSearch('');
      setIsAddingInlineItem(false);
      setEditingOrderItem(invalidItem);
      showToast.error(errorMessage);
      setTimeout(() => {
        itemsFlatListRef.current?.scrollToOffset?.({ offset: 0, animated: true });
      }, 120);
    };

    for (let i = 0; i < orderItems.length; i++) {
      const it = orderItems[i];
      const itemName = it.Item?.ItemName || it.Item?.ItemCode || `Item #${i + 1}`;
      const qty = Number(it.Quantity || 0);
      if (qty < 1) {
        redirectToInvalidItem(it, `${itemName}: Quantity must be at least 1`);
        return;
      }
      const r = Number(it.Rate || it.Item?.MRP || 0);
      const facR = Number(it.FactoryRate ?? r);
      if (r < 1 || facR <= 0) {
        redirectToInvalidItem(it, `${itemName}: Rate must be at least 1`);
        return;
      }
      const factDisc = Number(it.FactoryDiscountPercent ?? 0);
      if (factDisc < 0 || factDisc > 100) {
        redirectToInvalidItem(it, `${itemName}: Factory discount must be between 0% and 100%`);
        return;
      }
      const custDisc = Number(it.CustomerDiscountPercent ?? 0);
      if (custDisc < 0 || custDisc > 100) {
        redirectToInvalidItem(it, `${itemName}: Customer discount must be between 0% and 100%`);
        return;
      }
      const itFactoryId = it.FactoryId || it.Factory?.FactoryId || it.Item?.FactoryId;
      if (!itFactoryId) {
        redirectToInvalidItem(it, `Item "${itemName}" does not have a Factory assigned.`);
        return;
      }
    }

    setSaving(true);
    try {
      // 1. Commit any pending master items & pending colors to DB first
      const resolvedWithMasters = await commitPendingMasterItems(orderItems);
      const resolvedItems = await commitPendingColors(resolvedWithMasters);

      const cleanNum = (val, fallback = null) => {
        if (val === undefined || val === null || val === '') return fallback;
        const n = Number(val);
        return isNaN(n) ? fallback : n;
      };

      const payload = {
        CustomerId: customerId,
        ArchitectId: architectId || null,
        ProjectName: projectName.trim(),
        ExpectedShipmentDate: order?.ExpectedShipmentDate || initialOrder?.ExpectedShipmentDate || null,
        ServiceChargePercent: cleanNum(serviceChargePercent, 5.0),
        LogisticChargePercent: cleanNum(logisticChargePercent, 25.0),
        ExchangeRate: cleanNum(exchangeRate, null),
        CurrencyRates: currencyRates || {},
        PerCbmLogisticRate: cleanNum(perCbmLogisticRate, null),
        OrderStatus: orderStatus,
        Remarks: remarks.trim(),
        ...(attachmentsValue ? { attachments: attachmentsValue } : {}),
      };

      if (isCreate) {
        // Preserve 1:1 line items on order creation
        const createOrderItemsList = [];
        for (const di of resolvedItems) {
          if (!di.ItemId) continue;
          const itemFactoryId = di.FactoryId || di.Factory?.FactoryId || di.Item?.FactoryId || null;
          const cleanColor = di.Color ? di.Color.trim() : null;
          const cleanPlacement = di.Placement ? String(di.Placement).trim() : null;
          const dimL = di.DimensionLength !== undefined && di.DimensionLength !== null && di.DimensionLength !== '' ? Number(di.DimensionLength) : null;
          const dimW = di.DimensionWidth !== undefined && di.DimensionWidth !== null && di.DimensionWidth !== '' ? Number(di.DimensionWidth) : null;
          const dimH = di.DimensionHeight !== undefined && di.DimensionHeight !== null && di.DimensionHeight !== '' ? Number(di.DimensionHeight) : null;

          createOrderItemsList.push({
            ItemId: di.ItemId,
            FactoryId: itemFactoryId,
            Rate: Number(di.Rate || di.Item?.MRP || 0),
            MRP: di.MRP !== undefined && di.MRP !== null ? Number(di.MRP) : Number(di.Rate || di.Item?.MRP || 0),
            FactoryRate: di.FactoryRate !== undefined && di.FactoryRate !== null ? Number(di.FactoryRate) : Number(di.Rate || di.Item?.MRP || 0),
            FactoryExchangeRate: Number(di.FactoryExchangeRate ?? 1) || 1,
            Quantity: Number(di.Quantity || 1),
            TotalPrice: Number(di.TotalPrice || Number(di.Rate || 0) * Number(di.Quantity || 1)),
            CustomerPrice: Number(di.CustomerPrice !== undefined ? di.CustomerPrice : di.Rate || 0),
            FactoryDiscountPercent: Number(di.FactoryDiscountPercent || 0),
            CustomerDiscountPercent: Number(di.CustomerDiscountPercent || 0),
            PricePolicy: di.PricePolicy || 'MRP',
            MarginPercent: Number(di.MarginPercent || 0),
            Dimension: di.Dimension || null,
            DimensionLength: dimL,
            DimensionWidth: dimW,
            DimensionHeight: dimH,
            CBM: di.CBM ?? null,
            CbmSource: di.CbmSource || null,
            Placement: cleanPlacement,
            Color: cleanColor,
            ColorId: di.ColorId || null,
            Status: di.Status || 'QC Pending',
            isFromPI: Boolean(di.isFromPI),
            preserveLineItems: true,
          });
        }

        const created = await orderService.create({
          ...payload,
          OrderItems: createOrderItemsList,
        });
        const newOrderId = created.OrderId || created.data?.OrderId || created.id;
        if (newOrderId && attachmentsValue) {
          const urls = attachmentsValue.split(',').map((s) => s.trim()).filter(Boolean);
          await Promise.allSettled(
            urls.map((url) =>
              apiClient.post('/attachments/create', {
                OrderId: newOrderId,
                FileName: url.split('/').pop().split('?')[0] || 'Order Document',
                FileUrl: url,
                Type: 'ORDER_ATTACHMENT',
              }).catch(() => {})
            )
          );
        }
        showToast.success('Order created successfully!');
        if (newOrderId) {
          navigation.replace('OrderForm', { orderId: newOrderId });
        } else {
          navigation.goBack();
        }
      } else {
        // 2. Update Header
        await orderService.update(orderId, payload);

        // 3. Persist Order Items 1:1 (preserve exact PI line items without collapsing)
        const existingItems = resolvedItems.filter((it) => !String(it.OrderItemId).startsWith('temp_') && !String(it.OrderItemId).startsWith('draft'));
        const deduplicatedNewItems = resolvedItems.filter((it) => String(it.OrderItemId).startsWith('temp_') || String(it.OrderItemId).startsWith('draft'));

        // A. Insert deduplicated new items in parallel
        if (deduplicatedNewItems.length > 0) {
          await Promise.all(
            deduplicatedNewItems.map((item) =>
              orderService.createItem({
                OrderId: orderId,
                ItemId: item.ItemId,
                ItemCode: item.Item?.ItemCode || item.ItemCode || null,
                ItemName: item.Item?.ItemName || item.ItemName || null,
                FactoryId: item.FactoryId || item.Factory?.FactoryId || item.Item?.FactoryId,
                Rate: Number(item.Rate || item.Item?.MRP || 0),
                MRP: item.MRP !== undefined && item.MRP !== null ? Number(item.MRP) : Number(item.Rate || item.Item?.MRP || 0),
                FactoryRate: item.FactoryRate !== undefined && item.FactoryRate !== null ? Number(item.FactoryRate) : Number(item.Rate || item.Item?.MRP || 0),
                FactoryExchangeRate: Number(item.FactoryExchangeRate ?? 1) || 1,
                Quantity: Number(item.Quantity || 1),
                TotalPrice: Number(item.TotalPrice || 0),
                CustomerPrice: Number(item.CustomerPrice || 0),
                CustomerDiscountPercent: Number(item.CustomerDiscountPercent || 0),
                FactoryDiscountPercent: Number(item.FactoryDiscountPercent || 0),
                PricePolicy: item.PricePolicy || 'MRP',
                MarginPercent: Number(item.MarginPercent || 0),
                Dimension: item.Dimension || null,
                DimensionLength: item.DimensionLength ?? null,
                DimensionWidth: item.DimensionWidth ?? null,
                DimensionHeight: item.DimensionHeight ?? null,
                CBM: item.CBM ?? null,
                CbmSource: item.CbmSource || null,
                Placement: item.Placement ? String(item.Placement).trim() : null,
                Color: item.Color ? item.Color.trim() : null,
                ColorId: item.ColorId || null,
                Status: item.Status || 'QC Pending',
                allowMerge: true,
                isFromPIExtraction: true,
              })
            )
          );
        }

        // B. Update existing modified items in parallel
        if (existingItems.length > 0) {
          await Promise.all(
            existingItems.map((item) =>
              orderService.updateItem(item.OrderItemId, {
                Quantity: Number(item.Quantity || 1),
                Rate: Number(item.Rate || 0),
                MRP: item.MRP !== undefined && item.MRP !== null ? Number(item.MRP) : Number(item.Rate || 0),
                FactoryRate: item.FactoryRate !== undefined && item.FactoryRate !== null ? Number(item.FactoryRate) : Number(item.Rate || 0),
                FactoryExchangeRate: Number(item.FactoryExchangeRate ?? 1) || 1,
                CustomerDiscountPercent: Number(item.CustomerDiscountPercent ?? 0),
                FactoryDiscountPercent: Number(item.FactoryDiscountPercent ?? 0),
                PricePolicy: item.PricePolicy,
                MarginPercent: item.MarginPercent,
                Dimension: item.Dimension,
                DimensionLength: item.DimensionLength,
                DimensionWidth: item.DimensionWidth,
                DimensionHeight: item.DimensionHeight,
                ...(item.CBM !== undefined ? { CBM: item.CBM } : {}),
                ...(item.CbmSource !== undefined ? { CbmSource: item.CbmSource } : {}),
                CustomerPrice: item.CustomerPrice,
                TotalPrice: item.TotalPrice,
                Placement: item.Placement !== undefined ? (item.Placement ? String(item.Placement).trim() : null) : null,
                Color: item.Color !== undefined ? item.Color : null,
                ColorId: item.ColorId !== undefined ? item.ColorId : null,
                Status: item.Status || 'QC Pending',
              })
            )
          );
        }

        // C. Delete removed items that were actively deleted in this session
        const allDeletedIds = Array.from(new Set(dbDeletedItemIds));
        if (allDeletedIds.length > 0) {
          await Promise.allSettled(
            allDeletedIds.map((itemId) => orderService.deleteItem(itemId).catch(() => { }))
          );
          setDbDeletedItemIds([]);
        }

        // D. Persist Order Attachments in DB (New vs Deleted)
        const currentUrls = attachmentsValue ? attachmentsValue.split(',').map((s) => s.trim()).filter(Boolean) : [];
        const existingAtts = Array.isArray(order?.Attachments) ? order.Attachments.filter(isOrderGeneralAttachment) : [];
        const existingUrlSet = new Set(existingAtts.map((a) => a.FileUrl || a.url));

        const newlyAddedUrls = currentUrls.filter((u) => !existingUrlSet.has(u));
        const removedAtts = existingAtts.filter((a) => !currentUrls.includes(a.FileUrl || a.url));

        if (newlyAddedUrls.length > 0) {
          await Promise.allSettled(
            newlyAddedUrls.map((url) =>
              apiClient.post('/attachments/create', {
                OrderId: orderId,
                FileName: url.split('/').pop().split('?')[0] || 'Order Document',
                FileUrl: url,
                Type: 'ORDER_ATTACHMENT',
              }).catch(() => {})
            )
          );
        }

        if (removedAtts.length > 0) {
          await Promise.allSettled(
            removedAtts.map((att) =>
              apiClient.delete(`/attachments/delete/${att.AttachmentId}`).catch(() => {})
            )
          );
        }

        showToast.success('Order changes saved successfully!');
        await fetchOrderDetails();
      }
    } catch (err) {
      console.error('Save order error:', err);
      showToast.error(err.message || 'Failed to save order.');
    } finally {
      setSaving(false);
    }
  };

  // Finalize Order (Draft & has items)
  const handleFinalizeOrder = () => {
    showConfirm.warning({
      title: 'Finalize Order',
      message: 'Lock commercial prices and send order to manufacturing/production?',
      confirmText: 'Finalize',
      cancelText: 'Cancel',
      onConfirm: async () => {
        setActionLoading(true);
        try {
          await orderService.update(orderId, {
            OrderStatus: 'Finalized',
            FinalizedDate: new Date().toISOString(),
          });
          setOrderStatus('Finalized');
          showToast.success('Order finalized and sent to manufacturing!');
          fetchOrderDetails();
        } catch (err) {
          showToast.error(err.message || 'Failed to finalize order');
        } finally {
          setActionLoading(false);
        }
      },
    });
  };

  // Reopen Order (Admin only when finalized)
  const handleReopenOrder = () => {
    showConfirm({
      title: 'Reopen Order',
      message: 'Reopen order back to Draft mode to edit commercial items and pricing?',
      confirmText: 'Reopen',
      cancelText: 'Cancel',
      type: 'primary',
      onConfirm: async () => {
        setActionLoading(true);
        try {
          await orderService.update(orderId, {
            OrderStatus: 'Draft',
          });
          setOrderStatus('Draft');
          showToast.success('Order reopened to Draft! Items are now editable.');
          fetchOrderDetails();
        } catch (err) {
          showToast.error(err.message || 'Failed to reopen order');
        } finally {
          setActionLoading(false);
        }
      },
    });
  };

  // Export Handlers - 1:1 with Web ERP PI Exporter
  const handleExportPI = async (piType, groupBy = 'PLACEMENT', customPlacementOrder = null) => {
    setIsMenuOpen(false);
    if (!orderId) {
      showToast.warning('Please save the order before exporting');
      return;
    }
    const piName = piType === 'ARCHITECT' ? 'Architect' : piType === 'CLIENT' ? 'Customer' : 'Luxportia';
    const groupName = groupBy === 'FACTORY' ? 'Factory-wise' : 'Placement-wise';
    try {
      setIsExportingPI(true);
      const exportRes = await orderService.exportPI(orderId, piType, groupBy, null, customPlacementOrder);
      const downloadedName = exportRes?.filename || `${piName} PI (.xlsx)`;
      showToast.success(`File downloaded: ${downloadedName}`);
      setIsPlacementOrderModalOpen(false);
    } catch (err) {
      console.warn('PI Export Error:', err);
      showToast.error(err.message || 'Failed to export Proforma Invoice');
    } finally {
      setIsExportingPI(false);
    }
  };

  const handleOpenPlacementOrderModal = (piType) => {
    setIsMenuOpen(false);
    if (!orderId) {
      showToast.warning('Please save the order before exporting');
      return;
    }
    setPendingPlacementPiType(piType);
    setIsPlacementOrderModalOpen(true);
  };

  const handleExportQCPdf = async (filter = 'all') => {
    setIsMenuOpen(false);
    if (!orderId) {
      showToast.warning('Please save the order before generating QC report');
      return;
    }
    try {
      setIsExportingPI(true);
      const msg = filter === 'approved'
        ? 'Generating QC report for Approved items...'
        : 'Generating QC report for All items...';
      showToast.info(msg);
      const res = await orderService.exportQCPdf(orderId, { filter });
      const filename = res?.filename || (filter === 'approved' ? `Order_${orderId}_QC_Approved_Report.pdf` : `Order_${orderId}_QC_Report.pdf`);
      if (res?.savedToDownloads) {
        showToast.success(`QC report downloaded to Downloads folder:\n${filename}`);
      } else {
        showToast.success(`QC report generated: ${filename}`);
      }
    } catch (err) {
      console.warn('QC PDF Export Error:', err);
      showToast.error(err.message || 'Failed to generate QC report PDF');
    } finally {
      setIsExportingPI(false);
    }
  };

  // PI Extractor Success Handler (Direct State Binding with Upsert - Exact Web Parity)
  const handleImportSuccess = (payload, maybeFactoryId) => {
    let batches = [];
    if (Array.isArray(payload) && payload.length > 0 && payload[0]?.items) {
      batches = payload;
    } else if (Array.isArray(payload) && payload.length > 0) {
      batches = [{ factoryId: maybeFactoryId, items: payload }];
    } else {
      return;
    }

    let addedCount = 0;
    let updatedCount = 0;

    const newCurrencyRatesUpdates = {};
    batches.forEach((b) => {
      const fObj = factories.find((f) => String(f.FactoryId) === String(b.factoryId));
      const fCur = (b.factoryCurrency || fObj?.Currency || 'CNY').toString().trim().toUpperCase();
      if (!isRmbCur(fCur) && Number(b.exchangeRate) > 0) {
        newCurrencyRatesUpdates[fCur] = Number(b.exchangeRate);
      }
    });
    if (Object.keys(newCurrencyRatesUpdates).length > 0) {
      setCurrencyRates((prev) => ({ ...prev, ...newCurrencyRatesUpdates }));
    }

    setOrderItems((prev) => {
      const updatedList = [...prev];
      const preExistingCount = prev.length;
      const consumedListIndices = new Set();

      batches.forEach((batch) => {
        const selectedFactoryId = batch.factoryId;
        const extractedItems = batch.items || [];
        if (!Array.isArray(extractedItems) || extractedItems.length === 0) return;

        const selectedFactoryObj = factories.find((f) => String(f.FactoryId) === String(selectedFactoryId));
        const facCur = (batch.factoryCurrency || selectedFactoryObj?.Currency || 'CNY').toString().trim().toUpperCase();
        const isRmb = isRmbCur(facCur);
        const batchExRate = isRmb
          ? 1
          : (Number(batch.exchangeRate || newCurrencyRatesUpdates[facCur] || currencyRates?.[facCur] || 1) || 1);
        const isNetPrice = (selectedFactoryObj?.PricePolicy || 'MRP') === 'Net Price';
        const factoryMargin = isNetPrice ? Number(selectedFactoryObj?.MarginPercent || 0) : 0;

        // Inherit existing order discounts for this factory if items of this factory already exist in the order
        const existingFactoryItem = updatedList.find(
          (oi) => String(oi.FactoryId) === String(selectedFactoryId) || String(oi.Item?.FactoryId) === String(selectedFactoryId)
        );

        const factoryDisc = isNetPrice ? 0 : Number(
          existingFactoryItem?.FactoryDiscountPercent ??
          selectedFactoryObj?.FactoryDiscountPercent ??
          selectedFactoryObj?.DiscountPercentage ??
          0
        );
        const custDisc = isNetPrice ? 0 : Number(
          existingFactoryItem?.CustomerDiscountPercent ??
          selectedFactoryObj?.CustomerDiscountPercent ??
          Number(selectedCustomerObj?.CustomerDiscountPercent || 0)
        );

        extractedItems.forEach((row, idx) => {
          const rawExtractedColor = (row.ColorCode || row.ColorName || row.Color || row.ColorFinish || '').trim();

          // Check if extracted color matches an existing registered factory Color Master
          const factoryColors = colorMasterList.filter(
            (c) => String(c.FactoryId) === String(selectedFactoryId)
          );

          let resolvedColor = '';
          if (row.ColorCode) {
            const matchByCode = factoryColors.find((c) => c.ColorCode && c.ColorCode.toLowerCase().trim() === row.ColorCode.toLowerCase().trim());
            if (matchByCode) resolvedColor = matchByCode.ColorCode || matchByCode.ColorName;
          }
          if (!resolvedColor && row.ColorName) {
            const matchByName = factoryColors.find((c) => c.ColorName?.toLowerCase().trim() === row.ColorName.toLowerCase().trim());
            if (matchByName) resolvedColor = matchByName.ColorCode || matchByName.ColorName;
          }
          if (!resolvedColor && row.Color) {
            const matchByColor = factoryColors.find((c) =>
              (c.ColorCode && c.ColorCode.toLowerCase().trim() === row.Color.toLowerCase().trim()) ||
              (c.ColorName && c.ColorName.toLowerCase().trim() === row.Color.toLowerCase().trim())
            );
            if (matchByColor) resolvedColor = matchByColor.ColorCode || matchByColor.ColorName;
          }

          let itemDescription = (row.Description || '').trim();
          if (rawExtractedColor && !itemDescription.toLowerCase().includes(rawExtractedColor.toLowerCase())) {
            itemDescription = itemDescription ? `${itemDescription} | Color: ${rawExtractedColor}` : `Color: ${rawExtractedColor}`;
          }

          const cleanStr = (s) => (s || '').toString().toLowerCase().replace(/[^a-z0-9]/g, '');
          const extractDimNums = (s) => parseNormalizedDimensionKey(null, null, null, s);

          const targetCodeNorm = cleanStr(row.ItemCode);
          const targetModelNorm = cleanStr(row.ModelNo);
          const targetDimNorm = cleanStr(row.Dimension);
          const targetDimNums = extractDimNums(row.Dimension);

          const isMasterDimMatch = (itDim) => {
            if (!targetDimNums || !itDim) return true;
            const masterDimNums = extractDimNums(itDim);
            return !masterDimNums || masterDimNums === targetDimNums || cleanStr(itDim) === targetDimNorm;
          };

          const isMasterSkuMatch = (it) => {
            if (!it) return false;
            const itCode = cleanStr(it.ItemCode);
            const itModel = cleanStr(it.ModelNo);
            return Boolean(
              (targetCodeNorm && (itCode === targetCodeNorm || itModel === targetCodeNorm)) ||
              (targetModelNorm && (itModel === targetModelNorm || itCode === targetModelNorm)) ||
              (targetCodeNorm && itCode && (itCode.startsWith(targetCodeNorm) || targetCodeNorm.startsWith(itCode) || itCode.includes(targetCodeNorm) || targetCodeNorm.includes(itCode))) ||
              (targetModelNorm && itModel && (itModel.startsWith(targetModelNorm) || targetModelNorm.startsWith(itModel) || itModel.includes(targetModelNorm) || targetModelNorm.includes(itModel))) ||
              (targetCodeNorm && itModel && (itModel.startsWith(targetCodeNorm) || targetCodeNorm.startsWith(itModel))) ||
              (targetModelNorm && itCode && (itCode.startsWith(targetModelNorm) || targetCodeNorm.startsWith(itCode)))
            );
          };

          const matchedMasterItem = masterItems.find(
            (it) =>
              String(it.FactoryId) === String(selectedFactoryId) &&
              isMasterSkuMatch(it) &&
              isMasterDimMatch(it.Dimension)
          );

          const factoryRate = Number(row.FactoryRate ?? row.Rate ?? row.MRP ?? matchedMasterItem?.MRP ?? 1);
          const rate = isRmb ? factoryRate : Math.round(factoryRate * batchExRate * 100) / 100;
          const qty = Number(row.Quantity || 1);
          const ownerPrice = isNetPrice ? rate : Math.round(rate * (1 - factoryDisc / 100) * 100) / 100;
          const custPrice = isNetPrice
            ? (factoryMargin > 0 && factoryMargin < 100 ? Math.round((rate / (1 - factoryMargin / 100)) * 100) / 100 : rate)
            : Math.round(rate * (1 - custDisc / 100) * 100) / 100;

          // Find an unconsumed pre-existing order item matching Factory, SKU/Model & Dimension
          const existingIndex = updatedList.findIndex((existing, existingPos) => {
            if (existingPos >= preExistingCount || consumedListIndices.has(existingPos)) {
              return false;
            }
            const existingFactoryId = String(existing.FactoryId || existing.Item?.FactoryId || '');
            if (existingFactoryId && selectedFactoryId && String(existingFactoryId) !== String(selectedFactoryId)) {
              return false;
            }

            const existingItemId = existing.ItemId || existing.Item?.ItemId;
            const isItemIdMatch = Boolean(
              matchedMasterItem?.ItemId &&
              existingItemId &&
              String(matchedMasterItem.ItemId) === String(existingItemId)
            );

            const existingCodeNorm = cleanStr(existing.Item?.ItemCode || existing.ItemCode);
            const existingModelNorm = cleanStr(existing.Item?.ModelNo || existing.ModelNo);

            const isSkuMatch = Boolean(
              (targetCodeNorm && (existingCodeNorm === targetCodeNorm || existingModelNorm === targetCodeNorm)) ||
              (targetModelNorm && (existingModelNorm === targetModelNorm || existingCodeNorm === targetModelNorm)) ||
              (targetCodeNorm && existingCodeNorm && (existingCodeNorm.startsWith(targetCodeNorm) || targetCodeNorm.startsWith(existingCodeNorm) || existingCodeNorm.includes(targetCodeNorm) || targetCodeNorm.includes(existingCodeNorm))) ||
              (targetModelNorm && existingModelNorm && (existingModelNorm.startsWith(targetModelNorm) || targetModelNorm.startsWith(existingModelNorm) || existingModelNorm.includes(targetModelNorm) || targetModelNorm.includes(existingModelNorm))) ||
              (targetCodeNorm && existingModelNorm && (existingModelNorm.startsWith(targetCodeNorm) || targetCodeNorm.startsWith(existingModelNorm))) ||
              (targetModelNorm && existingCodeNorm && (existingCodeNorm.startsWith(targetModelNorm) || targetCodeNorm.startsWith(existingCodeNorm)))
            );

            if (!isItemIdMatch && !isSkuMatch) return false;

            const existingDim = existing.Item?.Dimension || existing.Dimension;
            const existingDimNums = extractDimNums(existingDim);
            if (targetDimNums && existingDimNums && targetDimNums !== existingDimNums) {
              return false;
            }

            return true;
          });

          if (existingIndex !== -1) {
            consumedListIndices.add(existingIndex);
            // Update in place
            const existing = updatedList[existingIndex];
            const existingItemObj = existing.Item || {};
            const updatedItemObj = {
              ...existingItemObj,
              ...(row.ImageUrl && (!existingItemObj.ImageUrl || row.ImageUrl !== existingItemObj.ImageUrl) ? { ImageUrl: row.ImageUrl } : {}),
              ...(row.Dimension && !existingItemObj.Dimension ? { Dimension: row.Dimension } : {}),
              ...(row.Material && !existingItemObj.Material ? { Material: row.Material } : {}),
              ...(row.ColorFinish && !existingItemObj.ColorFinish ? { ColorFinish: row.ColorFinish } : {}),
            };

            updatedList[existingIndex] = {
              ...existing,
              PricePolicy: isNetPrice ? 'Net Price' : 'MRP',
              MarginPercent: isNetPrice ? factoryMargin : 0,
              FactoryDiscountPercent: factoryDisc,
              CustomerDiscountPercent: custDisc,
              FactoryRate: factoryRate,
              FactoryExchangeRate: batchExRate,
              Rate: rate,
              Quantity: qty,
              TotalPrice: Math.round(ownerPrice * qty * 100) / 100,
              CustomerPrice: custPrice,
              Placement: existing.Placement || (row.Placement || '').trim() || '',
              Color: resolvedColor || existing.Color || null,
              Item: updatedItemObj,
            };
            updatedCount++;
          } else {
            // Insert new line item
            const tempId = `temp_pi_${Date.now()}_${idx}_${Math.random().toString(36).substr(2, 5)}`;
            const itemCode = row.ItemCode || row.ModelNo || `ITEM-${idx + 1}`;
            const itemName = row.ItemName || row.ModelNo || itemCode;

            const previewItem = {
              ItemCode: itemCode,
              ItemName: itemName,
              ModelNo: row.ModelNo || itemCode,
              Dimension: row.Dimension || null,
              Material: row.Material || null,
              ColorFinish: rawExtractedColor || null,
              Category: row.Category || 'Furniture',
              Description: itemDescription || itemName,
              Packing: row.Packing || null,
              CBM: row.CBM || null,
              GrossWeight: row.GrossWeight || null,
              HSNSACCode: row.HSNSACCode || null,
              MRP: rate,
              ImageUrl: row.ImageUrl || null,
              FactoryId: selectedFactoryId,
              Factory: selectedFactoryObj || null,
            };

            updatedList.push({
              OrderItemId: tempId,
              ItemId: matchedMasterItem ? matchedMasterItem.ItemId : null,
              FactoryId: selectedFactoryId,
              FactoryRate: factoryRate,
              FactoryExchangeRate: batchExRate,
              Rate: rate,
              Quantity: qty,
              TotalPrice: Math.round(ownerPrice * qty * 100) / 100,
              CustomerPrice: custPrice,
              PricePolicy: isNetPrice ? 'Net Price' : 'MRP',
              MarginPercent: isNetPrice ? factoryMargin : 0,
              FactoryDiscountPercent: factoryDisc,
              CustomerDiscountPercent: custDisc,
              Placement: (row.Placement || '').trim(),
              Color: resolvedColor || null,
              QCStatus: 'Pending',
              PackingStatus: 'Pending',
              ContainerStatus: 'Pending',
              Item: matchedMasterItem ? { ...matchedMasterItem, ImageUrl: row.ImageUrl || matchedMasterItem.ImageUrl } : previewItem,
              Factory: selectedFactoryObj || (matchedMasterItem ? matchedMasterItem.Factory : null),
              isFromPI: true,
              isPendingMasterCreation: !matchedMasterItem,
              pendingMasterData: !matchedMasterItem ? previewItem : null,
            });
            addedCount++;
          }
        });
      });

      return updatedList;
    });

    setActiveTab('items');
    showToast.success(`Imported ${addedCount + updatedCount} item(s) to order!`);
  };

  // Auto-ingest staged PI batch when navigated from PI Extractor screen ("Create Order")
  const stagedPIAppliedRef = useRef(false);
  useEffect(() => {
    if (isCreate && route.params?.stagedPIBatch && factories.length > 0 && !stagedPIAppliedRef.current) {
      stagedPIAppliedRef.current = true;
      handleImportSuccess([route.params.stagedPIBatch]);
    }
  }, [isCreate, route.params?.stagedPIBatch, factories]);

  if (loading && !order) {
    return (
      <SafeAreaView style={[styles.safeArea, { backgroundColor: colors.background }]}>
        <View style={styles.centerContainer}>
          <ActivityIndicator size="large" color={colors.primary} />
          <Text style={[styles.loadingText, { color: colors.textSecondary }]}>
            Loading Order Workspace...
          </Text>
        </View>
      </SafeAreaView>
    );
  }

  const orderCodeDisplay = order?.OrderCode || (orderId ? `SO-${String(orderId).padStart(3, '0')}` : 'New Order');
  const resolvedStatusConfig = resolveOrderStatus(order, orderItems);

  const rawCreatedDate = order?.CreatedDate || order?.CreatedAt || order?.created_at;
  const createdOnDate = rawCreatedDate
    ? new Date(rawCreatedDate).toLocaleDateString('en-GB', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      })
    : null;
  const createdByName = order?.CreatedBy || order?.CreatedByUser?.Username || order?.CreatedByUser?.Name || order?.creator?.name || 'Admin';

  return (
    <SafeAreaView edges={['top']} style={[styles.safeArea, { backgroundColor: colors.background }]}>
      <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} backgroundColor={colors.surface} />

      {/* 1. Header Bar */}
      <View style={[styles.topHeader, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}>
        <View style={styles.headerLeft}>
          <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backBtn} activeOpacity={0.7}>
            <MaterialCommunityIcons name="arrow-left" size={24} color={colors.text} />
          </TouchableOpacity>
          <View style={styles.headerTitleWrap}>
            <View style={styles.orderTitleRow}>
              <Text style={[styles.orderCode, { color: colors.text }]} numberOfLines={1}>
                {orderCodeDisplay}
              </Text>
              <AppStatusBadge label={resolvedStatusConfig.label} type={resolvedStatusConfig.type} />
            </View>
            <Text
              style={[styles.orderMeta, { color: colors.textSecondary }]}
              numberOfLines={1}
              ellipsizeMode="tail"
            >
              {createdOnDate ? `Created on ${createdOnDate} · Created by ${createdByName}` : 'New Order Draft'}
            </Text>
          </View>
        </View>

        {/* Top Right Action Menu - only for saved orders */}
        {!isCreate && orderId ? (
          <TouchableOpacity onPress={() => setIsMenuOpen(true)} style={styles.menuBtn} activeOpacity={0.7}>
            <MaterialCommunityIcons name="dots-vertical" size={24} color={colors.text} />
          </TouchableOpacity>
        ) : null}
      </View>

      {/* 2. Primary Tabs: Details, Items, and Payments (when order exists) */}
      <View style={[styles.segmentedTabBar, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}>
        <TouchableOpacity
          onPress={() => setActiveTab('info')}
          style={[styles.segmentTab, activeTab === 'info' && { borderBottomColor: colors.primary, borderBottomWidth: 2.5 }]}
        >
          <Text style={[styles.tabLabel, { color: activeTab === 'info' ? colors.primary : colors.textSecondary }]}>
            Details
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          onPress={() => setActiveTab('items')}
          style={[styles.segmentTab, activeTab === 'items' && { borderBottomColor: colors.primary, borderBottomWidth: 2.5 }]}
        >
          <Text style={[styles.tabLabel, { color: activeTab === 'items' ? colors.primary : colors.textSecondary }]}>
            Items
          </Text>
          <View style={[styles.tabBadge, { backgroundColor: isDark ? 'rgba(99, 102, 241, 0.2)' : '#ede9fe' }]}>
            <Text style={[styles.tabBadgeText, { color: '#6366f1' }]}>{orderItems.length}</Text>
          </View>
        </TouchableOpacity>

        {!isCreate && orderId ? (
          <TouchableOpacity
            onPress={() => setActiveTab('payments')}
            style={[styles.segmentTab, activeTab === 'payments' && { borderBottomColor: colors.primary, borderBottomWidth: 2.5 }]}
          >
            <Text style={[styles.tabLabel, { color: activeTab === 'payments' ? colors.primary : colors.textSecondary }]}>
              Payments
            </Text>
          </TouchableOpacity>
        ) : null}
      </View>

      {/* 3. Main Workspace Tab Content */}
      <View style={styles.contentContainer}>
        {/* TAB 1: ORDER INFO (With Merged Attachments & Remarks) */}
        {activeTab === 'info' && (
          <ScrollView contentContainerStyle={styles.formScroll} showsVerticalScrollIndicator={false}>
            {/* Customer Dropdown */}
            <AppDropdownInput
              label="Customer *"
              placeholder="Select customer..."
              options={customers}
              value={customerId}
              error={errors.customerId}
              onSelect={(val) => {
                setCustomerId(val);
                if (errors.customerId) {
                  setErrors((prev) => ({ ...prev, customerId: null }));
                }
              }}
            />

            {/* Selected Customer Contact Details Card */}
            {selectedCustomerObj && (
              <AppCard style={styles.customerCard}>
                <View style={styles.custHeaderRow}>
                  <Text style={[styles.custName, { color: colors.text }]}>
                    {selectedCustomerObj.CustomerName}
                  </Text>
                  {selectedCustomerObj.GSTIN ? (
                    <Text style={[styles.custGstin, { color: colors.textSecondary }]}>
                      GSTIN: {String(selectedCustomerObj.GSTIN)}
                    </Text>
                  ) : null}
                </View>

                <View style={styles.custInfoGrid}>
                  <View style={styles.custInfoItem}>
                    <Text style={[styles.custFieldLabel, { color: colors.textTertiary }]}>Contact Person</Text>
                    <Text style={[styles.custFieldValue, { color: colors.text }]}>
                      {selectedCustomerObj.ContactPerson ? String(selectedCustomerObj.ContactPerson) : '—'}
                    </Text>
                  </View>
                  <View style={styles.custInfoItem}>
                    <Text style={[styles.custFieldLabel, { color: colors.textTertiary }]}>Phone</Text>
                    <Text style={[styles.custFieldValue, { color: colors.text }]}>
                      {selectedCustomerObj.Phone ? String(selectedCustomerObj.Phone) : '—'}
                    </Text>
                  </View>
                </View>

                {selectedCustomerObj.Email ? (
                  <View style={{ marginTop: 6 }}>
                    <Text style={[styles.custFieldLabel, { color: colors.textTertiary }]}>Email</Text>
                    <Text style={[styles.custFieldValue, { color: colors.text }]}>
                      {String(selectedCustomerObj.Email)}
                    </Text>
                  </View>
                ) : null}

                <View style={styles.addressBlock}>
                  <Text style={[styles.custFieldLabel, { color: colors.textTertiary }]}>Billing Address</Text>
                  <Text style={[styles.custFieldValue, { color: colors.text }]}>
                    {formatAddress(selectedCustomerObj.BillingAddress)}
                  </Text>
                </View>

                <View style={[styles.addressBlock, { borderTopWidth: 0, paddingTop: 4 }]}>
                  <Text style={[styles.custFieldLabel, { color: colors.textTertiary }]}>Shipping Address</Text>
                  <Text style={[styles.custFieldValue, { color: colors.text }]}>
                    {selectedCustomerObj.ShippingAddress && formatAddress(selectedCustomerObj.ShippingAddress) !== '—'
                      ? formatAddress(selectedCustomerObj.ShippingAddress)
                      : 'Same as billing'}
                  </Text>
                </View>
              </AppCard>
            )}

            {/* Architect Dropdown */}
            <AppDropdownInput
              label="Architect"
              placeholder="Select architect..."
              options={architects}
              value={architectId}
              onSelect={setArchitectId}
            />

            {/* Project Name */}
            <AppTextInput
              label="Project Name"
              placeholder=""
              value={projectName}
              onChangeText={setProjectName}
            />

            {/* Stacked Financial & Logistics Parameters (No Card / No Header) */}
            <AppTextInput
              label="Service Charge (%)"
              placeholder="5.0"
              keyboardType="numeric"
              value={serviceChargePercent}
              onChangeText={setServiceChargePercent}
            />

            <AppTextInput
              label="Logistic Charge (%)"
              placeholder="25.0"
              keyboardType="numeric"
              value={logisticChargePercent}
              onChangeText={setLogisticChargePercent}
            />

            <AppTextInput
              label={activeForeignCurrencies.length > 0 ? 'RMB → INR Rate (₹)' : 'Exchange Rate (RMB → INR)'}
              placeholder="e.g. 11.80"
              keyboardType="numeric"
              value={exchangeRate}
              onChangeText={setExchangeRate}
            />

            {activeForeignCurrencies.map((curCode) => (
              <AppTextInput
                key={`mobile_ex_rate_${curCode}`}
                label={`${curCode} → RMB Rate (¥)`}
                placeholder={`1 ${curCode} = ? RMB (¥)`}
                keyboardType="numeric"
                value={String(currencyRates?.[curCode] ?? '')}
                onChangeText={(val) => handleForeignCurrencyRateChange(curCode, val)}
              />
            ))}

            <AppTextInput
              label="Logistic Rate / CBM"
              placeholder="e.g. 15000"
              keyboardType="numeric"
              value={perCbmLogisticRate}
              onChangeText={setPerCbmLogisticRate}
            />

            {/* Merged Attachments Section */}
            <View style={{ marginTop: 4 }}>
              <AppAttachmentInput
                label="Attachments"
                value={attachmentsValue}
                onChange={setAttachmentsValue}
                multiple={true}
                folder="orders"
              />
            </View>

            {/* Merged Remarks / Instructions */}
            <AppTextInput
              label="Remarks"
              placeholder=""
              value={remarks}
              onChangeText={setRemarks}
              multiline
              numberOfLines={4}
              style={{ minHeight: 90 }}
            />
          </ScrollView>
        )}

        {/* TAB 2: LINE ITEMS */}
        {activeTab === 'items' && (
          <View style={styles.tabContent}>
            {/* Sub-Tabs: Active vs Removed (Unrestricted & Permanent Parity with Web ERP) */}
            <View style={[styles.subTabsContainer, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}>
              <TouchableOpacity
                onPress={() => {
                  setActiveItemSubTab('active');
                  setSelectedItemIds([]);
                }}
                style={[
                  styles.subTabItem,
                  activeItemSubTab === 'active' && {
                    borderBottomColor: colors.primary,
                    borderBottomWidth: 2.5,
                  },
                ]}
                activeOpacity={0.7}
              >
                <Text
                  style={[
                    styles.subTabText,
                    {
                      color: activeItemSubTab === 'active' ? colors.primary : colors.textSecondary,
                      fontWeight: activeItemSubTab === 'active' ? '700' : '500',
                    },
                  ]}
                >
                  Active ({orderItems.length})
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => {
                  setActiveItemSubTab('deleted');
                  setSelectedItemIds([]);
                }}
                style={[
                  styles.subTabItem,
                  activeItemSubTab === 'deleted' && {
                    borderBottomColor: '#ef4444',
                    borderBottomWidth: 2.5,
                  },
                ]}
                activeOpacity={0.7}
              >
                <Text
                  style={[
                    styles.subTabText,
                    {
                      color: activeItemSubTab === 'deleted' ? '#ef4444' : colors.textSecondary,
                      fontWeight: activeItemSubTab === 'deleted' ? '700' : '500',
                    },
                  ]}
                >
                  Removed ({deletedItems.length})
                </Text>
              </TouchableOpacity>
            </View>

            {/* Bulk Action Floating Bar (Draft Bulk Delete & Finalized Bulk QC - Web ERP Parity) */}
            {selectedItemIds.length > 0 && activeItemSubTab === 'active' && (isDraft ? permissions.canDelete : permissions.canUpdate) && (
              <View style={[styles.bulkQcBar, { backgroundColor: isDark ? colors.surface : '#ffffff', borderColor: colors.border }]}>
                <View style={styles.bulkQcLeft}>
                  <Text style={[styles.bulkCountText, { color: colors.text }]}>
                    {selectedItemIds.length} selected
                  </Text>
                  <TouchableOpacity
                    onPress={() => setSelectedItemIds([])}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  >
                    <Text style={[styles.clearText, { color: colors.textTertiary }]}>Clear</Text>
                  </TouchableOpacity>
                </View>

                {isDraft ? (
                  <TouchableOpacity
                    onPress={handleBulkDeleteItems}
                    style={[styles.bulkApproveBtn, { backgroundColor: '#ef4444' }]}
                    activeOpacity={0.8}
                  >
                    <MaterialCommunityIcons name="trash-can-outline" size={16} color="#ffffff" />
                    <Text style={styles.bulkApproveBtnText}>
                      Delete ({selectedItemIds.length})
                    </Text>
                  </TouchableOpacity>
                ) : (
                  <TouchableOpacity
                    onPress={handleBulkApproveQC}
                    disabled={isBulkApprovingQC}
                    style={styles.bulkApproveBtn}
                    activeOpacity={0.8}
                  >
                    {isBulkApprovingQC ? (
                      <ActivityIndicator size="small" color="#ffffff" />
                    ) : (
                      <>
                        <MaterialCommunityIcons name="check-circle" size={16} color="#ffffff" />
                        <Text style={styles.bulkApproveBtnText}>
                          Approve QC ({selectedItemIds.length})
                        </Text>
                      </>
                    )}
                  </TouchableOpacity>
                )}
              </View>
            )}

            {/* Search & Action Toolbar (Matching mockup: inline search + Import PI) */}
            <View style={styles.toolbarContainer}>
              <View style={styles.searchRow}>
                <View style={{ flex: 1 }}>
                  <AppTextInput
                    placeholder={
                      activeItemSubTab === 'active'
                        ? 'Search items, code, factory'
                        : 'Search removed items'
                    }
                    icon="magnify"
                    value={itemsSearch}
                    onChangeText={setItemsSearch}
                    style={{ marginBottom: 0 }}
                    rightAccessory={
                      <TouchableOpacity
                        onPress={() => {
                          setDraftItemFilters({ ...appliedItemFilters });
                          setIsItemFilterSheetOpen(true);
                        }}
                        style={{ paddingHorizontal: 10, justifyContent: 'center', alignItems: 'center', position: 'relative' }}
                        activeOpacity={0.7}
                        hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                      >
                        <MaterialCommunityIcons
                          name="filter-variant"
                          size={20}
                          color={activeItemFilterCount > 0 ? colors.primary : colors.textSecondary}
                        />
                        {activeItemFilterCount > 0 && (
                          <View
                            style={{
                              position: 'absolute',
                              top: 6,
                              right: 4,
                              minWidth: 15,
                              height: 15,
                              borderRadius: 8,
                              backgroundColor: colors.primary,
                              alignItems: 'center',
                              justifyContent: 'center',
                              paddingHorizontal: 3,
                            }}
                          >
                            <Text style={{ color: '#ffffff', fontSize: 9, fontWeight: '800' }}>
                              {activeItemFilterCount}
                            </Text>
                          </View>
                        )}
                      </TouchableOpacity>
                    }
                  />
                </View>

                {/* Import PI Button (Draft & Active Tab only) */}
                {isDraft && permissions.canCreate && activeItemSubTab === 'active' ? (
                  <TouchableOpacity
                    onPress={() => setIsImportPIModalOpen(true)}
                    style={[
                      styles.importPiBtn,
                      {
                        backgroundColor: isDark ? 'rgba(255, 255, 255, 0.08)' : '#ffffff',
                        borderColor: colors.border,
                      },
                    ]}
                    activeOpacity={0.8}
                  >
                    <Text style={[styles.importPiText, { color: colors.text }]}>Import PI</Text>
                  </TouchableOpacity>
                ) : null}

                {/* Quick Add Item Button (Draft & Active Tab only) */}
                {isDraft && permissions.canCreate && activeItemSubTab === 'active' ? (
                  <TouchableOpacity
                    onPress={() => {
                      setEditingOrderItem(null);
                      setIsAddingInlineItem(true);
                    }}
                    style={[styles.quickAddBtn, { backgroundColor: colors.primary }]}
                    activeOpacity={0.8}
                  >
                    <MaterialCommunityIcons name="plus" size={18} color="#ffffff" />
                  </TouchableOpacity>
                ) : null}

                {/* Upload QC Photos Button (Finalized & Active Tab only) */}
                {!isDraft && hasItems && activeItemSubTab === 'active' ? (
                  <TouchableOpacity
                    onPress={() => setIsQCModalOpen(true)}
                    style={[styles.quickQcBtn, { backgroundColor: isDark ? 'rgba(56, 189, 248, 0.15)' : '#e0f2fe' }]}
                    activeOpacity={0.8}
                  >
                    <MaterialCommunityIcons name="camera-outline" size={18} color={colors.primary} />
                  </TouchableOpacity>
                ) : null}
              </View>
            </View>

            {/* Line Items List with Top Inline New/Edit Item Card */}
            <FlatList
              ref={itemsFlatListRef}
              data={activeItemSubTab === 'active' ? filteredItems : filteredDeletedItems}
              keyExtractor={(item, idx) => String(item.OrderItemId || item.id || `item-${idx}`)}
              contentContainerStyle={styles.itemsListScroll}
              showsVerticalScrollIndicator={false}
              ListHeaderComponent={
                activeItemSubTab === 'active' ? (
                  isAddingInlineItem ? (
                    <NewOrderItemCard
                      masterItems={masterItems}
                      factories={factories}
                      existingItems={orderItems}
                      existingPlacements={existingPlacements}
                      colorMasterList={colorMasterList}
                      onAddLocalColor={handleAddLocalColor}
                      defaultCustomerDiscount={Number(selectedCustomerObj?.CustomerDiscountPercent || 0)}
                      serviceChargePercent={summaryTotals.serviceChargePercent}
                      logisticChargePercent={summaryTotals.logisticChargePercent}
                      exchangeRate={summaryTotals.exchangeRate}
                      currencyRates={currencyRates}
                      onSave={handleSaveInlineItem}
                      onCancel={() => setIsAddingInlineItem(false)}
                      loading={savingInlineItem}
                    />
                  ) : editingOrderItem ? (
                    <NewOrderItemCard
                      editingItem={editingOrderItem}
                      masterItems={masterItems}
                      factories={factories}
                      existingItems={orderItems}
                      existingPlacements={existingPlacements}
                      colorMasterList={colorMasterList}
                      onAddLocalColor={handleAddLocalColor}
                      defaultCustomerDiscount={Number(selectedCustomerObj?.CustomerDiscountPercent || 0)}
                      serviceChargePercent={summaryTotals.serviceChargePercent}
                      logisticChargePercent={summaryTotals.logisticChargePercent}
                      exchangeRate={summaryTotals.exchangeRate}
                      currencyRates={currencyRates}
                      onSave={handleSaveInlineItem}
                      onCancel={() => setEditingOrderItem(null)}
                      loading={savingInlineItem}
                    />
                  ) : null
                ) : null
              }
              renderItem={({ item }) => (
                <OrderItemCard
                  orderItem={item}
                  serviceChargePercent={summaryTotals.serviceChargePercent}
                  logisticChargePercent={summaryTotals.logisticChargePercent}
                  exchangeRate={summaryTotals.exchangeRate}
                  orderAttachments={order?.Attachments || []}
                  isDraft={isDraft}
                  selectable={activeItemSubTab === 'active' && (isDraft ? permissions.canDelete : permissions.canUpdate)}
                  isSelected={selectedItemIds.includes(item.OrderItemId)}
                  onToggleSelect={() => {
                    setSelectedItemIds((prev) =>
                      prev.includes(item.OrderItemId)
                        ? prev.filter((id) => id !== item.OrderItemId)
                        : [...prev, item.OrderItemId]
                    );
                  }}
                  onEdit={() => {
                    if (isDraft && activeItemSubTab === 'active') {
                      setIsAddingInlineItem(false);
                      setEditingOrderItem(item);
                      setTimeout(() => {
                        itemsFlatListRef.current?.scrollToOffset?.({ offset: 0, animated: true });
                      }, 100);
                    }
                  }}
                  onDelete={
                    activeItemSubTab === 'active' && isDraft && permissions.canDelete
                      ? handleDeleteItem
                      : null
                  }
                  onRestore={
                    activeItemSubTab === 'deleted' && permissions.canUpdate
                      ? handleRestoreItem
                      : null
                  }
                  onToggleCbmSource={isDraft && activeItemSubTab === 'active' ? handleToggleCbmSource : null}
                  plCbmMatches={plMatchesByItemId[String(item.OrderItemId)] || []}
                />
              )}
              ListEmptyComponent={
                !isAddingInlineItem && !editingOrderItem ? (
                  loadingItems ? (
                    <View style={styles.emptyContainer}>
                      <ActivityIndicator size="small" color={colors.primary} />
                      <Text style={[styles.emptySub, { color: colors.textSecondary, marginTop: 10 }]}>
                        Loading order items...
                      </Text>
                    </View>
                  ) : (
                    <View style={styles.emptyContainer}>
                      <MaterialCommunityIcons
                        name={activeItemSubTab === 'active' ? 'package-variant' : 'delete-empty-outline'}
                        size={48}
                        color={colors.textTertiary}
                      />
                      <Text style={[styles.emptyTitle, { color: colors.text }]}>
                        {activeItemSubTab === 'active' ? 'No Line Items' : 'No Removed Items'}
                      </Text>
                      <Text style={[styles.emptySub, { color: colors.textSecondary }]}>
                        {activeItemSubTab === 'active'
                          ? isDraft
                            ? 'Use "Add Item" or "Import PI" above to add products to this sales order.'
                            : 'No items in this order.'
                          : 'Items removed from this order will appear here.'}
                      </Text>
                    </View>
                  )
                ) : null
              }
            />
          </View>
        )}

        {/* TAB 3: PAYMENTS WORKSPACE (1:1 Web ERP Parity) */}
        {activeTab === 'payments' && (
          <OrderPaymentsWorkspace
            order={order ? {
              ...order,
              OrderItems: orderItems,
              Customer: selectedCustomerObj || order?.Customer,
            } : {
              OrderId: orderId,
              OrderCode: orderCodeDisplay,
              OrderItems: orderItems,
              Customer: selectedCustomerObj || order?.Customer,
              Payments: order?.Payments || [],
              ServiceChargePercent: serviceChargePercent,
              LogisticChargePercent: logisticChargePercent,
            }}
            factories={factories}
            onRefresh={fetchOrderDetails}
          />
        )}
      </View>

      {/* 4. Sticky Bottom Financial Dock (Matching Mockup 1:1) - only on 'info' and 'items' tabs */}
      {activeTab !== 'payments' && !isFinancialSheetOpen && !isQCModalOpen && !isImportPIModalOpen && !isReconcileFactoryPIOpen && (
        <View style={[styles.bottomDock, { backgroundColor: colors.surface, borderTopColor: colors.border }]}>
          {/* Row 1: Dual Totals (Customer total & Factory total) */}
          <TouchableOpacity
            onPress={() => setIsFinancialSheetOpen(true)}
            style={styles.dockTotalsRow}
            activeOpacity={0.8}
          >
            <View style={{ flex: 1, minWidth: 0, paddingRight: 8 }}>
              <Text style={[styles.dockTotalLabel, { color: colors.textTertiary }]}>Customer total</Text>
              <Text
                style={[styles.dockCustTotalVal, { color: '#059669' }]}
                numberOfLines={1}
                adjustsFontSizeToFit={true}
                minimumFontScale={0.75}
              >
                {orderCurSym}{summaryTotals.grandTotalCustomer.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </Text>
              {summaryTotals.exchangeRate > 0 && (
                <Text style={styles.dockInrVal} numberOfLines={1}>
                  (₹{(summaryTotals.grandTotalCustomer * summaryTotals.exchangeRate).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })})
                </Text>
              )}
            </View>

            <View style={{ flex: 1, minWidth: 0, alignItems: 'flex-end', paddingLeft: 8 }}>
              <Text style={[styles.dockTotalLabel, { color: colors.textTertiary }]}>Factory total</Text>
              <Text
                style={[styles.dockFactTotalVal, { color: '#4f46e5' }]}
                numberOfLines={1}
                adjustsFontSizeToFit={true}
                minimumFontScale={0.75}
              >
                {orderCurSym}{summaryTotals.grandTotalFactory.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </Text>
              {summaryTotals.exchangeRate > 0 && (
                <Text style={[styles.dockInrVal, { textAlign: 'right' }]} numberOfLines={1}>
                  (₹{(summaryTotals.grandTotalFactory * summaryTotals.exchangeRate).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })})
                </Text>
              )}
            </View>
          </TouchableOpacity>

          {/* Row 2: Finalize & Save Changes Buttons */}
          <View style={styles.dockButtonsRow}>
            {!isCreate && isDraft && hasItems && permissions.canUpdate ? (
              <TouchableOpacity
                onPress={handleFinalizeOrder}
                disabled={actionLoading}
                style={[styles.dockOutlineBtn, { borderColor: '#4f46e5' }]}
                activeOpacity={0.7}
              >
                <Text style={[styles.dockOutlineBtnText, { color: '#4f46e5' }]}>Finalize</Text>
              </TouchableOpacity>
            ) : null}

            {!isCreate && !isDraft && isAdmin ? (
              <TouchableOpacity
                onPress={handleReopenOrder}
                disabled={actionLoading}
                style={[styles.dockOutlineBtn, { borderColor: '#f59e0b' }]}
                activeOpacity={0.7}
              >
                <Text style={[styles.dockOutlineBtnText, { color: '#d97706' }]}>Reopen Draft</Text>
              </TouchableOpacity>
            ) : null}

            {canSave ? (
              <TouchableOpacity
                onPress={handleSaveOrder}
                disabled={saving}
                style={[styles.dockSolidBtn, { backgroundColor: '#4f46e5' }]}
                activeOpacity={0.8}
              >
                {saving ? (
                  <ActivityIndicator size="small" color="#ffffff" />
                ) : (
                  <Text style={styles.dockSolidBtnText}>
                    {isCreate ? 'Create Order' : 'Save Changes'}
                  </Text>
                )}
              </TouchableOpacity>
            ) : null}
          </View>
        </View>
      )}

      {/* 5. Modals */}
      <OrderFinancialSummarySheet
        visible={isFinancialSheetOpen}
        onClose={() => setIsFinancialSheetOpen(false)}
        totals={summaryTotals}
        isRoundOff={isRoundOff}
        onToggleRoundOff={setIsRoundOff}
        currencySymbol={orderCurSym}
      />

      <OrderQCPhotosModal
        visible={isQCModalOpen}
        onClose={() => setIsQCModalOpen(false)}
        orderId={orderId}
        order={order}
        orderItems={orderItems}
        attachments={order?.Attachments || []}
        onPhotosUpdated={fetchOrderDetails}
      />

      <ImportPIModal
        visible={isImportPIModalOpen}
        orderId={orderId}
        formValues={{
          CustomerId: customerId,
          ArchitectId: architectId,
          ProjectName: projectName,
          Remarks: remarks,
          ServiceChargePercent: serviceChargePercent,
          LogisticChargePercent: logisticChargePercent,
        }}
        onClose={() => setIsImportPIModalOpen(false)}
        onOrderCreated={(newOrderId) => {
          if (newOrderId) {
            navigation.setParams({ orderId: newOrderId });
          }
        }}
        onRefresh={fetchOrderDetails}
      />

      {/* Line Items Filter Bottom Sheet */}
      <Modal
        visible={isItemFilterSheetOpen}
        transparent
        animationType="slide"
        statusBarTranslucent={true}
        onRequestClose={() => setIsItemFilterSheetOpen(false)}
      >
        <View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.5)' }}>
          <TouchableOpacity
            style={StyleSheet.absoluteFillObject}
            activeOpacity={1}
            onPress={() => setIsItemFilterSheetOpen(false)}
          />
          <View
            style={{
              backgroundColor: isDark ? colors.surface : '#ffffff',
              borderTopLeftRadius: 20,
              borderTopRightRadius: 20,
              borderTopWidth: 1,
              borderTopColor: colors.border,
              maxHeight: '75%',
              paddingBottom: Math.max(insets.bottom, 18),
            }}
          >
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                paddingHorizontal: 18,
                paddingVertical: 14,
                borderBottomWidth: 1,
                borderBottomColor: colors.border,
              }}
            >
              <Text style={{ fontSize: 16, fontWeight: '700', color: colors.text }}>
                Filter Line Items
              </Text>
              <TouchableOpacity onPress={() => setIsItemFilterSheetOpen(false)} style={{ padding: 4 }}>
                <MaterialCommunityIcons name="close" size={20} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            <ScrollView contentContainerStyle={{ padding: 16, gap: 10 }} keyboardShouldPersistTaps="handled">
              <AppDropdownInput
                label="Factory"
                placeholder="All Factories"
                searchable={true}
                options={itemFilterFactoryOptions}
                value={draftItemFilters.factoryId}
                onSelect={(val) => setDraftItemFilters((prev) => ({ ...prev, factoryId: val }))}
              />
              <AppDropdownInput
                label="Status"
                placeholder="All Statuses"
                options={[
                  { label: 'QC Pending', value: 'QC Pending' },
                  { label: 'QC Approved', value: 'QC Approved' },
                  { label: 'Packing List Assigned', value: 'Packing List Assigned' },
                  { label: 'Packing List Approved', value: 'Packing List Approved' },
                  { label: 'Container Allocated', value: 'Container Allocated' },
                  { label: 'Ready for Dispatch', value: 'Ready for Dispatch' },
                  { label: 'In Transit', value: 'In Transit' },
                ]}
                value={draftItemFilters.status}
                onSelect={(val) => setDraftItemFilters((prev) => ({ ...prev, status: val }))}
              />
              <AppDropdownInput
                label="Placement"
                placeholder="All Placements"
                searchable={true}
                options={itemFilterPlacementOptions}
                value={draftItemFilters.placement}
                onSelect={(val) => setDraftItemFilters((prev) => ({ ...prev, placement: val }))}
              />
            </ScrollView>

            <View
              style={{
                flexDirection: 'row',
                gap: 10,
                paddingHorizontal: 16,
                paddingTop: 12,
                borderTopWidth: 1,
                borderTopColor: colors.border,
              }}
            >
              <AppButton
                title="Reset"
                variant="outline"
                onPress={() => {
                  const empty = { factoryId: null, status: null, placement: null };
                  setDraftItemFilters(empty);
                  setAppliedItemFilters(empty);
                  setIsItemFilterSheetOpen(false);
                }}
                style={{ flex: 1 }}
              />
              <AppButton
                title="Apply Filters"
                onPress={() => {
                  setAppliedItemFilters({ ...draftItemFilters });
                  setIsItemFilterSheetOpen(false);
                }}
                style={{ flex: 1.4 }}
              />
            </View>
          </View>
        </View>
      </Modal>

      {/* Placement Priority Ordering Modal for Placement-wise PI Export */}
      <ExportPlacementOrderModal
        visible={isPlacementOrderModalOpen}
        onClose={() => setIsPlacementOrderModalOpen(false)}
        piType={pendingPlacementPiType}
        orderItems={orderItems}
        isExporting={isExportingPI}
        onExport={(orderedPlacements) =>
          handleExportPI(pendingPlacementPiType, 'PLACEMENT', orderedPlacements)
        }
      />

      {/* Top Right Actions Modal Menu */}
      <Modal visible={isMenuOpen} transparent animationType="fade" statusBarTranslucent={true} onRequestClose={() => setIsMenuOpen(false)}>
        <TouchableOpacity style={styles.menuBackdrop} activeOpacity={1} onPress={() => setIsMenuOpen(false)}>
          <View style={[styles.menuSheet, { backgroundColor: isDark ? colors.surface : '#ffffff', borderColor: colors.border }]}>
            <ScrollView showsVerticalScrollIndicator={false} bounces={false}>

              {/* 1. Luxportia PI */}
              <TouchableOpacity
                onPress={() => {
                  setIsMenuOpen(false);
                  setSelectedPiTypeForSubMenu('LUXPORTIA');
                }}
                style={styles.menuItem}
                activeOpacity={0.7}
              >
                <View style={{ flex: 1, marginLeft: 10 }}>
                  <Text style={[styles.menuItemText, { color: colors.text }]}>Luxportia PI</Text>
                </View>
                <MaterialCommunityIcons name="chevron-right" size={18} color={colors.textTertiary || '#94a3b8'} />
              </TouchableOpacity>

              {/* 2. Client PI */}
              <TouchableOpacity
                onPress={() => {
                  setIsMenuOpen(false);
                  setSelectedPiTypeForSubMenu('CLIENT');
                }}
                style={styles.menuItem}
                activeOpacity={0.7}
              >
                <View style={{ flex: 1, marginLeft: 10 }}>
                  <Text style={[styles.menuItemText, { color: colors.text }]}>Client PI</Text>
                </View>
                <MaterialCommunityIcons name="chevron-right" size={18} color={colors.textTertiary || '#94a3b8'} />
              </TouchableOpacity>

              {/* 3. Architect PI */}
              <TouchableOpacity
                onPress={() => {
                  setIsMenuOpen(false);
                  setSelectedPiTypeForSubMenu('ARCHITECT');
                }}
                style={styles.menuItem}
                activeOpacity={0.7}
              >
                <View style={{ flex: 1, marginLeft: 10 }}>
                  <Text style={[styles.menuItemText, { color: colors.text }]}>Architect PI</Text>
                </View>
                <MaterialCommunityIcons name="chevron-right" size={18} color={colors.textTertiary || '#94a3b8'} />
              </TouchableOpacity>

              {/* 4. Factory PI - Only shown after finalizing order (!isDraft) */}
              {!isDraft && (
                <TouchableOpacity
                  onPress={() => {
                    setIsMenuOpen(false);
                    setIsFactoryPIModalOpen(true);
                  }}
                  style={styles.menuItem}
                  activeOpacity={0.7}
                >
                  <View style={{ flex: 1, marginLeft: 10 }}>
                    <Text style={[styles.menuItemText, { color: colors.text }]}>Factory PI</Text>
                  </View>
                  <MaterialCommunityIcons name="chevron-right" size={18} color={colors.textTertiary || '#94a3b8'} />
                </TouchableOpacity>
              )}

              {/* 5. Reconcile Factory PI - Only shown after finalizing order (!isDraft) */}
              {!isDraft && (
                <TouchableOpacity
                  onPress={() => {
                    setIsMenuOpen(false);
                    setIsReconcileFactoryPIOpen(true);
                  }}
                  style={styles.menuItem}
                  activeOpacity={0.7}
                >
                  <View style={{ flex: 1, marginLeft: 10 }}>
                    <Text style={[styles.menuItemText, { color: colors.text, fontWeight: '600' }]}>
                      Reconcile Factory PI
                    </Text>
                  </View>
                  <MaterialCommunityIcons name="chevron-right" size={18} color={colors.textTertiary || '#94a3b8'} />
                </TouchableOpacity>
              )}

              <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: colors.border, marginVertical: 6 }} />

              {/* QC Report with 2 sub-options matching Web (QC Approved vs All Items) */}
              <TouchableOpacity
                onPress={() => {
                  setIsMenuOpen(false);
                  Alert.alert(
                    'Download QC Report',
                    'Choose report scope:',
                    [
                      { text: 'Cancel', style: 'cancel' },
                      { text: 'QC Approved Items', onPress: () => handleExportQCPdf('approved') },
                      { text: 'All Items', onPress: () => handleExportQCPdf('all') },
                    ]
                  );
                }}
                style={styles.menuItem}
                activeOpacity={0.7}
              >
                <View style={{ flex: 1, marginLeft: 10 }}>
                  <Text style={[styles.menuItemText, { color: colors.text }]}>QC Report (.pdf)</Text>
                </View>
                <MaterialCommunityIcons name="chevron-right" size={18} color={colors.textTertiary || '#94a3b8'} />
              </TouchableOpacity>

              {/* Delete Order: Available for saved orders when user has delete permission or is admin */}
              {(permissions.canDelete || isAdmin) && !isCreate && orderId && (
                <>
                  <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: colors.border, marginVertical: 4 }} />
                  <TouchableOpacity
                    onPress={() => {
                      setIsMenuOpen(false);
                      showConfirm.delete({
                        title: 'Delete Order',
                        message: 'Are you sure you want to delete this entire sales order? This cannot be undone.',
                        confirmText: 'Delete Order',
                        cancelText: 'Cancel',
                        onConfirm: async () => {
                          try {
                            await orderService.delete(orderId);
                            showToast.success('Order deleted successfully');
                            navigation.goBack();
                          } catch (err) {
                            showToast.error(err.message || 'Failed to delete order');
                          }
                        },
                      });
                    }}
                    style={[styles.menuItem, { borderTopWidth: 1, borderTopColor: colors.border }]}
                    activeOpacity={0.7}
                  >
                    <MaterialCommunityIcons name="trash-can-outline" size={18} color="#ef4444" />
                    <Text style={[styles.menuItemText, { color: '#ef4444', fontWeight: '600', marginLeft: 10 }]}>Delete Order</Text>
                  </TouchableOpacity>
                </>
              )}
            </ScrollView>
          </View>
        </TouchableOpacity>
      </Modal>

      {/* Sub-Menu List Modal for Placement-wise vs Factory-wise Selection */}
      <Modal
        visible={!!selectedPiTypeForSubMenu}
        transparent
        animationType="fade"
        statusBarTranslucent={true}
        onRequestClose={() => setSelectedPiTypeForSubMenu(null)}
      >
        <TouchableOpacity
          style={styles.menuBackdrop}
          activeOpacity={1}
          onPress={() => setSelectedPiTypeForSubMenu(null)}
        >
          <View
            style={[
              styles.menuSheet,
              {
                backgroundColor: isDark ? colors.surface : '#ffffff',
                borderColor: colors.border,
                paddingBottom: Math.max(insets.bottom, 16),
              },
            ]}
          >
            {/* Sub-menu header with back button */}
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                marginBottom: 10,
                paddingBottom: 10,
                borderBottomWidth: StyleSheet.hairlineWidth,
                borderBottomColor: colors.border,
              }}
            >
              <TouchableOpacity
                onPress={() => {
                  setSelectedPiTypeForSubMenu(null);
                  setIsMenuOpen(true);
                }}
                style={{ padding: 6, marginRight: 6 }}
                activeOpacity={0.7}
              >
                <MaterialCommunityIcons name="arrow-left" size={20} color={colors.text} />
              </TouchableOpacity>
              <View style={{ flex: 1 }}>
                <Text
                  style={{
                    fontSize: 15,
                    fontWeight: '700',
                    fontFamily: 'DMSans-Bold',
                    color: colors.text,
                  }}
                >
                  {selectedPiTypeForSubMenu === 'CLIENT'
                    ? 'Client PI'
                    : selectedPiTypeForSubMenu === 'ARCHITECT'
                      ? 'Architect PI'
                      : 'Luxportia PI'}
                </Text>
                <Text style={{ fontSize: 11, color: colors.textSecondary }}>Select grouping format</Text>
              </View>
              <TouchableOpacity
                onPress={() => setSelectedPiTypeForSubMenu(null)}
                style={{ padding: 6 }}
                activeOpacity={0.7}
              >
                <MaterialCommunityIcons name="close" size={18} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            {/* Option 1: Placement-wise */}
            <TouchableOpacity
              onPress={() => {
                const type = selectedPiTypeForSubMenu;
                setSelectedPiTypeForSubMenu(null);
                handleOpenPlacementOrderModal(type);
              }}
              style={styles.menuItem}
              activeOpacity={0.7}
            >
              <View style={{ flex: 1, marginLeft: 10 }}>
                <Text style={[styles.menuItemText, { color: colors.text, fontWeight: '600' }]}>
                  Placement-wise
                </Text>
              </View>
              <MaterialCommunityIcons name="chevron-right" size={18} color={colors.textTertiary || '#94a3b8'} />
            </TouchableOpacity>

            {/* Option 2: Factory-wise */}
            <TouchableOpacity
              onPress={() => {
                const type = selectedPiTypeForSubMenu;
                setSelectedPiTypeForSubMenu(null);
                handleExportPI(type, 'FACTORY');
              }}
              style={styles.menuItem}
              activeOpacity={0.7}
            >
              <View style={{ flex: 1, marginLeft: 10 }}>
                <Text style={[styles.menuItemText, { color: colors.text, fontWeight: '600' }]}>
                  Factory-wise
                </Text>
              </View>
              <MaterialCommunityIcons name="download" size={18} color={colors.textTertiary || '#94a3b8'} />
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
      </Modal>

      {/* Factory PI Bottom Sheet for Finalized Orders (1:1 with Web ERP) */}
      <ExportFactoryPIBottomSheet
        visible={isFactoryPIModalOpen}
        onClose={() => setIsFactoryPIModalOpen(false)}
        orderId={orderId}
        orderCode={orderCodeDisplay}
        orderItems={orderItems}
        factories={factories}
      />

      {/* Factory PI Reconciler Full-Screen Workspace */}
      <ReconcileFactoryPIModal
        visible={isReconcileFactoryPIOpen}
        onClose={() => setIsReconcileFactoryPIOpen(false)}
        orderId={orderId}
        orderCode={orderCodeDisplay}
        orderItems={orderItems}
        factories={factories}
        currency={orderCurrency || 'CNY'}
        onReconciliationSuccess={fetchOrderDetails}
      />

      {/* PI Export Loading Overlay */}
      {isExportingPI && (
        <Modal visible={true} transparent animationType="fade" statusBarTranslucent={true}>
          <View style={styles.loadingOverlay}>
            <View style={[styles.loadingCard, { backgroundColor: isDark ? colors.surface : '#ffffff', borderColor: colors.border }]}>
              <ActivityIndicator size="large" color={colors.primary} />
              <Text style={[styles.loadingOverlayTitle, { color: colors.text }]}>
                Generating Proforma Invoice
              </Text>
              <Text style={[styles.loadingOverlaySub, { color: colors.textSecondary }]}>
                Building formatted Excel spreadsheet with photos...
              </Text>
            </View>
          </View>
        </Modal>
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
  },
  loadingText: {
    marginTop: 12,
    fontSize: 13,
  },
  topHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
  },
  headerLeft: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginRight: 8,
  },
  headerTitleWrap: {
    flex: 1,
    minWidth: 0,
  },
  backBtn: {
    padding: 4,
  },
  orderTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  orderCode: {
    fontSize: 18,
    fontWeight: '800',
  },
  orderMeta: {
    fontSize: 10.5,
    marginTop: 2,
    lineHeight: 14,
  },
  menuBtn: {
    padding: 6,
    flexShrink: 0,
  },
  segmentedTabBar: {
    flexDirection: 'row',
    borderBottomWidth: 1,
  },
  segmentTab: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 12,
    borderBottomWidth: 2,
    borderBottomColor: 'transparent',
  },
  tabLabel: {
    fontSize: 13,
    fontWeight: '600',
  },
  contentContainer: {
    flex: 1,
  },
  tabContent: {
    flex: 1,
  },
  toolbarContainer: {
    padding: 12,
    paddingBottom: 4,
  },
  actionButtonsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  toolBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 8,
  },
  toolBtnText: {
    fontSize: 12,
    fontWeight: '600',
  },
  itemsListScroll: {
    padding: 12,
    paddingBottom: 110,
  },
  emptyContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 48,
    gap: 8,
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: '700',
  },
  emptySub: {
    fontSize: 12,
    textAlign: 'center',
    paddingHorizontal: 32,
  },
  formScroll: {
    padding: 16,
    paddingBottom: 120,
    gap: 12,
  },
  customerCard: {
    padding: 14,
    borderRadius: 12,
    gap: 10,
  },
  custHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  custName: {
    fontSize: 14,
    fontWeight: '700',
  },
  custGstin: {
    fontSize: 11,
  },
  custInfoGrid: {
    flexDirection: 'row',
    gap: 16,
  },
  custInfoItem: {
    flex: 1,
  },
  custFieldLabel: {
    fontSize: 11,
  },
  custFieldValue: {
    fontSize: 12,
    fontWeight: '600',
    marginTop: 2,
  },
  addressBlock: {
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: 'rgba(0, 0, 0, 0.05)',
  },
  bottomDock: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    borderTopWidth: 1,
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: Platform.OS === 'ios' ? 24 : 12,
    gap: 8,
  },
  tabBadge: {
    paddingHorizontal: 7,
    paddingVertical: 1,
    borderRadius: 10,
    marginLeft: 4,
  },
  tabBadgeText: {
    fontSize: 11,
    fontWeight: '700',
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  importPiBtn: {
    paddingHorizontal: 12,
    height: 40,
    borderWidth: 1,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  importPiText: {
    fontSize: 12,
    fontWeight: '600',
  },
  quickAddBtn: {
    width: 40,
    height: 40,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  quickQcBtn: {
    width: 40,
    height: 40,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dockTotalsRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    paddingBottom: 8,
  },
  dockTotalLabel: {
    fontSize: 11,
    fontWeight: '500',
    marginBottom: 2,
  },
  dockCustTotalVal: {
    fontSize: 16,
    fontWeight: '800',
    lineHeight: 20,
  },
  dockFactTotalVal: {
    fontSize: 16,
    fontWeight: '800',
    lineHeight: 20,
  },
  dockInrVal: {
    fontSize: 10.5,
    fontWeight: '500',
    color: '#64748b',
    marginTop: 1,
  },
  dockButtonsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  dockOutlineBtn: {
    flex: 1,
    height: 42,
    borderRadius: 10,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dockOutlineBtnText: {
    fontSize: 14,
    fontWeight: '700',
  },
  dockSolidBtn: {
    flex: 1,
    height: 42,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dockSolidBtnText: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '700',
  },
  menuBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.3)',
    justifyContent: 'flex-start',
    alignItems: 'flex-end',
    paddingTop: 56,
    paddingRight: 16,
  },
  menuSheet: {
    width: 260,
    borderRadius: 14,
    borderWidth: 1,
    paddingVertical: 8,
    shadowColor: '#000',
    shadowOpacity: 0.15,
    shadowRadius: 10,
    elevation: 8,
    maxHeight: '82%',
  },
  menuHeader: {
    fontSize: 10,
    fontWeight: '700',
    paddingHorizontal: 16,
    paddingVertical: 6,
    letterSpacing: 0.5,
  },
  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 11,
  },
  menuItemText: {
    fontSize: 13,
    fontWeight: '600',
  },
  subTabsContainer: {
    flexDirection: 'row',
    borderBottomWidth: 1,
    paddingHorizontal: 16,
  },
  subTabItem: {
    paddingVertical: 10,
    paddingHorizontal: 12,
    marginRight: 8,
  },
  subTabText: {
    fontSize: 13,
  },
  bulkQcBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
  bulkQcLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  bulkCountText: {
    fontSize: 13,
    fontWeight: '700',
  },
  clearText: {
    fontSize: 12,
    fontWeight: '600',
  },
  bulkApproveBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#059669',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 8,
    gap: 6,
  },
  bulkApproveBtnText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '700',
  },
  datePickerLabel: {
    fontSize: 13,
    fontWeight: '600',
    marginBottom: 6,
    letterSpacing: 0.2,
  },
  dateTriggerBox: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1.2,
    borderRadius: 10,
    paddingHorizontal: 12,
    height: 48,
  },
  dateTriggerText: {
    flex: 1,
    fontSize: 14,
  },
  clearDateBtn: {
    marginLeft: 8,
    width: 44,
    height: 48,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  calendarModalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  calendarModalCard: {
    width: '100%',
    maxWidth: 380,
    borderRadius: 16,
    borderWidth: 1,
    overflow: 'hidden',
    elevation: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 12,
  },
  calendarModalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
  },
  calendarModalTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  calendarModalFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderTopWidth: 1,
    gap: 10,
  },
  todayQuickBtn: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1,
  },
  todayQuickBtnText: {
    fontSize: 13,
    fontWeight: '600',
  },
  closeCalendarBtn: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 8,
  },
  closeCalendarBtnText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '700',
  },
  financialParamsCard: {
    padding: 14,
    borderRadius: 12,
    marginTop: 4,
    marginBottom: 4,
    gap: 8,
  },
  paramsHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 4,
  },
  paramsHeaderText: {
    fontSize: 13,
    fontWeight: '700',
  },
  paramsGridRow: {
    flexDirection: 'row',
    gap: 12,
  },
  loadingOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 24,
  },
  loadingCard: {
    width: '100%',
    maxWidth: 320,
    padding: 24,
    borderRadius: 16,
    borderWidth: 1,
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 10,
    elevation: 8,
  },
  loadingOverlayTitle: {
    fontSize: 16,
    fontWeight: '700',
    marginTop: 14,
    textAlign: 'center',
  },
  loadingOverlaySub: {
    fontSize: 12,
    marginTop: 6,
    textAlign: 'center',
  },
});
