import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  RefreshControl,
  ActivityIndicator,
  TouchableOpacity,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAppTheme } from '../../theme/ThemeContext';
import AppTextInput from '../../common/components/AppTextInput';
import ContainerCard from './ContainerCard';
import containerService from '../../api/containerService';
import authService from '../../api/authService';
import { getFormPermissions } from '../../utils/permissions';

export default function ContainerScreen({ navigation }) {
  const { colors, typography, isDark } = useAppTheme();
  const [currentUser, setCurrentUser] = useState(null);
  const [containers, setContainers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [searchText, setSearchText] = useState('');

  const isFirstRender = useRef(true);

  // Fetch Containers from API
  const fetchContainers = useCallback(async () => {
    try {
      const data = await containerService.getAll();
      const list = Array.isArray(data) ? data : data?.data || [];
      setContainers(list);
    } catch (err) {
      console.warn('Failed to load containers:', err.message);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  // Initial load
  useEffect(() => {
    authService.getCurrentUser().then(setCurrentUser);
    fetchContainers();
  }, [fetchContainers]);

  // Re-fetch on focus
  useEffect(() => {
    const unsubscribe = navigation?.addListener?.('focus', () => {
      fetchContainers();
    });
    return unsubscribe;
  }, [navigation, fetchContainers]);

  // Pull to refresh
  const onRefresh = useCallback(() => {
    setRefreshing(true);
    fetchContainers();
  }, [fetchContainers]);

  // Filtered and Sorted Containers (1:1 with Web sorting & search)
  const filteredContainers = useMemo(() => {
    const list = Array.isArray(containers) ? [...containers] : [];

    // Sort descending by updated/created date
    list.sort((a, b) => {
      const dateA = a.UpdatedDate || a.updatedAt || a.CreatedDate || a.createdAt;
      const dateB = b.UpdatedDate || b.updatedAt || b.CreatedDate || b.createdAt;
      const timeA = dateA ? new Date(dateA).getTime() : 0;
      const timeB = dateB ? new Date(dateB).getTime() : 0;
      if (timeB !== timeA) return timeB - timeA;
      return Number(b.ContainerId || 0) - Number(a.ContainerId || 0);
    });

    if (!searchText.trim()) return list;

    const q = searchText.toLowerCase().trim();
    return list.filter((c) => {
      if (!c) return false;
      const code = (c.ContainerCode || '').toLowerCase();
      const name = (c.ContainerName || '').toLowerCase();
      const status = (c.Status || '').toLowerCase();
      const id = String(c.ContainerId || '');
      return code.includes(q) || name.includes(q) || status.includes(q) || id.includes(q);
    });
  }, [containers, searchText]);

  const handleContainerPress = (container) => {
    navigation.navigate('ContainerForm', {
      containerId: container.ContainerId,
      container,
      mode: 'edit',
    });
  };

  const handleAddNew = () => {
    navigation.navigate('ContainerForm', {
      mode: 'create',
    });
  };

  const renderHeader = () => (
    <View style={styles.headerArea}>
      {/* 1. Header Bar: Title, Count Badge & New Container Button */}
      <View style={styles.titleRow}>
        <View style={styles.titleLeft}>
          <Text
            allowFontScaling={false}
            style={[styles.screenTitle, { color: colors.text, fontFamily: typography.bold }]}
          >
            Containers
          </Text>

          <View
            style={[
              styles.countBadge,
              {
                backgroundColor: isDark ? colors.surfaceSecondary : '#f1f5f9',
                borderColor: colors.border,
              },
            ]}
          >
            <Text
              allowFontScaling={false}
              style={[styles.countBadgeText, { color: colors.textSecondary, fontFamily: typography.medium }]}
            >
              {filteredContainers.length} {filteredContainers.length === 1 ? 'record' : 'records'}
            </Text>
          </View>
        </View>
      </View>

      {/* 2. Search Input (Matches Web placeholder exactly) */}
      <AppTextInput
        placeholder="Search container code, name, status..."
        value={searchText}
        onChangeText={setSearchText}
        style={styles.searchInput}
        autoCapitalize="none"
      />
    </View>
  );

  const renderEmpty = () => {
    if (loading) return null;
    return (
      <View style={styles.emptyContainer}>
        <Text
          allowFontScaling={false}
          style={[styles.emptyTitle, { color: colors.text, fontFamily: typography.bold }]}
        >
          {searchText.trim() ? 'No Matching Containers' : 'No Containers Found'}
        </Text>
        <Text
          allowFontScaling={false}
          style={[styles.emptySubtitle, { color: colors.textSecondary, fontFamily: typography.regular }]}
        >
          {searchText.trim()
            ? 'Try adjusting your search criteria'
            : 'Created container shipments will appear here'}
        </Text>
      </View>
    );
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      {loading && !refreshing ? (
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
      ) : (
        <FlatList
          data={filteredContainers}
          keyExtractor={(item, index) =>
            String(item.ContainerId || item.id || `container-${index}`)
          }
          renderItem={({ item }) => (
            <ContainerCard container={item} onPress={handleContainerPress} />
          )}
          ListHeaderComponent={renderHeader}
          ListEmptyComponent={renderEmpty}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              tintColor={colors.primary}
              colors={[colors.primary]}
            />
          }
        />
      )}

      {/* Floating Action Button (FAB) for Add Container */}
      <TouchableOpacity
        onPress={handleAddNew}
        style={[
          styles.fab,
          {
            backgroundColor: colors.primary,
            shadowColor: '#000000',
          },
        ]}
        activeOpacity={0.85}
        accessibilityLabel="Add Container"
      >
        <MaterialCommunityIcons name="plus" size={28} color="#ffffff" />
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  loadingContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  listContent: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 90, // Clearance for FAB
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
  headerArea: {
    marginBottom: 6,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  titleLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  addNewBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
  },
  addNewBtnText: {
    color: '#ffffff',
    fontSize: 12,
  },
  screenTitle: {
    fontSize: 20,
    letterSpacing: -0.2,
  },
  countBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 1,
  },
  countBadgeText: {
    fontSize: 12,
  },
  searchInput: {
    marginBottom: 10,
  },
  emptyContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 48,
    paddingHorizontal: 24,
  },
  emptyTitle: {
    fontSize: 16,
    marginBottom: 6,
  },
  emptySubtitle: {
    fontSize: 13,
    textAlign: 'center',
  },
});
