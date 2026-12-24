import React, { useState, useEffect, useCallback, useRef } from 'react';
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
import FactoryCard from './FactoryCard';
import factoryService from '../../api/factoryService';
import authService from '../../api/authService';
import { getFormPermissions } from '../../utils/permissions';

const PAGE_SIZE = 10;

export default function FactoryMasterScreen({ navigation }) {
  const { colors, isDark } = useAppTheme();
  const [currentUser, setCurrentUser] = useState(null);
  const [factories, setFactories] = useState([]);
  const [totalCount, setTotalCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [searchText, setSearchText] = useState('');

  const isFirstRender = useRef(true);

  // Fetch Factories from API with pagination (limit + offset)
  const fetchFactories = useCallback(async (offset = 0, isAppend = false, query = '') => {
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

      const res = await factoryService.getAll(params);
      const list = Array.isArray(res) ? res : res.data || [];
      const total = res.count !== undefined ? res.count : list.length;

      setTotalCount(total);
      if (isAppend) {
        setFactories((prev) => [...prev, ...list]);
      } else {
        setFactories(list);
      }
    } catch (err) {
      console.warn('Failed to load factories:', err.message);
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  }, [refreshing]);

  // Initial load
  useEffect(() => {
    authService.getCurrentUser().then(setCurrentUser);
    fetchFactories(0, false, '');
  }, []);

  const permissions = getFormPermissions(currentUser, 'FactoryMaster');

  // Debounced search on query changes
  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }

    const timer = setTimeout(() => {
      fetchFactories(0, false, searchText);
    }, 350);

    return () => clearTimeout(timer);
  }, [searchText, fetchFactories]);

  // Re-fetch whenever screen comes into focus
  useEffect(() => {
    const unsubscribe = navigation.addListener('focus', () => {
      fetchFactories(0, false, searchText);
    });
    return unsubscribe;
  }, [navigation, searchText, fetchFactories]);

  // Pull to refresh
  const onRefresh = async () => {
    setRefreshing(true);
    await fetchFactories(0, false, searchText);
    setRefreshing(false);
  };

  // Load more on scroll reach bottom
  const handleLoadMore = () => {
    if (loading || loadingMore || refreshing) return;
    if (factories.length < totalCount) {
      fetchFactories(factories.length, true, searchText);
    }
  };

  const handleEdit = (factory) => {
    navigation.navigate('FactoryForm', { factory: { ...factory } });
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      {/* 1. Top Search Header Bar */}
      <View style={[styles.topBar, { backgroundColor: isDark ? colors.surface : colors.surface, borderBottomColor: colors.border }]}>
        <AppTextInput
          placeholder="Search factory, contact, phone, currency..."
          icon="magnify"
          value={searchText}
          onChangeText={setSearchText}
          style={{ marginBottom: 0 }}
        />
      </View>

      {/* 2. Factory Cards List */}
      {loading && !refreshing && factories.length === 0 ? (
        <View style={styles.centerContainer}>
          <ActivityIndicator size="large" color={colors.primary} />
          <Text style={[styles.loadingText, { color: colors.textSecondary }]}>
            Loading Factory Master...
          </Text>
        </View>
      ) : (
        <FlatList
          data={factories}
          keyExtractor={(item) => String(item.FactoryId || item.id || Math.random())}
          renderItem={({ item }) => (
            <FactoryCard
              factory={item}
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
                {totalCount > 0
                  ? `Showing ${factories.length} of ${totalCount} Manufacturers`
                  : '0 Manufacturers Registered'}
              </Text>
            </View>
          }
          ListFooterComponent={
            loadingMore ? (
              <View style={styles.footerLoader}>
                <ActivityIndicator size="small" color={colors.primary} />
                <Text style={[styles.footerText, { color: colors.textSecondary }]}>
                  Loading more factories...
                </Text>
              </View>
            ) : factories.length > 0 && factories.length >= totalCount && totalCount > PAGE_SIZE ? (
              <View style={styles.footerEnd}>
                <Text style={[styles.footerEndText, { color: colors.textTertiary }]}>
                  All {totalCount} manufacturers loaded
                </Text>
              </View>
            ) : null
          }
          ListEmptyComponent={
            !loading ? (
              <View style={styles.emptyContainer}>
                <MaterialCommunityIcons
                  name="store-outline"
                  size={54}
                  color={colors.textTertiary}
                  style={{ marginBottom: 12 }}
                />
                <Text style={[styles.emptyTitle, { color: colors.text }]}>
                  No Factories Found
                </Text>
                <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
                  {searchText
                    ? 'No manufacturing partners match your search query. Try different keywords.'
                    : 'Get started by adding your first factory supplier partner using the button below.'}
                </Text>
              </View>
            ) : null
          }
        />
      )}

      {/* 3. Floating Action Button (FAB) permanently locked on bottom right */}
      {permissions.canCreate && (
        <TouchableOpacity
          onPress={() => navigation.navigate('FactoryForm', { factory: null })}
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
  topBar: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
  listContent: {
    padding: 14,
    paddingBottom: 90, // Clearance for fixed FAB
  },
  summaryBar: {
    marginBottom: 8,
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
