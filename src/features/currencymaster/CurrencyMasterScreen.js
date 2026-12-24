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
import CurrencyCard from './CurrencyCard';
import currencyService from '../../api/currencyService';
import authService from '../../api/authService';
import { getFormPermissions } from '../../utils/permissions';

export default function CurrencyMasterScreen({ navigation }) {
  const { colors, isDark } = useAppTheme();
  const [currentUser, setCurrentUser] = useState(null);
  const [allCurrencies, setAllCurrencies] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [searchText, setSearchText] = useState('');

  useEffect(() => {
    authService.getCurrentUser().then(setCurrentUser);
  }, []);

  const permissions = getFormPermissions(currentUser, 'CurrencyMaster');

  // Load Currencies
  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await currencyService.getAll();
      const list = Array.isArray(res) ? res : res.data || [];
      setAllCurrencies(list);
    } catch (err) {
      console.warn('[CurrencyMasterScreen] Load error:', err.message);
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

  // Sort by CurrencyId
  const sortedCurrencies = useMemo(() => {
    const list = [...allCurrencies];
    return list.sort((a, b) => {
      return Number(a.CurrencyId || 0) - Number(b.CurrencyId || 0);
    });
  }, [allCurrencies]);

  // Client-Side Search (Matching Web CurrencyList.js)
  const filteredCurrencies = useMemo(() => {
    if (!searchText.trim()) return sortedCurrencies;
    const q = searchText.toLowerCase().trim();
    return sortedCurrencies.filter((c) => {
      if (!c) return false;
      const code = (c.CurrencyCode || '').toLowerCase();
      const name = (c.CurrencyName || '').toLowerCase();
      const symbol = (c.CurrencySymbol || '').toLowerCase();
      return code.includes(q) || name.includes(q) || symbol.includes(q);
    });
  }, [sortedCurrencies, searchText]);

  const handleEdit = (currency) => {
    navigation.navigate('CurrencyForm', { currency });
  };

  const handleCreate = () => {
    navigation.navigate('CurrencyForm', { currency: null });
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      {/* 1. Search Bar */}
      <View style={[styles.topFilterBar, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}>
        <AppTextInput
          placeholder="Search by currency code, name or symbol..."
          value={searchText}
          onChangeText={setSearchText}
          icon="magnify"
          style={{ marginBottom: 0 }}
        />
      </View>

      {/* 2. Subheader with Counter */}
      <View style={styles.subHeader}>
        <Text style={[styles.countText, { color: colors.textSecondary }]}>
          {filteredCurrencies.length} {filteredCurrencies.length === 1 ? 'Currency' : 'Currencies'}
        </Text>
      </View>

      {/* 3. Currencies Cards List */}
      {loading && !refreshing ? (
        <View style={styles.centerContainer}>
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
      ) : (
        <FlatList
          data={filteredCurrencies}
          keyExtractor={(item) => String(item.CurrencyId || Math.random())}
          renderItem={({ item }) => (
            <CurrencyCard currency={item} onEdit={handleEdit} />
          )}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[colors.primary]} />
          }
          ListEmptyComponent={
            <View style={styles.emptyContainer}>
              <MaterialCommunityIcons
                name="currency-usd-off"
                size={48}
                color={colors.textTertiary}
              />
              <Text style={[styles.emptyTitle, { color: colors.text }]}>
                No Currencies Found
              </Text>
              <Text style={[styles.emptySubtitle, { color: colors.textSecondary }]}>
                {searchText ? 'Try adjusting your search query' : 'Add your first enterprise currency'}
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
    paddingBottom: 12,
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
