import React, { useState, useEffect, useLayoutEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  TouchableOpacity,
  Alert,
  Image,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAppTheme } from '../../theme/ThemeContext';
import AppButton from '../../common/components/AppButton';
import AppTextInput from '../../common/components/AppTextInput';
import AppDropdownInput from '../../common/components/AppDropdownInput';
import AppStatusBadge from '../../common/components/AppStatusBadge';
import { showToast, showConfirm } from '../../common/components';
import { resolveMediaUrl } from '../../api/apiClient';
import orderService from '../../api/orderService';
import itemService from '../../api/itemService';
import factoryService from '../../api/factoryService';
import authService from '../../api/authService';
import { getCurrencySymbol, getCurrencyIcon } from '../../utils/currencyHelper';
import { getFormPermissions } from '../../utils/permissions';
import { calculateCbmFromDims, resolveOrderItemCbm } from '../../utils/cbmHelper';

const PLACEMENT_PRESETS = [
  'Living Room',
  'Master Bedroom',
  'Dining Room',
  'Guest Bedroom',
  'Study / Office',
  'Kitchen',
  'Balcony / Terrace',
  'Foyer',
  'Outdoor',
  'Other',
];

export default function OrderItemFormScreen({
  route,
  navigation,
}) {
  const { colors, isDark } = useAppTheme();
  const orderId = route.params?.orderId;
  const editingItem = route.params?.orderItem || null;
  const order = route.params?.order || null;
  const isEditMode = Boolean(editingItem && editingItem.OrderItemId);

  const serviceChargePercent = Number(
    route.params?.serviceChargePercent ?? order?.ServiceChargePercent ?? 5.0
  );
  const logisticChargePercent = Number(
    route.params?.logisticChargePercent ?? order?.LogisticChargePercent ?? 25.0
  );
  const exchangeRate = Number(
    route.params?.exchangeRate ?? order?.ExchangeRate ?? 0
  );

  const passedMasterItems = Array.isArray(route.params?.masterItems) ? route.params.masterItems : [];
  const passedFactories = Array.isArray(route.params?.factories) ? route.params.factories : [];

  const [masterItems, setMasterItems] = useState(passedMasterItems);
  const [factories, setFactories] = useState(passedFactories);
  const [selectedItemId, setSelectedItemId] = useState(editingItem?.ItemId || null);
  const [selectedItemObj, setSelectedItemObj] = useState(editingItem?.Item || null);

  const [placement, setPlacement] = useState(editingItem?.Placement || '');
  const [color, setColor] = useState(editingItem?.Color || editingItem?.Item?.ColorFinish || '');
  const [quantity, setQuantity] = useState(String(editingItem?.Quantity || '1'));
  const [rate, setRate] = useState(String(editingItem?.Rate || editingItem?.Item?.MRP || '0'));
  const [mrp, setMrp] = useState(
    String(
      editingItem?.MRP !== undefined && editingItem?.MRP !== null
        ? editingItem.MRP
        : (editingItem?.Rate || editingItem?.Item?.MRP || '0')
    )
  );
  const initialCbmInfo = editingItem ? resolveOrderItemCbm(editingItem, true) : null;
  const [customTotalCbm, setCustomTotalCbm] = useState(
    initialCbmInfo && initialCbmInfo.rawSource === 'PI' && initialCbmInfo.expectedTotalCbm > 0
      ? String(initialCbmInfo.expectedTotalCbm)
      : ''
  );
  const [isCustomCbmEdited, setIsCustomCbmEdited] = useState(false);

  const [loading, setLoading] = useState(false);
  const [errors, setErrors] = useState({});
  const [currentUser, setCurrentUser] = useState(null);

  useEffect(() => {
    authService.getCurrentUser().then(setCurrentUser);
  }, []);

  const permissions = getFormPermissions(currentUser, 'Orders');
  const canSubmit = isEditMode ? permissions.canUpdate : permissions.canCreate;

  // Fetch catalog master items and factories only if not already passed in-memory
  useEffect(() => {
    if (isEditMode && editingItem?.Item) {
      if (passedMasterItems.length > 0 && masterItems.length === 0) setMasterItems(passedMasterItems);
      if (passedFactories.length > 0 && factories.length === 0) setFactories(passedFactories);
      return;
    }

    if (passedMasterItems.length > 0 && passedFactories.length > 0) {
      return;
    }

    const loadCatalogData = async () => {
      try {
        const [itemsRes, factoriesRes] = await Promise.all([
          itemService.getAll({ limit: 'all' }),
          factoryService.getAll({ limit: 'all' }),
        ]);
        const iList = Array.isArray(itemsRes) ? itemsRes : itemsRes.data || [];
        const fList = Array.isArray(factoriesRes) ? factoriesRes : factoriesRes.data || [];
        setMasterItems(iList);
        setFactories(fList);

        if (editingItem?.ItemId && !selectedItemObj) {
          const found = iList.find((i) => String(i.ItemId) === String(editingItem.ItemId));
          if (found) setSelectedItemObj(found);
        }
      } catch (err) {
        console.warn('Failed to load catalog items for order form:', err.message);
      }
    };
    loadCatalogData();
  }, [editingItem, isEditMode, selectedItemObj, passedMasterItems, passedFactories]);

  const currentFactoryId = selectedItemObj?.FactoryId || editingItem?.FactoryId || editingItem?.Item?.FactoryId;
  const activeFactoryObj = useMemo(() => {
    return (
      factories.find((f) => String(f.FactoryId) === String(currentFactoryId)) ||
      selectedItemObj?.Factory ||
      editingItem?.Factory ||
      editingItem?.Item?.Factory ||
      null
    );
  }, [factories, currentFactoryId, selectedItemObj, editingItem]);

  const isNetPrice = (editingItem?.PricePolicy || activeFactoryObj?.PricePolicy || 'MRP') === 'Net Price';

  const initialMargin = useMemo(() => {
    if (editingItem?.MarginPercent !== undefined && editingItem?.MarginPercent !== null) {
      return String(editingItem.MarginPercent);
    }
    const sameFacItem = (order?.OrderItems || []).find(
      (oi) =>
        oi !== editingItem &&
        oi.OrderItemId !== editingItem?.OrderItemId &&
        String(oi.FactoryId || oi.Item?.FactoryId) === String(currentFactoryId)
    );
    if (sameFacItem?.MarginPercent !== undefined && sameFacItem?.MarginPercent !== null) {
      return String(sameFacItem.MarginPercent);
    }
    return String(activeFactoryObj?.MarginPercent ?? 0);
  }, [editingItem, currentFactoryId, order?.OrderItems, activeFactoryObj]);

  const initialFactDisc = useMemo(() => {
    if (editingItem?.FactoryDiscountPercent !== undefined && editingItem?.FactoryDiscountPercent !== null) {
      return String(editingItem.FactoryDiscountPercent);
    }
    const sameFacItem = (order?.OrderItems || []).find(
      (oi) =>
        oi !== editingItem &&
        oi.OrderItemId !== editingItem?.OrderItemId &&
        String(oi.FactoryId || oi.Item?.FactoryId) === String(currentFactoryId)
    );
    if (sameFacItem?.FactoryDiscountPercent !== undefined && sameFacItem?.FactoryDiscountPercent !== null) {
      return String(sameFacItem.FactoryDiscountPercent);
    }
    return String(
      selectedItemObj?.Factory?.DiscountPercentage ??
      selectedItemObj?.Factory?.FactoryDiscountPercent ??
      editingItem?.Factory?.DiscountPercentage ??
      editingItem?.Factory?.FactoryDiscountPercent ??
      editingItem?.Item?.Factory?.DiscountPercentage ??
      0
    );
  }, [editingItem, selectedItemObj, currentFactoryId, order?.OrderItems]);

  const initialCustDisc = useMemo(() => {
    if (editingItem?.CustomerDiscountPercent !== undefined && editingItem?.CustomerDiscountPercent !== null) {
      return String(editingItem.CustomerDiscountPercent);
    }
    const sameFacItem = (order?.OrderItems || []).find(
      (oi) =>
        oi !== editingItem &&
        oi.OrderItemId !== editingItem?.OrderItemId &&
        String(oi.FactoryId || oi.Item?.FactoryId) === String(currentFactoryId)
    );
    if (sameFacItem?.CustomerDiscountPercent !== undefined && sameFacItem?.CustomerDiscountPercent !== null) {
      return String(sameFacItem.CustomerDiscountPercent);
    }
    return String(order?.Customer?.CustomerDiscountPercent ?? 0);
  }, [editingItem, currentFactoryId, order?.OrderItems, order?.Customer]);

  const [factoryDiscount, setFactoryDiscount] = useState(initialFactDisc);
  const [customerDiscount, setCustomerDiscount] = useState(initialCustDisc);
  const [marginPercent, setMarginPercent] = useState(initialMargin);

  const handleSelectCatalogItem = (itemId) => {
    setSelectedItemId(itemId);
    const item = masterItems.find((i) => String(i.ItemId) === String(itemId));
    setSelectedItemObj(item || null);
    if (item) {
      setRate(String(item.MRP || 0));
      setMrp(String(item.MRP || 0));
      const fId = item.FactoryId || item.Factory?.FactoryId;
      const fac = factories.find((f) => String(f.FactoryId) === String(fId)) || item.Factory;
      const sameFacItem = (order?.OrderItems || []).find(
        (oi) => String(oi.FactoryId || oi.Item?.FactoryId) === String(fId)
      );
      if (sameFacItem) {
        if (sameFacItem.MarginPercent !== undefined && sameFacItem.MarginPercent !== null) {
          setMarginPercent(String(sameFacItem.MarginPercent));
        }
        if (sameFacItem.FactoryDiscountPercent !== undefined && sameFacItem.FactoryDiscountPercent !== null) {
          setFactoryDiscount(String(sameFacItem.FactoryDiscountPercent));
        }
        if (sameFacItem.CustomerDiscountPercent !== undefined && sameFacItem.CustomerDiscountPercent !== null) {
          setCustomerDiscount(String(sameFacItem.CustomerDiscountPercent));
        }
      } else {
        setMarginPercent(String(fac?.MarginPercent ?? 0));
        const fDisc = fac?.DiscountPercentage ?? fac?.FactoryDiscountPercent ?? 0;
        setFactoryDiscount(String(fDisc));
        const cDisc = fac?.CustomerDiscountPercent ?? order?.Customer?.CustomerDiscountPercent ?? 0;
        setCustomerDiscount(String(cDisc));
      }
    }
  };

  const factoryDiscountPercent = isNetPrice ? 0 : (parseFloat(factoryDiscount) || 0);
  const customerDiscountPercent = isNetPrice ? 0 : (parseFloat(customerDiscount) || 0);
  const marginPct = isNetPrice ? (parseFloat(marginPercent) || 0) : 0;

  // Dynamic factory currency symbol
  const factoryCurrency =
    selectedItemObj?.Factory?.Currency ||
    editingItem?.Factory?.Currency ||
    editingItem?.Currency ||
    order?.Currency ||
    'CNY';
  const curSym = getCurrencySymbol(factoryCurrency);
  const curIcon = getCurrencyIcon(factoryCurrency);

  // Live Commercial Calculations
  const numQty = parseInt(quantity, 10) || 0;
  const numRate = parseFloat(rate) || 0;
  const numMrp = parseFloat(mrp) || 0;

  const totalPiRate = numQty * numRate;
  const totalMrp = numQty * numMrp;
  const ownerUnitRate = isNetPrice ? numRate : Math.round(numRate * (1 - factoryDiscountPercent / 100) * 100) / 100;
  const ownerTotal = Math.round(ownerUnitRate * numQty * 100) / 100;

  const customerUnitRate = isNetPrice
    ? (marginPct > 0 && marginPct < 100 ? Math.round((numMrp / (1 - marginPct / 100)) * 100) / 100 : numMrp)
    : Math.round(numMrp * (1 - customerDiscountPercent / 100) * 100) / 100;
  const customerTotal = Math.round(customerUnitRate * numQty * 100) / 100;

  // Authoritative financial charges & calculated CBM (100% Web Parity)
  const serviceCharge = customerTotal * (serviceChargePercent / 100);
  const logisticCharge = customerTotal * (logisticChargePercent / 100);
  const finalTotalPrice = customerTotal + serviceCharge + logisticCharge;

  const customerTotalInr = exchangeRate > 0 ? customerTotal * exchangeRate : 0;
  const serviceChargeInr = exchangeRate > 0 ? serviceCharge * exchangeRate : 0;
  const logisticChargeInr = exchangeRate > 0 ? logisticCharge * exchangeRate : 0;
  const finalTotalPriceInr = exchangeRate > 0 ? finalTotalPrice * exchangeRate : 0;

  const isDraft = !order?.OrderStatus || order.OrderStatus === 'Draft' || order.OrderStatus === 'In Progress';

  const resolvedCbmObj = resolveOrderItemCbm(
    {
      ...(editingItem || {}),
      Item: selectedItemObj || editingItem?.Item || {},
      Quantity: numQty,
    },
    isDraft
  );
  const parsedCustomTotal = parseFloat(customTotalCbm);
  const hasCustomTotal = customTotalCbm !== '' && !isNaN(parsedCustomTotal) && parsedCustomTotal >= 0;
  const unitCbm = hasCustomTotal
    ? (numQty > 0 ? Number((parsedCustomTotal / numQty).toFixed(4)) : parsedCustomTotal)
    : resolvedCbmObj.unitCbm;
  const totalCbm = hasCustomTotal ? parsedCustomTotal.toFixed(3) : (unitCbm * numQty).toFixed(3);
  const resolvedCbmSource = hasCustomTotal ? 'PI' : resolvedCbmObj.rawSource;
  const actualCbm = resolvedCbmObj.actualCbm;

  const handleDelete = useCallback(() => {
    if (!editingItem?.OrderItemId || !isDraft) return;

    showConfirm.delete({
      title: 'Remove Item',
      message: 'Are you sure you want to remove this item from the order?',
      confirmText: 'Remove Item',
      cancelText: 'Cancel',
      onConfirm: async () => {
        setLoading(true);
        try {
          await orderService.deleteItem(editingItem.OrderItemId);
          showToast.success('Item removed from order');
          navigation.goBack();
        } catch (err) {
          showToast.error(err.message || 'Failed to remove item');
        } finally {
          setLoading(false);
        }
      },
    });
  }, [editingItem, isDraft, navigation]);

  useLayoutEffect(() => {
    if (isEditMode && isDraft && permissions.canDelete) {
      navigation.setOptions({
        headerRight: () => (
          <TouchableOpacity
            onPress={handleDelete}
            style={styles.headerDeleteBtn}
            activeOpacity={0.7}
          >
            <MaterialCommunityIcons name="trash-can-outline" size={22} color="#ef4444" />
          </TouchableOpacity>
        ),
      });
    } else {
      navigation.setOptions({
        headerRight: () => null,
      });
    }
  }, [navigation, isEditMode, isDraft, permissions.canDelete, handleDelete]);

  const validate = () => {
    const errs = {};
    if (!selectedItemId) {
      errs.selectedItemId = 'Please select an item from catalog';
    }
    if (!numQty || numQty <= 0) {
      errs.quantity = 'Please enter valid quantity (> 0)';
    }
    if (isNaN(numRate) || numRate < 0) {
      errs.rate = 'Please enter valid unit rate';
    }
    setErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const handleSave = async () => {
    if (!validate()) return;

    setLoading(true);
    try {
      const factoryId =
        selectedItemObj?.FactoryId ||
        editingItem?.FactoryId ||
        editingItem?.Item?.FactoryId ||
        null;

      const payload = {
        OrderId: orderId,
        ItemId: selectedItemId,
        FactoryId: factoryId,
        Quantity: numQty,
        Rate: numRate,
        MRP: numMrp,
        TotalPrice: ownerTotal,
        CustomerPrice: customerUnitRate,
        PricePolicy: isNetPrice ? 'Net Price' : 'MRP',
        MarginPercent: marginPct,
        FactoryDiscountPercent: factoryDiscountPercent,
        CustomerDiscountPercent: customerDiscountPercent,
        Color: color.trim() || null,
        Placement: placement ? placement.trim() : null,
        CBM: Number(totalCbm) > 0 ? Number((Number(totalCbm) / (numQty || 1)).toFixed(4)) : null,
        CbmSource: isCustomCbmEdited ? 'PI' : resolvedCbmSource,
        QCStatus: editingItem?.QCStatus || 'Pending',
        PackingStatus: editingItem?.PackingStatus || 'Pending',
        ContainerStatus: editingItem?.ContainerStatus || 'Pending',
      };

      const onSaveItem = route.params?.onSaveItem;
      const fullItem = {
        ...(editingItem || {}),
        ...payload,
        Item: selectedItemObj || editingItem?.Item,
      };

      if (orderId && editingItem?.OrderItemId && !String(editingItem.OrderItemId).startsWith('temp_')) {
        await orderService.updateItem(editingItem.OrderItemId, payload);

        // Synchronize all same-factory sibling items in DB (Web parity)
        if (factoryId) {
          const siblings = (order?.OrderItems || []).filter(
            (oi) =>
              oi.OrderItemId !== editingItem.OrderItemId &&
              !oi.IsDeleted &&
              oi.ContainerStatus !== 'Deleted' &&
              String(oi.FactoryId || oi.Item?.FactoryId) === String(factoryId)
          );
          if (siblings.length > 0) {
            await Promise.allSettled(
              siblings.map((sib) => {
                const sRate = Number(sib.Rate || sib.Item?.MRP || 0);
                const sMrp = sib.MRP !== null && sib.MRP !== undefined ? Number(sib.MRP) : sRate;
                const sQty = Number(sib.Quantity || 1);
                const sCustPrice = isNetPrice
                  ? (marginPct > 0 && marginPct < 100 ? Math.round((sMrp / (1 - marginPct / 100)) * 100) / 100 : sMrp)
                  : Math.round(sMrp * (1 - customerDiscountPercent / 100) * 100) / 100;
                const sTotalPrice = isNetPrice
                  ? Math.round(sRate * sQty * 100) / 100
                  : Math.round(sRate * (1 - factoryDiscountPercent / 100) * sQty * 100) / 100;
                return orderService.updateItem(sib.OrderItemId, {
                  PricePolicy: isNetPrice ? 'Net Price' : 'MRP',
                  MarginPercent: marginPct,
                  CustomerDiscountPercent: customerDiscountPercent,
                  FactoryDiscountPercent: factoryDiscountPercent,
                  CustomerPrice: sCustPrice,
                  TotalPrice: sTotalPrice,
                }).catch(() => {});
              })
            );
          }
        }

        showToast.success('Order item and factory discounts updated!');
      } else if (orderId && !isEditMode) {
        const created = await orderService.createItem(payload);
        showToast.success('Item added to order successfully!');
        if (onSaveItem && created) {
          onSaveItem(created.data || created);
        }
      } else {
        showToast.success(isEditMode ? 'Order item updated!' : 'Item added to order!');
      }

      if (onSaveItem) {
        onSaveItem(fullItem);
      }

      navigation.goBack();
    } catch (err) {
      showToast.error(err.message || 'Failed to save order item');
    } finally {
      setLoading(false);
    }
  };

  const catalogOptions = useMemo(() => {
    return masterItems.map((i) => ({
      label: `${i.ItemCode} — ${i.ItemName} (₹${Number(i.MRP || 0).toLocaleString('en-IN')})`,
      value: i.ItemId,
    }));
  }, [masterItems]);

  const placementOptions = useMemo(() => {
    const existing = order?.OrderItems
      ? order.OrderItems.map((oi) => oi.Placement).filter(Boolean)
      : [];
    const list = Array.from(new Set([
      ...PLACEMENT_PRESETS,
      ...existing,
      ...(placement ? [placement] : []),
    ]));
    return list.map((p) => ({ label: p, value: p }));
  }, [order, placement]);

  const rawImageUrl = selectedItemObj?.ImageUrl || selectedItemObj?.Image || null;
  const resolvedImageUrl = resolveMediaUrl(rawImageUrl);
  const factoryName = selectedItemObj?.Factory?.FactoryName || (selectedItemObj?.FactoryId ? `Factory #${selectedItemObj.FactoryId}` : 'ABC Inc.');

  return (
    <SafeAreaView edges={['bottom']} style={[styles.container, { backgroundColor: colors.background }]}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={{ flex: 1 }}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* Order Locked Note when not in Draft */}
          {!isDraft && (
            <View style={[styles.lockedBanner, { backgroundColor: isDark ? 'rgba(245, 158, 11, 0.12)' : '#fef3c7', borderColor: isDark ? 'rgba(245, 158, 11, 0.25)' : '#fde68a' }]}>
              <MaterialCommunityIcons name="lock-outline" size={16} color="#d97706" />
              <Text style={[styles.lockedBannerText, { color: isDark ? '#fbbf24' : '#b45309' }]}>
                Commercial values locked (order in production). You can update QC & shipment statuses below.
              </Text>
            </View>
          )}

          {/* 1. Catalog Item Selection (if not edit mode or selecting) */}
          {!isEditMode && (
            <AppDropdownInput
              label="Select Catalog Item *"
              value={selectedItemId}
              options={catalogOptions}
              onSelect={handleSelectCatalogItem}
              placeholder="Search & select item SKU..."
              error={errors.selectedItemId}
            />
          )}

          {/* 2. Catalog Item Preview Card */}
          {selectedItemObj ? (
            <View style={{ marginBottom: 14 }}>
              <Text style={[styles.sectionLabel, { color: colors.textTertiary }]}>Catalog Item</Text>
              <View style={[styles.itemPreviewCard, { backgroundColor: isDark ? 'rgba(255, 255, 255, 0.04)' : '#f8fafc', borderColor: colors.border }]}>
                <View style={[styles.imageBox, { borderColor: colors.border }]}>
                  {resolvedImageUrl ? (
                    <Image source={{ uri: resolvedImageUrl }} style={styles.previewImage} resizeMode="cover" />
                  ) : (
                    <MaterialCommunityIcons name="image-outline" size={26} color={colors.textTertiary} />
                  )}
                </View>

                <View style={styles.previewInfo}>
                  <Text style={[styles.previewCode, { color: colors.primary }]}>
                    {selectedItemObj.ItemCode} <Text style={{ color: colors.text, fontWeight: '700' }}>{selectedItemObj.ItemName}</Text>
                  </Text>

                  <View style={styles.previewBadgesRow}>
                    <AppStatusBadge label={selectedItemObj.Category || 'General'} type="info" />
                    <AppStatusBadge label={`Factory: ${factoryName}${factoryCurrency ? ` (${factoryCurrency})` : ''}`} type="default" />
                  </View>
                </View>
              </View>
            </View>
          ) : null}

          {/* 3. Quantity, PI Rate (Read-Only) & MRP (Editable) Inputs */}
          <View style={styles.twoColRow}>
            <View style={{ flex: 1, marginRight: 8 }}>
              <AppTextInput
                label="Quantity *"
                placeholder="1"
                value={quantity}
                onChangeText={setQuantity}
                keyboardType="number-pad"
                editable={isDraft}
                error={errors.quantity}
              />
            </View>

            <View style={{ flex: 1, marginLeft: 8 }}>
              <AppTextInput
                label={`PI Rate (${curSym} Unit)`}
                placeholder={`${curSym} 0.00`}
                icon={curIcon}
                value={rate}
                onChangeText={setRate}
                keyboardType="decimal-pad"
                editable={false}
                error={errors.rate}
              />
            </View>
          </View>

          <View style={{ marginTop: 4 }}>
            <AppTextInput
              label={`MRP (${curSym} Unit) *`}
              placeholder={`${curSym} 0.00`}
              icon={curIcon}
              value={mrp}
              onChangeText={setMrp}
              keyboardType="decimal-pad"
              editable={isDraft}
            />
          </View>

          {/* 3.1 Placement (Room) & Color Row */}
          <View style={[styles.twoColRow, { marginTop: 4 }]}>
            <View style={{ flex: 1, marginRight: 8 }}>
              <AppDropdownInput
                label="Placement (Room)"
                placeholder="Select or create room..."
                value={placement}
                onSelect={(val) => setPlacement(val)}
                options={placementOptions}
                searchable={true}
                creatable={true}
                disabled={!isDraft}
              />
            </View>

            <View style={{ flex: 1, marginLeft: 8 }}>
              <AppTextInput
                label="Color / Finish"
                placeholder="e.g. Walnut, Matte Black"
                value={color}
                onChangeText={setColor}
                editable={isDraft}
              />
            </View>
          </View>

          {/* 3.2 Factory & Customer Discounts / Margin Row */}
          {isNetPrice ? (
            <View style={{ marginTop: 4 }}>
              <AppTextInput
                label="Margin (%)"
                placeholder="0"
                value={marginPercent}
                onChangeText={setMarginPercent}
                keyboardType="numeric"
                editable={isDraft}
              />
            </View>
          ) : (
            <View style={[styles.twoColRow, { marginTop: 4 }]}>
              <View style={{ flex: 1, marginRight: 8 }}>
                <AppTextInput
                  label="Fact. Disc %"
                  placeholder="0"
                  value={factoryDiscount}
                  onChangeText={setFactoryDiscount}
                  keyboardType="numeric"
                  editable={isDraft}
                />
              </View>

              <View style={{ flex: 1, marginLeft: 8 }}>
                <AppTextInput
                  label="Cust. Disc %"
                  placeholder="0"
                  value={customerDiscount}
                  onChangeText={setCustomerDiscount}
                  keyboardType="numeric"
                  editable={isDraft}
                />
              </View>
            </View>
          )}

          {/* 4. Live Calculated Summary Card (100% Matching Web & Currency Parity) */}
          <View style={[styles.calculationCard, { backgroundColor: isDark ? colors.surfaceSecondary : '#f8fafc', borderColor: colors.border }]}>
            {/* Total PI Rate & Total MRP Two-Column Row */}
            <View style={styles.chargesRow}>
              <View style={{ flex: 1, paddingRight: 6 }}>
                <Text style={[styles.calcHeader, { color: colors.textTertiary }]}>TOTAL PI RATE</Text>
                <Text style={[styles.calcAmount, { color: colors.text, fontSize: 14 }]}>
                  {curSym} {totalPiRate.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </Text>
                <Text style={[styles.calcFormula, { color: colors.textTertiary }]}>
                  {numQty} × {curSym}{numRate.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </Text>
              </View>

              <View style={{ flex: 1, paddingLeft: 6 }}>
                <Text style={[styles.calcHeader, { color: colors.textTertiary }]}>TOTAL MRP</Text>
                <Text style={[styles.calcAmount, { color: colors.text, fontSize: 14 }]}>
                  {curSym} {totalMrp.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </Text>
                <Text style={[styles.calcFormula, { color: colors.textTertiary }]}>
                  {numQty} × {curSym}{numMrp.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </Text>
              </View>
            </View>

            <View style={styles.calcDivider} />

            {/* Owner Total */}
            <View style={styles.calcCol}>
              <View style={styles.calcTitleRow}>
                <Text style={[styles.calcHeader, { color: colors.textTertiary }]}>FACTORY PRICE</Text>
                {factoryDiscountPercent > 0 ? (
                  <AppStatusBadge label={`-${factoryDiscountPercent}%`} type="info" />
                ) : null}
              </View>
              <Text style={[styles.calcAmount, { color: colors.primary }]}>
                {curSym} {ownerTotal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </Text>
              <Text style={[styles.calcFormula, { color: colors.textTertiary }]}>
                {numQty} × {curSym}{ownerUnitRate.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </Text>
            </View>

            <View style={styles.calcDivider} />

            {/* Customer Total */}
            <View style={styles.calcCol}>
              <View style={styles.calcTitleRow}>
                <Text style={[styles.calcHeader, { color: colors.textTertiary }]}>CUSTOMER TOTAL</Text>
                {customerDiscountPercent > 0 ? (
                  <AppStatusBadge label={`-${customerDiscountPercent}%`} type="warning" />
                ) : null}
              </View>
              <Text style={[styles.calcAmount, { color: '#10b981' }]}>
                {curSym} {customerTotal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </Text>
              <Text style={[styles.calcFormula, { color: colors.textTertiary }]}>
                {numQty} × {curSym}{customerUnitRate.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                {exchangeRate > 0 ? ` · ₹${customerTotalInr.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : ''}
              </Text>
            </View>

            <View style={styles.calcDivider} />

            {/* Service & Logistic Charges Two-Column Row */}
            <View style={styles.chargesRow}>
              <View style={{ flex: 1, paddingRight: 6 }}>
                <View style={styles.calcTitleRow}>
                  <Text style={[styles.calcHeader, { color: colors.textTertiary }]}>SERVICE CHG</Text>
                  <AppStatusBadge label={`${serviceChargePercent}%`} type="info" />
                </View>
                <Text style={[styles.calcAmount, { color: colors.text, fontSize: 14 }]}>
                  {curSym} {serviceCharge.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </Text>
                {exchangeRate > 0 ? (
                  <Text style={[styles.calcFormula, { color: colors.textTertiary }]}>
                    (₹ {serviceChargeInr.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })})
                  </Text>
                ) : null}
              </View>

              <View style={{ flex: 1, paddingLeft: 6 }}>
                <View style={styles.calcTitleRow}>
                  <Text style={[styles.calcHeader, { color: colors.textTertiary }]}>LOGISTIC CHG</Text>
                  <AppStatusBadge label={`${logisticChargePercent}%`} type="default" />
                </View>
                <Text style={[styles.calcAmount, { color: colors.text, fontSize: 14 }]}>
                  {curSym} {logisticCharge.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </Text>
                {exchangeRate > 0 ? (
                  <Text style={[styles.calcFormula, { color: colors.textTertiary }]}>
                    (₹ {logisticChargeInr.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })})
                  </Text>
                ) : null}
              </View>
            </View>

            <View style={styles.calcDivider} />

            {/* Expected CBM (Editable in Draft) & Actual CBM (From Packing List) */}
            <View style={styles.calcCol}>
              {isDraft ? (
                <AppTextInput
                  label={`Expected CBM (m³) · ${resolvedCbmSource === 'MASTER' ? 'Master' : resolvedCbmSource === 'PI' ? 'PI' : 'Dims'}`}
                  value={customTotalCbm !== '' ? customTotalCbm : totalCbm}
                  onChangeText={(val) => {
                    setCustomTotalCbm(val);
                    setIsCustomCbmEdited(true);
                  }}
                  keyboardType="decimal-pad"
                  placeholder="0.000"
                  containerStyle={{ marginBottom: 4 }}
                />
              ) : (
                <>
                  <Text style={[styles.calcHeader, { color: colors.textTertiary }]}>
                    EXPECTED CBM ({resolvedCbmSource === 'MASTER' ? 'Master' : resolvedCbmSource === 'PI' ? 'PI' : 'Dims'})
                  </Text>
                  <Text style={[styles.calcAmount, { color: colors.text }]}>
                    {totalCbm} m³
                  </Text>
                </>
              )}
              <Text style={[styles.calcFormula, { color: colors.textTertiary }]}>
                {unitCbm > 0 ? `@ ${unitCbm.toFixed(3)} m³/pc × ${numQty}` : 'Derived from item dimensions'}
              </Text>
              {actualCbm > 0 ? (
                <Text style={[styles.calcFormula, { color: '#059669', fontWeight: '700', marginTop: 4 }]}>
                  Actual CBM (Packing List): {actualCbm.toFixed(3)} m³
                </Text>
              ) : null}
            </View>

            <View style={styles.calcDivider} />

            {/* Final Total Price Highlight Banner */}
            <View
              style={[
                styles.totalBanner,
                {
                  backgroundColor: isDark ? 'rgba(16, 185, 129, 0.12)' : '#ecfdf5',
                  borderColor: isDark ? 'rgba(16, 185, 129, 0.25)' : '#a7f3d0',
                },
              ]}
            >
              <View style={styles.calcTitleRow}>
                <Text style={[styles.totalBannerLabel, { color: '#059669' }]}>TOTAL PRICE</Text>
                <Text style={[styles.totalBannerSub, { color: colors.textTertiary }]}>
                  (Cust. Price + Service + Logistic)
                </Text>
              </View>
              <Text style={[styles.totalBannerAmount, { color: '#047857' }]}>
                {curSym} {finalTotalPrice.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </Text>
              {exchangeRate > 0 ? (
                <Text style={[styles.totalBannerInr, { color: '#059669' }]}>
                  (₹ {finalTotalPriceInr.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })})
                </Text>
              ) : null}
            </View>
          </View>
        </ScrollView>

        {/* Sticky Fixed Bottom Action Bar */}
        <View
          style={[
            styles.bottomBar,
            {
              backgroundColor: isDark ? colors.surface : colors.surface,
              borderTopColor: colors.border,
            },
          ]}
        >
          <View style={styles.actionButtonsRow}>
            <AppButton
              title="Cancel"
              variant="outline"
              onPress={() => navigation.goBack()}
              style={{ flex: 1 }}
            />

            {canSubmit && (
              <AppButton
                title={isEditMode ? 'Save Changes' : 'Add to Order'}
                onPress={handleSave}
                loading={loading}
                style={{ flex: 1.5 }}
              />
            )}
          </View>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  headerDeleteBtn: {
    padding: 6,
    marginRight: 8,
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 24,
  },
  sectionLabel: {
    fontSize: 12,
    fontWeight: '700',
    marginBottom: 8,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  itemPreviewCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    gap: 12,
  },
  imageBox: {
    width: 52,
    height: 52,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  previewImage: {
    width: '100%',
    height: '100%',
  },
  previewInfo: {
    flex: 1,
    gap: 4,
  },
  previewCode: {
    fontSize: 14,
    fontWeight: '700',
  },
  previewBadgesRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexWrap: 'wrap',
  },
  twoColRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  calculationCard: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 12,
    marginTop: 6,
    marginBottom: 8,
  },
  calcCol: {
    paddingVertical: 4,
  },
  calcTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  calcHeader: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  calcAmount: {
    fontSize: 15,
    fontWeight: '800',
    marginTop: 2,
    letterSpacing: -0.2,
  },
  calcFormula: {
    fontSize: 11,
    marginTop: 1,
  },
  calcDivider: {
    height: 1,
    backgroundColor: '#cbd5e1',
    opacity: 0.4,
    marginVertical: 6,
  },
  chargesRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    paddingVertical: 2,
  },
  totalBanner: {
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
    marginTop: 4,
  },
  totalBannerLabel: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  totalBannerSub: {
    fontSize: 10,
    fontWeight: '500',
  },
  totalBannerAmount: {
    fontSize: 17,
    fontWeight: '800',
    marginTop: 3,
  },
  totalBannerInr: {
    fontSize: 12,
    fontWeight: '700',
    marginTop: 1,
  },
  bottomBar: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderTopWidth: 1,
  },
  actionButtonsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  lockedBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 10,
    borderRadius: 8,
    borderWidth: 1,
    marginBottom: 12,
    gap: 8,
  },
  lockedBannerText: {
    fontSize: 12,
    flex: 1,
    lineHeight: 16,
    fontWeight: '500',
  },
});
