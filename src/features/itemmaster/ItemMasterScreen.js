import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  RefreshControl,
  TouchableOpacity,
  ActivityIndicator,
  Image,
  Modal,
  TouchableWithoutFeedback,
  Alert,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { useAppTheme } from '../../theme/ThemeContext';
import AppTextInput from '../../common/components/AppTextInput';
import ItemCard from './ItemCard';
import itemService from '../../api/itemService';
import authService from '../../api/authService';
import { exportReportToCSV } from '../../utils/exportHelper';
import { getCurrencySymbol } from '../../utils/currencyHelper';
import { showToast } from '../../common/components/AppToast';
import { getFormPermissions } from '../../utils/permissions';

const PAGE_SIZE = 10;

export default function ItemMasterScreen({ navigation }) {
  const { colors, isDark } = useAppTheme();
  const [currentUser, setCurrentUser] = useState(null);
  const [items, setItems] = useState([]);
  const [totalCount, setTotalCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [searchText, setSearchText] = useState('');

  // Direct Inline AI Visual Search State (1:1 with Web)
  const [isVisualSearchActive, setIsVisualSearchActive] = useState(false);
  const [isSearchingByImage, setIsSearchingByImage] = useState(false);
  const [visualSearchResults, setVisualSearchResults] = useState([]);
  const [visualSearchImageUri, setVisualSearchImageUri] = useState(null);
  const [imagePickerModalVisible, setImagePickerModalVisible] = useState(false);

  const isFirstRender = useRef(true);

  // Fetch Items from API with pagination (limit + offset)
  const fetchItems = useCallback(async (offset = 0, isAppend = false, query = '') => {
    if (isAppend) {
      setLoadingMore(true);
    } else if (offset === 0 && !refreshing) {
      setLoading(true);
    }

    try {
      const params = {
        limit: PAGE_SIZE,
        offset,
      };
      if (query.trim()) {
        params.search = query.trim();
      }

      const res = await itemService.getAll(params);
      const list = Array.isArray(res) ? res : res.data || [];
      const total = res.count !== undefined ? res.count : list.length;

      setTotalCount(total);
      if (isAppend) {
        setItems((prev) => [...prev, ...list]);
      } else {
        setItems(list);
      }
    } catch (err) {
      console.warn('Failed to load items:', err.message);
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  }, [refreshing]);

  // Initial load
  useEffect(() => {
    authService.getCurrentUser().then(setCurrentUser);
    fetchItems(0, false, '');
  }, []);

  const permissions = getFormPermissions(currentUser, 'ItemMaster');

  // Debounced search on query changes
  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }

    const timer = setTimeout(() => {
      if (!isVisualSearchActive) {
        fetchItems(0, false, searchText);
      }
    }, 350);

    return () => clearTimeout(timer);
  }, [searchText, fetchItems, isVisualSearchActive]);

  // Re-fetch whenever screen comes into focus
  useEffect(() => {
    const unsubscribe = navigation.addListener('focus', () => {
      if (!isVisualSearchActive) {
        fetchItems(0, false, searchText);
      }
    });
    return unsubscribe;
  }, [navigation, searchText, fetchItems, isVisualSearchActive]);

  // Pull to refresh
  const onRefresh = async () => {
    setRefreshing(true);
    if (isVisualSearchActive) {
      handleClearVisualSearch();
    }
    await fetchItems(0, false, searchText);
    setRefreshing(false);
  };

  // Load more on scroll reach bottom
  const handleLoadMore = () => {
    if (isVisualSearchActive) return; // Visual search results are top 10 matches
    if (loading || loadingMore || refreshing) return;
    if (items.length < totalCount) {
      fetchItems(items.length, true, searchText);
    }
  };

  const handleEdit = (item) => {
    navigation.navigate('ItemForm', { item: { ...item } });
  };

  // Visual Search: Camera Capture
  const handleLaunchCamera = async () => {
    try {
      setImagePickerModalVisible(false);
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) {
        Alert.alert('Permission Required', 'Camera permission is required to search items by photo.');
        return;
      }
      const result = await ImagePicker.launchCameraAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        quality: 0.8,
        base64: true,
      });

      if (!result.canceled && result.assets && result.assets.length > 0) {
        await executeVisualSearch(result.assets[0]);
      }
    } catch (err) {
      Alert.alert('Camera Error', err.message || 'Failed to open camera');
    }
  };

  // Visual Search: Photo Library
  const handleLaunchLibrary = async () => {
    try {
      setImagePickerModalVisible(false);
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        Alert.alert('Permission Required', 'Gallery access is required to search items by photo.');
        return;
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        quality: 0.8,
        base64: true,
      });

      if (!result.canceled && result.assets && result.assets.length > 0) {
        await executeVisualSearch(result.assets[0]);
      }
    } catch (err) {
      Alert.alert('Gallery Error', err.message || 'Failed to select image from gallery');
    }
  };

  // Execute Gemini AI Visual Search
  const executeVisualSearch = async (asset) => {
    setIsSearchingByImage(true);
    setVisualSearchImageUri(asset.uri);
    showToast.info('Analyzing image with Gemini Vision AI (Top 10 matches ≥90%)...');

    try {
      const response = await itemService.searchByImage(
        asset,
        asset.fileName || `search_${Date.now()}.jpg`,
        asset.mimeType || 'image/jpeg',
        { threshold: 90, limit: 10 }
      );

      if (response?.success && Array.isArray(response.data)) {
        const matches = response.data.filter((i) => Number(i.Similarity || 0) >= 90);
        setVisualSearchResults(matches);
        setIsVisualSearchActive(true);

        if (matches.length > 0) {
          showToast.success(`Gemini AI found ${matches.length} matching item(s) with ≥90% visual similarity!`);
        } else {
          showToast.warning('No items in the catalog matched with ≥90% visual similarity.');
        }
      } else {
        setVisualSearchResults([]);
        setIsVisualSearchActive(true);
        showToast.warning('No matching items found.');
      }
    } catch (err) {
      console.warn('Direct visual search error:', err);
      showToast.error(err.message || 'Visual search failed.');
    } finally {
      setIsSearchingByImage(false);
    }
  };

  // Clear Visual Search
  const handleClearVisualSearch = () => {
    setIsVisualSearchActive(false);
    setVisualSearchResults([]);
    setVisualSearchImageUri(null);
  };

  const displayItems = isVisualSearchActive ? visualSearchResults : items;
  const currentTotalCount = isVisualSearchActive ? visualSearchResults.length : totalCount;

  const handleExportItems = async () => {
    if (!displayItems || displayItems.length === 0) {
      showToast.info('There are no items to export.');
      return;
    }

    const exportData = displayItems.map((item) => {
      const curSym = getCurrencySymbol(item.Factory?.Currency);
      return {
        ItemCode: item.ItemCode || '-',
        ItemName: item.ItemName || '-',
        Category: item.Category || '-',
        Factory: item.Factory?.FactoryName || '-',
        Dimension: item.Dimension || '-',
        Material: item.Material || '-',
        ColorFinish: item.ColorFinish || '-',
        CBM: item.CBM ? Number(item.CBM).toFixed(3) : '-',
        MRP: item.MRP ? `${curSym} ${Number(item.MRP).toFixed(2)}` : '0',
        HSNSACCode: item.HSNSACCode || '-',
        ...(isVisualSearchActive ? { Similarity: `${Math.round(item.Similarity || 0)}%` } : {}),
      };
    });

    const exportCols = [
      { label: 'Item Code / SKU', key: 'ItemCode' },
      { label: 'Product Name', key: 'ItemName' },
      { label: 'Category', key: 'Category' },
      { label: 'Manufacturing Factory', key: 'Factory' },
      { label: 'Dimensions (mm)', key: 'Dimension' },
      { label: 'Material & Construction', key: 'Material' },
      { label: 'Color / Finish', key: 'ColorFinish' },
      { label: 'CBM (m³)', key: 'CBM' },
      { label: 'MRP', key: 'MRP' },
      { label: 'HSN/SAC Code', key: 'HSNSACCode' },
      ...(isVisualSearchActive ? [{ label: 'Visual Similarity', key: 'Similarity' }] : []),
    ];

    await exportReportToCSV(exportData, exportCols, 'Item_Master_Catalog');
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      {/* 1. Top Search & Actions Bar */}
      <View style={[styles.topBar, { backgroundColor: isDark ? colors.surface : colors.surface, borderBottomColor: colors.border }]}>
        <AppTextInput
          placeholder="Search items, code, category, factory, material..."
          icon="magnify"
          value={searchText}
          onChangeText={setSearchText}
          style={{ marginBottom: 10 }}
        />

        <View style={styles.topActionsRow}>
          {/* Search by Image Button (Matching Web Parity) */}
          <TouchableOpacity
            onPress={() => setImagePickerModalVisible(true)}
            disabled={isSearchingByImage}
            style={[
              styles.searchByImageBtn,
              {
                borderColor: colors.border,
                backgroundColor: isDark ? 'rgba(255, 255, 255, 0.06)' : '#ffffff',
              },
            ]}
            activeOpacity={0.7}
          >
            {isSearchingByImage ? (
              <ActivityIndicator size="small" color={colors.primary} style={{ marginRight: 6 }} />
            ) : (
              <MaterialCommunityIcons name="camera-outline" size={17} color={colors.text} style={{ marginRight: 6 }} />
            )}
            <Text style={[styles.searchByImageText, { color: colors.text }]}>
              {isSearchingByImage ? 'Analyzing...' : 'Search by Image'}
            </Text>
          </TouchableOpacity>

          {/* Export Button */}
          {displayItems.length > 0 && permissions.canExport && (
            <TouchableOpacity
              onPress={handleExportItems}
              style={[
                styles.exportBtn,
                {
                  borderColor: colors.border,
                  backgroundColor: isDark ? 'rgba(255, 255, 255, 0.06)' : '#ffffff',
                },
              ]}
              activeOpacity={0.7}
            >
              <MaterialCommunityIcons name="file-excel-outline" size={15} color="#10b981" />
              <Text style={[styles.exportBtnText, { color: colors.text }]}>Export</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>

      {/* AI Visual Search Banner (Mirroring Web) */}
      {isVisualSearchActive && (
        <View
          style={[
            styles.visualBanner,
            {
              backgroundColor: isDark ? 'rgba(16, 185, 129, 0.12)' : '#ecfdf5',
              borderColor: isDark ? 'rgba(16, 185, 129, 0.3)' : '#a7f3d0',
            },
          ]}
        >
          <View style={styles.bannerLeft}>
            {visualSearchImageUri ? (
              <Image
                source={{ uri: visualSearchImageUri }}
                style={styles.bannerThumb}
                resizeMode="cover"
              />
            ) : (
              <MaterialCommunityIcons name="camera" size={24} color="#10b981" />
            )}
            <View style={styles.bannerTextWrap}>
              <View style={styles.bannerTitleRow}>
                <MaterialCommunityIcons name="flash" size={14} color="#10b981" />
                <Text style={[styles.bannerTitle, { color: isDark ? '#34d399' : '#065f46' }]}>
                  AI Visual Search: Top {displayItems.length} Match{displayItems.length !== 1 ? 'es' : ''} (≥90%)
                </Text>
              </View>
              <Text style={[styles.bannerSub, { color: colors.textSecondary }]}>
                Gemini Vision AI visual similarity matches
              </Text>
            </View>
          </View>

          <TouchableOpacity
            onPress={handleClearVisualSearch}
            style={styles.bannerClearBtn}
            activeOpacity={0.7}
          >
            <MaterialCommunityIcons name="close-circle" size={22} color="#ef4444" />
          </TouchableOpacity>
        </View>
      )}

      {/* 2. Item Cards List */}
      {loading && !refreshing && items.length === 0 ? (
        <View style={styles.centerContainer}>
          <ActivityIndicator size="large" color={colors.primary} />
          <Text style={[styles.loadingText, { color: colors.textSecondary }]}>
            Loading Item Master Catalog...
          </Text>
        </View>
      ) : (
        <FlatList
          data={displayItems}
          keyExtractor={(item) => String(item.ItemId || item.id || Math.random())}
          renderItem={({ item }) => (
            <ItemCard
              item={item}
              onEdit={permissions.canUpdate ? handleEdit : undefined}
            />
          )}
          contentContainerStyle={styles.listContent}
          onEndReached={handleLoadMore}
          onEndReachedThreshold={0.3}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              colors={[colors.primary]}
              tintColor={colors.primary}
            />
          }
          ListHeaderComponent={
            <View style={styles.summaryBar}>
              <Text style={[styles.summaryText, { color: colors.textSecondary }]}>
                {currentTotalCount > 0
                  ? isVisualSearchActive
                    ? `Showing ${displayItems.length} AI Visual Matches (≥90%)`
                    : `Showing ${items.length} of ${totalCount} Product SKUs`
                  : '0 Product SKUs Registered'}
              </Text>
            </View>
          }
          ListFooterComponent={
            loadingMore ? (
              <View style={styles.footerLoader}>
                <ActivityIndicator size="small" color={colors.primary} />
                <Text style={[styles.footerText, { color: colors.textSecondary }]}>
                  Loading more items...
                </Text>
              </View>
            ) : items.length > 0 && items.length >= totalCount && totalCount > PAGE_SIZE && !isVisualSearchActive ? (
              <View style={styles.footerEnd}>
                <Text style={[styles.footerEndText, { color: colors.textTertiary }]}>
                  All {totalCount} items loaded
                </Text>
              </View>
            ) : null
          }
          ListEmptyComponent={
            !loading && !isSearchingByImage ? (
              <View style={styles.emptyContainer}>
                <MaterialCommunityIcons
                  name={isVisualSearchActive ? 'image-search-outline' : 'cube-outline'}
                  size={54}
                  color={colors.textTertiary}
                  style={{ marginBottom: 12 }}
                />
                <Text style={[styles.emptyTitle, { color: colors.text }]}>
                  {isVisualSearchActive ? 'No Visual Matches Found' : 'No Items Found'}
                </Text>
                <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
                  {isVisualSearchActive
                    ? 'No items in the catalog matched with ≥90% visual similarity.'
                    : searchText
                    ? 'No furniture items match your search query. Try different keywords.'
                    : 'Get started by creating your first product SKU catalog item using the button below.'}
                </Text>
                {isVisualSearchActive && (
                  <TouchableOpacity
                    onPress={handleClearVisualSearch}
                    style={[styles.restoreBtn, { backgroundColor: colors.primary }]}
                    activeOpacity={0.8}
                  >
                    <Text style={styles.restoreBtnText}>Restore Full Catalog</Text>
                  </TouchableOpacity>
                )}
              </View>
            ) : null
          }
        />
      )}

      {/* 3. Floating Action Button (FAB) permanently locked on bottom right */}
      {permissions.canCreate && (
        <TouchableOpacity
          onPress={() => navigation.navigate('ItemForm', { item: null })}
          style={[
            styles.fab,
            {
              backgroundColor: colors.primary,
              shadowColor: '#000000',
            },
          ]}
          activeOpacity={0.85}
        >
          <MaterialCommunityIcons name="plus" size={28} color="#ffffff" />
        </TouchableOpacity>
      )}

      {/* Image Picker Modal for Visual Search */}
      <Modal
        visible={imagePickerModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setImagePickerModalVisible(false)}
      >
        <TouchableWithoutFeedback onPress={() => setImagePickerModalVisible(false)}>
          <View style={styles.modalBackdrop}>
            <TouchableWithoutFeedback>
              <View
                style={[
                  styles.pickerCard,
                  {
                    backgroundColor: isDark ? colors.surface : '#ffffff',
                    borderColor: colors.border,
                  },
                ]}
              >
                <Text style={[styles.pickerTitle, { color: colors.text }]}>Search Catalog by Image</Text>
                <Text style={[styles.pickerDesc, { color: colors.textSecondary }]}>
                  Capture or select an image to find visually identical or similar items (≥90% match)
                </Text>

                <View style={styles.pickerOptionsRow}>
                  <TouchableOpacity
                    onPress={handleLaunchCamera}
                    style={[styles.pickerOptionBtn, { borderColor: colors.border, backgroundColor: isDark ? '#1e293b' : '#f8fafc' }]}
                    activeOpacity={0.7}
                  >
                    <MaterialCommunityIcons name="camera-outline" size={28} color={colors.primary} />
                    <Text style={[styles.pickerOptionText, { color: colors.text }]}>Take Photo</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    onPress={handleLaunchLibrary}
                    style={[styles.pickerOptionBtn, { borderColor: colors.border, backgroundColor: isDark ? '#1e293b' : '#f8fafc' }]}
                    activeOpacity={0.7}
                  >
                    <MaterialCommunityIcons name="image-multiple-outline" size={28} color={colors.primary} />
                    <Text style={[styles.pickerOptionText, { color: colors.text }]}>Photo Library</Text>
                  </TouchableOpacity>
                </View>

                <TouchableOpacity
                  onPress={() => setImagePickerModalVisible(false)}
                  style={[styles.pickerCancelBtn, { borderTopColor: colors.border }]}
                >
                  <Text style={[styles.pickerCancelText, { color: colors.textSecondary }]}>Cancel</Text>
                </TouchableOpacity>
              </View>
            </TouchableWithoutFeedback>
          </View>
        </TouchableWithoutFeedback>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  topBar: {
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 12,
    borderBottomWidth: 1,
  },
  topActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  searchByImageBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 8,
    borderWidth: 1,
  },
  searchByImageText: {
    fontSize: 13,
    fontWeight: '600',
  },
  exportBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
    borderWidth: 1,
  },
  exportBtnText: {
    fontSize: 12,
    fontWeight: '700',
  },
  visualBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
  bannerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  bannerThumb: {
    width: 38,
    height: 38,
    borderRadius: 8,
    borderWidth: 1.5,
    borderColor: '#10b981',
  },
  bannerTextWrap: {
    flex: 1,
    gap: 2,
  },
  bannerTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  bannerTitle: {
    fontSize: 12,
    fontWeight: '700',
  },
  bannerSub: {
    fontSize: 10,
  },
  bannerClearBtn: {
    padding: 4,
    marginLeft: 6,
  },
  listContent: {
    padding: 14,
    paddingBottom: 90, // Clearance for fixed FAB
  },
  summaryBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
    paddingHorizontal: 2,
  },
  summaryText: {
    fontSize: 12,
    fontWeight: '600',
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
  footerLoader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 16,
    gap: 8,
  },
  footerText: {
    fontSize: 12,
    fontWeight: '500',
  },
  footerEnd: {
    alignItems: 'center',
    paddingVertical: 14,
  },
  footerEndText: {
    fontSize: 11,
    fontStyle: 'italic',
  },
  emptyContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 60,
    paddingHorizontal: 30,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '700',
    marginBottom: 6,
  },
  emptyText: {
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 18,
  },
  restoreBtn: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 8,
    marginTop: 14,
  },
  restoreBtnText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '700',
  },
  fab: {
    position: 'absolute',
    bottom: 20,
    right: 20,
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 6,
    elevation: 8,
    zIndex: 9999,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  pickerCard: {
    width: '100%',
    maxWidth: 340,
    borderRadius: 16,
    borderWidth: 1,
    padding: 18,
    alignItems: 'center',
  },
  pickerTitle: {
    fontSize: 16,
    fontWeight: '700',
    marginBottom: 4,
  },
  pickerDesc: {
    fontSize: 12,
    textAlign: 'center',
    marginBottom: 16,
    lineHeight: 16,
  },
  pickerOptionsRow: {
    flexDirection: 'row',
    gap: 12,
    width: '100%',
    marginBottom: 16,
  },
  pickerOptionBtn: {
    flex: 1,
    paddingVertical: 16,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    gap: 8,
  },
  pickerOptionText: {
    fontSize: 12,
    fontWeight: '600',
  },
  pickerCancelBtn: {
    width: '100%',
    paddingTop: 12,
    borderTopWidth: 1,
    alignItems: 'center',
  },
  pickerCancelText: {
    fontSize: 13,
    fontWeight: '600',
  },
});
