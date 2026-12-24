import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Dimensions,
  FlatList,
  Image,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as ImagePicker from 'expo-image-picker';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { useAppTheme } from '../../theme/ThemeContext';
import { AppButton, showToast } from '../../common/components';
import { itemService } from '../../api/itemService';
import apiClient, { resolveMediaUrl } from '../../api/apiClient';

const STORAGE_KEY = '@item_lens_active_job';
const SCREEN_W = Dimensions.get('window').width;
const CARD_IMG_W = SCREEN_W - 32; // 16px horizontal padding each side

function extractItemImages(item) {
  const urls = [];
  const seen = new Set();
  const push = (raw) => {
    const u = typeof raw === 'string' ? raw.trim() : raw?.url?.trim?.();
    if (!u || seen.has(u)) return;
    seen.add(u);
    urls.push(u);
  };
  let parsed = item?.ItemImages;
  if (typeof parsed === 'string') {
    try {
      parsed = JSON.parse(parsed);
    } catch {
      parsed = [];
    }
  }
  if (Array.isArray(parsed)) {
    const primary = parsed.find((x) => typeof x === 'object' && x?.isPrimary);
    if (primary) push(primary);
    parsed.forEach(push);
  }
  if (item?.ImageUrl) push(item.ImageUrl);
  return urls;
}

function calculateLandedPrice(item) {
  const mrp = Number(item?.MRP || 0);
  if (!Number.isFinite(mrp) || mrp <= 0) return 0;
  const pricePolicy = String(item?.Factory?.PricePolicy || item?.PricePolicy || 'MRP');
  const isNetPrice = pricePolicy === 'Net Price';
  const rawMargin = Number(item?.Factory?.MarginPercent ?? item?.MarginPercent ?? 0);
  const marginPct = Number.isFinite(rawMargin) && rawMargin > 0 && rawMargin < 100 ? rawMargin : 0;
  const rawDisc =
    item?.Factory?.CustomerDiscountPercent ??
    item?.CustomerDiscountPercent ??
    0;
  const customerDiscountPercent =
    isNetPrice || !Number.isFinite(Number(rawDisc))
      ? 0
      : Math.max(0, Math.min(100, Number(rawDisc)));

  // Net Price uses gross margin (MRP / (1 - MarginPercent / 100)), matching OrderForm.js 1:1
  const discountedBase = isNetPrice
    ? (marginPct > 0 ? Math.round((mrp / (1 - marginPct / 100)) * 100) / 100 : Math.round(mrp * 100) / 100)
    : Math.round(mrp * (1 - customerDiscountPercent / 100) * 100) / 100;
  const logistics = Math.round(discountedBase * 0.25 * 100) / 100;
  const service = Math.round(discountedBase * 0.05 * 100) / 100;
  return Math.round((discountedBase + logistics + service) * 100) / 100;
}

function formatMoney(val) {
  const num = Number(val || 0);
  if (!Number.isFinite(num) || num <= 0) return '—';
  return `¥ ${num.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function formatInrMoney(val) {
  const num = Number(val || 0);
  if (!Number.isFinite(num) || num <= 0) return null;
  return `₹ ${num.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function formatDimension(dim) {
  if (!dim) return '—';
  const clean = String(dim).trim().replace(/\s*[*xX×]\s*/g, ' × ');
  if (/mm$/i.test(clean)) return clean;
  return `${clean} mm`;
}

function dedupeItemLensResults(items) {
  if (!Array.isArray(items) || items.length === 0) return [];
  const seen = new Set();
  const out = [];
  for (const item of items) {
    const mrpNum = Number(item?.MRP);
    // Strict rule: never display items with 0 or missing unit price (MRP)
    if (!Number.isFinite(mrpNum) || mrpNum <= 0) continue;

    const factoryKey = String(
      item?.FactoryId || item?.Factory?.FactoryId || item?.Factory?.FactoryName || item?.FactoryName || ''
    )
      .trim()
      .toUpperCase();
    const dimKey = String(item?.Dimension || '')
      .trim()
      .toLowerCase()
      .replace(/\s*mm\s*$/i, '')
      .replace(/\s*[*xX×]\s*/g, 'x')
      .replace(/\s+/g, '');
    // Strict rule: never display items without a valid dimension
    if (!dimKey || !/\d/.test(dimKey)) continue;
    const priceKey = mrpNum.toFixed(2);
    const key = `${factoryKey}|${dimKey}|${priceKey}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}

function ItemLensCard({ item, onZoomImages, onOpenDetail, cnyToInrRate = null }) {
  const { colors, typography } = useAppTheme();
  const [activeIdx, setActiveIdx] = useState(0);

  const resolvedImages = useMemo(
    () => extractItemImages(item).map((u) => resolveMediaUrl(u)).filter(Boolean),
    [item]
  );

  const factoryName = item?.Factory?.FactoryName || item?.FactoryName || '—';
  const mrp = Number(item?.MRP || 0);
  const landedPrice = calculateLandedPrice(item);

  const handleMomentumEnd = (e) => {
    const offsetX = e.nativeEvent.contentOffset.x || 0;
    const idx = Math.round(offsetX / CARD_IMG_W);
    if (idx >= 0 && idx < resolvedImages.length) {
      setActiveIdx(idx);
    }
  };

  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: colors.card,
          borderColor: colors.border,
        },
      ]}
    >
      {/* Top Swipeable Product Image Carousel */}
      <View style={[styles.imageWrap, { backgroundColor: colors.surfaceSecondary }]}>
        {resolvedImages.length > 0 ? (
          <ScrollView
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            decelerationRate="fast"
            onMomentumScrollEnd={handleMomentumEnd}
            style={{ width: CARD_IMG_W, height: 248 }}
          >
            {resolvedImages.map((uri, idx) => (
              <TouchableOpacity
                key={`${uri}-${idx}`}
                activeOpacity={0.95}
                onPress={() => onZoomImages(resolvedImages, idx)}
                style={{ width: CARD_IMG_W, height: 248, alignItems: 'center', justifyContent: 'center' }}
              >
                <Image
                  source={{ uri }}
                  style={styles.heroImage}
                  resizeMode="contain"
                />
              </TouchableOpacity>
            ))}
          </ScrollView>
        ) : (
          <View style={styles.emptyImage}>
            <MaterialCommunityIcons name="image-outline" size={38} color={colors.textTertiary} />
            <Text style={[styles.emptyImageTxt, { color: colors.textTertiary, fontFamily: typography.fontFamily }]}>
              No Image
            </Text>
          </View>
        )}
      </View>

      {/* Pagination Dots (when item has multiple photos) */}
      {resolvedImages.length > 1 ? (
        <View style={styles.dotsRow}>
          {resolvedImages.slice(0, 8).map((_, idx) => {
            const active = idx === activeIdx;
            return (
              <View
                key={idx}
                style={[
                  styles.dot,
                  {
                    width: active ? 18 : 6,
                    backgroundColor: active ? colors.text : colors.border,
                  },
                ]}
              />
            );
          })}
        </View>
      ) : null}

      {/* Clean Luxury Info Body (tap to open full item details bottom sheet) */}
      <TouchableOpacity
        activeOpacity={0.8}
        onPress={() => onOpenDetail?.(item)}
        style={styles.cardBody}
      >
        <View style={styles.brandRow}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.microLabel, { color: colors.textTertiary, fontFamily: typography.fontFamilySemiBold }]}>
              FACTORY
            </Text>
            <Text
              style={[styles.factoryTitle, { color: colors.text, fontFamily: typography.fontFamilyBold }]}
              numberOfLines={1}
            >
              {factoryName}
            </Text>
          </View>
          {item?.ItemCode ? (
            <View
              style={[
                styles.codePill,
                { backgroundColor: colors.surfaceSecondary, borderColor: colors.border },
              ]}
            >
              <Text
                style={[styles.codePillText, { color: colors.textSecondary, fontFamily: typography.fontFamilyMedium }]}
                numberOfLines={1}
              >
                {item.ItemCode}
              </Text>
            </View>
          ) : null}
        </View>

        <Text
          style={[styles.itemName, { color: colors.text, fontFamily: typography.fontFamilySemiBold }]}
          numberOfLines={2}
        >
          {item?.ItemName || 'Unnamed Item'}
        </Text>

        <View style={styles.dimRow}>
          <MaterialCommunityIcons name="ruler" size={14} color={colors.textTertiary} />
          <Text
            style={[styles.dimText, { color: colors.textSecondary, fontFamily: typography.fontFamily }]}
            numberOfLines={1}
          >
            {formatDimension(item?.Dimension)}
          </Text>
        </View>

        <View style={[styles.priceDivider, { backgroundColor: colors.border }]} />

        <View style={styles.priceRow}>
          <View style={styles.priceCol}>
            <Text style={[styles.microLabel, { color: colors.textTertiary, fontFamily: typography.fontFamilySemiBold }]}>
              MRP
            </Text>
            <Text style={[styles.mrpVal, { color: colors.textSecondary, fontFamily: typography.fontFamilySemiBold }]}>
              {formatMoney(mrp)}
            </Text>
            {cnyToInrRate > 0 && String(item?.Factory?.Currency || 'CNY').toUpperCase() !== 'INR' && mrp > 0 ? (
              <Text style={[styles.inrSubVal, { color: colors.textTertiary, fontFamily: typography.fontFamilyMedium }]}>
                {formatInrMoney(Math.round(mrp * cnyToInrRate * 100) / 100)}
              </Text>
            ) : null}
          </View>
          <View style={[styles.priceCol, { alignItems: 'flex-end' }]}>
            <Text style={[styles.microLabel, { color: colors.primary, fontFamily: typography.fontFamilySemiBold }]}>
              LANDED PRICE
            </Text>
            <Text style={[styles.landedVal, { color: colors.text, fontFamily: typography.fontFamilyBold }]}>
              {formatMoney(landedPrice)}
            </Text>
            {cnyToInrRate > 0 && String(item?.Factory?.Currency || 'CNY').toUpperCase() !== 'INR' && landedPrice > 0 ? (
              <Text style={[styles.inrLandedSubVal, { color: colors.primary, fontFamily: typography.fontFamilySemiBold }]}>
                {formatInrMoney(Math.round(landedPrice * cnyToInrRate * 100) / 100)}
              </Text>
            ) : null}
          </View>
        </View>
      </TouchableOpacity>
    </View>
  );
}

export default function ItemLensScreen() {
  const { colors, typography } = useAppTheme();
  const insets = useSafeAreaInsets();
  const [jobId, setJobId] = useState(null);
  const [jobStatus, setJobStatus] = useState(null); // Pending | Running | Succeeded | Failed
  const [jobProgress, setJobProgress] = useState('');
  const [jobError, setJobError] = useState('');
  const [queryPreviewUri, setQueryPreviewUri] = useState(null);
  const [fileName, setFileName] = useState('');
  const [results, setResults] = useState([]);
  const [uploading, setUploading] = useState(false);
  const [zoomState, setZoomState] = useState(null); // { images, index }
  const [detailItem, setDetailItem] = useState(null);
  const [cnyToInrRate, setCnyToInrRate] = useState(null);
  const pollRef = useRef(null);

  // Fetch live Yahoo Finance CNY -> INR daily market rate (same source as Cash Flow / Forex)
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await apiClient.get('/currencies/live-rate');
        const r = Number(res?.data?.data?.rate ?? res?.data?.rate);
        if (active && Number.isFinite(r) && r > 0) {
          setCnyToInrRate(r);
          return;
        }
      } catch (_) {}
      try {
        const res = await apiClient.get('/reports/forex/summary');
        const d = res?.data?.data || res?.data;
        const r = Number(d?.liveRate?.rate || d?.currentMarketRate);
        if (active && Number.isFinite(r) && r > 0) {
          setCnyToInrRate(r);
        }
      } catch (_) {}
    })();
    return () => {
      active = false;
    };
  }, []);

  const stopPolling = useCallback(() => {
    if (pollRef.current) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
  }, []);

  const persistState = useCallback(async (patch) => {
    try {
      if (!patch) {
        await AsyncStorage.removeItem(STORAGE_KEY);
      } else {
        await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(patch));
      }
    } catch {
      // Non-fatal
    }
  }, []);

  const pollJob = useCallback(
    async (activeJobId) => {
      try {
        const res = await itemService.getVisualSearchJob(activeJobId);
        const job = res?.data || res;
        if (!job) return;
        const st = job.Status;
        setJobStatus(st);
        setJobProgress(job.Progress || '');
        if (job.ImageUrl) {
          setQueryPreviewUri(resolveMediaUrl(job.ImageUrl));
        }
        if (st === 'Succeeded') {
          stopPolling();
          const list = Array.isArray(job.Results)
            ? job.Results
            : Array.isArray(job.Result?.results)
              ? job.Result.results
              : Array.isArray(job.Result)
                ? job.Result
                : [];
          setResults(list);
          setJobError('');
        } else if (st === 'Failed' || st === 'Cancelled') {
          stopPolling();
          setJobError(job.LastError || job.Error || 'Visual search failed. Please try again.');
        }
      } catch (err) {
        if (err?.response?.status === 404) {
          stopPolling();
          await persistState(null);
          setJobId(null);
          setJobStatus(null);
        }
      }
    },
    [stopPolling, persistState]
  );

  // Restore any active/completed background job on mount
  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const raw = await AsyncStorage.getItem(STORAGE_KEY);
        if (!raw || !mounted) return;
        const saved = JSON.parse(raw);
        if (saved?.jobId) {
          setJobId(saved.jobId);
          setFileName(saved.fileName || 'Uploaded Photo');
          if (saved.previewUri) setQueryPreviewUri(saved.previewUri);
          setJobStatus('Running');
          await pollJob(saved.jobId);
        }
      } catch {
        // Ignore corrupt storage
      }
    })();
    return () => {
      mounted = false;
      stopPolling();
    };
  }, [pollJob, stopPolling]);

  // Poll while job is active
  useEffect(() => {
    stopPolling();
    if (jobId && (jobStatus === 'Queued' || jobStatus === 'Pending' || jobStatus === 'Running')) {
      pollRef.current = setInterval(() => {
        pollJob(jobId);
      }, 2000);
    }
    return stopPolling;
  }, [jobId, jobStatus, pollJob, stopPolling]);

  const startSearchWithAsset = async (asset) => {
    if (!asset?.uri) return;
    stopPolling();
    setUploading(true);
    setResults([]);
    setJobError('');
    const name = asset.fileName || `photo_${Date.now()}.jpg`;
    setFileName(name);
    setQueryPreviewUri(asset.uri);
    setJobStatus('Pending');
    setJobProgress('Uploading photo…');

    try {
      const res = await itemService.startVisualSearchAsync(
        asset,
        name,
        asset.mimeType || 'image/jpeg',
        { threshold: 60, limit: 24 }
      );
      const data = res?.data || res;
      const nextJobId = data?.JobId;
      if (!nextJobId) throw new Error(res?.message || 'Could not start search');
      const serverPreview = data?.ImageUrl ? resolveMediaUrl(data.ImageUrl) : asset.uri;
      setJobId(nextJobId);
      setJobStatus(data?.Status || 'Queued');
      setJobProgress('Scanning Item Master…');
      setQueryPreviewUri(serverPreview);
      await persistState({ jobId: nextJobId, fileName: name, previewUri: serverPreview });
      pollJob(nextJobId);
    } catch (err) {
      setJobStatus('Failed');
      const msg = err?.response?.data?.message || err?.message || 'Could not start visual search';
      setJobError(msg);
      showToast.error(msg);
    } finally {
      setUploading(false);
    }
  };

  const handlePickCamera = async () => {
    try {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) {
        Alert.alert('Permission Required', 'Camera permission is needed to capture a photo.');
        return;
      }
      const res = await ImagePicker.launchCameraAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        quality: 0.85,
      });
      if (!res.canceled && res.assets?.[0]) {
        await startSearchWithAsset(res.assets[0]);
      }
    } catch (err) {
      showToast.error(err?.message || 'Could not open camera');
    }
  };

  const handlePickGallery = async () => {
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        Alert.alert('Permission Required', 'Gallery permission is needed to choose a photo.');
        return;
      }
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        quality: 0.85,
      });
      if (!res.canceled && res.assets?.[0]) {
        await startSearchWithAsset(res.assets[0]);
      }
    } catch (err) {
      showToast.error(err?.message || 'Could not open gallery');
    }
  };

  const handleClear = async () => {
    stopPolling();
    setJobId(null);
    setJobStatus(null);
    setJobProgress('');
    setJobError('');
    setQueryPreviewUri(null);
    setFileName('');
    setResults([]);
    await persistState(null);
  };

  const hasActiveQuery = Boolean(jobId || queryPreviewUri);
  const isRunning = uploading || jobStatus === 'Queued' || jobStatus === 'Pending' || jobStatus === 'Running';
  const displayResults = useMemo(() => {
    const sorted = [...(results || [])].sort((a, b) => {
      const simDiff = Number(b.Similarity || 0) - Number(a.Similarity || 0);
      if (Math.abs(simDiff) > 0.001) return simDiff;
      return Number(a.MRP || 0) - Number(b.MRP || 0);
    });
    return dedupeItemLensResults(sorted);
  }, [results]);

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      {!hasActiveQuery ? (
        <View style={styles.emptyWrap}>
          <View style={[styles.uploadCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <View style={[styles.iconCircle, { backgroundColor: colors.primaryLight, borderColor: colors.border }]}>
              <MaterialCommunityIcons name="camera-iris" size={34} color={colors.primary} />
            </View>
            <Text style={[styles.emptyTitle, { color: colors.text, fontFamily: typography.fontFamilyBold }]}>
              Item Lens
            </Text>
            <Text style={[styles.emptySub, { color: colors.textSecondary, fontFamily: typography.fontFamily }]}>
              Take a photo or choose from your gallery to find matching items and landed prices.
            </Text>

            <View style={styles.uploadBtnCol}>
              <AppButton
                title="Take Photo"
                variant="primary"
                icon="camera-outline"
                onPress={handlePickCamera}
                style={{ width: '100%' }}
              />
              <AppButton
                title="Choose from Gallery"
                variant="outline"
                icon="image-outline"
                onPress={handlePickGallery}
                style={{ width: '100%' }}
              />
            </View>
          </View>
        </View>
      ) : (
        <>
          {/* Compact Query Bar */}
          <View style={[styles.queryBar, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}>
            <View style={styles.queryLeft}>
              {queryPreviewUri ? (
                <TouchableOpacity
                  activeOpacity={0.85}
                  onPress={() => setZoomState({ images: [queryPreviewUri], index: 0 })}
                >
                  <Image
                    source={{ uri: queryPreviewUri }}
                    style={[styles.queryThumb, { borderColor: colors.border }]}
                  />
                </TouchableOpacity>
              ) : null}
              <View style={{ flex: 1 }}>
                <Text
                  style={[styles.queryName, { color: colors.text, fontFamily: typography.fontFamilySemiBold }]}
                  numberOfLines={1}
                >
                  {fileName || 'Uploaded Photo'}
                </Text>
                <Text
                  style={[styles.queryStatus, { color: isRunning ? colors.primary : colors.textSecondary, fontFamily: typography.fontFamily }]}
                  numberOfLines={1}
                >
                  {isRunning
                    ? jobProgress || 'Searching in background…'
                    : jobStatus === 'Failed'
                      ? 'Search failed'
                      : `${displayResults.length} matched`}
                </Text>
              </View>
            </View>

            <View style={styles.queryActions}>
              <TouchableOpacity
                onPress={handlePickCamera}
                disabled={uploading}
                style={[styles.smallIconBtn, { backgroundColor: colors.primaryLight, borderColor: colors.primary }]}
              >
                <Ionicons name="camera-outline" size={18} color={colors.primary} />
              </TouchableOpacity>
              <TouchableOpacity
                onPress={handlePickGallery}
                disabled={uploading}
                style={[styles.smallIconBtn, { backgroundColor: colors.surfaceSecondary, borderColor: colors.border }]}
              >
                <Ionicons name="images-outline" size={18} color={colors.text} />
              </TouchableOpacity>
              <TouchableOpacity
                onPress={handleClear}
                style={[styles.smallIconBtn, { backgroundColor: colors.surfaceSecondary, borderColor: colors.border }]}
              >
                <Ionicons name="close" size={18} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>
          </View>

          {isRunning ? (
            <View style={styles.centerState}>
              <ActivityIndicator size="large" color={colors.primary} />
              <Text style={[styles.stateTitle, { color: colors.text, fontFamily: typography.fontFamilySemiBold }]}>
                {jobProgress || 'Analyzing photo…'}
              </Text>
            </View>
          ) : jobStatus === 'Failed' ? (
            <View style={styles.centerState}>
              <Ionicons name="alert-circle-outline" size={40} color={colors.error} />
              <Text style={[styles.stateTitle, { color: colors.text, fontFamily: typography.fontFamilySemiBold }]}>
                {jobError || 'Search failed'}
              </Text>
              <AppButton title="Try Another Photo" variant="primary" onPress={handlePickGallery} />
            </View>
          ) : displayResults.length === 0 ? (
            <View style={styles.centerState}>
              <MaterialCommunityIcons name="image-search-outline" size={42} color={colors.textTertiary} />
              <Text style={[styles.stateTitle, { color: colors.text, fontFamily: typography.fontFamilySemiBold }]}>
                No matching items found
              </Text>
              <Text style={[styles.stateSub, { color: colors.textSecondary, fontFamily: typography.fontFamily }]}>
                Try uploading a clearer photo of the furniture piece.
              </Text>
            </View>
          ) : (
            <FlatList
              data={displayResults}
              keyExtractor={(item, idx) => String(item.ItemId || item.ItemCode || idx)}
              contentContainerStyle={styles.listContent}
              renderItem={({ item }) => (
                <ItemLensCard
                  item={item}
                  onZoomImages={(images, index) => setZoomState({ images, index })}
                  onOpenDetail={(it) => setDetailItem(it)}
                  cnyToInrRate={cnyToInrRate}
                />
              )}
            />
          )}
        </>
      )}

      {/* Bottom Sheet Item Details Modal */}
      <Modal
        visible={Boolean(detailItem)}
        transparent
        statusBarTranslucent
        navigationBarTranslucent
        animationType="slide"
        onRequestClose={() => setDetailItem(null)}
      >
        <View style={[styles.sheetBackdrop, { backgroundColor: colors.backdropDark || 'rgba(0,0,0,0.5)' }]}>
          <TouchableOpacity
            style={StyleSheet.absoluteFill}
            activeOpacity={1}
            onPress={() => setDetailItem(null)}
          />
          {detailItem ? (() => {
            const imgs = extractItemImages(detailItem).map((u) => resolveMediaUrl(u)).filter(Boolean);
            const facName = detailItem?.Factory?.FactoryName || detailItem?.FactoryName || '—';
            const mrpVal = Number(detailItem?.MRP || 0);
            const landedVal = calculateLandedPrice(detailItem);
            const specs = [
              { label: 'Factory', value: facName },
              { label: 'Item Code', value: detailItem.ItemCode || '—' },
              { label: 'Model No.', value: detailItem.ModelNo || '—' },
              { label: 'Category', value: detailItem.Category || '—' },
              { label: 'Dimension', value: formatDimension(detailItem.Dimension) },
              { label: 'Material', value: detailItem.Material || '—' },
              { label: 'Color / Finish', value: detailItem.ColorFinish || '—' },
              { label: 'CBM', value: detailItem.CBM ? `${detailItem.CBM} m³` : '—' },
              { label: 'Net Weight', value: detailItem.NetWeight ? `${detailItem.NetWeight} kg` : '—' },
              { label: 'Gross Weight', value: detailItem.GrossWeight ? `${detailItem.GrossWeight} kg` : '—' },
              { label: 'HSN / SAC', value: detailItem.HSNSACCode || '—' },
            ];
            return (
              <View
                style={[
                  styles.detailSheet,
                  {
                    backgroundColor: colors.surface,
                    borderColor: colors.border,
                    paddingBottom: Math.max(24, insets.bottom + 16),
                  },
                ]}
              >
                <View style={styles.sheetHandleWrap}>
                  <View style={[styles.sheetHandle, { backgroundColor: colors.border }]} />
                </View>

                <View style={[styles.sheetHeader, { borderBottomColor: colors.border }]}>
                  <View style={{ flex: 1 }}>
                    <Text
                      style={[styles.sheetTitle, { color: colors.text, fontFamily: typography.fontFamilyBold }]}
                      numberOfLines={2}
                    >
                      {detailItem.ItemName || detailItem.ItemCode || 'Item Details'}
                    </Text>
                    <Text
                      style={[styles.sheetSub, { color: colors.textSecondary, fontFamily: typography.fontFamily }]}
                      numberOfLines={1}
                    >
                      {[facName, detailItem.ItemCode].filter(Boolean).join(' · ')}
                    </Text>
                  </View>
                  <TouchableOpacity
                    onPress={() => setDetailItem(null)}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  >
                    <Ionicons name="close" size={22} color={colors.textSecondary} />
                  </TouchableOpacity>
                </View>

                <ScrollView
                  showsVerticalScrollIndicator={false}
                  contentContainerStyle={styles.sheetScroll}
                >
                  {imgs.length > 0 ? (
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      contentContainerStyle={styles.sheetGallery}
                    >
                      {imgs.map((uri, idx) => (
                        <TouchableOpacity
                          key={`${uri}-${idx}`}
                          activeOpacity={0.88}
                          onPress={() => setZoomState({ images: imgs, index: idx })}
                          style={[
                            styles.sheetThumbWrap,
                            { backgroundColor: colors.surfaceSecondary, borderColor: colors.border },
                          ]}
                        >
                          <Image source={{ uri }} style={styles.sheetThumb} resizeMode="contain" />
                        </TouchableOpacity>
                      ))}
                    </ScrollView>
                  ) : null}

                  <View style={styles.sheetPriceGrid}>
                    <View
                      style={[
                        styles.sheetPriceBox,
                        { backgroundColor: colors.card, borderColor: colors.border },
                      ]}
                    >
                      <Text style={[styles.microLabel, { color: colors.textTertiary, fontFamily: typography.fontFamilySemiBold }]}>
                        MRP
                      </Text>
                      <Text style={[styles.sheetMrpVal, { color: colors.textSecondary, fontFamily: typography.fontFamilySemiBold }]}>
                        {formatMoney(mrpVal)}
                      </Text>
                      {cnyToInrRate > 0 && String(detailItem?.Factory?.Currency || 'CNY').toUpperCase() !== 'INR' && mrpVal > 0 ? (
                        <Text style={[styles.inrSubVal, { color: colors.textTertiary, fontFamily: typography.fontFamilyMedium }]}>
                          {formatInrMoney(Math.round(mrpVal * cnyToInrRate * 100) / 100)}
                        </Text>
                      ) : null}
                    </View>
                    <View
                      style={[
                        styles.sheetPriceBox,
                        { backgroundColor: colors.primaryLight, borderColor: colors.primary },
                      ]}
                    >
                      <Text style={[styles.microLabel, { color: colors.primary, fontFamily: typography.fontFamilySemiBold }]}>
                        LANDED PRICE
                      </Text>
                      <Text style={[styles.sheetLandedVal, { color: colors.text, fontFamily: typography.fontFamilyBold }]}>
                        {formatMoney(landedVal)}
                      </Text>
                      {cnyToInrRate > 0 && String(detailItem?.Factory?.Currency || 'CNY').toUpperCase() !== 'INR' && landedVal > 0 ? (
                        <Text style={[styles.inrLandedSubVal, { color: colors.primary, fontFamily: typography.fontFamilySemiBold }]}>
                          {formatInrMoney(Math.round(landedVal * cnyToInrRate * 100) / 100)}
                        </Text>
                      ) : null}
                    </View>
                  </View>

                  <View style={[styles.specCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
                    {specs.map((row, idx) => (
                      <View
                        key={row.label}
                        style={[
                          styles.specRow,
                          idx > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
                        ]}
                      >
                        <Text style={[styles.specLabel, { color: colors.textSecondary, fontFamily: typography.fontFamily }]}>
                          {row.label}
                        </Text>
                        <Text
                          style={[styles.specValue, { color: colors.text, fontFamily: typography.fontFamilyMedium }]}
                          numberOfLines={2}
                        >
                          {row.value}
                        </Text>
                      </View>
                    ))}
                  </View>

                  {detailItem.Description ? (
                    <View style={[styles.descCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
                      <Text style={[styles.microLabel, { color: colors.textTertiary, fontFamily: typography.fontFamilySemiBold }]}>
                        DESCRIPTION
                      </Text>
                      <Text style={[styles.descText, { color: colors.text, fontFamily: typography.fontFamily }]}>
                        {detailItem.Description}
                      </Text>
                    </View>
                  ) : null}
                </ScrollView>
              </View>
            );
          })() : null}
        </View>
      </Modal>

      {/* Full-screen Swipeable Zoom Modal */}
      <Modal
        visible={Boolean(zoomState)}
        transparent
        animationType="fade"
        onRequestClose={() => setZoomState(null)}
      >
        <View style={styles.zoomBackdrop}>
          <ScrollView
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            contentOffset={{ x: (zoomState?.index || 0) * SCREEN_W, y: 0 }}
          >
            {(zoomState?.images || []).map((uri, i) => (
              <View key={`${uri}-${i}`} style={styles.zoomPage}>
                <Image source={{ uri }} style={styles.zoomImg} resizeMode="contain" />
              </View>
            ))}
          </ScrollView>
          <TouchableOpacity style={styles.zoomClose} onPress={() => setZoomState(null)}>
            <Ionicons name="close" size={24} color="#FFFFFF" />
          </TouchableOpacity>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  emptyWrap: {
    flex: 1,
    justifyContent: 'center',
    padding: 20,
  },
  uploadCard: {
    borderRadius: 20,
    borderWidth: 1,
    padding: 24,
    alignItems: 'center',
    gap: 12,
  },
  iconCircle: {
    width: 68,
    height: 68,
    borderRadius: 34,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  emptyTitle: {
    fontSize: 20,
  },
  emptySub: {
    fontSize: 13.5,
    textAlign: 'center',
    lineHeight: 20,
    marginBottom: 8,
  },
  uploadBtnCol: {
    width: '100%',
    gap: 10,
  },
  queryBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 10,
  },
  queryLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minWidth: 0,
  },
  queryThumb: {
    width: 42,
    height: 42,
    borderRadius: 9,
    borderWidth: 1,
  },
  queryName: {
    fontSize: 13.5,
  },
  queryStatus: {
    fontSize: 12,
    marginTop: 2,
  },
  queryActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  smallIconBtn: {
    width: 34,
    height: 34,
    borderRadius: 9,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  centerState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 28,
    gap: 10,
  },
  stateTitle: {
    fontSize: 15,
    textAlign: 'center',
  },
  stateSub: {
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 19,
  },
  listContent: {
    padding: 16,
    gap: 16,
    paddingBottom: 32,
  },
  card: {
    borderRadius: 20,
    borderWidth: 1,
    overflow: 'hidden',
  },
  imageWrap: {
    width: '100%',
    height: 248,
    overflow: 'hidden',
  },
  heroImage: {
    width: '100%',
    height: '100%',
  },
  emptyImage: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  emptyImageTxt: {
    fontSize: 12,
  },
  dotsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingTop: 12,
    paddingBottom: 2,
  },
  dot: {
    height: 6,
    borderRadius: 3,
  },
  cardBody: {
    paddingHorizontal: 18,
    paddingTop: 14,
    paddingBottom: 18,
    gap: 8,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
  },
  microLabel: {
    fontSize: 10,
    letterSpacing: 1.1,
    textTransform: 'uppercase',
  },
  factoryTitle: {
    fontSize: 20,
    letterSpacing: 0.4,
    marginTop: 2,
  },
  codePill: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
    maxWidth: 145,
  },
  codePillText: {
    fontSize: 11.5,
  },
  itemName: {
    fontSize: 15,
    lineHeight: 21,
  },
  dimRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  dimText: {
    fontSize: 12.5,
  },
  priceDivider: {
    height: StyleSheet.hairlineWidth,
    marginVertical: 6,
  },
  priceRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: 12,
  },
  priceCol: {
    flex: 1,
  },
  mrpVal: {
    fontSize: 15,
    marginTop: 3,
  },
  landedVal: {
    fontSize: 21,
    marginTop: 2,
  },
  inrSubVal: {
    fontSize: 12,
    marginTop: 2,
  },
  inrLandedSubVal: {
    fontSize: 13.5,
    marginTop: 2,
  },
  zoomBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.92)',
    justifyContent: 'center',
  },
  zoomPage: {
    width: SCREEN_W,
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 16,
  },
  zoomImg: {
    width: '100%',
    height: '80%',
  },
  zoomClose: {
    position: 'absolute',
    top: 46,
    right: 20,
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(255,255,255,0.2)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetBackdrop: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  detailSheet: {
    maxHeight: '84%',
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    borderTopWidth: 1,
    paddingBottom: 22,
  },
  sheetHandleWrap: {
    alignItems: 'center',
    paddingTop: 10,
    paddingBottom: 4,
  },
  sheetHandle: {
    width: 40,
    height: 4,
    borderRadius: 2,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 12,
  },
  sheetTitle: {
    fontSize: 17,
    lineHeight: 22,
  },
  sheetSub: {
    fontSize: 12.5,
    marginTop: 2,
  },
  sheetScroll: {
    padding: 16,
    gap: 14,
    paddingBottom: 28,
  },
  sheetGallery: {
    gap: 10,
  },
  sheetThumbWrap: {
    width: 124,
    height: 124,
    borderRadius: 14,
    borderWidth: 1,
    overflow: 'hidden',
    padding: 6,
  },
  sheetThumb: {
    width: '100%',
    height: '100%',
  },
  sheetPriceGrid: {
    flexDirection: 'row',
    gap: 10,
  },
  sheetPriceBox: {
    flex: 1,
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  sheetMrpVal: {
    fontSize: 15,
    marginTop: 4,
  },
  sheetLandedVal: {
    fontSize: 18,
    marginTop: 4,
  },
  specCard: {
    borderRadius: 14,
    borderWidth: 1,
    overflow: 'hidden',
  },
  specRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 11,
    gap: 12,
  },
  specLabel: {
    fontSize: 13,
  },
  specValue: {
    fontSize: 13,
    flex: 1,
    textAlign: 'right',
  },
  descCard: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 14,
    gap: 6,
  },
  descText: {
    fontSize: 13,
    lineHeight: 20,
  },
});
