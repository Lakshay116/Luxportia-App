import React, { useEffect, useMemo, useState, useLayoutEffect } from 'react';
import {
  View,
  Text,
  FlatList,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
  Modal,
  Pressable,
} from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAppTheme } from '../../theme/ThemeContext';
import {
  AppButton,
  AppTextInput,
  AppDropdownInput,
  showToast,
  showConfirm,
} from '../../common/components';
import ImagePreviewModal from '../../common/components/ImagePreviewModal';
import layoutPlanService from '../../api/layoutPlanService';
import { resolveMediaUrl } from '../../api/apiClient';
import {
  pickedOf,
  startQuantity,
  moreOptions,
  productNotes,
  lowestPrice,
  priceLines,
  filterByFactoryAndPrice,
  factoryNamesOf,
  moneyRound,
} from './matchUtils';

/**
 * Full-screen Mobile equivalent of Web's "More options" Side Drawer.
 * Supports searching the full Item Master, Brand/Price filters, image zoom preview,
 * adding items to the match table, and marking "Not the same".
 */
export default function BOQMoreOptionsScreen({ route, navigation }) {
  const { planId, group: initialGroup, disabled = false, replaceOption = null } = route.params || {};
  const { colors, typography } = useAppTheme();
  const insets = useSafeAreaInsets();

  const [group, setGroup] = useState(initialGroup);
  const [q, setQ] = useState('');
  const [found, setFound] = useState(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [factory, setFactory] = useState(null);
  const [minPrice, setMinPrice] = useState('');
  const [maxPrice, setMaxPrice] = useState('');
  const [showWeaker, setShowWeaker] = useState(false);
  const [addingId, setAddingId] = useState(null);
  const [zoomItem, setZoomItem] = useState(null);

  useLayoutEffect(() => {
    navigation.setOptions({
      title: replaceOption
        ? `Replace "${replaceOption.Name || replaceOption.ItemCode || 'item'}"`
        : group
          ? `More options · ${group.Kind}${group.Room?.Name ? ` (${group.Room.Name})` : ''}`
          : 'More options',
    });
  }, [navigation, group, replaceOption]);

  const list = useMemo(() => moreOptions(group), [group]);
  const { total } = useMemo(() => pickedOf(group), [group]);
  const words = q.trim();
  const searching = words.length >= 2;

  useEffect(() => {
    if (!searching) {
      setFound(null);
      setProblem('');
      return undefined;
    }
    let stale = false;
    setBusy(true);
    const timer = setTimeout(async () => {
      try {
        const rows = await layoutPlanService.searchMatches(planId, group.GroupKey, words);
        if (!stale) {
          setFound(rows);
          setProblem('');
        }
      } catch (err) {
        if (!stale) setProblem(err?.message || 'The search did not work');
      } finally {
        if (!stale) setBusy(false);
      }
    }, 350);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [searching, words, planId, group?.GroupKey]);

  const weaker = useMemo(() => list.filter((o) => o.Fit?.Band === 'Other'), [list]);
  const unfiltered = useMemo(
    () => (searching ? found || [] : showWeaker ? list : list.filter((o) => o.Fit?.Band !== 'Other')),
    [searching, found, showWeaker, list]
  );

  const parsedMin = minPrice.trim() !== '' && Number.isFinite(Number(minPrice)) ? Number(minPrice) : null;
  const parsedMax = maxPrice.trim() !== '' && Number.isFinite(Number(maxPrice)) ? Number(maxPrice) : null;
  const factories = factory ? [factory] : [];
  const filtering = Boolean(factory || parsedMin !== null || parsedMax !== null);

  const shown = useMemo(() => {
    const filtered = filterByFactoryAndPrice(unfiltered, {
      factories,
      min: parsedMin,
      max: parsedMax,
    });
    const byKey = new Map();
    for (const o of filtered) {
      const rawModel = String(o?.ModelNo || o?.ItemCode || '')
        .trim()
        .toUpperCase()
        .replace(/-\d+$/, '');
      const sm = o?.SizeMm;
      const dimKey =
        sm && (sm.L || sm.W || sm.H)
          ? `${Math.round(sm.L || 0)}x${Math.round(sm.W || 0)}x${Math.round(sm.H || 0)}`
          : String(o?.SizeText || '').trim().toLowerCase().replace(/\s+/g, '');
      const rawPrice = o?.Mrp ?? o?.UnitCustomerPrice;
      const priceKey =
        rawPrice === null || rawPrice === undefined ? 'null' : Number(rawPrice).toFixed(2);
      const key = rawModel ? `${rawModel}|${dimKey}|${priceKey}` : `id:${o?.ItemId}`;
      const prev = byKey.get(key);
      if (!prev || (!prev.ImageUrl && o.ImageUrl)) {
        byKey.set(key, o);
      }
    }
    return [...byKey.values()];
  }, [unfiltered, factories, parsedMin, parsedMax]);

  const factoryOptions = useMemo(
    () => factoryNamesOf([...list, ...(found || [])]).map((n) => ({ value: n, label: n })),
    [list, found]
  );

  const lowest = useMemo(
    () => lowestPrice(group, searching ? found || [] : []),
    [group, searching, found]
  );

  const handleAddToTable = async (option) => {
    if (disabled || addingId) return;
    setAddingId(option.ItemId);
    try {
      let picks;
      let nextQty;
      if (replaceOption) {
        const same = (a, b) => Number(a) === Number(b);
        const had = (group.Options || []).find((o) => same(o.ItemId, option.ItemId));
        const keep = (group.Options || [])
          .filter(
            (o) =>
              o.SelectedQuantity > 0 &&
              !same(o.ItemId, replaceOption.ItemId) &&
              !same(o.ItemId, option.ItemId)
          )
          .map((o) => ({ ItemId: o.ItemId, Quantity: o.SelectedQuantity }));
        nextQty = (replaceOption.SelectedQuantity || 1) + ((had && had.SelectedQuantity) || 0);
        picks = [...keep, { ItemId: option.ItemId, Quantity: nextQty }];
      } else {
        const others = (group.Options || [])
          .filter((o) => o.SelectedQuantity > 0 && o.ItemId !== option.ItemId)
          .map((o) => ({ ItemId: o.ItemId, Quantity: o.SelectedQuantity }));
        nextQty = startQuantity(group);
        picks = [...others, { ItemId: option.ItemId, Quantity: nextQty }];
      }

      await layoutPlanService.setSelection(planId, {
        GroupKey: group.GroupKey,
        Picks: picks,
      });
      showToast.success(
        replaceOption
          ? `${replaceOption.Name || 'Item'} replaced with ${option.Name || option.ItemCode}`
          : `${option.Name || option.ItemCode} added to table`
      );
      if (replaceOption) {
        navigation.goBack();
        return;
      }
      // Refresh group locally so added item updates immediately
      setGroup((prev) => {
        const exists = (prev.Options || []).some((o) => o.ItemId === option.ItemId);
        const nextOpts = exists
          ? prev.Options.map((o) =>
              o.ItemId === option.ItemId ? { ...o, SelectedQuantity: nextQty, IsSelected: true } : o
            )
          : [...(prev.Options || []), { ...option, SelectedQuantity: nextQty, IsSelected: true }];
        return { ...prev, Options: nextOpts };
      });
    } catch (err) {
      showToast.error(err?.response?.data?.message || err?.message || 'Could not add item');
    } finally {
      setAddingId(null);
    }
  };

  const handleNotSame = (option) => {
    showConfirm({
      title: 'Take this item out of the group?',
      message: 'The AI will not group it again.',
      confirmText: 'Not the same',
      onConfirm: async () => {
        try {
          await layoutPlanService.notSameProduct(option.ItemId);
          showToast.success('Item separated from group');
        } catch (err) {
          showToast.error(err?.response?.data?.message || err?.message || 'Action failed');
        }
      },
    });
  };

  const renderItemCard = ({ item: o }) => {
    const p = priceLines(o);
    const symbol = o.Currency?.Symbol || '';
    const isBest = lowest !== null && Number(o.UnitCustomerPrice) <= lowest;
    const notes = productNotes(group, o);
    const imgUrl = o.ImageUrl ? resolveMediaUrl(o.ImageUrl) : '';
    const firstReason = o.Fit?.Reasons?.[0];

    return (
      <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <View style={styles.cardTop}>
          <TouchableOpacity
            activeOpacity={0.8}
            disabled={!imgUrl}
            onPress={() =>
              imgUrl &&
              setZoomItem({
                imageUrl: o.ImageUrl,
                title: o.ItemCode || o.Name || '',
                subtitle: o.Name || '',
              })
            }
            style={[
              styles.thumbWrap,
              { backgroundColor: colors.surfaceSecondary, borderColor: colors.border },
            ]}
          >
            {imgUrl ? (
              <ExpoImage source={{ uri: imgUrl }} contentFit="cover" style={styles.thumbImg} />
            ) : (
              <MaterialCommunityIcons name="image-outline" size={24} color={colors.textTertiary} />
            )}
          </TouchableOpacity>

          <View style={styles.flex1}>
            <View style={styles.nameRow}>
              <Text
                style={[styles.itemName, { color: colors.text, fontFamily: typography?.bold }]}
                numberOfLines={2}
              >
                {o.Name}
              </Text>
              {isBest && (
                <View style={[styles.pill, { backgroundColor: colors.successLight }]}>
                  <Text style={[styles.pillText, { color: colors.success }]}>Best price</Text>
                </View>
              )}
              {o.History?.TimesBought > 0 && (
                <View style={[styles.pill, { backgroundColor: colors.primaryLight }]}>
                  <Text style={[styles.pillText, { color: colors.primary }]}>
                    Bought ×{o.History.TimesBought}
                  </Text>
                </View>
              )}
            </View>

            <Text style={[styles.metaSub, { color: colors.textTertiary }]} numberOfLines={1}>
              {[o.ItemCode, o.FactoryName].filter(Boolean).join(' · ')}
            </Text>
            <Text style={[styles.metaSub, { color: colors.textTertiary }]} numberOfLines={1}>
              {o.SizeText ? `${o.SizeText} mm` : 'size not in catalog'}
            </Text>
            {firstReason ? (
              <Text
                style={[
                  styles.fitText,
                  {
                    color:
                      firstReason.Level === 'good'
                        ? colors.success
                        : firstReason.Level === 'partial'
                          ? colors.warning
                          : colors.error,
                  },
                ]}
                numberOfLines={2}
              >
                {firstReason.Level === 'good' ? '✓' : firstReason.Level === 'partial' ? '~' : '✗'}{' '}
                {firstReason.Text}
              </Text>
            ) : null}
          </View>
        </View>

        {/* 3-Column Price Strip */}
        <View style={[styles.priceStrip, { borderTopColor: colors.border }]}>
          <View style={styles.priceCol}>
            <Text style={[styles.priceLabel, { color: colors.textTertiary }]}>MRP</Text>
            <Text style={[styles.priceVal, { color: colors.textSecondary }]}>
              {p.mrp !== null ? `${symbol}${moneyRound(p.mrp)}` : '—'}
            </Text>
          </View>
          <View style={styles.priceCol}>
            <Text style={[styles.priceLabel, { color: colors.textTertiary }]}>CUSTOMER</Text>
            <Text style={[styles.priceValBold, { color: colors.text }]}>
              {symbol}
              {moneyRound(p.customer.price)}
              {p.customer.percent ? (
                <Text style={{ color: colors.textTertiary, fontWeight: '500' }}>
                  {' '}
                  ({p.customer.percent}%)
                </Text>
              ) : null}
            </Text>
          </View>
          <View style={[styles.priceCol, { alignItems: 'flex-end' }]}>
            <Text style={[styles.priceLabel, { color: colors.textTertiary }]}>FACTORY</Text>
            <Text style={[styles.priceVal, { color: colors.textSecondary }]}>
              {p.factory ? `${symbol}${moneyRound(p.factory.price)}` : '—'}
              {p.factory?.percent ? ` (${p.factory.percent}%)` : ''}
            </Text>
          </View>
        </View>

        {/* Action Row */}
        <View style={[styles.actionRow, { borderTopColor: colors.border }]}>
          {notes.sameProduct ? (
            <TouchableOpacity
              onPress={() => handleNotSame(o)}
              disabled={disabled}
              style={styles.notSameBtn}
            >
              <Text style={[styles.notSameText, { color: colors.textSecondary }]}>
                Not the same
              </Text>
            </TouchableOpacity>
          ) : (
            <View />
          )}

          <AppButton
            title={replaceOption ? 'Use as replacement' : '+ Add to table'}
            variant="primary"
            size="sm"
            loading={addingId === o.ItemId}
            disabled={disabled || Boolean(addingId)}
            onPress={() => handleAddToTable(o)}
          />
        </View>
      </View>
    );
  };

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      {/* Search + Brand/Price Filters */}
      <View
        style={[
          styles.toolbar,
          { backgroundColor: colors.surface, borderBottomColor: colors.border },
        ]}
      >
        <Text style={[styles.summaryText, { color: colors.textSecondary }]}>
          Plan needs <Text style={{ fontWeight: '700', color: colors.text }}>{group?.Quantity || 0}</Text>
          {' · '}Picked <Text style={{ fontWeight: '700', color: colors.text }}>{total}</Text>
        </Text>

        <AppTextInput
          value={q}
          onChangeText={setQ}
          placeholder="Search Item Master by name, code or factory..."
          style={styles.searchInput}
        />

        <View style={styles.filterRow}>
          {factoryOptions.length > 0 && (
            <View style={styles.filterBrand}>
              <AppDropdownInput
                placeholder="Brand: all"
                value={factory}
                onChange={setFactory}
                options={[{ value: null, label: 'All brands' }, ...factoryOptions]}
              />
            </View>
          )}
          <View style={styles.filterPrice}>
            <AppTextInput
              value={minPrice}
              onChangeText={setMinPrice}
              placeholder="Min ₹"
              keyboardType="numeric"
            />
          </View>
          <View style={styles.filterPrice}>
            <AppTextInput
              value={maxPrice}
              onChangeText={setMaxPrice}
              placeholder="Max ₹"
              keyboardType="numeric"
            />
          </View>
        </View>

        {filtering && (
          <TouchableOpacity
            onPress={() => {
              setFactory(null);
              setMinPrice('');
              setMaxPrice('');
            }}
            style={styles.clearWrap}
          >
            <Text style={[styles.clearText, { color: colors.primary }]}>
              Clear filters ({shown.length} of {unfiltered.length})
            </Text>
          </TouchableOpacity>
        )}
      </View>

      {Boolean(problem) && (
        <View style={[styles.errBar, { backgroundColor: colors.errorLight }]}>
          <Text style={[styles.errText, { color: colors.error }]}>{problem}</Text>
        </View>
      )}

      {searching && busy ? (
        <View style={styles.centerBox}>
          <ActivityIndicator size="large" color={colors.primary} />
          <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
            Searching Item Master...
          </Text>
        </View>
      ) : (
        <FlatList
          data={shown}
          keyExtractor={(item) => String(item.ItemId)}
          renderItem={renderItemCard}
          contentContainerStyle={[
            styles.listContent,
            { paddingBottom: Math.max(insets.bottom, 16) + 20 },
          ]}
          showsVerticalScrollIndicator={false}
          ListEmptyComponent={
            <View style={styles.centerBox}>
              <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
                {filtering && unfiltered.length > 0
                  ? 'No item matches these filters.'
                  : searching
                    ? 'Nothing in the Item Master matches that.'
                    : 'No other items to add. Search the Item Master above.'}
              </Text>
            </View>
          }
          ListFooterComponent={
            !searching && weaker.length > 0 ? (
              <TouchableOpacity
                onPress={() => setShowWeaker((v) => !v)}
                style={styles.weakerBtn}
              >
                <Text style={[styles.weakerText, { color: colors.primary }]}>
                  {showWeaker ? 'Hide' : 'Show'} {weaker.length} weaker fit
                  {weaker.length === 1 ? '' : 's'}
                </Text>
              </TouchableOpacity>
            ) : null
          }
        />
      )}

      {/* Full-Screen Zoom Image Preview (1:1 with Order Item preview) */}
      <ImagePreviewModal
        visible={Boolean(zoomItem)}
        onClose={() => setZoomItem(null)}
        imageUrl={zoomItem?.imageUrl || null}
        title={zoomItem?.title || ''}
        subtitle={zoomItem?.subtitle || ''}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  flex1: { flex: 1 },
  toolbar: {
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 10,
    borderBottomWidth: 1,
    gap: 8,
  },
  summaryText: {
    fontSize: 12.5,
  },
  searchInput: {
    marginBottom: 0,
  },
  filterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  filterBrand: {
    flex: 1.4,
  },
  filterPrice: {
    flex: 0.8,
  },
  clearWrap: {
    alignSelf: 'flex-start',
  },
  clearText: {
    fontSize: 12,
    fontWeight: '600',
  },
  errBar: {
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  errText: {
    fontSize: 12.5,
    fontWeight: '600',
  },
  listContent: {
    padding: 12,
    gap: 10,
  },
  card: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    gap: 10,
  },
  cardTop: {
    flexDirection: 'row',
    gap: 10,
    alignItems: 'flex-start',
  },
  thumbWrap: {
    width: 64,
    height: 64,
    borderRadius: 8,
    borderWidth: 1,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  thumbImg: {
    width: 64,
    height: 64,
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  itemName: {
    fontSize: 14,
    fontWeight: '700',
  },
  pill: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  pillText: {
    fontSize: 10.5,
    fontWeight: '700',
  },
  metaSub: {
    fontSize: 11.5,
    marginTop: 2,
  },
  fitText: {
    fontSize: 11.5,
    marginTop: 3,
    fontWeight: '500',
  },
  priceStrip: {
    flexDirection: 'row',
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 8,
    gap: 6,
  },
  priceCol: {
    flex: 1,
  },
  priceLabel: {
    fontSize: 9.5,
    fontWeight: '600',
    letterSpacing: 0.3,
  },
  priceVal: {
    fontSize: 12,
    marginTop: 1,
  },
  priceValBold: {
    fontSize: 12.5,
    fontWeight: '700',
    marginTop: 1,
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 8,
  },
  notSameBtn: {
    paddingVertical: 4,
    paddingHorizontal: 6,
  },
  notSameText: {
    fontSize: 12,
    fontWeight: '600',
  },
  centerBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 28,
    gap: 10,
  },
  emptyText: {
    fontSize: 13,
    textAlign: 'center',
  },
  weakerBtn: {
    alignSelf: 'center',
    paddingVertical: 10,
  },
  weakerText: {
    fontSize: 12.5,
    fontWeight: '700',
  },
  zoomBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.85)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  zoomImg: {
    width: '100%',
    height: '75%',
    borderRadius: 12,
  },
});
