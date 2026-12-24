import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  RefreshControl,
  ActivityIndicator,
  TouchableOpacity,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAppTheme } from '../../theme/ThemeContext';
import AppButton from '../../common/components/AppButton';
import AppTextInput from '../../common/components/AppTextInput';
import { showToast } from '../../common/components/AppToast';
import { formatAddress } from '../../utils/addressHelper';
import architectService from '../../api/architectService';
import authService from '../../api/authService';
import { getFormPermissions } from '../../utils/permissions';
import ArchitectCard from './ArchitectCard';

export default function ArchitectMasterScreen({ navigation }) {
  const { colors, isDark } = useAppTheme();
  const [architects, setArchitects] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [searchText, setSearchText] = useState('');
  const [currentUser, setCurrentUser] = useState(null);

  useEffect(() => {
    authService.getCurrentUser().then(setCurrentUser);
  }, []);

  const permissions = getFormPermissions(currentUser, 'ArchitectMaster');

  const fetchArchitects = useCallback(async (isRefresh = false) => {
    if (isRefresh) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    try {
      const data = await architectService.getAll();
      setArchitects(Array.isArray(data) ? data : data?.data || []);
    } catch (err) {
      const msg = err.response?.data?.message || err.message || 'Failed to fetch architects';
      showToast.error(msg);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    fetchArchitects();
    const unsubscribe = navigation.addListener('focus', () => {
      fetchArchitects();
    });
    return unsubscribe;
  }, [navigation, fetchArchitects]);

  // Client-side filtering matching Web ArchitectList.js
  const filteredArchitects = useMemo(() => {
    if (!searchText.trim()) return architects;
    const q = searchText.toLowerCase().trim();
    return architects.filter((a) => {
      if (!a) return false;
      const addr = formatAddress(a.Address).toLowerCase();
      return (
        (a.Name && a.Name.toLowerCase().includes(q)) ||
        (a.FirmName && a.FirmName.toLowerCase().includes(q)) ||
        (a.Phone && a.Phone.toLowerCase().includes(q)) ||
        (a.Email && a.Email.toLowerCase().includes(q)) ||
        addr.includes(q)
      );
    });
  }, [architects, searchText]);

  const handleCreate = () => {
    navigation.navigate('ArchitectForm', { architect: null });
  };

  const handleEdit = (architect) => {
    navigation.navigate('ArchitectForm', { architect });
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]} edges={['bottom']}>
      {/* Top Controls Header */}
      <View
        style={[
          styles.headerContainer,
          {
            backgroundColor: colors.surface,
            borderBottomColor: colors.border,
          },
        ]}
      >
        <View style={styles.searchRow}>
          <View style={styles.searchCol}>
            <AppTextInput
              value={searchText}
              onChangeText={setSearchText}
              placeholder="Search architect, firm, mobile, email..."
              containerStyle={styles.searchInputContainer}
              leftIcon={<MaterialCommunityIcons name="magnify" size={20} color={colors.textSecondary} />}
            />
          </View>
        </View>

        {/* Counter Bar */}
        <View style={styles.counterRow}>
          <Text style={[styles.counterText, { color: colors.textSecondary }]}>
            Showing <Text style={{ fontWeight: '700', color: colors.text }}>{filteredArchitects.length}</Text> of{' '}
            <Text style={{ fontWeight: '700', color: colors.text }}>{architects.length}</Text> architects
          </Text>
        </View>
      </View>

      {/* List Container */}
      {loading && !refreshing ? (
        <View style={styles.centerContainer}>
          <ActivityIndicator size="large" color={colors.primary} />
          <Text style={[styles.loadingText, { color: colors.textSecondary }]}>Loading architects...</Text>
        </View>
      ) : (
        <FlatList
          data={filteredArchitects}
          keyExtractor={(item) => String(item.ArchitectId)}
          renderItem={({ item }) => (
            <ArchitectCard architect={item} onEdit={handleEdit} />
          )}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => fetchArchitects(true)}
              tintColor={colors.primary}
              colors={[colors.primary]}
            />
          }
          ListEmptyComponent={
            <View style={styles.emptyContainer}>
              <MaterialCommunityIcons
                name="office-building-cog-outline"
                size={56}
                color={colors.textSecondary}
                style={{ opacity: 0.5, marginBottom: 12 }}
              />
              <Text style={[styles.emptyTitle, { color: colors.text }]}>No Architects Found</Text>
              <Text style={[styles.emptySub, { color: colors.textSecondary }]}>
                {searchText
                  ? 'No records match your search criteria.'
                  : 'Start by registering your first architect.'}
              </Text>
            </View>
          }
        />
      )}

      {/* Floating Action Button (FAB) identical to Order Screen */}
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
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  headerContainer: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  searchCol: {
    flex: 1,
  },
  searchInputContainer: {
    marginBottom: 0,
  },
  addBtn: {
    height: 48,
    paddingHorizontal: 16,
  },
  counterRow: {
    marginTop: 8,
    marginBottom: 4,
  },
  counterText: {
    fontSize: 12,
  },
  centerContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  loadingText: {
    marginTop: 12,
    fontSize: 14,
  },
  listContent: {
    padding: 16,
    paddingBottom: 90,
  },
  emptyContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 64,
    paddingHorizontal: 24,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '700',
    marginBottom: 4,
  },
  emptySub: {
    fontSize: 13,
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
