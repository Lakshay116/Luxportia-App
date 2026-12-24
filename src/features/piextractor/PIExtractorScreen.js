import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  FlatList,
  TouchableOpacity,
  Image,
  ActivityIndicator,
  Modal,
  Platform,
} from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAppTheme } from '../../theme/ThemeContext';
import AppCard from '../../common/components/AppCard';
import AppButton from '../../common/components/AppButton';
import AppTextInput from '../../common/components/AppTextInput';
import AppDropdownInput from '../../common/components/AppDropdownInput';
import AppStatusBadge from '../../common/components/AppStatusBadge';
import ImagePreviewModal from '../../common/components/ImagePreviewModal';
import { showToast, showConfirm } from '../../common/components';
import factoryService from '../../api/factoryService';
import colorService from '../../api/colorService';
import itemService from '../../api/itemService';
import architectService from '../../api/architectService';
import currencyService from '../../api/currencyService';
import apiClient, { resolveMediaUrl } from '../../api/apiClient';
import ExportPlacementOrderModal from '../ordermanagement/ExportPlacementOrderModal';
import { getCurrencySymbol } from '../../utils/currencyHelper';
import { calculateCbmFromDims } from '../../utils/cbmHelper';

const DEFAULT_PLACEMENTS = [
  'Living Room',
  'Dining Room',
  'Master Bedroom',
  'Guest Bedroom',
  'Kids Room',
  'Family Lounge',
  'Study / Office',
  'Foyer / Entrance',
  'Outdoor / Balcony',
  'Kitchen',
  'Media Room',
  'Lobby',
];

const formatFileSize = (bytes) => {
  if (!bytes) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

const getFileMeta = (fileName = '') => {
  const ext = (fileName.split('.').pop() || '').toLowerCase();
  if (['xlsx', 'xls', 'csv'].includes(ext)) {
    return { icon: 'file-excel-box', color: '#10b981' };
  }
  if (ext === 'pdf') {
    return { icon: 'file-pdf-box', color: '#ef4444' };
  }
  return { icon: 'file-image', color: '#6366f1' };
};

const parseItemDims = (it) => {
  let l = it?.DimensionLength !== undefined && it?.DimensionLength !== null ? String(it.DimensionLength) : '';
  let w = it?.DimensionWidth !== undefined && it?.DimensionWidth !== null ? String(it.DimensionWidth) : '';
  let h = it?.DimensionHeight !== undefined && it?.DimensionHeight !== null ? String(it.DimensionHeight) : '';

  if (!l && !w && !h && it?.Dimension) {
    const dimStr = String(it.Dimension);
    const nums = dimStr.match(/\d+(\.\d+)?/g);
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
  return { l, w, h };
};

/**
 * Inline Item Edit Card for Extracted PI Items (Matches NewOrderItemCard on Order Form)
 */
function PIExtractedItemEditCard({
  item,
  selectedFactory,
  currency = 'CNY',
  colorMasterList = [],
  placementOptions = [],
  serviceChargePercent = 5,
  logisticChargePercent = 25,
  onAddLocalColor = () => {},
  onSave,
  onCancel,
}) {
  const { colors, isDark } = useAppTheme();
  const curSym = getCurrencySymbol(currency || selectedFactory?.Currency || 'CNY');

  const initialDims = parseItemDims(item);
  const [itemCode, setItemCode] = useState(String(item?.ItemCode || item?.ModelNo || ''));
  const [itemName, setItemName] = useState(String(item?.ItemName || ''));
  const [placement, setPlacement] = useState(String(item?.Placement || ''));
  const [color, setColor] = useState(String(item?.Color || item?.ColorName || item?.ColorFinish || ''));
  const [quantity, setQuantity] = useState(String(item?.Quantity ?? 1));
  const [rate, setRate] = useState(String(item?.Rate ?? item?.MRP ?? 0));
  const [mrp, setMrp] = useState(String(item?.MRP ?? item?.Rate ?? 0));
  const [factoryDiscount, setFactoryDiscount] = useState(String(item?.FactoryDiscount ?? 0));
  const [customerDiscount, setCustomerDiscount] = useState(String(item?.CustomerDiscount ?? 0));
  const [dimL, setDimL] = useState(initialDims.l);
  const [dimW, setDimW] = useState(initialDims.w);
  const [dimH, setDimH] = useState(initialDims.h);
  const [cbm, setCbm] = useState(String(item?.CBM ?? 0));
  const [cbmSource, setCbmSource] = useState(item?.CbmSource || 'DIMENSION');
  const [plMatches, setPlMatches] = useState([]);
  const [loadingPlMatches, setLoadingPlMatches] = useState(false);
  const [showPlPicker, setShowPlPicker] = useState(false);
  const [grossWeight, setGrossWeight] = useState(String(item?.GrossWeight ?? 0));
  const [description, setDescription] = useState(String(item?.Description || item?.Material || ''));
  const [errors, setErrors] = useState({});
  const [previewVisible, setPreviewVisible] = useState(false);

  useEffect(() => {
    if (!item) return;
    const nextDims = parseItemDims(item);
    setItemCode(String(item.ItemCode || item.ModelNo || ''));
    setItemName(String(item.ItemName || ''));
    setPlacement(String(item.Placement || ''));
    setColor(String(item.Color || item.ColorName || item.ColorFinish || ''));
    setQuantity(String(item.Quantity ?? 1));
    setRate(String(item.Rate ?? item.MRP ?? 0));
    setMrp(String(item.MRP ?? item.Rate ?? 0));
    setFactoryDiscount(String(item.FactoryDiscount ?? 0));
    setCustomerDiscount(String(item.CustomerDiscount ?? 0));
    setDimL(nextDims.l);
    setDimW(nextDims.w);
    setDimH(nextDims.h);
    setCbm(String(item.CBM ?? 0));
    setCbmSource(item.CbmSource || 'DIMENSION');
    setPlMatches([]);
    setShowPlPicker(false);
    setGrossWeight(String(item.GrossWeight ?? 0));
    setDescription(String(item.Description || item.Material || ''));
    setErrors({});
  }, [item?.id]);

  const masterCbmVal = Number(item?.MasterCbm || item?.Item?.CBM || 0);
  const dimCbmVal = useMemo(() => {
    const nL = parseFloat(dimL) || 0;
    const nW = parseFloat(dimW) || 0;
    const nH = parseFloat(dimH) || 0;
    if (nL > 0 && nW > 0 && nH > 0) {
      return Number(calculateCbmFromDims('', nL, nW, nH, 1).toFixed(3));
    }
    return 0;
  }, [dimL, dimW, dimH]);

  const handleSelectCbmSource = async (src) => {
    if (src === 'MASTER') {
      if (masterCbmVal <= 0) {
        showToast.info('No Master CBM available for this item.');
        return;
      }
      setCbm(String(Number(masterCbmVal.toFixed(3))));
      setCbmSource('MASTER');
      setShowPlPicker(false);
      return;
    }
    if (src === 'DIMENSION') {
      if (dimCbmVal <= 0) {
        showToast.info('Enter valid L × W × H dimensions first.');
        return;
      }
      setCbm(String(dimCbmVal));
      setCbmSource('DIMENSION');
      setShowPlPicker(false);
      return;
    }
    if (src === 'PACKING_LIST') {
      const nL = parseFloat(dimL) || 0;
      const nW = parseFloat(dimW) || 0;
      const nH = parseFloat(dimH) || 0;
      if (nL <= 0 || nW <= 0 || nH <= 0) {
        showToast.info('Enter L × W × H dimensions to search Packing List CBM.');
        return;
      }
      setShowPlPicker(true);
      setLoadingPlMatches(true);
      try {
        const res = await apiClient.get('/orders/cbm-suggestions', {
          params: {
            dimL: nL,
            dimW: nW,
            dimH: nH,
            dimension: item?.Dimension || '',
            category: item?.Item?.Category || item?.Category || '',
            factoryId: selectedFactory?.FactoryId || item?.FactoryId || '',
            itemName: itemName || '',
          },
        });
        const matches = res?.data?.data || res?.data || [];
        setPlMatches(Array.isArray(matches) ? matches : []);
      } catch (err) {
        setPlMatches([]);
        showToast.error('Failed to fetch Packing List CBM suggestions');
      } finally {
        setLoadingPlMatches(false);
      }
    }
  };

  const factoryColors = useMemo(() => {
    const fId = selectedFactory?.FactoryId || item?.FactoryId;
    const map = new Map();
    if (fId && Array.isArray(colorMasterList)) {
      colorMasterList
        .filter((c) => String(c.FactoryId) === String(fId))
        .forEach((c) => {
          const val = (c.ColorCode || c.ColorName || '').trim();
          if (val) {
            map.set(val.toLowerCase(), {
              label: c.ColorName && c.ColorName !== val ? `${val} (${c.ColorName})` : val,
              value: val,
            });
          }
        });
    }
    if (color && color.trim() && !map.has(color.trim().toLowerCase())) {
      map.set(color.trim().toLowerCase(), {
        label: color.trim(),
        value: color.trim(),
      });
    }
    return Array.from(map.values());
  }, [selectedFactory, item?.FactoryId, colorMasterList, color]);

  const handleDimChange = (axis, val) => {
    const nextL = axis === 'L' ? val : dimL;
    const nextW = axis === 'W' ? val : dimW;
    const nextH = axis === 'H' ? val : dimH;
    if (axis === 'L') setDimL(val);
    if (axis === 'W') setDimW(val);
    if (axis === 'H') setDimH(val);

    const nL = parseFloat(nextL) || 0;
    const nW = parseFloat(nextW) || 0;
    const nH = parseFloat(nextH) || 0;
    if (nL > 0 && nW > 0 && nH > 0) {
      const calc = calculateCbmFromDims('', nL, nW, nH, 1);
      if (calc > 0) {
        setCbm(String(Number(calc.toFixed(3))));
      }
    }
  };

  const handleQtyStep = (delta) => {
    const current = parseInt(quantity, 10) || 1;
    const next = Math.max(1, current + delta);
    setQuantity(String(next));
    setErrors((prev) => ({ ...prev, quantity: null }));
  };

  const numQty = parseInt(quantity, 10) || 0;
  const numRate = parseFloat(rate) || 0;
  const numMrp = parseFloat(mrp) || 0;
  const numFacDisc = Math.max(0, Math.min(100, parseFloat(factoryDiscount) || 0));
  const numCustDisc = Math.max(0, Math.min(100, parseFloat(customerDiscount) || 0));
  const factoryTotal = Math.round(numRate * (1 - numFacDisc / 100) * numQty * 100) / 100;
  const customerTotal = Math.round(numMrp * (1 - numCustDisc / 100) * numQty * 100) / 100;
  const serviceAmt = Math.round(customerTotal * (Number(serviceChargePercent || 0) / 100) * 100) / 100;
  const logisticAmt = Math.round(customerTotal * (Number(logisticChargePercent || 0) / 100) * 100) / 100;
  const totalAmount = Math.round((customerTotal + serviceAmt + logisticAmt) * 100) / 100;

  const rawImgUrl =
    item?.ImageUrl ||
    (Array.isArray(item?.ItemImages) &&
      (item.ItemImages.find((x) => x?.url)?.url || item.ItemImages[0]?.url || item.ItemImages[0])) ||
    null;
  const resolvedImage = resolveMediaUrl(rawImgUrl);

  const handleSubmit = () => {
    const nextErrs = {};
    if (!itemCode.trim() && !itemName.trim()) {
      nextErrs.itemCode = 'Required';
    }
    if (!numQty || numQty < 1) {
      nextErrs.quantity = 'Min 1';
    }
    if (isNaN(numRate) || numRate < 0) {
      nextErrs.rate = 'Min 0';
    }
    if (Object.keys(nextErrs).length > 0) {
      setErrors(nextErrs);
      return;
    }

    const nL = parseFloat(dimL) || 0;
    const nW = parseFloat(dimW) || 0;
    const nH = parseFloat(dimH) || 0;
    const formattedDim =
      nL > 0 && nW > 0 && nH > 0
        ? `${nL} * ${nW} * ${nH}`
        : (item?.Dimension || '');

    const trimmedColor = color.trim();
    const matchedFacColor = trimmedColor
      ? (colorMasterList || []).find(
          (c) =>
            String(c.FactoryId) === String(selectedFactory?.FactoryId || item?.FactoryId) &&
            ((c.ColorCode && c.ColorCode.toLowerCase().trim() === trimmedColor.toLowerCase()) ||
              (c.ColorName && c.ColorName.toLowerCase().trim() === trimmedColor.toLowerCase()))
        )
      : null;
    const isColorChanged = trimmedColor !== String(item?.Color || item?.ColorName || item?.ColorFinish || '').trim();

    onSave({
      ...item,
      ItemCode: itemCode.trim() || itemName.trim(),
      ModelNo: itemCode.trim() || item?.ModelNo || '',
      ItemName: itemName.trim() || itemCode.trim(),
      Placement: placement.trim(),
      Color: trimmedColor,
      ...(trimmedColor === ''
        ? {
            ColorId: null,
            ColorName: '',
            ColorCode: '',
            ColorFinish: '',
            ColorImageUrl: null,
            ColorImage: null,
            ColorImages: [],
          }
        : matchedFacColor
          ? {
              ColorId: matchedFacColor.ColorId || null,
              ColorName: matchedFacColor.ColorName || trimmedColor,
              ColorCode: matchedFacColor.ColorCode || trimmedColor,
              ColorFinish: matchedFacColor.Description || item?.ColorFinish || '',
              ColorImageUrl: matchedFacColor.ImageUrl || item?.ColorImageUrl || null,
              ColorImages: Array.isArray(matchedFacColor.Images) && matchedFacColor.Images.length > 0
                ? matchedFacColor.Images
                : (item?.ColorImages || []),
            }
          : isColorChanged
            ? {
                ColorId: null,
                ColorName: trimmedColor,
                ColorCode: trimmedColor,
              }
            : {}),
      Quantity: numQty,
      Rate: numRate,
      MRP: numMrp,
      FactoryDiscount: numFacDisc,
      CustomerDiscount: numCustDisc,
      TotalPrice: totalAmount,
      Dimension: formattedDim,
      DimensionLength: nL > 0 ? nL : null,
      DimensionWidth: nW > 0 ? nW : null,
      DimensionHeight: nH > 0 ? nH : null,
      CBM: parseFloat(cbm) || 0,
      CbmSource: cbmSource,
      GrossWeight: parseFloat(grossWeight) || 0,
      Description: description.trim(),
    });
  };

  return (
    <AppCard
      style={[
        styles.editCardContainer,
        {
          borderColor: '#3b82f6',
          borderWidth: 1.5,
          backgroundColor: isDark ? 'rgba(30, 41, 59, 0.96)' : '#ffffff',
        },
      ]}
    >
      {/* Header */}
      <View style={styles.editHeaderRow}>
        <View style={styles.editHeaderTitleRow}>
          <Text style={[styles.editHeaderTitle, { color: colors.text }]}>
            Edit Extracted Item
          </Text>
          <AppStatusBadge
            label={selectedFactory?.FactoryName || 'PI Item'}
            type="info"
          />
        </View>
        <TouchableOpacity
          onPress={onCancel}
          style={[
            styles.closeCircleBtn,
            { backgroundColor: isDark ? 'rgba(255, 255, 255, 0.08)' : '#f1f5f9' },
          ]}
          activeOpacity={0.7}
        >
          <MaterialCommunityIcons name="close" size={18} color={colors.textSecondary} />
        </TouchableOpacity>
      </View>

      {/* Product Preview Strip */}
      <View
        style={[
          styles.previewStrip,
          {
            backgroundColor: isDark ? 'rgba(255, 255, 255, 0.04)' : '#f8fafc',
            borderColor: colors.border,
          },
        ]}
      >
        <TouchableOpacity
          onPress={() => resolvedImage && setPreviewVisible(true)}
          activeOpacity={resolvedImage ? 0.75 : 1}
          style={[styles.previewThumbWrap, { borderColor: colors.border }]}
        >
          {resolvedImage ? (
            <Image source={{ uri: resolvedImage }} style={styles.previewThumbImg} resizeMode="cover" />
          ) : (
            <MaterialCommunityIcons name="image-outline" size={22} color={colors.textTertiary} />
          )}
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={[styles.previewCodeText, { color: colors.primary }]} numberOfLines={1}>
            {itemCode || 'No Code'}
          </Text>
          <Text style={[styles.previewNameText, { color: colors.text }]} numberOfLines={1}>
            {itemName || 'Unnamed Item'}
          </Text>
          <Text style={[styles.previewTotalText, { color: '#059669' }]}>
            {`Total: ${curSym} ${totalAmount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
          </Text>
        </View>
      </View>

      {/* Item Code & Item Name */}
      <View style={styles.twoColRow}>
        <View style={{ flex: 1 }}>
          <AppTextInput
            label="Item Code / Model *"
            placeholder="Item Code"
            value={itemCode}
            error={errors.itemCode}
            onChangeText={(v) => {
              setItemCode(v);
              if (errors.itemCode) setErrors((p) => ({ ...p, itemCode: null }));
            }}
          />
        </View>
        <View style={{ flex: 1.3 }}>
          <AppTextInput
            label="Item Name *"
            placeholder="Item Name"
            value={itemName}
            onChangeText={setItemName}
          />
        </View>
      </View>

      {/* Placement Selector with Custom Placement Support */}
      <AppDropdownInput
        label="Placement (Room / Area)"
        placeholder="Select or add placement..."
        options={placementOptions}
        value={placement}
        searchable
        allowCustomValue
        customValueLabel="Add Placement"
        onSelect={(val) => setPlacement((val || '').trim())}
      />

      {/* Quantity Stepper & PI Rate */}
      <View style={styles.twoColRow}>
        <View style={{ flex: 1 }}>
          <Text
            style={[
              styles.inputLabel,
              { color: errors.quantity ? '#ef4444' : colors.textSecondary },
            ]}
          >
            Quantity *
          </Text>
          <View
            style={[
              styles.stepperBox,
              { borderColor: errors.quantity ? '#ef4444' : colors.border },
            ]}
          >
            <TouchableOpacity onPress={() => handleQtyStep(-1)} style={styles.stepActionBtn}>
              <MaterialCommunityIcons name="minus" size={16} color={colors.text} />
            </TouchableOpacity>
            <View style={styles.stepValueBox}>
              <Text style={[styles.stepValueLabel, { color: colors.text }]}>{quantity}</Text>
            </View>
            <TouchableOpacity onPress={() => handleQtyStep(1)} style={styles.stepActionBtn}>
              <MaterialCommunityIcons name="plus" size={16} color={colors.text} />
            </TouchableOpacity>
          </View>
        </View>

        <View style={{ flex: 1.3 }}>
          <AppTextInput
            label={`PI Rate (${curSym}) *`}
            placeholder="0.00"
            keyboardType="numeric"
            value={rate}
            error={errors.rate}
            onChangeText={(v) => {
              setRate(v);
              if (errors.rate) setErrors((p) => ({ ...p, rate: null }));
            }}
          />
        </View>
      </View>

      {/* MRP & Discounts */}
      <View style={styles.twoColRow}>
        <View style={{ flex: 1.2 }}>
          <AppTextInput
            label={`MRP (${curSym})`}
            placeholder="0.00"
            keyboardType="numeric"
            value={mrp}
            onChangeText={setMrp}
          />
        </View>
        <View style={{ flex: 1 }}>
          <AppTextInput
            label="Factory Disc %"
            placeholder="0"
            keyboardType="numeric"
            value={factoryDiscount}
            onChangeText={setFactoryDiscount}
          />
        </View>
        <View style={{ flex: 1 }}>
          <AppTextInput
            label="Cust Disc %"
            placeholder="0"
            keyboardType="numeric"
            value={customerDiscount}
            onChangeText={setCustomerDiscount}
          />
        </View>
      </View>

      {/* Live Pricing Breakdown Strip */}
      <View
        style={[
          styles.pricingSummaryStrip,
          {
            backgroundColor: isDark ? 'rgba(255,255,255,0.04)' : '#f8fafc',
            borderColor: colors.border,
          },
        ]}
      >
        <View style={styles.pricingMetric}>
          <Text style={[styles.pricingMetricLabel, { color: colors.textTertiary }]}>Factory</Text>
          <Text style={[styles.pricingMetricVal, { color: colors.text }]}>
            {`${curSym}${factoryTotal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
          </Text>
        </View>
        <View style={styles.pricingMetric}>
          <Text style={[styles.pricingMetricLabel, { color: colors.textTertiary }]}>Customer</Text>
          <Text style={[styles.pricingMetricVal, { color: colors.text }]}>
            {`${curSym}${customerTotal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
          </Text>
        </View>
        <View style={styles.pricingMetric}>
          <Text style={[styles.pricingMetricLabel, { color: colors.textTertiary }]}>
            {`Svc+Log (${Number(serviceChargePercent || 0) + Number(logisticChargePercent || 0)}%)`}
          </Text>
          <Text style={[styles.pricingMetricVal, { color: colors.textSecondary }]}>
            {`${curSym}${(serviceAmt + logisticAmt).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
          </Text>
        </View>
      </View>

      {/* Color Selector with Custom Color Support */}
      <AppDropdownInput
        label="Color"
        placeholder="Select or add color..."
        options={factoryColors}
        value={color}
        searchable
        allowCustomValue
        customValueLabel="Add Color"
        onSelect={(val) => {
          const clean = (val || '').trim();
          setColor(clean);
          const fId = selectedFactory?.FactoryId || item?.FactoryId;
          if (
            clean &&
            fId &&
            !factoryColors.some((o) => o.value.toLowerCase() === clean.toLowerCase())
          ) {
            onAddLocalColor({
              ColorId: `temp_clr_${Date.now()}`,
              FactoryId: fId,
              ColorName: clean,
              ColorCode: clean,
            });
          }
        }}
      />

      {/* Dimensions (L x W x H mm) */}
      <View>
        <Text style={[styles.inputLabel, { color: colors.textSecondary }]}>
          Dimensions (L × W × H mm)
        </Text>
        <View style={styles.dimsRow}>
          <View style={{ flex: 1 }}>
            <AppTextInput
              placeholder="Length"
              keyboardType="numeric"
              value={dimL}
              onChangeText={(v) => handleDimChange('L', v)}
              style={{ marginBottom: 0 }}
            />
          </View>
          <Text style={[styles.dimCross, { color: colors.textSecondary }]}>×</Text>
          <View style={{ flex: 1 }}>
            <AppTextInput
              placeholder="Width"
              keyboardType="numeric"
              value={dimW}
              onChangeText={(v) => handleDimChange('W', v)}
              style={{ marginBottom: 0 }}
            />
          </View>
          <Text style={[styles.dimCross, { color: colors.textSecondary }]}>×</Text>
          <View style={{ flex: 1 }}>
            <AppTextInput
              placeholder="Height"
              keyboardType="numeric"
              value={dimH}
              onChangeText={(v) => handleDimChange('H', v)}
              style={{ marginBottom: 0 }}
            />
          </View>
        </View>
      </View>

      {/* 3-Tier Expected CBM (Master | PL | Dims) & Gross Weight */}
      <View style={[styles.twoColRow, { marginTop: 10 }]}>
        <View style={{ flex: 1.3 }}>
          <AppTextInput
            label="Expected CBM / pc (m³)"
            placeholder="0.000"
            keyboardType="numeric"
            value={cbm}
            onChangeText={(v) => {
              setCbm(v);
              setCbmSource('MANUAL');
            }}
          />
          <View
            style={[
              styles.cbmSegmentBar,
              {
                backgroundColor: isDark ? 'rgba(255,255,255,0.05)' : '#f1f5f9',
                borderColor: colors.border,
              },
            ]}
          >
            {[
              { key: 'MASTER', label: 'Master', hasDot: masterCbmVal > 0 },
              { key: 'PACKING_LIST', label: 'PL', hasDot: plMatches.length > 0 },
              { key: 'DIMENSION', label: 'Dims', hasDot: dimCbmVal > 0 },
            ].map((seg) => {
              const active = cbmSource === seg.key;
              return (
                <TouchableOpacity
                  key={seg.key}
                  onPress={() => handleSelectCbmSource(seg.key)}
                  activeOpacity={0.75}
                  style={[
                    styles.cbmSegmentBtn,
                    active && { backgroundColor: colors.primary },
                  ]}
                >
                  <Text
                    style={[
                      styles.cbmSegmentText,
                      { color: active ? '#ffffff' : colors.textSecondary },
                    ]}
                  >
                    {seg.label}
                  </Text>
                  {seg.hasDot && !active && <View style={styles.cbmAmberDot} />}
                </TouchableOpacity>
              );
            })}
          </View>
        </View>
        <View style={{ flex: 1 }}>
          <AppTextInput
            label="Gross Wt (kg)"
            placeholder="0.0"
            keyboardType="numeric"
            value={grossWeight}
            onChangeText={setGrossWeight}
          />
        </View>
      </View>

      {/* Packing List CBM Suggestions Box */}
      {showPlPicker && (
        <View
          style={[
            styles.plSuggestBox,
            {
              backgroundColor: isDark ? 'rgba(255,255,255,0.04)' : '#f8fafc',
              borderColor: colors.border,
            },
          ]}
        >
          <View style={styles.plSuggestHeader}>
            <Text style={[styles.plSuggestTitle, { color: colors.text }]}>
              Packing List CBM Matches (±5% Dim)
            </Text>
            <TouchableOpacity onPress={() => setShowPlPicker(false)}>
              <MaterialCommunityIcons name="close" size={16} color={colors.textSecondary} />
            </TouchableOpacity>
          </View>
          {loadingPlMatches ? (
            <ActivityIndicator size="small" color={colors.primary} style={{ marginVertical: 8 }} />
          ) : plMatches.length === 0 ? (
            <Text style={[styles.plSuggestEmpty, { color: colors.textTertiary }]}>
              No historical Packing List matches within ±5% dimensions.
            </Text>
          ) : (
            plMatches.slice(0, 5).map((m, mIdx) => {
              const unitVal = Number(m.UnitCBM || 0);
              return (
                <TouchableOpacity
                  key={`${m.PackingListItemId || mIdx}`}
                  onPress={() => {
                    setCbm(String(Number(unitVal.toFixed(3))));
                    setCbmSource('PACKING_LIST');
                    setShowPlPicker(false);
                  }}
                  style={[styles.plMatchRow, { borderTopColor: colors.border }]}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.plMatchName, { color: colors.text }]} numberOfLines={1}>
                      {m.ItemCode || m.ItemName || 'Item'}
                    </Text>
                    <Text style={[styles.plMatchSub, { color: colors.textTertiary }]} numberOfLines={1}>
                      {`${m.FactoryName || 'Factory'} · ${m.Dimensions || ''}${m.Category ? ` · ${m.Category}` : ''}${m.IsSameFactory ? ' · Same Factory' : ''}`.trim()}
                    </Text>
                  </View>
                  <Text style={[styles.plMatchCbm, { color: colors.primary }]}>
                    {`${unitVal.toFixed(3)} m³/pc`}
                  </Text>
                </TouchableOpacity>
              );
            })
          )}
        </View>
      )}

      {/* Remarks / Material */}
      <AppTextInput
        label="Remarks / Material"
        placeholder="Material, finish, or remarks..."
        value={description}
        onChangeText={setDescription}
      />

      {/* Action Buttons */}
      <View style={styles.editActionsRow}>
        <AppButton
          title="Cancel"
          variant="outline"
          onPress={onCancel}
          style={{ flex: 1 }}
        />
        <AppButton
          title="Save Item"
          icon="check"
          onPress={handleSubmit}
          style={{ flex: 1.4 }}
        />
      </View>

      <ImagePreviewModal
        visible={previewVisible}
        imageUrl={resolvedImage}
        title={`${itemCode} - ${itemName}`}
        onClose={() => setPreviewVisible(false)}
      />
    </AppCard>
  );
}

/**
 * Compact Extracted PI Item Card (Matches OrderItemCard Visual Design)
 */
function PIExtractedItemCard({
  item,
  index,
  currency = 'CNY',
  selectedFactory = null,
  serviceChargePercent = 5,
  logisticChargePercent = 25,
  isDeletedTab = false,
  onEdit,
  onDelete,
  onRestore,
  onPermanentDelete,
}) {
  const { colors, isDark } = useAppTheme();
  const [imageModalVisible, setImageModalVisible] = useState(false);
  const [swatchPreviewUrl, setSwatchPreviewUrl] = useState(null);
  const [thumbError, setThumbError] = useState(false);

  const curSym = getCurrencySymbol(currency || selectedFactory?.Currency || 'CNY');
  const qty = Number(item?.Quantity || 1);
  const mrpVal = Number(item?.MRP ?? item?.Rate ?? 0);
  const custDisc = Number(item?.CustomerDiscount || 0);
  const facDisc = Number(item?.FactoryDiscount || 0);
  const customerTotal = mrpVal * (1 - custDisc / 100) * qty;
  const serviceAmt = customerTotal * (Number(serviceChargePercent || 0) / 100);
  const logisticAmt = customerTotal * (Number(logisticChargePercent || 0) / 100);
  const total = Math.round((customerTotal + serviceAmt + logisticAmt) * 100) / 100;

  const rawImgUrl =
    item?.ImageUrl ||
    (Array.isArray(item?.ItemImages) &&
      (item.ItemImages.find((x) => x?.url)?.url || item.ItemImages[0]?.url || item.ItemImages[0])) ||
    null;
  const resolvedImageUrl = resolveMediaUrl(rawImgUrl);

  const swatches =
    Array.isArray(item?.ColorImages) && item.ColorImages.length > 0
      ? item.ColorImages
      : item?.ColorImageUrl || item?.ColorImage
        ? [item.ColorImageUrl || item.ColorImage]
        : [];
  const primarySwatchUrl = swatches.length > 0 ? resolveMediaUrl(swatches[0]) : null;

  const cbmVal = Number(item?.CBM || 0);
  const gwVal = Number(item?.GrossWeight || 0);

  return (
    <View style={styles.itemCardWrap}>
      <AppCard
        style={[
          styles.itemCard,
          {
            backgroundColor: isDark ? colors.surface : '#ffffff',
            borderColor: colors.border,
          },
        ]}
      >
        {/* Row 1: Thumbnail + Title/Code + Index Badge */}
        <View style={styles.cardHeaderRow}>
          <TouchableOpacity
            activeOpacity={resolvedImageUrl ? 0.75 : 1}
            disabled={!resolvedImageUrl}
            onPress={() => setImageModalVisible(true)}
            style={[
              styles.cardThumbBox,
              {
                backgroundColor: isDark ? 'rgba(255, 255, 255, 0.05)' : '#f1f5f9',
                borderColor: colors.border,
              },
            ]}
          >
            {resolvedImageUrl && !thumbError ? (
              <Image
                source={{ uri: resolvedImageUrl }}
                style={styles.cardThumbImg}
                resizeMode="cover"
                onError={() => setThumbError(true)}
              />
            ) : (
              <MaterialCommunityIcons name="image-outline" size={20} color={colors.textTertiary} />
            )}
          </TouchableOpacity>

          <View style={styles.cardTitleCenter}>
            <Text style={[styles.cardItemName, { color: colors.text }]} numberOfLines={1}>
              {item?.ItemName || item?.ItemCode || 'Unnamed Item'}
            </Text>
            <Text style={[styles.cardItemSub, { color: colors.textSecondary }]} numberOfLines={1}>
              {`${item?.ItemCode || 'No Code'}${selectedFactory?.FactoryName ? ` · ${selectedFactory.FactoryName}` : ''}`}
            </Text>
          </View>

          <View
            style={[
              styles.indexBadge,
              { backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : '#f1f5f9' },
            ]}
          >
            <Text style={[styles.indexBadgeText, { color: colors.textSecondary }]}>
              {`#${index + 1}`}
            </Text>
          </View>
        </View>

        {/* Row 2: Placement, Color, Dimension, CBM/Weight Chips on Left | Total on Right */}
        <View style={styles.cardMidRow}>
          <View style={styles.chipsWrap}>
            {item?.Placement ? (
              <View
                style={[
                  styles.metaChip,
                  { backgroundColor: isDark ? 'rgba(99, 102, 241, 0.16)' : '#eef2ff' },
                ]}
              >
                <MaterialCommunityIcons name="map-marker-outline" size={11} color={colors.primary} />
                <Text style={[styles.metaChipText, { color: colors.primary }]} numberOfLines={1}>
                  {item.Placement}
                </Text>
              </View>
            ) : null}

            {item?.Color ? (
              <TouchableOpacity
                activeOpacity={primarySwatchUrl ? 0.7 : 1}
                disabled={!primarySwatchUrl}
                onPress={() => primarySwatchUrl && setSwatchPreviewUrl(primarySwatchUrl)}
                style={[
                  styles.metaChip,
                  { backgroundColor: isDark ? 'rgba(255, 255, 255, 0.08)' : '#f1f5f9' },
                ]}
              >
                {primarySwatchUrl ? (
                  <Image source={{ uri: primarySwatchUrl }} style={styles.swatchMiniImg} />
                ) : null}
                <Text style={[styles.metaChipText, { color: colors.textSecondary }]} numberOfLines={1}>
                  {item.Color}
                </Text>
              </TouchableOpacity>
            ) : null}

            {item?.Dimension ? (
              <View
                style={[
                  styles.metaChip,
                  { backgroundColor: isDark ? 'rgba(255, 255, 255, 0.08)' : '#f1f5f9' },
                ]}
              >
                <Text style={[styles.metaChipText, { color: colors.textSecondary }]} numberOfLines={1}>
                  {`${item.Dimension} mm`.replace(/mm\s*mm$/i, 'mm')}
                </Text>
              </View>
            ) : null}

            {cbmVal > 0 || gwVal > 0 ? (
              <View
                style={[
                  styles.metaChip,
                  { backgroundColor: isDark ? 'rgba(59, 130, 246, 0.14)' : '#eff6ff' },
                ]}
              >
                <Text style={[styles.metaChipText, { color: '#2563eb' }]}>
                  {`${cbmVal > 0 ? `${(cbmVal * qty).toFixed(3)} m³ (${item?.CbmSource === 'MASTER' ? 'Master' : item?.CbmSource === 'PACKING_LIST' ? 'PL' : item?.CbmSource === 'MANUAL' ? 'Manual' : 'Dims'})` : ''}${cbmVal > 0 && gwVal > 0 ? ' · ' : ''}${gwVal > 0 ? `${gwVal} kg` : ''}`}
                </Text>
              </View>
            ) : null}

            {(facDisc > 0 || custDisc > 0) ? (
              <View
                style={[
                  styles.metaChip,
                  { backgroundColor: isDark ? 'rgba(245, 158, 11, 0.16)' : '#fffbeb' },
                ]}
              >
                <Text style={[styles.metaChipText, { color: isDark ? '#fbbf24' : '#b45309' }]}>
                  {`${facDisc > 0 ? `F:${facDisc}%` : ''}${facDisc > 0 && custDisc > 0 ? ' · ' : ''}${custDisc > 0 ? `C:${custDisc}%` : ''}`}
                </Text>
              </View>
            ) : null}

            <Text style={[styles.qtyRateText, { color: colors.textTertiary }]}>
              {`${qty} × ${curSym}${mrpVal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
            </Text>
          </View>

          <View style={styles.cardTotalRight}>
            <Text style={styles.cardTotalLabel}>TOTAL</Text>
            <Text style={styles.cardTotalVal}>
              {`${curSym}${total.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
            </Text>
          </View>
        </View>

        {/* Optional Remarks / Material */}
        {item?.Description ? (
          <Text
            style={[styles.remarksSnippet, { color: colors.textSecondary, borderTopColor: colors.border }]}
            numberOfLines={2}
          >
            {item.Description}
          </Text>
        ) : null}

        {/* Row 3: Action Strip (Edit & Remove OR Restore & Delete Forever) */}
        <View style={[styles.cardFooterRow, { borderTopColor: colors.border }]}>
          {isDeletedTab ? (
            <>
              <TouchableOpacity
                onPress={() => onRestore && onRestore(item.id)}
                style={[
                  styles.cardActionBtn,
                  {
                    backgroundColor: isDark ? 'rgba(16, 185, 129, 0.14)' : '#ecfdf5',
                    borderColor: isDark ? 'rgba(16, 185, 129, 0.35)' : '#a7f3d0',
                  },
                ]}
                activeOpacity={0.7}
              >
                <MaterialCommunityIcons name="restore" size={14} color="#10b981" />
                <Text style={[styles.cardActionText, { color: '#10b981' }]}>Restore</Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() =>
                  showConfirm.delete({
                    title: 'Delete Permanently',
                    message: `Permanently delete "${item?.ItemCode || item?.ItemName || 'this item'}"?`,
                    confirmText: 'Delete Forever',
                    cancelText: 'Cancel',
                    onConfirm: () => onPermanentDelete && onPermanentDelete(item.id),
                  })
                }
                style={[
                  styles.cardActionBtn,
                  {
                    backgroundColor: isDark ? 'rgba(239, 68, 68, 0.14)' : '#fef2f2',
                    borderColor: isDark ? 'rgba(239, 68, 68, 0.3)' : '#fecaca',
                  },
                ]}
                activeOpacity={0.7}
              >
                <MaterialCommunityIcons name="trash-can-outline" size={14} color="#ef4444" />
                <Text style={[styles.cardActionText, { color: '#ef4444' }]}>Delete Forever</Text>
              </TouchableOpacity>
            </>
          ) : (
            <>
              <TouchableOpacity
                onPress={() => onEdit(item)}
                style={[
                  styles.cardActionBtn,
                  {
                    backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : '#f8fafc',
                    borderColor: colors.border,
                  },
                ]}
                activeOpacity={0.7}
              >
                <MaterialCommunityIcons name="pencil-outline" size={14} color={colors.text} />
                <Text style={[styles.cardActionText, { color: colors.text }]}>Edit Item</Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => onDelete(item.id)}
                style={[
                  styles.cardActionBtn,
                  {
                    backgroundColor: isDark ? 'rgba(239, 68, 68, 0.14)' : '#fef2f2',
                    borderColor: isDark ? 'rgba(239, 68, 68, 0.3)' : '#fecaca',
                  },
                ]}
                activeOpacity={0.7}
              >
                <MaterialCommunityIcons name="trash-can-outline" size={14} color="#ef4444" />
                <Text style={[styles.cardActionText, { color: '#ef4444' }]}>Remove</Text>
              </TouchableOpacity>
            </>
          )}
        </View>
      </AppCard>

      <ImagePreviewModal
        visible={imageModalVisible}
        imageUrl={resolvedImageUrl}
        title={`${item?.ItemCode || ''} - ${item?.ItemName || 'Item'}`}
        onClose={() => setImageModalVisible(false)}
      />

      <ImagePreviewModal
        visible={Boolean(swatchPreviewUrl)}
        imageUrl={swatchPreviewUrl}
        title={`Color Swatch: ${item?.Color || ''}`}
        onClose={() => setSwatchPreviewUrl(null)}
      />
    </View>
  );
}

/**
 * Main PI Extractor Screen (1:1 Parity with Web PIExtractorScreen.js)
 */
export default function PIExtractorScreen({ navigation }) {
  const { colors, isDark } = useAppTheme();
  const insets = useSafeAreaInsets();
  const listRef = useRef(null);
  const abortControllerRef = useRef(null);

  // Segmented Tabs: 'extract' | 'items'
  const [activeTab, setActiveTab] = useState('extract');

  const [factories, setFactories] = useState([]);
  const [architects, setArchitects] = useState([]);
  const [masterItems, setMasterItems] = useState([]);
  const [colorMasterList, setColorMasterList] = useState([]);
  const [selectedFactoryId, setSelectedFactoryId] = useState(null);
  const [selectedArchitectId, setSelectedArchitectId] = useState(null);
  const [exchangeRate, setExchangeRate] = useState('15.30');
  const [serviceChargePercent, setServiceChargePercent] = useState('5.0');
  const [logisticChargePercent, setLogisticChargePercent] = useState('25.0');
  const [perCbmLogisticRate, setPerCbmLogisticRate] = useState('0');
  const [uploadedFiles, setUploadedFiles] = useState([]);
  const [isExtracting, setIsExtracting] = useState(false);
  const [extractStatusText, setExtractStatusText] = useState('');
  const [extractedItems, setExtractedItems] = useState([]);
  const [deletedItems, setDeletedItems] = useState([]);
  const [activeItemsSubTab, setActiveItemsSubTab] = useState('active'); // 'active' | 'deleted'
  const [searchText, setSearchText] = useState('');
  const [editingItem, setEditingItem] = useState(null);
  const [isSavingMaster, setIsSavingMaster] = useState(false);
  const [isExportingPI, setIsExportingPI] = useState(false);
  const [exportModalVisible, setExportModalVisible] = useState(false);
  const [placementModalVisible, setPlacementModalVisible] = useState(false);
  const [pendingExportPiType, setPendingExportPiType] = useState('LUXPORTIA');

  useEffect(() => {
    let mounted = true;
    Promise.all([
      factoryService.getAll(),
      colorService.getAll(),
      architectService.getAll().catch(() => []),
      currencyService.getAllActive().catch(() => []),
      itemService.getAll().catch(() => []),
    ])
      .then(([facRes, colRes, archRes, curRes, itmRes]) => {
        if (!mounted) return;
        const facList = Array.isArray(facRes) ? facRes : facRes?.data || [];
        const colList = Array.isArray(colRes) ? colRes : colRes?.data || [];
        const archList = Array.isArray(archRes) ? archRes : archRes?.data || [];
        const curList = Array.isArray(curRes) ? curRes : curRes?.data || [];
        const itmList = Array.isArray(itmRes) ? itmRes : itmRes?.data || [];
        setFactories(facList);
        setColorMasterList(colList);
        setArchitects(archList);
        setMasterItems(itmList);
        const cnyRow = curList.find(
          (c) => String(c.CurrencyCode || c.Code || '').toUpperCase() === 'CNY' ||
            String(c.CurrencyCode || c.Code || '').toUpperCase() === 'RMB'
        );
        const rateVal = Number(cnyRow?.ExchangeRate || cnyRow?.Rate || 0);
        if (rateVal > 0) {
          setExchangeRate(String(rateVal));
        }
      })
      .catch((err) => {
        console.warn('Failed to load PI Extractor master data:', err?.message);
      });

    return () => {
      mounted = false;
      if (abortControllerRef.current) {
        try {
          abortControllerRef.current.abort();
        } catch (_) {}
      }
    };
  }, []);

  const selectedFactory = useMemo(() => {
    return factories.find((f) => String(f.FactoryId) === String(selectedFactoryId)) || null;
  }, [factories, selectedFactoryId]);

  const selectedArchitect = useMemo(() => {
    return architects.find((a) => String(a.ArchitectId) === String(selectedArchitectId)) || null;
  }, [architects, selectedArchitectId]);

  const currency = selectedFactory?.Currency || 'CNY';
  const numExchangeRate = parseFloat(exchangeRate) || 15.3;
  const numServicePct = parseFloat(serviceChargePercent) || 0;
  const numLogisticPct = parseFloat(logisticChargePercent) || 0;
  const numPerCbmRate = parseFloat(perCbmLogisticRate) || 0;

  const factoryDropdownOptions = useMemo(() => {
    return factories.map((f) => ({
      value: f.FactoryId,
      label: `${f.FactoryName}${f.Currency ? ` (${f.Currency})` : ''}`,
    }));
  }, [factories]);

  const architectDropdownOptions = useMemo(() => {
    return architects.map((a) => ({
      value: a.ArchitectId,
      label: a.ArchitectName || a.Name || `Architect #${a.ArchitectId}`,
    }));
  }, [architects]);

  const placementDropdownOptions = useMemo(() => {
    const map = new Map();
    DEFAULT_PLACEMENTS.forEach((p) => map.set(p.toLowerCase(), { label: p, value: p }));
    extractedItems.forEach((it) => {
      const p = String(it.Placement || '').trim();
      if (p && !map.has(p.toLowerCase())) {
        map.set(p.toLowerCase(), { label: p, value: p });
      }
    });
    return Array.from(map.values());
  }, [extractedItems]);

  const handleAddLocalColor = useCallback((newCol) => {
    if (!newCol || !newCol.FactoryId) return;
    setColorMasterList((prev) => {
      const code = (newCol.ColorCode || newCol.ColorName || '').toLowerCase().trim();
      const exists = prev.some(
        (c) =>
          String(c.FactoryId) === String(newCol.FactoryId) &&
          (c.ColorCode || c.ColorName || '').toLowerCase().trim() === code
      );
      return exists ? prev : [newCol, ...prev];
    });
  }, []);

  const handlePickFiles = async () => {
    try {
      const res = await DocumentPicker.getDocumentAsync({
        type: [
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'application/vnd.ms-excel',
          'text/csv',
          'application/pdf',
          'image/*',
        ],
        multiple: true,
        copyToCacheDirectory: true,
      });

      if (!res.canceled && res.assets && res.assets.length > 0) {
        setUploadedFiles((prev) => {
          const existingKeys = new Set(prev.map((f) => `${f.name}_${f.size}`));
          const fresh = res.assets.filter((f) => !existingKeys.has(`${f.name}_${f.size}`));
          return [...prev, ...fresh];
        });
      }
    } catch (err) {
      showToast.error('Failed to pick Proforma Invoice file(s)');
    }
  };

  const handleRemoveFile = (index) => {
    setUploadedFiles((prev) => prev.filter((_, i) => i !== index));
  };

  // Run AI PI Extraction (1:1 with Web PIExtractorScreen.js)
  const handleExtract = async () => {
    if (!uploadedFiles || uploadedFiles.length === 0) {
      showToast.error('Please attach at least one Proforma Invoice file');
      return;
    }
    if (!selectedFactoryId) {
      showToast.error('Please select a supplier / factory first');
      return;
    }

    const controller = new AbortController();
    abortControllerRef.current = controller;
    setIsExtracting(true);

    try {
      const factoryName = selectedFactory?.FactoryName || '';
      const allExtracted = [];
      let failCount = 0;
      const errorMessages = [];

      for (let i = 0; i < uploadedFiles.length; i++) {
        if (controller.signal.aborted) break;
        const file = uploadedFiles[i];
        setExtractStatusText(
          uploadedFiles.length > 1
            ? `Extracting file ${i + 1} of ${uploadedFiles.length} (${file.name})...`
            : `Extracting ${file.name}...`
        );

        try {
          const formData = new FormData();
          const cleanUri =
            Platform.OS === 'android' ? file.uri : file.uri.replace('file://', '');
          formData.append('file', {
            uri: cleanUri,
            name: file.name,
            type:
              file.mimeType ||
              'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          });
          formData.append('factoryName', factoryName);
          if (selectedFactoryId) {
            formData.append('factoryId', String(selectedFactoryId));
          }

          const response = await apiClient.post('/ai/extract-pi', formData, {
            headers: {
              'Content-Type': 'multipart/form-data',
            },
            timeout: 600000,
            signal: controller.signal,
          });

          const resData = response.data?.data || response.data || {};
          if (Array.isArray(resData.items) && resData.items.length > 0) {
            const defaultPolicy = selectedFactory?.PricePolicy || 'MRP';
            const isNetPolicy = defaultPolicy === 'Net Price';
            const defaultFactDisc = isNetPolicy
              ? 0
              : Number(selectedFactory?.FactoryDiscountPercent ?? selectedFactory?.DiscountPercentage ?? 0);
            const defaultCustDisc = isNetPolicy
              ? 0
              : Number(selectedFactory?.CustomerDiscountPercent ?? 0);
            const defaultMargin = Number(selectedFactory?.MarginPercent ?? 0);

            const mapped = resData.items.map((it, idx) => {
              const codeKey = String(it.ItemCode || it.ModelNo || '').trim().toLowerCase();
              const matchedMaster =
                (it.ItemId && Array.isArray(masterItems)
                  ? masterItems.find((m) => String(m.ItemId) === String(it.ItemId))
                  : null) ||
                it.MasterItem ||
                (codeKey && Array.isArray(masterItems)
                  ? masterItems.find(
                      (m) =>
                        String(m.ItemCode || '').trim().toLowerCase() === codeKey &&
                        (!selectedFactoryId || String(m.FactoryId) === String(selectedFactoryId))
                    ) || masterItems.find((m) => String(m.ItemCode || '').trim().toLowerCase() === codeKey)
                  : null);
              const parsedDims = parseItemDims(it);
              const dimStr =
                (parsedDims.l && parsedDims.w && parsedDims.h
                  ? `${parsedDims.l}*${parsedDims.w}*${parsedDims.h}`
                  : it.Dimension) || '';
              const masterCbm = Number(matchedMaster?.CBM || 0);
              const resolvedCbm = masterCbm > 0 ? masterCbm : 0;
              const resolvedCbmSource = masterCbm > 0 ? 'MASTER' : 'DIMENSION';
              const baseRate = Number(it.Rate || it.MRP || 0);
              const qtyVal = Number(it.Quantity || 1);
              const factDisc = Number(it.FactoryDiscount ?? defaultFactDisc);
              const custDisc = Number(it.CustomerDiscount ?? defaultCustDisc);
              const ownerUnit = isNetPolicy ? baseRate : baseRate * (1 - factDisc / 100);

              return {
                ...it,
                id: `extracted_${Date.now()}_${i}_${idx}_${Math.random().toString(36).substring(5)}`,
                ItemId: matchedMaster?.ItemId || it.ItemId || null,
                FactoryId: selectedFactoryId,
                Factory: selectedFactory,
                Item: matchedMaster || it.Item || null,
                Placement: String(it.Placement || '').trim(),
                Dimension: dimStr,
                DimensionLength: parsedDims.l ? Number(parsedDims.l) : (it.DimensionLength ?? null),
                DimensionWidth: parsedDims.w ? Number(parsedDims.w) : (it.DimensionWidth ?? null),
                DimensionHeight: parsedDims.h ? Number(parsedDims.h) : (it.DimensionHeight ?? null),
                Rate: baseRate,
                MRP: Number(it.MRP ?? baseRate),
                PricePolicy: defaultPolicy,
                MarginPercent: defaultMargin,
                FactoryDiscount: factDisc,
                CustomerDiscount: custDisc,
                Quantity: qtyVal,
                CBM: resolvedCbm,
                MasterCbm: masterCbm > 0 ? masterCbm : null,
                CbmSource: resolvedCbmSource,
                TotalPrice: Math.round(ownerUnit * qtyVal * 100) / 100,
              };
            });
            allExtracted.push(...mapped);
          } else {
            failCount++;
            errorMessages.push(`${file.name}: ${resData?.message || 'No items extracted'}`);
          }
        } catch (fileErr) {
          if (
            fileErr.name === 'AbortError' ||
            fileErr.message?.includes('aborted') ||
            fileErr.message?.includes('canceled')
          ) {
            return;
          }
          failCount++;
          errorMessages.push(`${file.name}: ${fileErr.message || 'Extraction failed'}`);
        }
      }

      if (allExtracted.length === 0) {
        throw new Error(
          errorMessages.join('; ') || 'No line items could be extracted from the uploaded file(s).'
        );
      }

      setExtractedItems((prev) => [...prev, ...allExtracted]);
      setUploadedFiles([]);
      setActiveTab('items');

      if (failCount > 0) {
        showToast.warning(`Extracted ${allExtracted.length} items (${failCount} issue(s)).`);
      } else {
        showToast.success(`Extracted ${allExtracted.length} items!`);
      }
    } catch (err) {
      if (
        err.name === 'AbortError' ||
        err.message?.includes('aborted') ||
        err.message?.includes('canceled')
      ) {
        return;
      }
      showToast.error(err.message || 'Extraction failed');
    } finally {
      setIsExtracting(false);
      setExtractStatusText('');
      abortControllerRef.current = null;
    }
  };

  const handleCancelExtract = () => {
    if (abortControllerRef.current) {
      try {
        abortControllerRef.current.abort();
      } catch (_) {}
      abortControllerRef.current = null;
    }
    setIsExtracting(false);
    setExtractStatusText('');
  };

  const filteredItems = useMemo(() => {
    const sourceList = activeItemsSubTab === 'deleted' ? deletedItems : extractedItems;
    if (!searchText.trim()) return sourceList;
    const q = searchText.toLowerCase().trim();
    return sourceList.filter((it) => {
      const code = (it.ItemCode || '').toLowerCase();
      const name = (it.ItemName || '').toLowerCase();
      const model = (it.ModelNo || '').toLowerCase();
      const color = (it.Color || '').toLowerCase();
      const placement = (it.Placement || '').toLowerCase();
      const desc = (it.Description || '').toLowerCase();
      const mat = (it.Material || '').toLowerCase();
      return (
        code.includes(q) ||
        name.includes(q) ||
        model.includes(q) ||
        color.includes(q) ||
        placement.includes(q) ||
        desc.includes(q) ||
        mat.includes(q)
      );
    });
  }, [extractedItems, deletedItems, activeItemsSubTab, searchText]);

  const handleSaveEditedItem = (updatedItem) => {
    setExtractedItems((prev) =>
      prev.map((it) => (it.id === updatedItem.id ? updatedItem : it))
    );
    setEditingItem(null);
    showToast.success('Item updated');
  };

  const handleDeleteItem = (id) => {
    const target = extractedItems.find((it) => it.id === id);
    if (!target) return;
    setExtractedItems((prev) => prev.filter((it) => it.id !== id));
    setDeletedItems((prev) => [target, ...prev]);
    if (editingItem?.id === id) {
      setEditingItem(null);
    }
    showToast.info('Item moved to Removed tab');
  };

  const handleRestoreItem = (id) => {
    const target = deletedItems.find((it) => it.id === id);
    if (!target) return;
    setDeletedItems((prev) => prev.filter((it) => it.id !== id));
    setExtractedItems((prev) => [target, ...prev]);
    showToast.success('Item restored');
  };

  const handlePermanentDeleteItem = (id) => {
    setDeletedItems((prev) => prev.filter((it) => it.id !== id));
    showToast.success('Item permanently deleted');
  };

  const handleClearAllItems = () => {
    showConfirm.delete({
      title: 'Clear All Extracted Items',
      message: 'Are you sure you want to clear all extracted items from the list?',
      confirmText: 'Clear All',
      cancelText: 'Cancel',
      onConfirm: () => {
        setExtractedItems([]);
        setDeletedItems([]);
        setEditingItem(null);
      },
    });
  };

  // Save to Item Master (1:1 with Web PIExtractorScreen.js)
  const handleSaveToItemMaster = async () => {
    if (!extractedItems || extractedItems.length === 0) {
      showToast.error('No items to save');
      return;
    }
    if (!selectedFactoryId) {
      showToast.error('Please select a factory');
      return;
    }

    setIsSavingMaster(true);
    try {
      let maxAutoIdx = 0;
      const scanItmIdx = (code) => {
        const m = String(code || '').trim().match(/^ITM-(\d+)$/i);
        if (m) {
          const n = parseInt(m[1], 10);
          if (n > maxAutoIdx) maxAutoIdx = n;
        }
      };
      masterItems.forEach((mi) => {
        scanItmIdx(mi.ItemCode);
        scanItmIdx(mi.ModelNo);
      });
      extractedItems.forEach((it) => {
        scanItmIdx(it.ItemCode);
        scanItmIdx(it.ModelNo);
      });

      let autoCounter = 0;
      const rowMeta = extractedItems.map((it) => {
        let code = (it.ItemCode || it.ModelNo || '').trim();
        let model = (it.ModelNo || code).trim();
        if (!code) {
          autoCounter++;
          code = `ITM-${String(maxAutoIdx + autoCounter).padStart(3, '0')}`;
          model = code;
        }

        const parsedDims = parseItemDims(it);
        const dimL = parsedDims.l ? Number(parsedDims.l) : null;
        const dimW = parsedDims.w ? Number(parsedDims.w) : null;
        const dimH = parsedDims.h ? Number(parsedDims.h) : null;
        const dimStr =
          (dimL && dimW && dimH ? `${dimL}*${dimW}*${dimH}` : (it.Dimension || '').trim());
        const cbmSrc = String(it.CbmSource || 'DIMENSION').toUpperCase();
        const explicitCbm = Number(it.CBM || 0);
        const persistableCbm =
          (cbmSrc === 'MASTER' || cbmSrc === 'PACKING_LIST') && explicitCbm > 0
            ? Number(explicitCbm.toFixed(4))
            : null;
        const resolvedMrp = Number(
          it.MRP !== undefined && it.MRP !== null && it.MRP !== '' ? it.MRP : (it.Rate || 0)
        );
        const isColorCleared = it.Color === '';
        const cleanColor = isColorCleared
          ? ''
          : (it.Color || it.ColorName || it.ColorFinish || '').trim();
        const cleanColorName = isColorCleared
          ? ''
          : (it.ColorName || it.Color || '').trim();
        const cleanColorCode = isColorCleared
          ? null
          : ((it.ColorCode || '').trim() || null);
        const cleanColorFinish = isColorCleared
          ? null
          : ((it.ColorFinish || '').trim() || null);
        const cleanColorImgUrl = isColorCleared
          ? null
          : (it.ColorImageUrl || it.ColorImage || null);
        const cleanColorImages = isColorCleared
          ? []
          : (Array.isArray(it.ColorImages)
              ? it.ColorImages
              : cleanColorImgUrl
                ? [cleanColorImgUrl]
                : []);

        return {
          rowId: String(it.id),
          payloadItem: {
            ItemCode: code,
            ItemName: (it.ItemName || it.Description || code || 'Item').trim(),
            ModelNo: model,
            Category: it.Category || null,
            Dimension: dimStr,
            DimensionLength: dimL,
            DimensionWidth: dimW,
            DimensionHeight: dimH,
            Color: cleanColor,
            ColorName: cleanColorName,
            ColorCode: cleanColorCode,
            ColorFinish: cleanColorFinish,
            ColorImageUrl: cleanColorImgUrl,
            ColorImage: cleanColorImgUrl,
            ColorImages: cleanColorImages,
            MRP: resolvedMrp,
            CBM: persistableCbm,
            GrossWeight: Number(it.GrossWeight || 0),
            Description: (it.Description || '').trim(),
            Material: (it.Material || '').trim() || null,
            Packing: (it.Packing || '').trim() || null,
            PackingPc: it.PackingPc ? Number(it.PackingPc) : 1,
            PackingCtns: it.PackingCtns ? Number(it.PackingCtns) : 1,
            ImageUrl: it.ImageUrl || null,
            ItemImages: Array.isArray(it.ItemImages) ? it.ItemImages : [],
            FactoryId: selectedFactoryId,
          },
        };
      });

      const payload = rowMeta.map((m) => m.payloadItem);
      const res = await itemService.bulkCreate(payload, selectedFactoryId);
      const savedList = Array.isArray(res) ? res : (Array.isArray(res?.data) ? res.data : []);

      if (savedList.length > 0) {
        const savedByRowId = new Map();
        rowMeta.forEach((m, idx) => {
          const matched = savedList.length === rowMeta.length
            ? savedList[idx]
            : savedList.find(
                (s) =>
                  String(s.ItemCode || '').trim().toLowerCase() === m.payloadItem.ItemCode.toLowerCase() ||
                  (s.ModelNo && String(s.ModelNo).trim().toLowerCase() === m.payloadItem.ModelNo.toLowerCase())
              );
          if (matched) savedByRowId.set(m.rowId, matched);
        });

        setExtractedItems((prev) =>
          prev.map((it) => {
            const saved = savedByRowId.get(String(it.id));
            if (!saved) return it;
            const savedCbm = saved.CBM ? Number(saved.CBM) : 0;
            const savedMrp = Number(saved.MRP ?? it.MRP ?? it.Rate ?? 0);
            return {
              ...it,
              ItemId: saved.ItemId || it.ItemId || null,
              ItemCode: saved.ItemCode || it.ItemCode,
              ModelNo: saved.ModelNo || saved.ItemCode || it.ModelNo,
              ItemName: saved.ItemName || it.ItemName,
              Category: saved.Category || it.Category,
              Dimension: saved.Dimension || it.Dimension,
              DimensionLength: saved.DimensionLength ?? it.DimensionLength,
              DimensionWidth: saved.DimensionWidth ?? it.DimensionWidth,
              DimensionHeight: saved.DimensionHeight ?? it.DimensionHeight,
              ImageUrl: saved.ImageUrl || it.ImageUrl || null,
              ItemImages: Array.isArray(saved.ItemImages) && saved.ItemImages.length > 0 ? saved.ItemImages : (it.ItemImages || []),
              MRP: savedMrp,
              CBM: savedCbm > 0 ? savedCbm : (String(it.CbmSource || '').toUpperCase() === 'PACKING_LIST' ? it.CBM : 0),
              MasterCbm: savedCbm > 0 ? savedCbm : it.MasterCbm,
              Item: {
                ...(it.Item || {}),
                ...saved,
                Factory: it.Factory || selectedFactory,
              },
            };
          })
        );

        setMasterItems((prev) => {
          const byId = new Map(prev.map((m) => [String(m.ItemId), m]));
          savedList.forEach((s) => {
            if (s?.ItemId) byId.set(String(s.ItemId), s);
          });
          return Array.from(byId.values());
        });
      }

      const count = savedList.length || payload.length;
      showToast.success(`Successfully saved/matched ${count} items in Item Master!`);
    } catch (err) {
      showToast.error(err.message || 'Failed to save items to Item Master');
    } finally {
      setIsSavingMaster(false);
    }
  };

  // Export PI (.xlsx) with Placement-wise & Factory-wise parity (1:1 with Web & Order Form)
  const handleExportPI = async (piType = 'LUXPORTIA', groupBy = 'PLACEMENT', customPlacementOrder = null) => {
    setExportModalVisible(false);
    if (!extractedItems || extractedItems.length === 0) {
      showToast.error('No items to export');
      return;
    }

    setIsExportingPI(true);
    try {
      const factName = selectedFactory?.FactoryName || 'PI';
      const exportReadyItems = extractedItems.map((it) => ({
        ...it,
        Factory: it.Factory || selectedFactory,
      }));
      const res = await itemService.exportPIExtractedItems(exportReadyItems, factName, piType, {
        factory: selectedFactory,
        architect: selectedArchitect,
        exchangeRate: numExchangeRate,
        serviceChargePercent: numServicePct,
        logisticChargePercent: numLogisticPct,
        perCbmLogisticRate: numPerCbmRate,
        groupBy,
        placementOrder: customPlacementOrder,
      });
      setPlacementModalVisible(false);
      showToast.success(`Exported ${res?.filename || 'PI Spreadsheet'}`);
    } catch (err) {
      showToast.error(err.message || 'Failed to export PI spreadsheet');
    } finally {
      setIsExportingPI(false);
    }
  };

  const handleOpenPlacementOrderExport = (piType) => {
    setExportModalVisible(false);
    setPendingExportPiType(piType);
    setPlacementModalVisible(true);
  };

  // Convert to Order -> Navigate directly to Orders -> OrderForm with stagedPIBatch
  const handleCreateOrder = () => {
    if (!extractedItems || extractedItems.length === 0) {
      showToast.error('No items to convert into an order');
      return;
    }

    navigation.navigate('Orders', {
      screen: 'OrderForm',
      params: {
        stagedPIBatch: {
          factoryId: selectedFactoryId,
          architectId: selectedArchitectId || null,
          factoryCurrency: currency,
          exchangeRate: numExchangeRate,
          serviceChargePercent: numServicePct,
          logisticChargePercent: numLogisticPct,
          perCbmLogisticRate: numPerCbmRate,
          items: extractedItems,
          timestamp: Date.now(),
        },
      },
    });
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      {/* Segmented Main Tabs (Matches OrderFormScreen) */}
      <View
        style={[
          styles.tabsBar,
          { backgroundColor: colors.surface, borderBottomColor: colors.border },
        ]}
      >
        <TouchableOpacity
          onPress={() => setActiveTab('extract')}
          activeOpacity={0.75}
          style={[
            styles.tabItem,
            activeTab === 'extract' && [
              styles.tabItemActive,
              { borderBottomColor: colors.primary },
            ],
          ]}
        >
          <MaterialCommunityIcons
            name="lightning-bolt-outline"
            size={16}
            color={activeTab === 'extract' ? colors.primary : colors.textSecondary}
          />
          <Text
            style={[
              styles.tabLabel,
              { color: activeTab === 'extract' ? colors.primary : colors.textSecondary },
              activeTab === 'extract' && { fontWeight: '700' },
            ]}
          >
            Upload & Extract
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          onPress={() => setActiveTab('items')}
          activeOpacity={0.75}
          style={[
            styles.tabItem,
            activeTab === 'items' && [
              styles.tabItemActive,
              { borderBottomColor: colors.primary },
            ],
          ]}
        >
          <MaterialCommunityIcons
            name="format-list-bulleted"
            size={16}
            color={activeTab === 'items' ? colors.primary : colors.textSecondary}
          />
          <Text
            style={[
              styles.tabLabel,
              { color: activeTab === 'items' ? colors.primary : colors.textSecondary },
              activeTab === 'items' && { fontWeight: '700' },
            ]}
          >
            {`Extracted Items (${extractedItems.length})`}
          </Text>
        </TouchableOpacity>
      </View>

      {/* TAB 1: UPLOAD & EXTRACT */}
      {activeTab === 'extract' ? (
        <ScrollView
          contentContainerStyle={styles.extractScroll}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <AppCard
            style={[
              styles.uploadCard,
              {
                backgroundColor: isDark ? colors.surface : '#ffffff',
                borderColor: colors.border,
              },
            ]}
          >
            <AppDropdownInput
              label="Select Supplier / Factory *"
              placeholder="Select factory..."
              searchable
              options={factoryDropdownOptions}
              value={selectedFactoryId}
              onSelect={(val) => setSelectedFactoryId(val)}
              disabled={isExtracting}
            />

            <Text style={[styles.inputLabel, { color: colors.textSecondary, marginTop: 4 }]}>
              Proforma Invoice File(s) (Excel, PDF, Images up to 200MB) *
            </Text>

            <TouchableOpacity
              onPress={handlePickFiles}
              disabled={isExtracting}
              activeOpacity={0.75}
              style={[
                styles.dropzoneBtn,
                {
                  borderColor: colors.primary,
                  backgroundColor: isDark ? 'rgba(59, 130, 246, 0.08)' : '#f8fafc',
                },
              ]}
            >
              <MaterialCommunityIcons name="tray-arrow-up" size={24} color={colors.primary} />
              <Text style={[styles.dropzoneTitle, { color: colors.text }]}>
                Attach PI File(s)
              </Text>
              <Text style={[styles.dropzoneSub, { color: colors.textSecondary }]}>
                Supports .xlsx, .xls, .csv, .pdf, .png, .jpg
              </Text>
            </TouchableOpacity>

            {/* Attached Files List */}
            {uploadedFiles.length > 0 && (
              <View style={[styles.attachedSection, { borderTopColor: colors.border }]}>
                <View style={styles.attachedHeaderRow}>
                  <Text style={[styles.attachedCountText, { color: colors.textSecondary }]}>
                    {`Attached Files (${uploadedFiles.length})`}
                  </Text>
                  {!isExtracting && (
                    <TouchableOpacity onPress={() => setUploadedFiles([])}>
                      <Text style={styles.clearFilesText}>Clear All Files</Text>
                    </TouchableOpacity>
                  )}
                </View>

                {uploadedFiles.map((file, idx) => {
                  const meta = getFileMeta(file.name);
                  return (
                    <View
                      key={`${file.name}_${idx}`}
                      style={[
                        styles.fileBadgeRow,
                        {
                          backgroundColor: isDark ? 'rgba(255,255,255,0.04)' : '#f8fafc',
                          borderColor: colors.border,
                        },
                      ]}
                    >
                      <MaterialCommunityIcons name={meta.icon} size={20} color={meta.color} />
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.fileNameText, { color: colors.text }]} numberOfLines={1}>
                          {file.name}
                        </Text>
                        <Text style={[styles.fileSizeText, { color: colors.textSecondary }]}>
                          {formatFileSize(file.size)}
                        </Text>
                      </View>
                      {!isExtracting && (
                        <TouchableOpacity
                          onPress={() => handleRemoveFile(idx)}
                          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                        >
                          <MaterialCommunityIcons name="close-circle" size={18} color={colors.textTertiary} />
                        </TouchableOpacity>
                      )}
                    </View>
                  );
                })}
              </View>
            )}

            {/* Live AI Extraction Progress Banner */}
            {isExtracting && (
              <View
                style={[
                  styles.extractProgressBanner,
                  {
                    backgroundColor: isDark ? 'rgba(99, 102, 241, 0.15)' : '#eef2ff',
                    borderColor: isDark ? 'rgba(99, 102, 241, 0.35)' : '#c7d2fe',
                  },
                ]}
              >
                <ActivityIndicator size="small" color={colors.primary} />
                <Text style={[styles.extractProgressText, { color: colors.primary }]} numberOfLines={2}>
                  {extractStatusText || 'Extracting line items via AI...'}
                </Text>
              </View>
            )}

            {/* Extract / Cancel Button */}
            <View style={{ marginTop: 12 }}>
              {isExtracting ? (
                <AppButton
                  title="Cancel Extraction"
                  variant="danger"
                  icon="close-circle-outline"
                  onPress={handleCancelExtract}
                />
              ) : (
                <AppButton
                  title="Extract PI with AI"
                  icon="lightning-bolt"
                  onPress={handleExtract}
                  disabled={uploadedFiles.length === 0 || !selectedFactoryId}
                />
              )}
            </View>
          </AppCard>

          {/* Commercial & Export Parameters Card (1:1 Web PI Extractor Parity) */}
          <AppCard
            style={[
              styles.uploadCard,
              {
                backgroundColor: isDark ? colors.surface : '#ffffff',
                borderColor: colors.border,
              },
            ]}
          >
            <Text style={[styles.commercialCardTitle, { color: colors.text }]}>
              Commercial & Export Parameters
            </Text>

            <AppDropdownInput
              label="Architect"
              placeholder="Select architect (optional)..."
              searchable
              options={architectDropdownOptions}
              value={selectedArchitectId}
              onSelect={(val) => setSelectedArchitectId(val)}
            />

            <View style={styles.twoColRow}>
              <View style={{ flex: 1 }}>
                <AppTextInput
                  label="RMB → INR Rate"
                  placeholder="15.30"
                  keyboardType="numeric"
                  value={exchangeRate}
                  onChangeText={setExchangeRate}
                />
              </View>
              <View style={{ flex: 1 }}>
                <AppTextInput
                  label="Service Charge (%)"
                  placeholder="5.0"
                  keyboardType="numeric"
                  value={serviceChargePercent}
                  onChangeText={setServiceChargePercent}
                />
              </View>
            </View>

            <View style={styles.twoColRow}>
              <View style={{ flex: 1 }}>
                <AppTextInput
                  label="Logistic Charge (%)"
                  placeholder="25.0"
                  keyboardType="numeric"
                  value={logisticChargePercent}
                  onChangeText={setLogisticChargePercent}
                />
              </View>
              <View style={{ flex: 1 }}>
                <AppTextInput
                  label="Logistic Rate / CBM (¥)"
                  placeholder="0"
                  keyboardType="numeric"
                  value={perCbmLogisticRate}
                  onChangeText={setPerCbmLogisticRate}
                />
              </View>
            </View>
          </AppCard>

          {/* Quick Summary Card if items are already extracted */}
          {extractedItems.length > 0 && (
            <TouchableOpacity
              activeOpacity={0.85}
              onPress={() => setActiveTab('items')}
              style={[
                styles.readyBannerCard,
                {
                  backgroundColor: isDark ? 'rgba(16, 185, 129, 0.14)' : '#ecfdf5',
                  borderColor: '#10b981',
                },
              ]}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <MaterialCommunityIcons name="check-decagram" size={22} color="#10b981" />
                <View>
                  <Text style={[styles.readyBannerTitle, { color: isDark ? '#6ee7b7' : '#047857' }]}>
                    {`${extractedItems.length} Extracted Item(s) Ready`}
                  </Text>
                  <Text style={[styles.readyBannerSub, { color: isDark ? '#a7f3d0' : '#065f46' }]}>
                    Tap to review, edit items, save to Item Master, or create an Order
                  </Text>
                </View>
              </View>
              <MaterialCommunityIcons name="chevron-right" size={22} color="#10b981" />
            </TouchableOpacity>
          )}
        </ScrollView>
      ) : (
        /* TAB 2: EXTRACTED ITEMS */
        <View style={styles.itemsTabContainer}>
          {/* Active / Removed Sub-tabs (1:1 with Web OrderItemList) */}
          <View
            style={[
              styles.subTabsBar,
              { backgroundColor: colors.surface, borderBottomColor: colors.border },
            ]}
          >
            <TouchableOpacity
              onPress={() => setActiveItemsSubTab('active')}
              activeOpacity={0.75}
              style={[
                styles.subTabPill,
                activeItemsSubTab === 'active' && {
                  backgroundColor: isDark ? 'rgba(99, 102, 241, 0.2)' : '#eef2ff',
                  borderColor: colors.primary,
                },
              ]}
            >
              <Text
                style={[
                  styles.subTabPillText,
                  { color: activeItemsSubTab === 'active' ? colors.primary : colors.textSecondary },
                ]}
              >
                {`Active (${extractedItems.length})`}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() => setActiveItemsSubTab('deleted')}
              activeOpacity={0.75}
              style={[
                styles.subTabPill,
                activeItemsSubTab === 'deleted' && {
                  backgroundColor: isDark ? 'rgba(239, 68, 68, 0.16)' : '#fef2f2',
                  borderColor: '#ef4444',
                },
              ]}
            >
              <Text
                style={[
                  styles.subTabPillText,
                  { color: activeItemsSubTab === 'deleted' ? '#ef4444' : colors.textSecondary },
                ]}
              >
                {`Removed (${deletedItems.length})`}
              </Text>
            </TouchableOpacity>
          </View>

          {/* Search & Clear Toolbar */}
          <View
            style={[
              styles.searchToolbar,
              { backgroundColor: colors.surface, borderBottomColor: colors.border },
            ]}
          >
            <View style={{ flex: 1 }}>
              <AppTextInput
                placeholder="Search item code, name, placement, color..."
                icon="magnify"
                value={searchText}
                onChangeText={setSearchText}
                style={{ marginBottom: 0 }}
              />
            </View>
            {extractedItems.length > 0 && activeItemsSubTab === 'active' && (
              <TouchableOpacity
                onPress={handleClearAllItems}
                style={[
                  styles.clearTableBtn,
                  {
                    backgroundColor: isDark ? 'rgba(239, 68, 68, 0.14)' : '#fef2f2',
                    borderColor: isDark ? 'rgba(239, 68, 68, 0.3)' : '#fecaca',
                  },
                ]}
                activeOpacity={0.75}
              >
                <MaterialCommunityIcons name="delete-sweep-outline" size={18} color="#ef4444" />
              </TouchableOpacity>
            )}
          </View>

          <FlatList
            ref={listRef}
            data={filteredItems}
            keyExtractor={(item, idx) => String(item.id || `pi_item_${idx}`)}
            contentContainerStyle={styles.itemsListContent}
            showsVerticalScrollIndicator={false}
            ListHeaderComponent={
              editingItem && activeItemsSubTab === 'active' ? (
                <PIExtractedItemEditCard
                  item={editingItem}
                  selectedFactory={selectedFactory}
                  currency={currency}
                  colorMasterList={colorMasterList}
                  placementOptions={placementDropdownOptions}
                  serviceChargePercent={numServicePct}
                  logisticChargePercent={numLogisticPct}
                  onAddLocalColor={handleAddLocalColor}
                  onSave={handleSaveEditedItem}
                  onCancel={() => setEditingItem(null)}
                />
              ) : null
            }
            renderItem={({ item, index }) => (
              <PIExtractedItemCard
                item={item}
                index={index}
                currency={currency}
                selectedFactory={selectedFactory}
                serviceChargePercent={numServicePct}
                logisticChargePercent={numLogisticPct}
                isDeletedTab={activeItemsSubTab === 'deleted'}
                onEdit={(targetItem) => {
                  setEditingItem(targetItem);
                  setTimeout(() => {
                    listRef.current?.scrollToOffset?.({ offset: 0, animated: true });
                  }, 100);
                }}
                onDelete={handleDeleteItem}
                onRestore={handleRestoreItem}
                onPermanentDelete={handlePermanentDeleteItem}
              />
            )}
            ListEmptyComponent={
              <View style={styles.emptyBox}>
                <MaterialCommunityIcons
                  name="file-document-outline"
                  size={44}
                  color={colors.textTertiary}
                />
                <Text style={[styles.emptyTitle, { color: colors.text }]}>
                  {searchText ? 'No Matching Items' : 'No Items Extracted Yet'}
                </Text>
                <Text style={[styles.emptySub, { color: colors.textSecondary }]}>
                  {searchText
                    ? 'Try adjusting your search query.'
                    : 'Upload a Proforma Invoice in the "Upload & Extract" tab to extract items automatically.'}
                </Text>
                {!searchText && (
                  <AppButton
                    title="Go to Upload & Extract"
                    icon="tray-arrow-up"
                    onPress={() => setActiveTab('extract')}
                    style={{ marginTop: 12 }}
                  />
                )}
              </View>
            }
          />
        </View>
      )}

      {/* Bottom Sticky Global Actions Bar (Export PI | Save to Master | Create Order) */}
      {extractedItems.length > 0 && (
        <View
          style={[
            styles.bottomActionBar,
            {
              backgroundColor: colors.surface,
              borderTopColor: colors.border,
              paddingBottom: Math.max(insets.bottom, 12),
            },
          ]}
        >
          <TouchableOpacity
            onPress={() => setExportModalVisible(true)}
            disabled={isExportingPI}
            activeOpacity={0.75}
            style={[
              styles.secondaryActionBtn,
              {
                borderColor: colors.border,
                backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : '#f8fafc',
              },
            ]}
          >
            {isExportingPI ? (
              <ActivityIndicator size="small" color={colors.primary} />
            ) : (
              <MaterialCommunityIcons name="download-outline" size={17} color={colors.text} />
            )}
            <Text style={[styles.secondaryActionText, { color: colors.text }]}>Export PI</Text>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={handleSaveToItemMaster}
            disabled={isSavingMaster}
            activeOpacity={0.75}
            style={[
              styles.secondaryActionBtn,
              {
                borderColor: colors.border,
                backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : '#f8fafc',
              },
            ]}
          >
            {isSavingMaster ? (
              <ActivityIndicator size="small" color={colors.primary} />
            ) : (
              <MaterialCommunityIcons name="content-save-outline" size={17} color={colors.text} />
            )}
            <Text style={[styles.secondaryActionText, { color: colors.text }]}>Save Master</Text>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={handleCreateOrder}
            activeOpacity={0.85}
            style={[styles.primaryCreateOrderBtn, { backgroundColor: colors.primary }]}
          >
            <MaterialCommunityIcons name="cart-plus" size={17} color="#ffffff" />
            <Text style={styles.primaryCreateOrderText}>Create Order</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* Export PI Type Selector Bottom Sheet (1:1 with Web & Order Form: Placement-wise & Factory-wise) */}
      <Modal
        visible={exportModalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setExportModalVisible(false)}
      >
        <TouchableOpacity
          style={styles.modalBackdrop}
          activeOpacity={1}
          onPress={() => setExportModalVisible(false)}
        >
          <View
            style={[
              styles.exportSheet,
              {
                backgroundColor: isDark ? colors.surface : '#ffffff',
                borderColor: colors.border,
                paddingBottom: Math.max(insets.bottom, 16),
              },
            ]}
          >
            <View style={[styles.exportSheetHeader, { borderBottomColor: colors.border }]}>
              <Text style={[styles.exportSheetTitle, { color: colors.text }]}>
                Export Proforma Invoice (.xlsx)
              </Text>
              <TouchableOpacity onPress={() => setExportModalVisible(false)}>
                <MaterialCommunityIcons name="close" size={20} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            {[
              {
                type: 'LUXPORTIA',
                title: 'Luxportia PI (.xlsx)',
                sub: 'Internal Luxportia proforma invoice format',
                color: '#f59e0b',
              },
              {
                type: 'CLIENT',
                title: 'Customer PI (.xlsx)',
                sub: 'Client-facing proforma invoice format',
                color: '#14b8a6',
              },
              {
                type: 'ARCHITECT',
                title: 'Architect PI (.xlsx)',
                sub: 'Architect specification proforma invoice format',
                color: '#3b82f6',
              },
            ].map((opt, idx, arr) => (
              <View
                key={opt.type}
                style={[
                  styles.exportGroupBlock,
                  idx < arr.length - 1 && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
                ]}
              >
                <View style={styles.exportGroupHeader}>
                  <MaterialCommunityIcons name="file-excel" size={22} color={opt.color} />
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.exportOptionTitle, { color: colors.text }]}>
                      {opt.title}
                    </Text>
                    <Text style={[styles.exportOptionSub, { color: colors.textSecondary }]}>
                      {opt.sub}
                    </Text>
                  </View>
                </View>
                <View style={styles.exportModeBtnsRow}>
                  <TouchableOpacity
                    onPress={() => handleOpenPlacementOrderExport(opt.type)}
                    activeOpacity={0.75}
                    style={[
                      styles.exportModePill,
                      {
                        backgroundColor: isDark ? 'rgba(99, 102, 241, 0.14)' : '#eef2ff',
                        borderColor: isDark ? 'rgba(99, 102, 241, 0.35)' : '#c7d2fe',
                      },
                    ]}
                  >
                    <MaterialCommunityIcons name="map-marker-outline" size={14} color={colors.primary} />
                    <Text style={[styles.exportModePillText, { color: colors.primary }]}>
                      Placement-wise
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    onPress={() => handleExportPI(opt.type, 'FACTORY')}
                    activeOpacity={0.75}
                    style={[
                      styles.exportModePill,
                      {
                        backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : '#f8fafc',
                        borderColor: colors.border,
                      },
                    ]}
                  >
                    <MaterialCommunityIcons name="factory" size={14} color={colors.textSecondary} />
                    <Text style={[styles.exportModePillText, { color: colors.text }]}>
                      Factory-wise
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>
            ))}
          </View>
        </TouchableOpacity>
      </Modal>

      {/* Placement Priority Ordering Modal for Placement-wise PI Export (1:1 with Web & Order Form) */}
      <ExportPlacementOrderModal
        visible={placementModalVisible}
        onClose={() => setPlacementModalVisible(false)}
        piType={pendingExportPiType}
        orderItems={extractedItems}
        isExporting={isExportingPI}
        onExport={(orderedPlacements) =>
          handleExportPI(pendingExportPiType, 'PLACEMENT', orderedPlacements)
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  tabsBar: {
    flexDirection: 'row',
    borderBottomWidth: 1,
    paddingHorizontal: 12,
  },
  tabItem: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 12,
    borderBottomWidth: 2,
    borderBottomColor: 'transparent',
  },
  tabItemActive: {
    borderBottomWidth: 2,
  },
  tabLabel: {
    fontSize: 13,
    fontWeight: '600',
  },
  extractScroll: {
    padding: 14,
    gap: 14,
    paddingBottom: 100,
  },
  uploadCard: {
    padding: 16,
    borderRadius: 14,
    borderWidth: 1,
  },
  inputLabel: {
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 6,
  },
  dropzoneBtn: {
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderRadius: 12,
    paddingVertical: 20,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  dropzoneTitle: {
    fontSize: 14,
    fontWeight: '700',
    marginTop: 2,
  },
  dropzoneSub: {
    fontSize: 11,
  },
  attachedSection: {
    marginTop: 14,
    paddingTop: 12,
    borderTopWidth: 1,
    gap: 8,
  },
  attachedHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 2,
  },
  attachedCountText: {
    fontSize: 12,
    fontWeight: '700',
  },
  clearFilesText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#ef4444',
  },
  fileBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
  },
  fileNameText: {
    fontSize: 13,
    fontWeight: '600',
  },
  fileSizeText: {
    fontSize: 11,
  },
  extractProgressBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
  },
  extractProgressText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '600',
  },
  readyBannerCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
  },
  readyBannerTitle: {
    fontSize: 14,
    fontWeight: '700',
  },
  readyBannerSub: {
    fontSize: 11,
    marginTop: 2,
  },
  itemsTabContainer: {
    flex: 1,
  },
  searchToolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
  clearTableBtn: {
    width: 40,
    height: 40,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  itemsListContent: {
    padding: 12,
    paddingBottom: 110,
  },
  itemCardWrap: {
    marginBottom: 10,
  },
  itemCard: {
    padding: 12,
    borderRadius: 14,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  cardThumbBox: {
    width: 48,
    height: 48,
    borderRadius: 10,
    borderWidth: 1,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardThumbImg: {
    width: '100%',
    height: '100%',
  },
  cardTitleCenter: {
    flex: 1,
  },
  cardItemName: {
    fontSize: 14,
    fontWeight: '700',
  },
  cardItemSub: {
    fontSize: 12,
    marginTop: 2,
  },
  indexBadge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
  },
  indexBadgeText: {
    fontSize: 11,
    fontWeight: '700',
  },
  cardMidRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 10,
    gap: 8,
  },
  chipsWrap: {
    flex: 1,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
  },
  metaChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 3.5,
    borderRadius: 6,
  },
  swatchMiniImg: {
    width: 14,
    height: 14,
    borderRadius: 3,
  },
  metaChipText: {
    fontSize: 11,
    fontWeight: '600',
  },
  qtyRateText: {
    fontSize: 12,
    fontWeight: '600',
  },
  cardTotalRight: {
    alignItems: 'flex-end',
  },
  cardTotalLabel: {
    fontSize: 9,
    fontWeight: '700',
    color: '#059669',
    letterSpacing: 0.4,
  },
  cardTotalVal: {
    fontSize: 14,
    fontWeight: '800',
    color: '#047857',
  },
  remarksSnippet: {
    fontSize: 11,
    marginTop: 8,
    paddingTop: 6,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  cardFooterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 8,
    marginTop: 10,
    paddingTop: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  cardActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
  },
  cardActionText: {
    fontSize: 12,
    fontWeight: '600',
  },
  editCardContainer: {
    padding: 14,
    borderRadius: 14,
    marginBottom: 14,
  },
  editHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  editHeaderTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  editHeaderTitle: {
    fontSize: 15,
    fontWeight: '700',
  },
  closeCircleBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  previewStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
    marginBottom: 12,
  },
  previewThumbWrap: {
    width: 46,
    height: 46,
    borderRadius: 8,
    borderWidth: 1,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  previewThumbImg: {
    width: '100%',
    height: '100%',
  },
  previewCodeText: {
    fontSize: 12,
    fontWeight: '700',
  },
  previewNameText: {
    fontSize: 13,
    fontWeight: '600',
    marginTop: 1,
  },
  previewTotalText: {
    fontSize: 12,
    fontWeight: '700',
    marginTop: 2,
  },
  twoColRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  stepperBox: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 10,
    height: 42,
    marginBottom: 12,
  },
  stepActionBtn: {
    width: 36,
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepValueBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepValueLabel: {
    fontSize: 14,
    fontWeight: '700',
  },
  dimsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  dimCross: {
    fontSize: 14,
    fontWeight: '700',
  },
  editActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 6,
  },
  emptyBox: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 56,
    paddingHorizontal: 24,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '700',
    marginTop: 10,
  },
  emptySub: {
    fontSize: 12,
    textAlign: 'center',
    marginTop: 4,
    lineHeight: 18,
  },
  bottomActionBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingTop: 10,
    borderTopWidth: 1,
  },
  secondaryActionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    height: 42,
    borderRadius: 10,
    borderWidth: 1,
  },
  secondaryActionText: {
    fontSize: 12,
    fontWeight: '700',
  },
  primaryCreateOrderBtn: {
    flex: 1.2,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 42,
    borderRadius: 10,
  },
  primaryCreateOrderText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#ffffff',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'flex-end',
  },
  exportSheet: {
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderTopWidth: 1,
    paddingHorizontal: 16,
    paddingTop: 14,
  },
  exportSheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 12,
    borderBottomWidth: 1,
  },
  exportSheetTitle: {
    fontSize: 15,
    fontWeight: '700',
  },
  exportOptionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  exportOptionTitle: {
    fontSize: 14,
    fontWeight: '700',
  },
  exportOptionSub: {
    fontSize: 11,
    marginTop: 2,
  },
  commercialCardTitle: {
    fontSize: 14,
    fontWeight: '700',
    marginBottom: 10,
  },
  pricingSummaryStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    marginBottom: 10,
    gap: 8,
  },
  pricingMetric: {
    flex: 1,
  },
  pricingMetricLabel: {
    fontSize: 10,
    fontWeight: '600',
  },
  pricingMetricVal: {
    fontSize: 12,
    fontWeight: '700',
    marginTop: 1,
  },
  cbmSegmentBar: {
    flexDirection: 'row',
    borderRadius: 8,
    borderWidth: 1,
    padding: 2,
    marginTop: -4,
    marginBottom: 8,
    gap: 2,
  },
  cbmSegmentBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    paddingVertical: 5,
    borderRadius: 6,
  },
  cbmSegmentText: {
    fontSize: 10.5,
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
    marginBottom: 10,
  },
  plSuggestHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  plSuggestTitle: {
    fontSize: 11.5,
    fontWeight: '700',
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
  },
  plMatchSub: {
    fontSize: 10,
    marginTop: 1,
  },
  plMatchCbm: {
    fontSize: 12,
    fontWeight: '700',
  },
  subTabsBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderBottomWidth: 1,
  },
  subTabPill: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  subTabPillText: {
    fontSize: 12,
    fontWeight: '700',
  },
  exportGroupBlock: {
    paddingVertical: 12,
    gap: 10,
  },
  exportGroupHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  exportModeBtnsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  exportModePill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
  },
  exportModePillText: {
    fontSize: 12,
    fontWeight: '700',
  },
});

