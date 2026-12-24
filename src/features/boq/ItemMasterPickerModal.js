import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  DeviceEventEmitter,
  FlatList,
  Modal,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Image as ExpoImage } from 'expo-image';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { useAppTheme } from '../../theme/ThemeContext';
import { AppButton, AppDropdownInput, AppTextInput, showToast } from '../../common/components';
import ImagePreviewModal from '../../common/components/ImagePreviewModal';
import { layoutPlanService } from '../../api/layoutPlanService';
import { resolveMediaUrl } from '../../api/apiClient';
import { formatAmountWithCurrency } from '../../utils/currencyHelper';

const SEARCH_DELAY_MS = 250;

const capital = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : '');
export const generateTempItemCode = () => `ITM-${Math.floor(100000 + Math.random() * 900000)}`;

/** Deduplicate items by (base model/code + canonical dimension + price) and hide MRP <= 0. */
const dedupeCatalogItems = (items = []) => {
  const byKey = new Map();
  for (const it of items) {
    if (!(Number(it?.MRP) > 0)) continue;
    const rawModel = String(it?.ModelNo || it?.ItemCode || '')
      .trim()
      .toUpperCase()
      .replace(/-\d+$/, '');
    const s = it?.Size || it?.ProductSize;
    const dimKey = s?.DiameterMm
      ? `D:${Math.round(s.DiameterMm)}xH:${Math.round(s.HeightMm || 0)}`
      : s && (s.LengthMm || s.WidthMm || s.HeightMm)
        ? `${Math.round(s.LengthMm || 0)}x${Math.round(s.WidthMm || 0)}x${Math.round(s.HeightMm || 0)}`
        : String(it?.Dimension || '').trim().toLowerCase().replace(/\s+/g, '');
    const priceKey = Number(it.MRP).toFixed(2);
    const key = rawModel ? `${rawModel}|${dimKey}|${priceKey}` : `id:${it?.ItemId}`;
    const prev = byKey.get(key);
    if (!prev || (!prev.ImageUrl && it.ImageUrl)) {
      byKey.set(key, it);
    }
  }
  return [...byKey.values()];
};

/** Format Item Master size 1:1 with Web ItemPicker.js. */
export const formatCatalogSizeText = (it) => {
  const s = it?.Size || it?.ProductSize;
  if (s && s.DiameterMm) {
    return `Ø${s.DiameterMm}${s.HeightMm ? ` × ${s.HeightMm} high` : ''} mm`;
  }
  if (s && s.LengthMm && s.WidthMm) {
    return `${[s.LengthMm, s.WidthMm, s.HeightMm].filter(Boolean).join(' × ')} mm`;
  }
  return s && s.HeightMm ? `Height ${s.HeightMm} mm only` : 'No size in Item Master';
};

/**
 * Shared Web-parity "Add furniture from the Item Master" modal (`MasterPicker.js` + `ItemPicker.js`).
 * Includes Factory filter, Min/Max MRP filters, "Can be bought as" suggestion pills,
 * and permission-gated "Not in the list? + Add it to the Item Master".
 */
export default function ItemMasterPickerModal({
  visible,
  onClose,
  onPick,
  title = 'Add furniture from the Item Master',
  hint = null,
  initialQuery = '',
  fallbackKind = '',
  suggestions = [],
  canCreateMaster = false,
  addedCount = 0,
  actionLabel = '+ Add',
}) {
  const { colors } = useAppTheme();
  const insets = useSafeAreaInsets();
  const navigation = useNavigation();

  const [q, setQ] = useState(initialQuery || '');
  const [factories, setFactories] = useState([]);
  const [factory, setFactory] = useState('');
  const [minPrice, setMinPrice] = useState('');
  const [maxPrice, setMaxPrice] = useState('');
  const [results, setResults] = useState(null);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState('');
  const [zoomItem, setZoomItem] = useState(null);
  const pendingCbIdRef = useRef(null);

  // Reset search & filters cleanly each time picker opens
  useEffect(() => {
    if (!visible) return;
    setQ(initialQuery || '');
    setFactory('');
    setMinPrice('');
    setMaxPrice('');
    setError('');
    setResults(null);
    setZoomItem(null);
  }, [visible, initialQuery]);

  // Fetch Item Master factories once when modal opens
  useEffect(() => {
    if (!visible || factories.length > 0) return;
    layoutPlanService
      .getRoomVizFactories()
      .then((list) => setFactories(Array.isArray(list) ? list : []))
      .catch(() => {});
  }, [visible, factories.length]);

  // Debounced search matching Web ItemPicker.js parameters
  useEffect(() => {
    if (!visible) return undefined;
    let stale = false;
    setSearching(true);
    const timer = setTimeout(async () => {
      try {
        const list = await layoutPlanService.searchRoomVizItems(q.trim(), {
          factory: factory || undefined,
          min: minPrice.trim() ? Number(minPrice.trim()) : undefined,
          max: maxPrice.trim() ? Number(maxPrice.trim()) : undefined,
        });
        if (!stale) {
          setError('');
          setResults(Array.isArray(list) ? dedupeCatalogItems(list) : []);
        }
      } catch {
        if (!stale) {
          setError('Could not load the Item Master. Try again.');
          setResults([]);
        }
      } finally {
        if (!stale) setSearching(false);
      }
    }, SEARCH_DELAY_MS);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [visible, q, factory, minPrice, maxPrice]);

  const factoryOptions = useMemo(
    () =>
      factories.map((f) => ({
        value: String(f.FactoryId),
        label: f.FactoryName,
      })),
    [factories]
  );

  const uniqueSuggestions = useMemo(
    () => [...new Set((suggestions || []).filter(Boolean))].slice(0, 8),
    [suggestions]
  );

  useEffect(() => {
    const sub = DeviceEventEmitter.addListener('boq:itemCreated', ({ callbackId, item }) => {
      if (!callbackId || callbackId !== pendingCbIdRef.current) return;
      pendingCbIdRef.current = null;
      if (item) {
        onPick?.(item);
        showToast.success('Added to the Item Master and to the plan.');
      }
    });
    return () => sub.remove();
  }, [onPick]);

  const openQuickCreate = () => {
    const seedName = capital(q.trim() || fallbackKind || '');
    const cbId = `boq_picker_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    pendingCbIdRef.current = cbId;
    onClose?.();
    navigation.navigate('BOQItemForm', {
      initialDraft: {
        ItemCode: generateTempItemCode(),
        ItemName: seedName,
      },
      callbackId: cbId,
    });
  };

  return (
    <>
      <Modal
        visible={Boolean(visible)}
        transparent
        statusBarTranslucent
        animationType="slide"
        onRequestClose={onClose}
      >
        <View style={[styles.backdrop, { backgroundColor: colors.backdrop }]}>
          <View
            style={[
              styles.sheet,
              {
                backgroundColor: colors.surface,
                borderColor: colors.border,
                paddingBottom: Math.max(insets.bottom, 12) + 4,
              },
            ]}
          >
            {/* Header */}
            <View style={[styles.header, { borderBottomColor: colors.border }]}>
              <Text style={[styles.title, { color: colors.text }]} numberOfLines={1}>
                {title}
              </Text>
              <TouchableOpacity
                onPress={onClose}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <Ionicons name="close" size={22} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            {/* Controls block: hint + search + Factory / Min / Max + Can be bought as pills */}
            <View style={styles.controls}>
              {hint ? (
                <Text style={[styles.hintTxt, { color: colors.textSecondary }]}>{hint}</Text>
              ) : null}

              <AppTextInput
                compact
                value={q}
                onChangeText={setQ}
                placeholder="Search by name or code"
                icon="magnify"
                rightAccessory={
                  q ? (
                    <TouchableOpacity
                      onPress={() => setQ('')}
                      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    >
                      <MaterialCommunityIcons
                        name="close-circle"
                        size={17}
                        color={colors.textTertiary}
                      />
                    </TouchableOpacity>
                  ) : null
                }
              />

              <View style={styles.filterRow}>
                <View style={styles.factoryCol}>
                  <AppDropdownInput
                    compact
                    allowClear
                    placeholder="Factory"
                    value={factory}
                    options={factoryOptions}
                    onSelect={(v) => setFactory(v || '')}
                  />
                </View>
                <View style={styles.priceCol}>
                  <AppTextInput
                    compact
                    value={minPrice}
                    onChangeText={(txt) => setMinPrice(txt.replace(/[^0-9.]/g, ''))}
                    placeholder="Min price"
                    keyboardType="numeric"
                  />
                </View>
                <View style={styles.priceCol}>
                  <AppTextInput
                    compact
                    value={maxPrice}
                    onChangeText={(txt) => setMaxPrice(txt.replace(/[^0-9.]/g, ''))}
                    placeholder="Max price"
                    keyboardType="numeric"
                  />
                </View>
              </View>

              {uniqueSuggestions.length > 0 ? (
                <View style={styles.pillsRow}>
                  <Text style={[styles.pillsLabel, { color: colors.textSecondary }]}>
                    Can be bought as
                  </Text>
                  {uniqueSuggestions.map((name) => {
                    const active = name.toLowerCase() === q.trim().toLowerCase();
                    return (
                      <TouchableOpacity
                        key={name}
                        onPress={() => setQ(name)}
                        activeOpacity={0.75}
                        style={[
                          styles.pill,
                          {
                            backgroundColor: active ? colors.primaryLight : colors.surfaceSecondary,
                            borderColor: active ? colors.primary : colors.border,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.pillTxt,
                            { color: active ? colors.primary : colors.textSecondary },
                          ]}
                        >
                          {name}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              ) : null}
            </View>

            {/* Results List */}
            {error ? (
              <View style={styles.centerBox}>
                <Text style={[styles.errorTxt, { color: colors.error }]}>{error}</Text>
              </View>
            ) : searching && !results ? (
              <View style={styles.centerBox}>
                <ActivityIndicator size="small" color={colors.primary} />
              </View>
            ) : (
              <FlatList
                data={results || []}
                keyExtractor={(it) => String(it.ItemId)}
                style={styles.list}
                contentContainerStyle={styles.listContent}
                keyboardShouldPersistTaps="handled"
                ListEmptyComponent={
                  searching ? (
                    <ActivityIndicator style={{ marginVertical: 20 }} color={colors.primary} />
                  ) : (
                    <Text style={[styles.emptyTxt, { color: colors.textSecondary }]}>
                      No item found
                    </Text>
                  )
                }
                renderItem={({ item: m }) => {
                  const hasPrice = Number(m.MRP) > 0;
                  const priceLabel = hasPrice
                    ? formatAmountWithCurrency(m.MRP, m.Currency || 'CNY', 2)
                    : 'No price';
                  return (
                    <View
                      style={[
                        styles.row,
                        { backgroundColor: colors.surfaceSecondary, borderColor: colors.border },
                      ]}
                    >
                      {m.ImageUrl ? (
                        <TouchableOpacity
                          activeOpacity={0.8}
                          onPress={() =>
                            setZoomItem({
                              imageUrl: m.ImageUrl,
                              title: m.ItemCode || m.ItemName || '',
                              subtitle: [m.ItemName, formatCatalogSizeText(m)].filter(Boolean).join(' · '),
                            })
                          }
                        >
                          <ExpoImage
                            source={{ uri: resolveMediaUrl(m.ImageUrl) }}
                            style={[styles.thumb, { borderColor: colors.border }]}
                            contentFit="cover"
                          />
                        </TouchableOpacity>
                      ) : (
                        <View
                          style={[
                            styles.thumb,
                            styles.thumbEmpty,
                            {
                              backgroundColor: colors.card,
                              borderColor: colors.border,
                            },
                          ]}
                        >
                          <Ionicons name="cube-outline" size={18} color={colors.textTertiary} />
                        </View>
                      )}
                      <View style={styles.rowInfo}>
                        <Text style={[styles.rowName, { color: colors.text }]} numberOfLines={1}>
                          {m.ItemName || m.ItemCode}
                        </Text>
                        <Text
                          style={[styles.rowMeta, { color: colors.textSecondary }]}
                          numberOfLines={1}
                        >
                          {[m.ItemCode, formatCatalogSizeText(m)].filter(Boolean).join(' · ')}
                        </Text>
                        {m.FactoryName ? (
                          <Text
                            style={[styles.rowMeta, { color: colors.textTertiary }]}
                            numberOfLines={1}
                          >
                            {m.FactoryName}
                          </Text>
                        ) : null}
                      </View>
                      <View style={styles.rowRight}>
                        <Text
                          style={[
                            styles.priceTxt,
                            { color: hasPrice ? colors.text : colors.textTertiary },
                          ]}
                          numberOfLines={1}
                        >
                          {priceLabel}
                        </Text>
                        <TouchableOpacity
                          activeOpacity={0.8}
                          style={[styles.addBtn, { backgroundColor: colors.primary }]}
                          onPress={() => onPick?.(m)}
                        >
                          <Text style={[styles.addBtnTxt, { color: colors.activeNavText }]}>
                            {actionLabel}
                          </Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  );
                }}
              />
            )}

            {/* Footer: "Not in the list? + Add it to the Item Master" + status line */}
            <View style={[styles.footer, { borderTopColor: colors.border }]}>
              {canCreateMaster ? (
                <View style={styles.createRow}>
                  <Text style={[styles.createPrompt, { color: colors.textSecondary }]}>
                    Not in the list?
                  </Text>
                  <AppButton
                    size="small"
                    variant="outline"
                    icon="plus"
                    title="Add it to the Item Master"
                    onPress={openQuickCreate}
                  />
                </View>
              ) : null}

              {(results && results.length >= 50) || addedCount > 0 ? (
                <View style={styles.metaFooterRow}>
                  <Text style={[styles.footerHint, { color: colors.textTertiary }]}>
                    {results && results.length >= 50
                      ? 'Showing the first 50. Search to find more.'
                      : ''}
                  </Text>
                  {addedCount > 0 ? (
                    <Text style={[styles.footerHint, { color: colors.textSecondary }]}>
                      {addedCount} in the room
                    </Text>
                  ) : null}
                </View>
              ) : null}
            </View>
          </View>
        </View>
      </Modal>

      <ImagePreviewModal
        visible={Boolean(zoomItem)}
        onClose={() => setZoomItem(null)}
        imageUrl={zoomItem?.imageUrl || null}
        title={zoomItem?.title || ''}
        subtitle={zoomItem?.subtitle || ''}
      />
    </>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  sheet: {
    height: '86%',
    maxHeight: '90%',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderTopWidth: 1,
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 13,
    borderBottomWidth: 1,
    gap: 10,
  },
  title: {
    fontSize: 16,
    fontWeight: '700',
    flex: 1,
  },
  controls: {
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 8,
    gap: 8,
  },
  hintTxt: {
    fontSize: 12.5,
    lineHeight: 17,
  },
  filterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  factoryCol: {
    flex: 1.5,
    minWidth: 0,
  },
  priceCol: {
    flex: 1,
    minWidth: 0,
  },
  pillsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
  },
  pillsLabel: {
    fontSize: 11.5,
    fontWeight: '600',
  },
  pill: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  pillTxt: {
    fontSize: 11.5,
    fontWeight: '600',
  },
  list: {
    flex: 1,
  },
  listContent: {
    paddingHorizontal: 14,
    paddingBottom: 14,
    gap: 8,
  },
  centerBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  emptyTxt: {
    textAlign: 'center',
    marginTop: 28,
    fontSize: 13,
  },
  errorTxt: {
    fontSize: 13,
    textAlign: 'center',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 10,
    borderRadius: 12,
    borderWidth: 1,
    gap: 10,
  },
  thumb: {
    width: 48,
    height: 48,
    borderRadius: 8,
    borderWidth: 1,
  },
  thumbEmpty: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowInfo: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  rowName: {
    fontSize: 13.5,
    fontWeight: '700',
  },
  rowMeta: {
    fontSize: 11.5,
  },
  rowRight: {
    alignItems: 'flex-end',
    gap: 5,
    flexShrink: 0,
  },
  priceTxt: {
    fontSize: 12,
    fontWeight: '700',
  },
  addBtn: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 8,
  },
  addBtnTxt: {
    fontSize: 12,
    fontWeight: '700',
  },
  footer: {
    paddingHorizontal: 14,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: 6,
  },
  createRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  createPrompt: {
    fontSize: 12.5,
    fontWeight: '600',
  },
  metaFooterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  footerHint: {
    fontSize: 11,
  },
});
