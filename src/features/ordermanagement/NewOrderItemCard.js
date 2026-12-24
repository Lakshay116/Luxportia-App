import React, { useState, useMemo, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Image,
  ActivityIndicator,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAppTheme } from '../../theme/ThemeContext';
import AppCard from '../../common/components/AppCard';
import AppButton from '../../common/components/AppButton';
import AppTextInput from '../../common/components/AppTextInput';
import AppDropdownInput from '../../common/components/AppDropdownInput';
import AppStatusBadge from '../../common/components/AppStatusBadge';
import { showToast } from '../../common/components/AppToast';
import ImagePreviewModal from '../../common/components/ImagePreviewModal';
import { ColorMasterFormModal } from '../colormaster/ColorFormScreen';
import apiClient, { resolveMediaUrl } from '../../api/apiClient';
import { getCurrencySymbol } from '../../utils/currencyHelper';
import { calculateCbmFromDims, resolveOrderItemCbm } from '../../utils/cbmHelper';

/**
 * Inline New Line Item Card Component for Mobile
 * 100% Web Parity: Dynamic currency symbol, duplicate checks, factory & customer discount inheritance.
 */
export default function NewOrderItemCard({
  editingItem = null,
  masterItems = [],
  factories = [],
  existingItems = [],
  existingPlacements = [],
  colorMasterList = [],
  onAddLocalColor = () => { },
  defaultCustomerDiscount = 0,
  serviceChargePercent = 5,
  logisticChargePercent = 25,
  exchangeRate = 0,
  currencyRates = {},
  onSave = () => { },
  onCancel = () => { },
  loading = false,
}) {
  const { colors, isDark } = useAppTheme();
  const isEditMode = Boolean(editingItem);

  const [selectedItemId, setSelectedItemId] = useState(
    editingItem?.ItemId || editingItem?.Item?.ItemId || null
  );
  const [selectedItem, setSelectedItem] = useState(
    editingItem?.Item ||
    (editingItem?.ItemId
      ? masterItems.find((i) => String(i.ItemId) === String(editingItem.ItemId))
      : null)
  );
  const [customItemCode, setCustomItemCode] = useState(
    editingItem?.ItemCode || editingItem?.Item?.ItemCode || editingItem?.pendingMasterData?.ItemCode || ''
  );
  const [customItemName, setCustomItemName] = useState(
    editingItem?.ItemName || editingItem?.Item?.ItemName || editingItem?.pendingMasterData?.ItemName || ''
  );
  const isNewPIItem = Boolean(
    isEditMode &&
    !selectedItemId &&
    (editingItem?.isFromPI || editingItem?.isPendingMasterCreation || editingItem?.Item)
  );
  const [imagePreviewVisible, setImagePreviewVisible] = useState(false);
  const [isColorModalOpen, setIsColorModalOpen] = useState(false);
  // Parse dimensions helper (Web parity)
  const parseItemDims = (it) => {
    let l = it?.DimensionLength !== undefined && it?.DimensionLength !== null ? String(it.DimensionLength) : (it?.Item?.DimensionLength ? String(it.Item.DimensionLength) : '');
    let w = it?.DimensionWidth !== undefined && it?.DimensionWidth !== null ? String(it.DimensionWidth) : (it?.Item?.DimensionWidth ? String(it.Item.DimensionWidth) : '');
    let h = it?.DimensionHeight !== undefined && it?.DimensionHeight !== null ? String(it.DimensionHeight) : (it?.Item?.DimensionHeight ? String(it.Item.DimensionHeight) : '');

    if (!l && !w && !h) {
      const dimStr = it?.Dimension || it?.Item?.Dimension || '';
      if (dimStr) {
        const nums = String(dimStr).match(/\d+(\.\d+)?/g);
        if (nums && nums.length >= 3) {
          l = String(nums[0]);
          w = String(nums[1]);
          h = String(nums[2]);
        } else if (nums && nums.length === 2 && /[φψøØdD]/i.test(dimStr)) {
          l = String(nums[0]);
          w = String(nums[0]);
          h = String(nums[1]);
        }
      }
    }
    return { l, w, h };
  };

  const initialDims = parseItemDims(editingItem || (editingItem?.ItemId ? masterItems.find((i) => String(i.ItemId) === String(editingItem.ItemId)) : null));
  const [dimL, setDimL] = useState(initialDims.l);
  const [dimW, setDimW] = useState(initialDims.w);
  const [dimH, setDimH] = useState(initialDims.h);

  const initialFactoryId = editingItem?.FactoryId || editingItem?.Item?.FactoryId;
  const initialFactoryObj = factories.find((f) => String(f.FactoryId) === String(initialFactoryId)) || editingItem?.Factory;
  const [marginPercent, setMarginPercent] = useState(
    String(
      editingItem?.MarginPercent !== undefined && editingItem?.MarginPercent !== null
        ? editingItem.MarginPercent
        : (initialFactoryObj?.MarginPercent ?? '0')
    )
  );

  const [quantity, setQuantity] = useState(String(editingItem?.Quantity || '1'));
  const [rate, setRate] = useState(
    editingItem?.FactoryRate !== undefined && editingItem?.FactoryRate !== null
      ? String(editingItem.FactoryRate)
      : editingItem?.Rate !== undefined && editingItem?.Rate !== null
        ? String(editingItem.Rate)
        : (editingItem?.Item?.MRP ? String(editingItem.Item.MRP) : '')
  );
  const [mrp, setMrp] = useState(
    editingItem?.MRP !== undefined && editingItem?.MRP !== null
      ? String(editingItem.MRP)
      : editingItem?.Rate !== undefined && editingItem?.Rate !== null
        ? String(editingItem.Rate)
        : (editingItem?.Item?.MRP ? String(editingItem.Item.MRP) : '')
  );
  const [placement, setPlacement] = useState(editingItem?.Placement || '');
  const [color, setColor] = useState(editingItem?.Color || editingItem?.Item?.ColorFinish || '');
  const [colorId, setColorId] = useState(editingItem?.ColorId || editingItem?.Item?.ColorId || null);
  const [factoryDiscount, setFactoryDiscount] = useState(
    String(editingItem?.FactoryDiscountPercent ?? '0')
  );
  const [customerDiscount, setCustomerDiscount] = useState(
    String(editingItem?.CustomerDiscountPercent ?? defaultCustomerDiscount ?? '0')
  );
  const initialCbmInfo = editingItem ? resolveOrderItemCbm(editingItem, true) : null;
  const [customTotalCbm, setCustomTotalCbm] = useState(
    initialCbmInfo &&
      ['PACKING_LIST', 'MANUAL', 'PI'].includes(initialCbmInfo.rawSource) &&
      initialCbmInfo.expectedTotalCbm > 0
      ? String(initialCbmInfo.expectedTotalCbm)
      : ''
  );
  const [selectedCbmSource, setSelectedCbmSource] = useState(
    initialCbmInfo?.rawSource || null
  );
  const [isCustomCbmEdited, setIsCustomCbmEdited] = useState(false);
  const [plCbmMatches, setPlCbmMatches] = useState([]);
  const [loadingPlMatches, setLoadingPlMatches] = useState(false);
  const [showPlPicker, setShowPlPicker] = useState(false);
  const [hasPlMatches, setHasPlMatches] = useState(false);
  const [errors, setErrors] = useState(() => {
    if (!editingItem) return {};
    const initErrs = {};
    const q = Number(editingItem.Quantity ?? 0);
    if (!q || q < 1) initErrs.quantity = 'Min 1';
    const r = Number(editingItem.FactoryRate ?? editingItem.Rate ?? editingItem.Item?.MRP ?? 0);
    if (!r || r <= 0 || Number(editingItem.Rate ?? r) < 1) initErrs.rate = 'Min 1';
    const fDisc = Number(editingItem.FactoryDiscountPercent ?? 0);
    if (isNaN(fDisc) || fDisc < 0 || fDisc > 100) initErrs.factoryDiscount = '0-100%';
    const cDisc = Number(editingItem.CustomerDiscountPercent ?? 0);
    if (isNaN(cDisc) || cDisc < 0 || cDisc > 100) initErrs.customerDiscount = '0-100%';
    return initErrs;
  });

  // Sync local form state whenever editingItem changes
  useEffect(() => {
    if (!editingItem) return;
    const nextItemId = editingItem?.ItemId || editingItem?.Item?.ItemId || null;
    setSelectedItemId(nextItemId);
    setSelectedItem(
      editingItem?.Item ||
      (nextItemId ? masterItems.find((i) => String(i.ItemId) === String(nextItemId)) : null)
    );
    setCustomItemCode(
      editingItem?.ItemCode || editingItem?.Item?.ItemCode || editingItem?.pendingMasterData?.ItemCode || ''
    );
    setCustomItemName(
      editingItem?.ItemName || editingItem?.Item?.ItemName || editingItem?.pendingMasterData?.ItemName || ''
    );
    const nextDims = parseItemDims(
      editingItem || (nextItemId ? masterItems.find((i) => String(i.ItemId) === String(nextItemId)) : null)
    );
    setDimL(nextDims.l);
    setDimW(nextDims.w);
    setDimH(nextDims.h);
    const nextFacId = editingItem?.FactoryId || editingItem?.Item?.FactoryId;
    const nextFacObj = factories.find((f) => String(f.FactoryId) === String(nextFacId)) || editingItem?.Factory;
    setMarginPercent(
      String(
        editingItem?.MarginPercent !== undefined && editingItem?.MarginPercent !== null
          ? editingItem.MarginPercent
          : (nextFacObj?.MarginPercent ?? '0')
      )
    );
    setQuantity(String(editingItem?.Quantity || '1'));
    setRate(
      editingItem?.FactoryRate !== undefined && editingItem?.FactoryRate !== null
        ? String(editingItem.FactoryRate)
        : editingItem?.Rate !== undefined && editingItem?.Rate !== null
          ? String(editingItem.Rate)
          : (editingItem?.Item?.MRP ? String(editingItem.Item.MRP) : '')
    );
    setMrp(
      editingItem?.MRP !== undefined && editingItem?.MRP !== null
        ? String(editingItem.MRP)
        : editingItem?.Rate !== undefined && editingItem?.Rate !== null
          ? String(editingItem.Rate)
          : (editingItem?.Item?.MRP ? String(editingItem.Item.MRP) : '')
    );
    setPlacement(editingItem?.Placement || '');
    setColor(editingItem?.Color || editingItem?.Item?.ColorFinish || '');
    setColorId(editingItem?.ColorId || editingItem?.Item?.ColorId || null);
    setFactoryDiscount(String(editingItem?.FactoryDiscountPercent ?? '0'));
    setCustomerDiscount(String(editingItem?.CustomerDiscountPercent ?? defaultCustomerDiscount ?? '0'));
  }, [editingItem?.OrderItemId]);

  // Placement Room Options
  const placementOptions = useMemo(() => {
    const list = Array.from(new Set([
      'Living Room',
      'Dining Room',
      'Master Bedroom',
      'Bedroom 2',
      'Guest Room',
      'Balcony',
      'Foyer',
      'Kitchen',
      'Office',
      ...existingPlacements,
      ...(placement ? [placement] : []),
    ]));
    return list.map((p) => ({ label: p, value: p }));
  }, [existingPlacements, placement]);

  // Color Master Options with live create & factory filtering (Exact Web Parity)
  const currentFactoryId =
    selectedItem?.FactoryId ||
    editingItem?.FactoryId ||
    editingItem?.Item?.FactoryId ||
    initialFactoryId;

  const colorOptions = useMemo(() => {
    const map = new Map();

    // 1. Factory colors from Color Master
    if (currentFactoryId && Array.isArray(colorMasterList)) {
      colorMasterList
        .filter((c) => String(c.FactoryId) === String(currentFactoryId))
        .forEach((c) => {
          const val = (c.ColorName || c.ColorCode || '').trim();
          if (val && !map.has(val.toLowerCase())) {
            map.set(val.toLowerCase(), {
              label: val,
              value: val,
              colorId: c.ColorId,
            });
          }
        });
    }

    // 2. Existing order items for the same factory
    (existingItems || []).forEach((it) => {
      const itFactoryId = it.FactoryId || it.Item?.FactoryId || it.Factory?.FactoryId;
      if (currentFactoryId && String(itFactoryId) === String(currentFactoryId)) {
        const val = (it.Color || it.ColorName || '').trim();
        if (val && !map.has(val.toLowerCase())) {
          map.set(val.toLowerCase(), {
            label: val,
            value: val,
            colorId: it.ColorId || null,
          });
        }
      }
    });

    // 3. Current color if not already in options
    if (color && color.trim() && !map.has(color.trim().toLowerCase())) {
      map.set(color.trim().toLowerCase(), {
        label: color.trim(),
        value: color.trim(),
        colorId: colorId || null,
      });
    }

    return Array.from(map.values());
  }, [currentFactoryId, colorMasterList, existingItems, color, colorId]);


  // Factory currency vs standardized RMB ('¥') order base currency
  const factoryCurCode = useMemo(() => {
    const rawCur =
      selectedItem?.Factory?.Currency ||
      selectedItem?.FactoryCurrency ||
      selectedItem?.Currency ||
      editingItem?.Factory?.Currency ||
      editingItem?.Currency ||
      'CNY';
    return String(rawCur || 'CNY').trim().toUpperCase();
  }, [selectedItem, editingItem]);
  const isRmbFactory = !factoryCurCode || factoryCurCode === 'CNY' || factoryCurCode === 'RMB' || factoryCurCode === '¥' || factoryCurCode === '￥';
  const facCurSym = getCurrencySymbol(factoryCurCode);
  const curSym = '¥';

  // Dropdown options for Master Items (Restricted strictly to selected item when editing)
  const itemOptions = useMemo(() => {
    if (isEditMode && selectedItem) {
      const code = selectedItem.ItemCode || `ITM-${selectedItem.ItemId}`;
      const name = selectedItem.ItemName ? ` - ${selectedItem.ItemName}` : '';
      const fact = selectedItem.Factory?.FactoryName ? ` (${selectedItem.Factory.FactoryName})` : '';
      return [{
        label: `${code}${name}${fact}`,
        value: selectedItem.ItemId,
      }];
    }
    return masterItems.map((item) => {
      const code = item.ItemCode || `ITM-${item.ItemId}`;
      const name = item.ItemName ? ` - ${item.ItemName}` : '';
      const fact = item.Factory?.FactoryName ? ` (${item.Factory.FactoryName})` : '';
      return {
        label: `${code}${name}${fact}`,
        value: item.ItemId,
      };
    });
  }, [isEditMode, selectedItem, masterItems]);

  // Handle Item Selection with Duplicate Check & Full Discount Inheritance (Matches Web 1:1)
  const handleSelectItem = (itemId) => {
    if (!itemId) {
      setSelectedItemId(null);
      setSelectedItem(null);
      return;
    }

    const matchedItem = masterItems.find((i) => String(i.ItemId) === String(itemId));
    if (!matchedItem) return;
    setErrors((prev) => ({ ...prev, item: null }));

    // 1. Strict Duplicate Check: Prevent duplicate item in active order (same SKU, Factory, Color, AND Placement)
    const isDuplicate = existingItems.some(
      (oi) =>
        oi !== editingItem &&
        oi.OrderItemId !== editingItem?.OrderItemId &&
        !oi.IsDeleted &&
        oi.ContainerStatus !== 'Deleted' &&
        (String(oi.ItemId) === String(itemId) ||
          (oi.Item && String(oi.Item.ItemId) === String(itemId)) ||
          (oi.Item?.ItemCode &&
            matchedItem.ItemCode &&
            oi.Item.ItemCode.toLowerCase().trim() === matchedItem.ItemCode.toLowerCase().trim() &&
            String(oi.FactoryId || oi.Item?.FactoryId) === String(matchedItem.FactoryId))) &&
        (oi.Color || '').toLowerCase().trim() === (color || '').toLowerCase().trim() &&
        (oi.Placement || '').toLowerCase().trim() === (placement || '').toLowerCase().trim()
    );

    if (isDuplicate) {
      showToast.error(
        `Item "${matchedItem.ItemName || matchedItem.ItemCode}" already exists with this Placement in this order.`
      );
      return;
    }

    setSelectedItemId(itemId);
    setSelectedItem(matchedItem);
    setErrors((prev) => ({ ...prev, item: null }));

    // Auto-fill Dimensions from item
    const itemDims = parseItemDims(matchedItem);
    setDimL(itemDims.l);
    setDimW(itemDims.w);
    setDimH(itemDims.h);

    // Auto-fill Unit Rate from catalog MRP (matches Web 1:1)
    const defaultRate = Number(matchedItem.MRP || matchedItem.Price || 0);
    setRate(String(defaultRate));
    setMrp(String(defaultRate));

    if (matchedItem.ColorFinish) {
      setColor(matchedItem.ColorFinish);
      const matchedColor = (colorMasterList || []).find(
        (c) =>
          String(c.FactoryId) === String(matchedItem.FactoryId) &&
          (c.ColorName || c.ColorCode || '').toLowerCase() === matchedItem.ColorFinish.toLowerCase()
      );
      setColorId(matchedColor ? matchedColor.ColorId : null);
    }

    const factoryId = matchedItem.FactoryId;
    const selectedFactory =
      factories.find((f) => String(f.FactoryId) === String(factoryId)) || matchedItem.Factory;

    const isMatchedNetPrice = (selectedFactory?.PricePolicy || 'MRP') === 'Net Price';

    if (isMatchedNetPrice) {
      setFactoryDiscount('0');
      setCustomerDiscount('0');
      setMarginPercent(String(selectedFactory?.MarginPercent ?? 0));
    } else {
      // Inherit existing order discounts for this factory if items of this factory already exist in the order
      const existingFactoryItem = existingItems.find(
        (oi) =>
          oi !== editingItem &&
          oi.OrderItemId !== editingItem?.OrderItemId &&
          (String(oi.FactoryId) === String(factoryId) ||
            String(oi.Item?.FactoryId) === String(factoryId))
      );

      // Factory Discount Inheritance
      const inheritedFactoryDisc = Number(
        existingFactoryItem?.FactoryDiscountPercent ??
        selectedFactory?.FactoryDiscountPercent ??
        selectedFactory?.DiscountPercentage ??
        matchedItem.Factory?.FactoryDiscountPercent ??
        matchedItem.Factory?.DiscountPercentage ??
        0
      );
      setFactoryDiscount(String(inheritedFactoryDisc));

      // Customer Discount Inheritance
      const inheritedCustDisc = Number(
        existingFactoryItem?.CustomerDiscountPercent ??
        selectedFactory?.CustomerDiscountPercent ??
        matchedItem.Factory?.CustomerDiscountPercent ??
        defaultCustomerDiscount ??
        0
      );
      setCustomerDiscount(String(inheritedCustDisc));
      setMarginPercent('0');
    }
  };

  // Stepper handlers for Quantity
  const handleQtyChange = (delta) => {
    const current = parseInt(quantity, 10) || 1;
    const next = Math.max(1, current + delta);
    setQuantity(String(next));
    setErrors((prev) => ({ ...prev, quantity: null }));
  };

  const targetFactoryId = selectedItem?.FactoryId || editingItem?.FactoryId || editingItem?.Item?.FactoryId;
  const selectedFactoryObj = factories.find((f) => String(f.FactoryId) === String(targetFactoryId)) || selectedItem?.Factory || editingItem?.Factory;
  const isNetPrice = (editingItem?.PricePolicy || selectedFactoryObj?.PricePolicy || 'MRP') === 'Net Price';

  // Real-time Financial Calculations (Web parity: converted to RMB '¥')
  const numQty = parseInt(quantity, 10) || 0;
  const numFactoryRate = parseFloat(rate) || 0;
  const itemExRate = isRmbFactory
    ? 1
    : (Number(currencyRates?.[factoryCurCode] || editingItem?.FactoryExchangeRate || 1) || 1);
  const numRate = isRmbFactory
    ? numFactoryRate
    : Math.round(numFactoryRate * itemExRate * 100) / 100;
  const numMrp = mrp !== '' && !isNaN(parseFloat(mrp)) ? parseFloat(mrp) : numRate;
  const basePiTotal = numRate * numQty;
  const baseMrpTotal = numMrp * numQty;
  const numFactDisc = isNetPrice ? 0 : (parseFloat(factoryDiscount) || 0);
  const numCustDisc = isNetPrice ? 0 : (parseFloat(customerDiscount) || 0);
  const numMargin = isNetPrice ? (parseFloat(marginPercent) || 0) : 0;

  const ownerUnitRate = isNetPrice
    ? numRate
    : Math.round(numRate * (1 - numFactDisc / 100) * 100) / 100;
  const ownerTotal = Math.round(ownerUnitRate * numQty * 100) / 100;
  const factorySavings = isNetPrice ? 0 : Math.max(0, basePiTotal - ownerTotal);

  const custUnitRate = isNetPrice
    ? (numMargin > 0 && numMargin < 100 ? Math.round((numMrp / (1 - numMargin / 100)) * 100) / 100 : numMrp)
    : Math.round(numMrp * (1 - numCustDisc / 100) * 100) / 100;
  const customerTotal = Math.round(custUnitRate * numQty * 100) / 100;
  const customerSavings = isNetPrice ? 0 : Math.max(0, baseMrpTotal - customerTotal);

  // Authoritative charges & CBM calculation (Web ERP Parity)
  const effectiveServicePercent = Number(serviceChargePercent ?? 5);
  const effectiveLogisticPercent = Number(logisticChargePercent ?? 25);
  const effectiveExchangeRate = Number(exchangeRate || 0);

  const serviceCharge = customerTotal * (effectiveServicePercent / 100);
  const logisticCharge = customerTotal * (effectiveLogisticPercent / 100);
  const finalTotalPrice = customerTotal + serviceCharge + logisticCharge;

  const customerTotalInr = effectiveExchangeRate > 0 ? customerTotal * effectiveExchangeRate : 0;
  const serviceChargeInr = effectiveExchangeRate > 0 ? serviceCharge * effectiveExchangeRate : 0;
  const logisticChargeInr = effectiveExchangeRate > 0 ? logisticCharge * effectiveExchangeRate : 0;
  const finalTotalPriceInr = effectiveExchangeRate > 0 ? finalTotalPrice * effectiveExchangeRate : 0;

  const numL = parseFloat(dimL) || 0;
  const numW = parseFloat(dimW) || 0;
  const numH = parseFloat(dimH) || 0;

  const masterCbmVal = Number(selectedItem?.CBM || editingItem?.Item?.CBM || 0);
  const dimStrForCbm = selectedItem?.Dimension || editingItem?.Dimension || editingItem?.Item?.Dimension || '';
  const dimUnitCbmVal =
    numL > 0 && numW > 0 && numH > 0
      ? calculateCbmFromDims('', numL, numW, numH, 1)
      : calculateCbmFromDims(dimStrForCbm, numL, numW, numH, 1);

  // Background prefetch PL match availability for amber dot (1:1 Web OrderItemList parity)
  useEffect(() => {
    if (numL <= 0 || numW <= 0 || numH <= 0) {
      setHasPlMatches(false);
      setPlCbmMatches([]);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const res = await apiClient.get('/orders/cbm-suggestions', {
          params: {
            dimL: numL,
            dimW: numW,
            dimH: numH,
            dimension: dimStrForCbm,
            category: selectedItem?.Category || editingItem?.Item?.Category || '',
            factoryId: selectedItem?.FactoryId || editingItem?.FactoryId || '',
            itemName: selectedItem?.ItemName || editingItem?.Item?.ItemName || customItemName || '',
          },
        });
        if (cancelled) return;
        const rows = res?.data?.data || res?.data || [];
        const list = Array.isArray(rows) ? rows : [];
        setPlCbmMatches(list);
        setHasPlMatches(list.length > 0);
      } catch (_) {
        if (!cancelled) {
          setHasPlMatches(false);
        }
      }
    }, 350);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [numL, numW, numH, selectedItem?.ItemId, editingItem?.OrderItemId]);

  let derivedUnitCbm = 0;
  let derivedCbmSource = 'DIMENSION';
  if (selectedCbmSource === 'MASTER' && masterCbmVal > 0) {
    derivedUnitCbm = masterCbmVal;
    derivedCbmSource = 'MASTER';
  } else if ((selectedCbmSource === 'DIMENSION' || selectedCbmSource === 'DIM') && dimUnitCbmVal > 0) {
    derivedUnitCbm = dimUnitCbmVal;
    derivedCbmSource = 'DIMENSION';
  } else if (masterCbmVal > 0 && !selectedCbmSource) {
    derivedUnitCbm = masterCbmVal;
    derivedCbmSource = 'MASTER';
  } else if (dimUnitCbmVal > 0) {
    derivedUnitCbm = dimUnitCbmVal;
    derivedCbmSource = 'DIMENSION';
  } else if (masterCbmVal > 0) {
    derivedUnitCbm = masterCbmVal;
    derivedCbmSource = 'MASTER';
  }

  const parsedCustomTotal = parseFloat(customTotalCbm);
  const hasCustomTotal = customTotalCbm !== '' && !isNaN(parsedCustomTotal) && parsedCustomTotal >= 0;
  const unitCbm = hasCustomTotal
    ? (numQty > 0 ? Number((parsedCustomTotal / numQty).toFixed(4)) : parsedCustomTotal)
    : derivedUnitCbm;
  const totalCbm = hasCustomTotal ? parsedCustomTotal.toFixed(3) : (unitCbm * numQty).toFixed(3);
  const resolvedCbmSource = isCustomCbmEdited
    ? 'MANUAL'
    : selectedCbmSource === 'PACKING_LIST'
      ? 'PACKING_LIST'
      : selectedCbmSource === 'MANUAL'
        ? 'MANUAL'
        : derivedCbmSource;

  const handleSelectCbmSource = async (src) => {
    if (src === 'MASTER') {
      if (masterCbmVal <= 0) {
        showToast.info('No Master CBM available for this item.');
        return;
      }
      setSelectedCbmSource('MASTER');
      setCustomTotalCbm('');
      setIsCustomCbmEdited(false);
      setShowPlPicker(false);
      return;
    }
    if (src === 'DIMENSION') {
      if (dimUnitCbmVal <= 0) {
        showToast.info('Enter valid L × W × H dimensions first.');
        return;
      }
      setSelectedCbmSource('DIMENSION');
      setCustomTotalCbm('');
      setIsCustomCbmEdited(false);
      setShowPlPicker(false);
      return;
    }
    if (src === 'PACKING_LIST') {
      if (numL <= 0 || numW <= 0 || numH <= 0) {
        showToast.info('Enter L × W × H dimensions to search Packing List CBM.');
        return;
      }
      setShowPlPicker((prev) => !prev);
      setLoadingPlMatches(true);
      try {
        const res = await apiClient.get('/orders/cbm-suggestions', {
          params: {
            dimL: numL,
            dimW: numW,
            dimH: numH,
            dimension: dimStrForCbm,
            category: selectedItem?.Category || editingItem?.Item?.Category || '',
            factoryId: selectedItem?.FactoryId || editingItem?.FactoryId || '',
            itemName: selectedItem?.ItemName || editingItem?.Item?.ItemName || customItemName || '',
          },
        });
        const rows = res?.data?.data || res?.data || [];
        const list = Array.isArray(rows) ? rows : [];
        setPlCbmMatches(list);
        setHasPlMatches(list.length > 0);
      } catch (_) {
        setPlCbmMatches([]);
        showToast.error('Failed to load Packing List CBM suggestions');
      } finally {
        setLoadingPlMatches(false);
      }
    }
  };

  const actualPli =
    editingItem?.PackingListItem ||
    (Array.isArray(editingItem?.OrderItemPackingListItems) ? editingItem.OrderItemPackingListItems[0] : null);
  const actualCbm = Number(actualPli?.CBM || 0);

  // Validation
  const validate = () => {
    const errs = {};
    if (!isEditMode && (!selectedItemId || !selectedItem)) {
      errs.item = 'Please select an item from the catalog';
    } else if (isEditMode && !selectedItem && !isNewPIItem) {
      errs.item = 'Please select an item from the catalog';
    }
    if (!numQty || numQty <= 0) {
      errs.quantity = 'Quantity must be at least 1';
    }
    if (isNaN(numRate) || numRate <= 0) {
      errs.rate = 'Please enter a valid rate (> 0)';
    }
    setErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const handleSubmit = () => {
    if (!validate()) {
      return;
    }

    const formattedDimension =
      numL > 0 && numW > 0 && numH > 0
        ? `${numL} × ${numW} × ${numH} mm`
        : (selectedItem?.Dimension || editingItem?.Dimension || null);

    const resolvedCode = isNewPIItem
      ? (customItemCode.trim() || selectedItem?.ItemCode || editingItem?.ItemCode || 'ITEM')
      : (selectedItem?.ItemCode || editingItem?.ItemCode || '');
    const resolvedName = isNewPIItem
      ? (customItemName.trim() || selectedItem?.ItemName || editingItem?.ItemName || resolvedCode)
      : (selectedItem?.ItemName || editingItem?.ItemName || '');

    const payload = {
      ...(editingItem || {}),
      ItemId: selectedItemId || null,
      ItemCode: resolvedCode,
      ItemName: resolvedName,
      FactoryId: selectedItem?.FactoryId || editingItem?.FactoryId || null,
      Quantity: numQty,
      FactoryRate: numFactoryRate,
      FactoryExchangeRate: itemExRate,
      Rate: numRate,
      MRP: numMrp,
      PricePolicy: isNetPrice ? 'Net Price' : 'MRP',
      MarginPercent: isNetPrice ? numMargin : 0,
      TotalPrice: ownerTotal,
      CustomerPrice: custUnitRate,
      FactoryDiscountPercent: numFactDisc,
      CustomerDiscountPercent: numCustDisc,
      Dimension: formattedDimension,
      DimensionLength: numL > 0 ? numL : null,
      DimensionWidth: numW > 0 ? numW : null,
      DimensionHeight: numH > 0 ? numH : null,
      CBM: Number(totalCbm) > 0 ? Number((Number(totalCbm) / (numQty || 1)).toFixed(4)) : null,
      CbmSource: resolvedCbmSource,
      Color: color.trim() || selectedItem?.ColorFinish || null,
      ColorId: colorId || null,
      Placement: placement ? placement.trim() : null,
      QCStatus: editingItem?.QCStatus || 'Pending',
      PackingStatus: editingItem?.PackingStatus || 'Pending',
      ContainerStatus: editingItem?.ContainerStatus || 'Pending',
      Item: {
        ...(selectedItem || editingItem?.Item || {}),
        ItemCode: resolvedCode,
        ModelNo: resolvedCode,
        ItemName: resolvedName,
        Dimension: formattedDimension,
        DimensionLength: numL > 0 ? numL : null,
        DimensionWidth: numW > 0 ? numW : null,
        DimensionHeight: numH > 0 ? numH : null,
      },
      ...(editingItem?.pendingMasterData
        ? {
            pendingMasterData: {
              ...editingItem.pendingMasterData,
              ItemCode: resolvedCode,
              ModelNo: resolvedCode,
              ItemName: resolvedName,
              Dimension: formattedDimension,
              DimensionLength: numL > 0 ? numL : null,
              DimensionWidth: numW > 0 ? numW : null,
              DimensionHeight: numH > 0 ? numH : null,
              MRP: numRate,
            },
          }
        : {}),
      Factory:
        selectedItem?.Factory ||
        factories.find((f) => String(f.FactoryId) === String(selectedItem?.FactoryId || editingItem?.FactoryId)) ||
        editingItem?.Factory,
    };

    onSave(payload);
  };

  const rawImage = selectedItem?.ImageUrl || selectedItem?.Image;
  const resolvedImage = resolveMediaUrl(rawImage);

  return (
    <AppCard
      style={[
        styles.container,
        {
          borderColor: isEditMode ? '#3b82f6' : colors.primary,
          borderWidth: 1.5,
          backgroundColor: isDark ? 'rgba(30, 41, 59, 0.95)' : '#ffffff',
        },
      ]}
    >
      {/* 1. Header Bar: Title, Badge & Cancel X */}
      <View style={styles.headerRow}>
        <View style={styles.headerTitleRow}>
          {/* <View style={[styles.badgeDot, { backgroundColor: isEditMode ? '#3b82f6' : colors.primary }]} /> */}
          <Text style={[styles.headerTitle, { color: colors.text }]}>
            {isEditMode ? 'Edit Line Item' : 'Add New Line Item'}
          </Text>
          {/* <AppStatusBadge
            label={isEditMode ? 'Editing' : 'New Entry'}
            type={isEditMode ? 'info' : 'primary'}
          /> */}
        </View>

        <TouchableOpacity
          onPress={onCancel}
          style={[styles.closeBtn, { backgroundColor: isDark ? 'rgba(255, 255, 255, 0.08)' : '#f1f5f9' }]}
          activeOpacity={0.7}
        >
          <MaterialCommunityIcons name="close" size={18} color={colors.textSecondary} />
        </TouchableOpacity>
      </View>

      {/* 2. Item Identity (Locked in Edit Mode, Searchable Dropdown in Add Mode) */}
      {isEditMode && selectedItem ? (
        <View
          style={[
            styles.lockedItemCard,
            {
              backgroundColor: isDark ? 'rgba(255, 255, 255, 0.04)' : '#f8fafc',
              borderColor: colors.border,
            },
          ]}
        >
          <TouchableOpacity
            onPress={() => resolvedImage && setImagePreviewVisible(true)}
            activeOpacity={resolvedImage ? 0.7 : 1}
            style={[styles.lockedItemImgBox, { borderColor: colors.border }]}
          >
            {resolvedImage ? (
              <Image source={{ uri: resolvedImage }} style={styles.lockedItemImg} resizeMode="cover" />
            ) : (
              <MaterialCommunityIcons name="image-outline" size={20} color={colors.textTertiary} />
            )}
          </TouchableOpacity>

          <View style={styles.lockedItemInfo}>
            <View style={styles.lockedItemTopRow}>
              <Text style={[styles.lockedItemCode, { color: colors.primary }]}>
                {customItemCode || selectedItem.ItemCode || `ITM-${selectedItem.ItemId || 'PI'}`}
              </Text>
            </View>

            <Text style={[styles.lockedItemName, { color: colors.text }]} numberOfLines={1}>
              {customItemName || selectedItem.ItemName || 'Unnamed Item'}
            </Text>

            <Text style={[styles.lockedItemMeta, { color: colors.textSecondary }]} numberOfLines={1}>
              {`${selectedItem.Category || 'Furniture'} · ${selectedItem.Factory?.FactoryName || editingItem?.Factory?.FactoryName || (selectedItem.FactoryId ? `Factory #${selectedItem.FactoryId}` : 'Factory')}`}
            </Text>
          </View>
        </View>
      ) : (
        <>
          <View style={{ marginTop: 8 }}>
            <AppDropdownInput
              label="Catalog Item *"
              placeholder="Search and select item code or name..."
              options={itemOptions}
              value={selectedItemId}
              onSelect={handleSelectItem}
              error={errors.item}
            />
          </View>

          {selectedItem ? (
            <View
              style={[
                styles.itemPreviewStrip,
                {
                  backgroundColor: isDark ? 'rgba(255, 255, 255, 0.04)' : '#f8fafc',
                  borderColor: colors.border,
                },
              ]}
            >
              <TouchableOpacity
                onPress={() => resolvedImage && setImagePreviewVisible(true)}
                activeOpacity={resolvedImage ? 0.7 : 1}
                style={[
                  styles.previewThumbBox,
                  {
                    borderColor: colors.border,
                    backgroundColor: isDark ? 'rgba(255, 255, 255, 0.06)' : '#f1f5f9',
                  },
                ]}
              >
                {resolvedImage ? (
                  <Image
                    source={{ uri: resolvedImage }}
                    style={styles.previewThumb}
                    resizeMode="cover"
                  />
                ) : (
                  <MaterialCommunityIcons
                    name="image-outline"
                    size={22}
                    color={colors.textTertiary}
                  />
                )}
                {resolvedImage ? (
                  <View style={styles.zoomHintBadge}>
                    <MaterialCommunityIcons name="magnify-plus-outline" size={10} color="#ffffff" />
                  </View>
                ) : null}
              </TouchableOpacity>

              <View style={styles.previewInfo}>
                <View style={styles.previewHeaderRow}>
                  <Text style={[styles.previewCode, { color: colors.primary }]}>
                    {selectedItem.ItemCode || `ITM-${selectedItem.ItemId}`}
                  </Text>
                  <Text style={[styles.previewMrpText, { color: colors.primary }]}>
                    {`${curSym}${Number(selectedItem.MRP || selectedItem.Price || 0).toLocaleString()}`}
                  </Text>
                </View>

                <Text style={[styles.previewNameText, { color: colors.text }]} numberOfLines={1}>
                  {selectedItem.ItemName || 'Unnamed Item'}
                </Text>

                <Text style={[styles.previewSub, { color: colors.textSecondary }]} numberOfLines={1}>
                  {`${selectedItem.Category || 'Furniture'} · ${selectedItem.Factory?.FactoryName || (selectedItem.FactoryId ? `Factory #${selectedItem.FactoryId}` : 'Factory')}${selectedItem.Dimension ? ` · ${selectedItem.Dimension}` : ''}`}
                </Text>
              </View>
            </View>
          ) : null}
        </>
      )}

      {/* Editable Item Code & Item Name for Imported Uncataloged PI Items */}
      {isNewPIItem && (
        <View style={[styles.inputsGrid, { marginTop: 8 }]}>
          <View style={{ flex: 1 }}>
            <AppTextInput
              label="Item Code *"
              placeholder="Item Code"
              value={customItemCode}
              onChangeText={setCustomItemCode}
            />
          </View>
          <View style={{ flex: 1.4 }}>
            <AppTextInput
              label="Item Name *"
              placeholder="Item Name"
              value={customItemName}
              onChangeText={setCustomItemName}
            />
          </View>
        </View>
      )}

      {/* 4. Quantity Stepper & Dynamic Unit Rate Row */}
      <View style={styles.inputsGrid}>
        {/* Quantity Stepper */}
        <View style={{ flex: 1 }}>
          <Text style={[styles.fieldLabel, { color: errors.quantity ? (colors.error || '#ef4444') : colors.textSecondary }]}>
            Quantity *
          </Text>
          <View style={[styles.stepperContainer, { borderColor: errors.quantity ? '#ef4444' : colors.border }]}>
            <TouchableOpacity
              onPress={() => handleQtyChange(-1)}
              style={styles.stepBtn}
              activeOpacity={0.6}
            >
              <MaterialCommunityIcons name="minus" size={16} color={colors.text} />
            </TouchableOpacity>

            <View style={styles.stepInputWrap}>
              <Text style={[styles.stepValueText, { color: colors.text }]}>{quantity}</Text>
            </View>

            <TouchableOpacity
              onPress={() => handleQtyChange(1)}
              style={styles.stepBtn}
              activeOpacity={0.6}
            >
              <MaterialCommunityIcons name="plus" size={16} color={colors.text} />
            </TouchableOpacity>
          </View>
          {Boolean(errors.quantity) ? (
            <Text style={styles.errorText}>{errors.quantity}</Text>
          ) : null}
        </View>

        {/* PI Rate (Non-Editable) */}
        <View style={{ flex: 1 }}>
          <AppTextInput
            label={isRmbFactory ? `PI Rate (${facCurSym})` : `Factory Rate (${facCurSym})`}
            placeholder="0.00"
            value={rate}
            editable={false}
            keyboardType="numeric"
            error={errors.rate}
            style={{ marginBottom: 0 }}
          />
          {!isRmbFactory && numFactoryRate > 0 ? (
            <Text style={{ fontSize: 11, color: colors.textSecondary, marginTop: 3 }}>
              {`= ¥${numRate.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} (@ ${itemExRate})`}
            </Text>
          ) : null}
        </View>
      </View>

      {/* 4b. Editable MRP (¥) Row */}
      <View style={{ marginTop: 10 }}>
        <AppTextInput
          label="MRP (¥) *"
          placeholder="0.00"
          value={mrp}
          onChangeText={(val) => {
            setMrp(val);
            setErrors((prev) => ({ ...prev, mrp: null }));
          }}
          keyboardType="numeric"
          error={errors.mrp}
          style={{ marginBottom: 0 }}
        />
      </View>

      {/* 5. Placement & Color Row */}
      <View style={[styles.inputsGrid, { marginTop: 10 }]}>
        <View style={{ flex: 1 }}>
          <AppDropdownInput
            label="Placement (Room)"
            placeholder="Select or create room..."
            value={placement}
            onSelect={(val) => setPlacement(val)}
            options={placementOptions}
            searchable={true}
            creatable={true}
            style={{ marginBottom: 0 }}
          />
        </View>

        <View style={{ flex: 1 }}>
          <AppDropdownInput
            label="Color / Finish"
            placeholder="Select Color"
            value={color}
            onSelect={(val) => {
              setColor(val);
              const matched = colorOptions.find(
                (opt) => opt.value.toLowerCase() === (val || '').toLowerCase()
              );
              setColorId(matched?.colorId || null);
            }}
            options={colorOptions}
            searchable={true}
            creatable={false}
            footerAction={{
              label: 'Add Color',
              icon: 'plus',
              onPress: () => setIsColorModalOpen(true),
            }}
            style={{ marginBottom: 0 }}
          />
        </View>
      </View>

      {/* 6. Dimensions (L × W × H mm) - 1:1 Web Parity 3 Inputs */}
      <View style={{ marginTop: 10 }}>
        <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>
          Dimensions (L × W × H mm)
        </Text>
        <View style={styles.dimensionRow}>
          <View style={{ flex: 1 }}>
            <AppTextInput
              placeholder="L"
              value={dimL}
              onChangeText={setDimL}
              keyboardType="numeric"
              style={{ marginBottom: 0 }}
            />
          </View>
          <Text style={[styles.dimSeparator, { color: colors.textTertiary }]}>×</Text>
          <View style={{ flex: 1 }}>
            <AppTextInput
              placeholder="W"
              value={dimW}
              onChangeText={setDimW}
              keyboardType="numeric"
              style={{ marginBottom: 0 }}
            />
          </View>
          <Text style={[styles.dimSeparator, { color: colors.textTertiary }]}>×</Text>
          <View style={{ flex: 1 }}>
            <AppTextInput
              placeholder="H"
              value={dimH}
              onChangeText={setDimH}
              keyboardType="numeric"
              style={{ marginBottom: 0 }}
            />
          </View>
        </View>
      </View>

      {/* 7. Discounts / Margin Row (Net Price Policy Parity) */}
      <View style={[styles.inputsGrid, { marginTop: 10 }]}>
        <View style={{ flex: 1 }}>
          {isNetPrice ? (
            <View>
              <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>Factory Policy</Text>
              <View style={[styles.netPriceBadge, { backgroundColor: isDark ? 'rgba(99, 102, 241, 0.15)' : '#ede9fe', borderColor: '#c7d2fe' }]}>
                <MaterialCommunityIcons name="shield-check" size={14} color="#6366f1" />
                <Text style={styles.netPriceBadgeText}>Net Price (0% Disc)</Text>
              </View>
            </View>
          ) : (
            <AppTextInput
              label="Fact. Disc %"
              placeholder="0"
              value={factoryDiscount}
              onChangeText={setFactoryDiscount}
              keyboardType="numeric"
              style={{ marginBottom: 0 }}
            />
          )}
        </View>

        <View style={{ flex: 1 }}>
          {isNetPrice ? (
            <AppTextInput
              label="Margin %"
              placeholder="0"
              value={marginPercent}
              onChangeText={setMarginPercent}
              keyboardType="numeric"
              style={{ marginBottom: 0 }}
            />
          ) : (
            <AppTextInput
              label="Cust. Disc %"
              placeholder="0"
              value={customerDiscount}
              onChangeText={setCustomerDiscount}
              keyboardType="numeric"
              style={{ marginBottom: 0 }}
            />
          )}
        </View>
      </View>

      {/* 8. Live Financial Calculation Card with Charges & Calculated CBM */}
      <View
        style={[
          styles.financialsBox,
          {
            backgroundColor: isDark ? 'rgba(0, 0, 0, 0.25)' : '#f8fafc',
            borderColor: colors.border,
          },
        ]}
      >
        {/* Row 1: Customer Total & Owner Total */}
        <View style={styles.finRow}>
          <View style={styles.finCol}>
            <Text style={[styles.finLabel, { color: colors.textTertiary }]}>
              {isNetPrice
                ? `Customer Price (+${numMargin}% Margin)`
                : `Customer Price ${numCustDisc > 0 ? `(-${numCustDisc}%)` : ''}`}
            </Text>
            <Text style={[styles.finCustAmount, { color: '#10b981' }]}>
              {curSym} {customerTotal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </Text>
            {effectiveExchangeRate > 0 ? (
              <Text style={[styles.finSubText, { color: colors.textTertiary }]}>
                (₹ {customerTotalInr.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })})
              </Text>
            ) : null}
          </View>

          <View style={[styles.finDivider, { backgroundColor: colors.border }]} />

          <View style={styles.finColRight}>
            <Text style={[styles.finLabel, { color: colors.textTertiary }]}>
              {isNetPrice ? 'Factory Price (Net Price)' : `Factory Price ${numFactDisc > 0 ? `(-${numFactDisc}%)` : ''}`}
            </Text>
            <Text style={[styles.finOwnerAmount, { color: colors.primary }]}>
              {curSym} {ownerTotal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </Text>
          </View>
        </View>

        <View style={[styles.finRowDivider, { backgroundColor: colors.border }]} />

        {/* Row 2: Service Charge & Logistic Charge */}
        <View style={styles.finRow}>
          <View style={styles.finCol}>
            <Text style={[styles.finLabel, { color: colors.textTertiary }]}>
              Service Chg ({effectiveServicePercent}%)
            </Text>
            <Text style={[styles.finTextVal, { color: colors.text }]}>
              {curSym} {serviceCharge.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </Text>
            {effectiveExchangeRate > 0 ? (
              <Text style={[styles.finSubText, { color: colors.textTertiary }]}>
                (₹ {serviceChargeInr.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })})
              </Text>
            ) : null}
          </View>

          <View style={[styles.finDivider, { backgroundColor: colors.border }]} />

          <View style={styles.finColRight}>
            <Text style={[styles.finLabel, { color: colors.textTertiary }]}>
              Logistic Chg ({effectiveLogisticPercent}%)
            </Text>
            <Text style={[styles.finTextVal, { color: colors.text }]}>
              {curSym} {logisticCharge.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </Text>
            {effectiveExchangeRate > 0 ? (
              <Text style={[styles.finSubText, { color: colors.textTertiary }]}>
                (₹ {logisticChargeInr.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })})
              </Text>
            ) : null}
          </View>
        </View>

        <View style={[styles.finRowDivider, { backgroundColor: colors.border }]} />

        {/* Row 3: Editable Expected CBM (3-Tier Master | PL | Dims), Actual CBM & Final Total Price */}
        <View style={styles.finRow}>
          <View style={styles.finCol}>
            <AppTextInput
              label={`Expected CBM (m³) · ${
                resolvedCbmSource === 'MASTER'
                  ? 'Master'
                  : resolvedCbmSource === 'PACKING_LIST'
                    ? 'PL'
                    : resolvedCbmSource === 'MANUAL'
                      ? 'Manual'
                      : 'Dims'
              }`}
              value={customTotalCbm !== '' ? customTotalCbm : totalCbm}
              onChangeText={(val) => {
                setCustomTotalCbm(val);
                setSelectedCbmSource('MANUAL');
                setIsCustomCbmEdited(true);
              }}
              keyboardType="decimal-pad"
              placeholder="0.000"
              style={{ marginBottom: 4 }}
            />
            {/* 3-Tier Segmented Selector (1:1 Web OrderItemList Parity) */}
            <View
              style={[
                styles.cbmSegmentBar,
                {
                  backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : '#f1f5f9',
                  borderColor: colors.border,
                },
              ]}
            >
              {[
                { key: 'MASTER', label: 'Master', hasDot: masterCbmVal > 0 },
                { key: 'PACKING_LIST', label: 'PL', hasDot: hasPlMatches },
                { key: 'DIMENSION', label: 'Dims', hasDot: dimUnitCbmVal > 0 },
              ].map((seg) => {
                const isActive =
                  resolvedCbmSource === seg.key ||
                  (seg.key === 'DIMENSION' && resolvedCbmSource === 'DIM');
                return (
                  <TouchableOpacity
                    key={seg.key}
                    onPress={() => handleSelectCbmSource(seg.key)}
                    activeOpacity={0.75}
                    style={[
                      styles.cbmSegmentBtn,
                      isActive && { backgroundColor: colors.primary },
                    ]}
                  >
                    <Text
                      style={[
                        styles.cbmSegmentText,
                        { color: isActive ? '#ffffff' : colors.textSecondary },
                      ]}
                    >
                      {seg.label}
                    </Text>
                    {seg.hasDot && !isActive && <View style={styles.cbmAmberDot} />}
                  </TouchableOpacity>
                );
              })}
            </View>
            <Text style={[styles.finSubText, { color: colors.textTertiary }]}>
              {unitCbm > 0 ? `@ ${unitCbm.toFixed(3)} m³/pc × ${numQty}` : 'Derived from item dims'}
            </Text>
            {actualCbm > 0 ? (
              <Text style={[styles.finSubText, { color: '#059669', fontWeight: '700', marginTop: 2 }]}>
                Actual CBM (PL): {actualCbm.toFixed(3)} m³
              </Text>
            ) : null}
          </View>

          <View style={[styles.finDivider, { backgroundColor: colors.border }]} />

          <View style={styles.finColRight}>
            <Text style={[styles.finLabel, { color: '#059669', fontWeight: '800' }]}>TOTAL PRICE</Text>
            <Text style={[styles.finTotalAmount, { color: '#047857' }]}>
              {curSym} {finalTotalPrice.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </Text>
            {effectiveExchangeRate > 0 ? (
              <Text style={[styles.finSubText, { color: '#059669', fontWeight: '700' }]}>
                (₹ {finalTotalPriceInr.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })})
              </Text>
            ) : null}
          </View>
        </View>

        {/* Packing List CBM Matches (±5% Dim) Panel */}
        {showPlPicker && (
          <View
            style={[
              styles.plSuggestBox,
              {
                backgroundColor: isDark ? 'rgba(255,255,255,0.04)' : '#ffffff',
                borderColor: colors.border,
              },
            ]}
          >
            <View style={styles.plSuggestHeader}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
                <Text style={[styles.plSuggestTitle, { color: colors.text }]}>
                  Packing List CBM Matches (±5% Dim)
                </Text>
                {(() => {
                  const rawCat =
                    selectedItem?.Category ||
                    editingItem?.Item?.Category ||
                    (Array.isArray(plCbmMatches) && plCbmMatches[0]?.Category) ||
                    null;
                  const cleanCat =
                    rawCat && !['general', 'furniture'].includes(String(rawCat).trim().toLowerCase())
                      ? rawCat
                      : null;
                  return cleanCat ? (
                    <View style={[styles.plCatPill, { backgroundColor: isDark ? 'rgba(59,130,246,0.2)' : '#eff6ff' }]}>
                      <Text style={styles.plCatPillText}>{cleanCat}</Text>
                    </View>
                  ) : null;
                })()}
              </View>
              <TouchableOpacity onPress={() => setShowPlPicker(false)}>
                <MaterialCommunityIcons name="close" size={16} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>
            {loadingPlMatches ? (
              <ActivityIndicator size="small" color={colors.primary} style={{ marginVertical: 8 }} />
            ) : plCbmMatches.length === 0 ? (
              <Text style={[styles.plSuggestEmpty, { color: colors.textTertiary }]}>
                No historical Packing List matches within ±5% dimensions.
              </Text>
            ) : (
              plCbmMatches.slice(0, 5).map((m, idx) => {
                const matchUnitCbm = Number(m.UnitCBM || 0);
                const matchTotalCbm = Number((matchUnitCbm * (numQty || 1)).toFixed(3));
                return (
                  <TouchableOpacity
                    key={`${m.PackingListItemId || idx}`}
                    onPress={() => {
                      setCustomTotalCbm(String(matchTotalCbm));
                      setSelectedCbmSource('PACKING_LIST');
                      setIsCustomCbmEdited(false);
                      setShowPlPicker(false);
                      showToast.success(`Applied Packing List CBM: ${matchUnitCbm.toFixed(3)} m³/pc`);
                    }}
                    style={[styles.plMatchRow, { borderTopColor: colors.border }]}
                    activeOpacity={0.75}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.plMatchName, { color: colors.text }]} numberOfLines={1}>
                        {m.ItemCode || m.ItemName || 'Item'}
                      </Text>
                      <Text style={[styles.plMatchSub, { color: colors.textTertiary }]} numberOfLines={1}>
                        {`${m.FactoryName || 'Factory'} · ${m.Dimensions || `${numL} x ${numW} x ${numH}`}`}
                      </Text>
                      {(m.IsSameFactory || m.Category) && (
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 4 }}>
                          {m.IsSameFactory && (
                            <View style={[styles.plFactoryPill, { backgroundColor: isDark ? 'rgba(16,185,129,0.2)' : '#ecfdf5' }]}>
                              <Text style={styles.plFactoryPillText}>Same Factory</Text>
                            </View>
                          )}
                          {m.Category && (
                            <View style={[styles.plCatPill, { backgroundColor: isDark ? 'rgba(59,130,246,0.2)' : '#eff6ff' }]}>
                              <Text style={styles.plCatPillText}>{m.Category}</Text>
                            </View>
                          )}
                        </View>
                      )}
                    </View>
                    <View style={{ alignItems: 'flex-end' }}>
                      <Text style={[styles.plMatchCbm, { color: colors.primary }]}>
                        {`${matchTotalCbm.toFixed(3)} m³`}
                      </Text>
                      <Text style={[styles.plMatchSub, { color: colors.textSecondary }]}>
                        {`@${matchUnitCbm.toFixed(3)}/pc`}
                      </Text>
                    </View>
                  </TouchableOpacity>
                );
              })
            )}
          </View>
        )}
      </View>

      {/* 7. Action Buttons Row (Save Item / Cancel) */}
      <View style={styles.actionsRow}>
        <TouchableOpacity
          onPress={onCancel}
          style={[styles.cancelBtn, { borderColor: colors.border }]}
          activeOpacity={0.7}
        >
          <Text style={[styles.cancelBtnText, { color: colors.textSecondary }]}>Cancel</Text>
        </TouchableOpacity>

        <AppButton
          title={isEditMode ? 'Update Item' : 'Add to Order'}
          icon={isEditMode ? 'check' : 'plus'}
          onPress={handleSubmit}
          loading={loading}
          size="small"
          style={{ flex: 1 }}
        />
      </View>

      {/* Product Image Full-Screen Zoom Modal */}
      {imagePreviewVisible && resolvedImage ? (
        <ImagePreviewModal
          visible={imagePreviewVisible}
          onClose={() => setImagePreviewVisible(false)}
          imageUrl={resolvedImage}
          title={selectedItem?.ItemName || selectedItem?.ItemCode || 'Product Image'}
          subtitle={selectedItem?.ItemCode || ''}
        />
      ) : null}

      {/* Color Master Form Modal (Opened from Sticky Bottom "+ Add Color") */}
      <ColorMasterFormModal
        visible={isColorModalOpen}
        defaultFactoryId={currentFactoryId}
        defaultFactoryName={
          selectedFactoryObj?.FactoryName ||
          editingItem?.Factory?.FactoryName ||
          selectedItem?.Factory?.FactoryName ||
          ''
        }
        factories={factories}
        onClose={() => setIsColorModalOpen(false)}
        onCreated={(createdColor) => {
          if (onAddLocalColor) {
            onAddLocalColor(createdColor);
          }
          const newVal = createdColor?.ColorName || createdColor?.ColorCode || '';
          if (newVal) {
            setColor(newVal);
            setColorId(createdColor?.ColorId || null);
          }
        }}
      />
    </AppCard>
  );
}

const styles = StyleSheet.create({
  container: {
    borderRadius: 14,
    padding: 14,
    marginBottom: 14,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  headerTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  badgeDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  headerTitle: {
    fontSize: 15,
    fontWeight: '700',
  },
  closeBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  itemPreviewStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
    marginTop: 8,
    gap: 10,
  },
  previewThumbBox: {
    width: 52,
    height: 52,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    position: 'relative',
  },
  previewThumb: {
    width: '100%',
    height: '100%',
  },
  zoomHintBadge: {
    position: 'absolute',
    bottom: 2,
    right: 2,
    backgroundColor: 'rgba(0, 0, 0, 0.65)',
    borderRadius: 4,
    padding: 1.5,
  },
  previewInfo: {
    flex: 1,
    gap: 2,
  },
  previewHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  previewCode: {
    fontSize: 13,
    fontWeight: '700',
  },
  previewNameText: {
    fontSize: 13,
    fontWeight: '700',
  },
  previewSub: {
    fontSize: 11,
  },
  currencyTagRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 2,
  },
  previewMrpText: {
    fontSize: 12,
    fontWeight: '700',
  },
  curBadge: {
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 4,
  },
  curBadgeText: {
    fontSize: 10,
    fontWeight: '700',
  },
  inputsGrid: {
    flexDirection: 'row',
    gap: 10,
    alignItems: 'flex-start',
  },
  fieldLabel: {
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 6,
  },
  stepperContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 46,
    borderWidth: 1,
    borderRadius: 8,
    overflow: 'hidden',
  },
  stepBtn: {
    width: 40,
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepInputWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepValueText: {
    fontSize: 15,
    fontWeight: '700',
  },
  errorText: {
    fontSize: 11,
    color: '#ef4444',
    marginTop: 4,
  },
  financialsBox: {
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
    marginTop: 12,
    gap: 8,
  },
  finRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  finRowDivider: {
    height: 1,
    opacity: 0.3,
    marginVertical: 2,
  },
  finCol: {
    flex: 1,
  },
  finColRight: {
    flex: 1,
    alignItems: 'flex-end',
  },
  finDivider: {
    width: 1,
    height: 32,
    marginHorizontal: 8,
    opacity: 0.3,
  },
  finLabel: {
    fontSize: 10,
    fontWeight: '600',
    textTransform: 'uppercase',
  },
  finCustAmount: {
    fontSize: 14,
    fontWeight: '700',
    marginTop: 2,
  },
  finOwnerAmount: {
    fontSize: 14,
    fontWeight: '700',
    marginTop: 2,
  },
  finTextVal: {
    fontSize: 13,
    fontWeight: '700',
    marginTop: 2,
  },
  finTotalAmount: {
    fontSize: 15,
    fontWeight: '800',
    marginTop: 2,
  },
  finSubText: {
    fontSize: 10,
    fontWeight: '500',
    marginTop: 1,
  },
  savingsText: {
    fontSize: 10,
    fontWeight: '600',
    marginTop: 1,
  },
  actionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 12,
  },
  cancelBtn: {
    paddingHorizontal: 16,
    height: 40,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelBtnText: {
    fontSize: 13,
    fontWeight: '600',
  },
  slimInfoRow: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 6,
    backgroundColor: 'rgba(99, 102, 241, 0.08)',
    marginTop: 6,
  },
  slimInfoText: {
    fontSize: 11,
    fontWeight: '600',
  },
  lockedItemCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
    marginTop: 8,
    gap: 10,
  },
  lockedItemImgBox: {
    width: 44,
    height: 44,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    backgroundColor: 'rgba(0, 0, 0, 0.03)',
  },
  lockedItemImg: {
    width: '100%',
    height: '100%',
  },
  lockedItemInfo: {
    flex: 1,
    gap: 2,
  },
  lockedItemTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  lockedItemCode: {
    fontSize: 12,
    fontWeight: '800',
  },
  lockBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 5,
    paddingVertical: 1.5,
    borderRadius: 4,
  },
  lockBadgeText: {
    fontSize: 9.5,
    fontWeight: '600',
  },
  lockedItemName: {
    fontSize: 13,
    fontWeight: '700',
  },
  lockedItemMeta: {
    fontSize: 10.5,
    fontWeight: '500',
  },
  dimensionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  dimSeparator: {
    fontSize: 16,
    fontWeight: '600',
    paddingHorizontal: 2,
  },
  netPriceBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    height: 48,
  },
  netPriceBadgeText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#6366f1',
  },
  cbmSegmentBar: {
    flexDirection: 'row',
    borderRadius: 8,
    borderWidth: 1,
    padding: 2,
    marginBottom: 4,
    gap: 2,
  },
  cbmSegmentBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    paddingVertical: 4,
    borderRadius: 6,
  },
  cbmSegmentText: {
    fontSize: 10,
    fontWeight: '700',
  },
  cbmAmberDot: {
    width: 5,
    height: 5,
    borderRadius: 3,
    backgroundColor: '#f59e0b',
  },
  plSuggestBox: {
    borderWidth: 1,
    borderRadius: 10,
    padding: 10,
    marginTop: 8,
  },
  plSuggestHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6,
    gap: 6,
  },
  plSuggestTitle: {
    fontSize: 11.5,
    fontWeight: '700',
  },
  plCatPill: {
    paddingHorizontal: 6,
    paddingVertical: 1.5,
    borderRadius: 6,
  },
  plCatPillText: {
    fontSize: 9.5,
    fontWeight: '700',
    color: '#2563eb',
  },
  plFactoryPill: {
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 5,
  },
  plFactoryPillText: {
    fontSize: 9,
    fontWeight: '700',
    color: '#059669',
  },
  plSuggestEmpty: {
    fontSize: 11,
    paddingVertical: 4,
  },
  plMatchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 7,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: 8,
  },
  plMatchName: {
    fontSize: 12,
    fontWeight: '600',
    flexShrink: 1,
  },
  plMatchSub: {
    fontSize: 10,
    marginTop: 1,
  },
  plMatchCbm: {
    fontSize: 11.5,
    fontWeight: '700',
  },
});
