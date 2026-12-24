import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Image,
  Modal,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { useAppTheme } from '../../theme/ThemeContext';
import { colorService } from '../../api/colorService';
import factoryService from '../../api/factoryService';
import { resolveMediaUrl } from '../../api/apiClient';
import { showToast } from '../../common/components';
import { ColorMasterFormModal } from '../colormaster/ColorFormScreen';

// Cache colors per FactoryId so repeated opens are instant
const factoryColorCache = new Map();

const labelOf = (c) =>
  [...new Set([c?.ColorCode, c?.ColorName].filter(Boolean))].join(' \u00b7 ');

/**
 * Mobile 1:1 mirror of Web ColorSelect.js (PR #44).
 * Lists a factory's colors with search, swatch thumbnail (tap to zoom),
 * selected checkmark, and "No color" clear action.
 */
export default function BOQColorPickerModal({
  visible = false,
  factoryId = null,
  itemName = '',
  colorId = null,
  onSelect,
  onClose,
}) {
  const { colors, typography } = useAppTheme();
  const [loading, setLoading] = useState(false);
  const [list, setList] = useState([]);
  const [query, setQuery] = useState('');
  const [zoomUri, setZoomUri] = useState(null);
  const [addOpen, setAddOpen] = useState(false);
  const [factories, setFactories] = useState([]);

  const handleOpenAdd = () => {
    setAddOpen(true);
    if (factories.length === 0) {
      factoryService
        .getAll()
        .then((res) => {
          const arr = Array.isArray(res) ? res : res?.data || [];
          setFactories(arr);
        })
        .catch(() => {});
    }
  };

  const handleColorCreated = (created) => {
    if (!created) return;
    const key = String(factoryId);
    if (Number(created.FactoryId) === Number(factoryId)) {
      const updated = [created, ...(list || [])];
      factoryColorCache.set(key, updated);
      setList(updated);
      const newId = Number(created.ColorId || created.id);
      if (newId) {
        onSelect?.(newId, labelOf(created));
        onClose?.();
      }
    }
  };

  useEffect(() => {
    if (!visible || !factoryId) return;
    setQuery('');
    const key = String(factoryId);
    if (factoryColorCache.has(key)) {
      setList(factoryColorCache.get(key));
      return;
    }
    let active = true;
    setLoading(true);
    colorService
      .getByFactoryId(factoryId)
      .then((res) => {
        const arr = Array.isArray(res) ? res : [];
        factoryColorCache.set(key, arr);
        if (active) setList(arr);
      })
      .catch((e) => {
        if (active) {
          showToast.error(e?.message || 'The colors could not be loaded.');
          onClose?.();
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [visible, factoryId, onClose]);

  const options = useMemo(
    () =>
      (list || []).map((c) => ({
        value: Number(c.ColorId),
        label: labelOf(c),
        image: c.ImageUrl || (Array.isArray(c.Images) ? c.Images[0] : null) || null,
      })),
    [list]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter((o) => o.label.toLowerCase().includes(q));
  }, [options, query]);

  const handlePick = (opt) => {
    onSelect?.(opt ? opt.value : null, opt ? opt.label : null);
    onClose?.();
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={[styles.backdrop, { backgroundColor: colors.backdropDark || 'rgba(0,0,0,0.5)' }]}>
        <TouchableOpacity style={StyleSheet.absoluteFill} activeOpacity={1} onPress={onClose} />
        <View style={[styles.sheet, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <View style={[styles.header, { borderBottomColor: colors.border }]}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.title, { color: colors.text, fontFamily: typography.fontFamilyBold }]} numberOfLines={1}>
                {itemName ? `Color · ${itemName}` : 'Color'}
              </Text>
            </View>
            <TouchableOpacity onPress={onClose} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
              <Ionicons name="close" size={22} color={colors.textSecondary} />
            </TouchableOpacity>
          </View>

          <View style={styles.searchRow}>
            <View style={[styles.searchBox, { backgroundColor: colors.surfaceSecondary, borderColor: colors.border }]}>
              <Ionicons name="search-outline" size={16} color={colors.textTertiary} />
              <TextInput
                value={query}
                onChangeText={setQuery}
                placeholder="Search color"
                placeholderTextColor={colors.textTertiary}
                style={[styles.searchInput, { color: colors.text, fontFamily: typography.fontFamily }]}
              />
              {query.length > 0 && (
                <TouchableOpacity onPress={() => setQuery('')}>
                  <Ionicons name="close-circle" size={16} color={colors.textTertiary} />
                </TouchableOpacity>
              )}
            </View>
            <TouchableOpacity
              onPress={handleOpenAdd}
              activeOpacity={0.75}
              style={[
                styles.addBtn,
                { borderColor: colors.primary, backgroundColor: colors.primaryLight },
              ]}
            >
              <Ionicons name="add" size={16} color={colors.primary} />
              <Text style={[styles.addBtnText, { color: colors.primary, fontFamily: typography.fontFamilySemiBold }]}>
                Add
              </Text>
            </TouchableOpacity>
            {colorId != null && (
              <TouchableOpacity
                onPress={() => handlePick(null)}
                style={[styles.clearBtn, { borderColor: colors.border, backgroundColor: colors.card }]}
              >
                <Text style={[styles.clearBtnText, { color: colors.textSecondary, fontFamily: typography.fontFamilyMedium }]}>
                  No color
                </Text>
              </TouchableOpacity>
            )}
          </View>

          {loading ? (
            <View style={styles.centerBox}>
              <ActivityIndicator size="small" color={colors.primary} />
            </View>
          ) : filtered.length === 0 ? (
            <View style={styles.centerBox}>
              <MaterialCommunityIcons name="palette-outline" size={32} color={colors.textTertiary} />
              <Text style={[styles.emptyText, { color: colors.textTertiary, fontFamily: typography.fontFamily }]}>
                No colors found
              </Text>
            </View>
          ) : (
            <FlatList
              data={filtered}
              keyExtractor={(item) => String(item.value)}
              contentContainerStyle={styles.listContent}
              keyboardShouldPersistTaps="handled"
              renderItem={({ item }) => {
                const selected = colorId != null && Number(colorId) === item.value;
                const imgUri = item.image ? resolveMediaUrl(item.image) : null;
                return (
                  <View
                    style={[
                      styles.row,
                      {
                        backgroundColor: colors.card,
                        borderColor: selected ? colors.primary : colors.border,
                      },
                    ]}
                  >
                    {imgUri ? (
                      <TouchableOpacity
                        activeOpacity={0.8}
                        onPress={() => setZoomUri(imgUri)}
                        style={styles.thumbWrap}
                      >
                        <Image source={{ uri: imgUri }} style={styles.thumb} resizeMode="cover" />
                      </TouchableOpacity>
                    ) : (
                      <View style={[styles.thumbPlaceholder, { backgroundColor: colors.surfaceSecondary }]}>
                        <MaterialCommunityIcons name="palette-outline" size={18} color={colors.textTertiary} />
                      </View>
                    )}

                    <TouchableOpacity
                      style={styles.rowBody}
                      activeOpacity={0.7}
                      onPress={() => handlePick(item)}
                    >
                      <Text
                        style={[
                          styles.rowLabel,
                          {
                            color: colors.text,
                            fontFamily: selected ? typography.fontFamilySemiBold : typography.fontFamily,
                          },
                        ]}
                        numberOfLines={2}
                      >
                        {item.label}
                      </Text>
                      {selected && <Ionicons name="checkmark-circle" size={20} color={colors.primary} />}
                    </TouchableOpacity>
                  </View>
                );
              }}
            />
          )}
        </View>
      </View>

      {/* Swatch Zoom Preview */}
      <Modal visible={Boolean(zoomUri)} transparent animationType="fade" onRequestClose={() => setZoomUri(null)}>
        <TouchableOpacity
          activeOpacity={1}
          onPress={() => setZoomUri(null)}
          style={styles.zoomBackdrop}
        >
          {zoomUri && <Image source={{ uri: zoomUri }} style={styles.zoomImage} resizeMode="contain" />}
          <TouchableOpacity style={styles.zoomClose} onPress={() => setZoomUri(null)}>
            <Ionicons name="close" size={24} color="#FFFFFF" />
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>

      {/* Existing Color Master Add Modal (same as Order Item Color Dropdown) */}
      <ColorMasterFormModal
        visible={addOpen}
        defaultFactoryId={factoryId}
        factories={factories}
        onClose={() => setAddOpen(false)}
        onCreated={handleColorCreated}
      />
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  sheet: {
    maxHeight: '78%',
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    borderTopWidth: 1,
    paddingBottom: 20,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 10,
  },
  title: {
    fontSize: 15,
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 8,
  },
  searchBox: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    height: 38,
    gap: 6,
  },
  searchInput: {
    flex: 1,
    fontSize: 13,
    paddingVertical: 0,
  },
  addBtn: {
    height: 38,
    paddingHorizontal: 10,
    borderRadius: 10,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
  },
  addBtnText: {
    fontSize: 12.5,
  },
  clearBtn: {
    height: 38,
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  clearBtnText: {
    fontSize: 12,
  },
  centerBox: {
    paddingVertical: 40,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  emptyText: {
    fontSize: 13,
  },
  listContent: {
    paddingHorizontal: 14,
    paddingTop: 4,
    paddingBottom: 16,
    gap: 8,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 10,
    padding: 8,
    gap: 10,
  },
  thumbWrap: {
    borderRadius: 7,
    overflow: 'hidden',
  },
  thumb: {
    width: 40,
    height: 40,
    borderRadius: 7,
  },
  thumbPlaceholder: {
    width: 40,
    height: 40,
    borderRadius: 7,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowBody: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    minHeight: 40,
  },
  rowLabel: {
    flex: 1,
    fontSize: 13,
  },
  zoomBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.88)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  zoomImage: {
    width: '100%',
    height: '75%',
  },
  zoomClose: {
    position: 'absolute',
    top: 44,
    right: 20,
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(255,255,255,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
