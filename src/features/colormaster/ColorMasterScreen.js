import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  RefreshControl,
  TouchableOpacity,
  ActivityIndicator,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAppTheme } from '../../theme/ThemeContext';
import AppTextInput from '../../common/components/AppTextInput';
import AppDropdownInput from '../../common/components/AppDropdownInput';
import ColorCard from './ColorCard';
import colorService from '../../api/colorService';
import factoryService from '../../api/factoryService';
import authService from '../../api/authService';
import { getFormPermissions } from '../../utils/permissions';

export default function ColorMasterScreen({ navigation }) {
  const { colors, isDark } = useAppTheme();
  const [currentUser, setCurrentUser] = useState(null);
  const [allColors, setAllColors] = useState([]);
  const [factories, setFactories] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [searchText, setSearchText] = useState('');
  const [selectedFactoryFilter, setSelectedFactoryFilter] = useState('ALL');

  useEffect(() => {
    authService.getCurrentUser().then(setCurrentUser);
  }, []);

  const permissions = getFormPermissions(currentUser, 'ColorMaster');

  // Load Colors & Factories
  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const [colRes, facRes] = await Promise.all([
        colorService.getAll(),
        factoryService.getAll(),
      ]);
      const colList = Array.isArray(colRes) ? colRes : colRes.data || [];
      const facList = Array.isArray(facRes) ? facRes : facRes.data || [];
      setAllColors(colList);
      setFactories(facList);
    } catch (err) {
      console.warn('[ColorMasterScreen] Load error:', err.message);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // Refetch on focus
  useEffect(() => {
    const unsubscribe = navigation.addListener('focus', () => {
      fetchData();
    });
    return unsubscribe;
  }, [navigation, fetchData]);

  const onRefresh = () => {
    setRefreshing(true);
    fetchData();
  };

  // Factory Filter Options
  const factoryFilterOptions = useMemo(() => {
    const list = [{ label: 'All Factories / Suppliers', value: 'ALL' }];
    factories.forEach((f) => {
      list.push({ label: f.FactoryName, value: String(f.FactoryId) });
    });
    return list;
  }, [factories]);

  // Client-Side Search & Filter (Matching Web ColorList.js)
  const filteredColors = useMemo(() => {
    return allColors.filter((c) => {
      if (!c) return false;
      const matchesFactory =
        selectedFactoryFilter === 'ALL' ||
        String(c.FactoryId) === String(selectedFactoryFilter);

      if (!matchesFactory) return false;

      if (!searchText.trim()) return true;
      const q = searchText.toLowerCase().trim();
      const name = (c.ColorName || '').toLowerCase();
      const code = (c.ColorCode || '').toLowerCase();
      const factory = (c.Factory?.FactoryName || '').toLowerCase();

      return name.includes(q) || code.includes(q) || factory.includes(q);
    });
  }, [allColors, searchText, selectedFactoryFilter]);

  const handleEdit = (color) => {
    navigation.navigate('ColorForm', { color });
  };

  const handleCreate = () => {
    navigation.navigate('ColorForm', { color: null });
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      {/* 1. Search Bar & Factory Filter Row */}
      <View style={[styles.topFilterBar, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}>
        <AppTextInput
          placeholder="Search by color name, code or supplier..."
          value={searchText}
          onChangeText={setSearchText}
          icon="magnify"
          style={{ marginBottom: 8 }}
        />

        {factories.length > 0 && (
          <AppDropdownInput
            value={selectedFactoryFilter}
            options={factoryFilterOptions}
            onSelect={setSelectedFactoryFilter}
            placeholder="Filter by factory..."
            searchable={factoryFilterOptions.length > 5}
            style={{ marginBottom: 0 }}
          />
        )}
      </View>

      {/* 2. Subheader with Counter */}
      <View style={styles.subHeader}>
        <Text style={[styles.countText, { color: colors.textSecondary }]}>
          {filteredColors.length} {filteredColors.length === 1 ? 'Color' : 'Colors'} Listed
        </Text>
      </View>

      {/* 3. Colors Cards List */}
      {loading && !refreshing ? (
        <View style={styles.centerContainer}>
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
      ) : (
        <FlatList
          data={filteredColors}
          keyExtractor={(item) => String(item.ColorId || Math.random())}
          renderItem={({ item }) => (
            <ColorCard color={item} onEdit={handleEdit} />
          )}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[colors.primary]} />
          }
          ListEmptyComponent={
            <View style={styles.emptyContainer}>
              <MaterialCommunityIcons
                name="palette-swatch-outline"
                size={48}
                color={colors.textTertiary}
              />
              <Text style={[styles.emptyTitle, { color: colors.text }]}>
                No Colors Found
              </Text>
              <Text style={[styles.emptySubtitle, { color: colors.textSecondary }]}>
                {searchText ? 'Try adjusting your search query' : 'Add your first factory color swatch'}
              </Text>
            </View>
          }
        />
      )}

      {/* 4. Floating Action Button (FAB) identical to Order Screen */}
      {permissions.canCreate && (
        <TouchableOpacity
          onPress={handleCreate}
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
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  topFilterBar: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 10,
    borderBottomWidth: 1,
  },
  subHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  countText: {
    fontSize: 13,
    fontWeight: '600',
  },
  addButton: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 7,
    paddingHorizontal: 12,
    borderRadius: 8,
    gap: 4,
  },
  addButtonText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '700',
  },
  listContent: {
    paddingHorizontal: 16,
    paddingBottom: 90,
  },
  centerContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  emptyContainer: {
    paddingTop: 60,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  emptySubtitle: {
    fontSize: 12,
    textAlign: 'center',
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
});
