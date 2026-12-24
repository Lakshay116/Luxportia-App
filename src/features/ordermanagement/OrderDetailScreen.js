import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  RefreshControl,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  StatusBar,
  Modal,
  Share,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAppTheme } from '../../theme/ThemeContext';
import AppTextInput from '../../common/components/AppTextInput';
import AppStatusBadge from '../../common/components/AppStatusBadge';
import { showToast, showConfirm } from '../../common/components';
import OrderItemCard from './OrderItemCard';
import { parseNormalizedDimensionKey } from './OrderFormScreen';
import orderService from '../../api/orderService';
import authService from '../../api/authService';
import { exportReportToCSV } from '../../utils/exportHelper';
import { getFormPermissions } from '../../utils/permissions';

export default function OrderDetailScreen({
  route,
  navigation,
}) {
  const { colors, isDark } = useAppTheme();
  const orderId = route.params?.orderId;

  const [currentUser, setCurrentUser] = useState(null);
  const [order, setOrder] = useState(null);
  const [orderItems, setOrderItems] = useState([]);
  const [deletedItems, setDeletedItems] = useState([]);
  const [activeItemSubTab, setActiveItemSubTab] = useState('active'); // 'active' | 'deleted'
  const [selectedItemIds, setSelectedItemIds] = useState([]);
  const [isBulkApprovingQC, setIsBulkApprovingQC] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [searchText, setSearchText] = useState('');
  const [actionLoading, setActionLoading] = useState(false);
  const [isMenuVisible, setIsMenuVisible] = useState(false);

  useEffect(() => {
    authService.getCurrentUser().then(setCurrentUser);
  }, []);

  const fetchOrderDetail = useCallback(async () => {
    if (!orderId) return;
    try {
      const data = await orderService.getById(orderId);
      if (data) {
        setOrder(data);
        const allApiItems = Array.isArray(data.OrderItems) ? data.OrderItems : [];
        setOrderItems(allApiItems.filter((oi) => !oi.IsDeleted && oi.ContainerStatus !== 'Deleted'));
        setDeletedItems(allApiItems.filter((oi) => oi.IsDeleted || oi.ContainerStatus === 'Deleted'));
        setSelectedItemIds([]);
      }
    } catch (err) {
      console.warn('Failed to load order detail:', err.message);
    }
  }, [orderId]);

  useEffect(() => {
    setLoading(true);
    fetchOrderDetail().finally(() => setLoading(false));
  }, [fetchOrderDetail]);

  // Re-fetch whenever screen comes into focus
  useEffect(() => {
    const unsubscribe = navigation.addListener('focus', () => {
      fetchOrderDetail();
    });
    return unsubscribe;
  }, [navigation, fetchOrderDetail]);

  const onRefresh = async () => {
    setRefreshing(true);
    await fetchOrderDetail();
    setRefreshing(false);
  };

  const handleFinalizeOrder = () => {
    showConfirm({
      title: 'Finalize Order',
      message: 'Lock commercial prices and send order to manufacturing/production?',
      confirmText: 'Finalize',
      type: 'info',
      confirmVariant: 'primary',
      onConfirm: async () => {
        setActionLoading(true);
        try {
          await orderService.update(orderId, {
            OrderStatus: 'Finalized',
            FinalizedDate: new Date().toISOString(),
          });
          showToast.success('Order finalized and sent to manufacturing!');
          await fetchOrderDetail();
        } catch (err) {
          showToast.error(err.message || 'Failed to finalize order');
        } finally {
          setActionLoading(false);
        }
      },
    });
  };

  const handleReopenOrder = () => {
    showConfirm.warning({
      title: 'Reopen Order',
      message: 'Reopen order back to Draft mode to edit commercial items and pricing?',
      confirmText: 'Reopen',
      onConfirm: async () => {
        setActionLoading(true);
        try {
          await orderService.update(orderId, {
            OrderStatus: 'Draft',
          });
          showToast.success('Order reopened to Draft! Commercial fields and items are now editable.');
          await fetchOrderDetail();
        } catch (err) {
          showToast.error(err.message || 'Failed to reopen order');
        } finally {
          setActionLoading(false);
        }
      },
    });
  };

  const handleEditOrder = () => {
    if (!order) return;
    navigation.navigate('OrderForm', {
      orderId: order.OrderId || orderId,
      order,
    });
  };

  const handleDeleteOrder = () => {
    if (!order) return;

    showConfirm.delete({
      title: 'Delete Order',
      message: `Are you sure you want to delete order "${order.OrderCode || order.ProjectName || 'this order'}"? All attached items will be permanently removed.`,
      confirmText: 'Delete',
      onConfirm: async () => {
        setActionLoading(true);
        try {
          await orderService.delete(order.OrderId || orderId);
          showToast.success('Order deleted successfully');
          navigation.goBack();
        } catch (err) {
          showToast.error(err.message || 'Failed to delete order');
        } finally {
          setActionLoading(false);
        }
      },
    });
  };

  const handleAddItem = () => {
    navigation.navigate('OrderItemForm', {
      orderId,
      order,
      orderItem: null,
    });
  };

  const handleEditItem = (item) => {
    navigation.navigate('OrderItemForm', {
      orderId,
      orderItem: item,
      order,
    });
  };

  const handleExportItems = async () => {
    if (!orderItems || orderItems.length === 0) {
      showToast.info('There are no items to export in this order.');
      return;
    }

    const exportData = filteredItems.map((oi) => {
      const qty = Number(oi.Quantity || 1);
      const mrp = oi.MRP !== undefined && oi.MRP !== null ? Number(oi.MRP) : Number(oi.Rate || oi.Item?.MRP || 0);
      const ownerRate = Number(oi.Rate || 0);
      const custRate = Number(oi.CustomerPrice !== undefined ? oi.CustomerPrice : oi.Rate || 0);
      const cbm = Number(oi.Item?.CBM || 0);

      return {
        ItemCode: oi.Item?.ItemCode || '-',
        ItemName: oi.Item?.ItemName || '-',
        Category: oi.Item?.Category || '-',
        Factory: oi.Factory?.FactoryName || oi.Item?.Factory?.FactoryName || '-',
        Dimension: oi.Item?.Dimension || '-',
        Material: oi.Item?.Material || '-',
        ColorFinish: oi.Item?.ColorFinish || '-',
        Quantity: qty,
        TotalCBM: (cbm * qty).toFixed(3),
        TotalMRP: mrp * qty,
        OwnerPrice: Number(oi.TotalPrice !== undefined ? oi.TotalPrice : ownerRate * qty),
        CustomerPrice: custRate * qty,
        QCStatus: oi.QCStatus || 'Pending',
        PackingStatus: oi.PackingStatus || 'Pending',
        ContainerStatus: oi.ContainerStatus || 'Pending',
      };
    });

    const exportCols = [
      { label: 'Item Code', key: 'ItemCode' },
      { label: 'Item Name', key: 'ItemName' },
      { label: 'Category', key: 'Category' },
      { label: 'Factory', key: 'Factory' },
      { label: 'Dimension', key: 'Dimension' },
      { label: 'Material', key: 'Material' },
      { label: 'Color / Finish', key: 'ColorFinish' },
      { label: 'Quantity', key: 'Quantity' },
      { label: 'Total CBM (m³)', key: 'TotalCBM' },
      { label: 'Total MRP (₹)', key: 'TotalMRP' },
      { label: 'Owner Price (₹)', key: 'OwnerPrice' },
      { label: 'Customer Price (₹)', key: 'CustomerPrice' },
      { label: 'QC Status', key: 'QCStatus' },
      { label: 'Packing Status', key: 'PackingStatus' },
      { label: 'Container Status', key: 'ContainerStatus' },
    ];

    const orderDisplay = order?.OrderCode || (order?.OrderId ? `SO-${String(order.OrderId).padStart(3, '0')}` : `Order_${orderId}`);
    await exportReportToCSV(exportData, exportCols, `Order_${orderDisplay}_Items`);
  };

  const handleExportQCPdf = async (filter = 'all') => {
    if (!orderId) return;
    try {
      const msg = filter === 'approved'
        ? 'Generating QC report for Approved items...'
        : 'Generating QC report for All items...';
      showToast.info(msg);
      const res = await orderService.exportQCPdf(orderId, { filter });
      const filename = res?.filename || (filter === 'approved' ? `Order_${orderId}_QC_Approved_Report.pdf` : `Order_${orderId}_QC_Report.pdf`);
      if (res?.savedToDownloads) {
        showToast.success(`QC report downloaded to Downloads folder:\n${filename}`);
      } else {
        showToast.success(`QC report generated: ${filename}`);
      }
    } catch (err) {
      console.warn('QC PDF Export Error:', err);
      showToast.error(err.message || 'Failed to generate QC report PDF');
    }
  };

  const filteredItems = useMemo(() => {
    if (!searchText.trim()) return orderItems;
    const q = searchText.toLowerCase();
    return orderItems.filter((oi) => {
      const code = (oi.Item?.ItemCode || '').toLowerCase();
      const name = (oi.Item?.ItemName || '').toLowerCase();
      const cat = (oi.Item?.Category || '').toLowerCase();
      const fact = (oi.Factory?.FactoryName || oi.Item?.Factory?.FactoryName || '').toLowerCase();
      const st = (oi.Status || oi.QCStatus || '').toLowerCase();
      return code.includes(q) || name.includes(q) || cat.includes(q) || fact.includes(q) || st.includes(q);
    });
  }, [orderItems, searchText]);

  const filteredDeletedItems = useMemo(() => {
    if (!searchText.trim()) return deletedItems;
    const q = searchText.toLowerCase();
    return deletedItems.filter((oi) => {
      const code = (oi.Item?.ItemCode || '').toLowerCase();
      const name = (oi.Item?.ItemName || '').toLowerCase();
      const cat = (oi.Item?.Category || '').toLowerCase();
      const fact = (oi.Factory?.FactoryName || oi.Item?.Factory?.FactoryName || '').toLowerCase();
      return code.includes(q) || name.includes(q) || cat.includes(q) || fact.includes(q);
    });
  }, [deletedItems, searchText]);

  const handleRestoreItem = async (itemToRestore) => {
    // Check if an active item with the same specification already exists in active items
    const resFactoryId = String(itemToRestore.FactoryId || itemToRestore.Factory?.FactoryId || itemToRestore.Item?.FactoryId || '');
    const resItemId = itemToRestore.ItemId || itemToRestore.Item?.ItemId;
    const resCode = (itemToRestore.Item?.ItemCode || itemToRestore.ItemCode || '').toString().toLowerCase().trim();
    const resColor = (itemToRestore.Color || itemToRestore.ColorMaster?.ColorName || '').toString().toLowerCase().trim();
    const resPlacement = (itemToRestore.Placement || '').toString().toLowerCase().trim();
    const resDimL = itemToRestore.DimensionLength !== null && itemToRestore.DimensionLength !== undefined ? Number(itemToRestore.DimensionLength) : null;
    const resDimW = itemToRestore.DimensionWidth !== null && itemToRestore.DimensionWidth !== undefined ? Number(itemToRestore.DimensionWidth) : null;
    const resDimH = itemToRestore.DimensionHeight !== null && itemToRestore.DimensionHeight !== undefined ? Number(itemToRestore.DimensionHeight) : null;
    const resDimKey = parseNormalizedDimensionKey(resDimL, resDimW, resDimH, itemToRestore.Dimension || itemToRestore.Item?.Dimension);

    const activeDuplicate = orderItems.find((active) => {
      const actFactoryId = String(active.FactoryId || active.Factory?.FactoryId || active.Item?.FactoryId || '');
      if (resFactoryId && actFactoryId && resFactoryId !== actFactoryId) return false;

      const actItemId = active.ItemId || active.Item?.ItemId;
      const actCode = (active.Item?.ItemCode || active.ItemCode || '').toString().toLowerCase().trim();
      const isSameItem = (resItemId && actItemId && String(resItemId) === String(actItemId)) ||
        (resCode && actCode && resCode === actCode);
      if (!isSameItem) return false;

      const actColor = (active.Color || active.ColorMaster?.ColorName || '').toString().toLowerCase().trim();
      if (resColor !== actColor) return false;

      const actPlacement = (active.Placement || '').toString().toLowerCase().trim();
      if (resPlacement !== actPlacement) return false;

      const actDimL = active.DimensionLength !== null && active.DimensionLength !== undefined ? Number(active.DimensionLength) : null;
      const actDimW = active.DimensionWidth !== null && active.DimensionWidth !== undefined ? Number(active.DimensionWidth) : null;
      const actDimH = active.DimensionHeight !== null && active.DimensionHeight !== undefined ? Number(active.DimensionHeight) : null;
      const actDimKey = parseNormalizedDimensionKey(actDimL, actDimW, actDimH, active.Dimension || active.Item?.Dimension);

      return resDimKey === actDimKey;
    });

    if (activeDuplicate) {
      showToast.warning('Item with same specification already exists in active items.');
      return;
    }

    try {
      await orderService.restoreItem(itemToRestore.OrderItemId);
      showToast.success('Line item restored successfully');
      await fetchOrderDetail();
    } catch (err) {
      showToast.error(err.message || 'Failed to restore item');
    }
  };

  const handleBulkApproveQC = async () => {
    if (selectedItemIds.length === 0) return;
    setIsBulkApprovingQC(true);
    try {
      for (const itemId of selectedItemIds) {
        await orderService.updateItem(itemId, { QCStatus: 'Approved' });
      }

      // Check if all active items in the order are now QC Approved
      const remainingUnapproved = orderItems.filter(
        (oi) =>
          !selectedItemIds.includes(oi.OrderItemId) &&
          (oi.QCStatus || '').toLowerCase() !== 'approved'
      );

      if (remainingUnapproved.length === 0 && orderId) {
        await orderService.update(orderId, {
          OrderStatus: 'QCApproved',
          QCApprovedDate: new Date().toISOString(),
        });
      }

      showToast.success(`${selectedItemIds.length} item(s) QC Approved!`);
      setSelectedItemIds([]);
      await fetchOrderDetail();
    } catch (err) {
      console.error('Bulk Approve QC Error:', err);
      showToast.error(err.message || 'Failed to approve QC for selected items');
    } finally {
      setIsBulkApprovingQC(false);
    }
  };

  const orderCode = order?.OrderCode || (order?.OrderId ? `SO-${String(order.OrderId).padStart(3, '0')}` : `Order #${orderId || ''}`);
  const projectName = order?.ProjectName || 'Untitled Project';
  const status = order?.OrderStatus || 'Draft';
  const customerName = order?.Customer?.CustomerName || '—';
  const isDraft = !status || status === 'Draft';
  const isFinalized = status === 'Finalized';
  const isQCApproved = status === 'QCApproved';
  const hasItems = orderItems.length > 0;
  const isAdmin = String(currentUser?.role || currentUser?.Role || '').toLowerCase() === 'admin';
  const permissions = getFormPermissions(currentUser, 'Orders');

  const getStatusBadgeConfig = (st) => {
    switch (st) {
      case 'Finalized':
        return { label: 'In Production', type: 'info' };
      case 'QCApproved':
        return { label: 'QC Approved', type: 'success' };
      case 'Packed':
        return { label: 'Packed', type: 'info' };
      case 'Shipped':
        return { label: 'Shipped', type: 'primary' };
      case 'Closed':
        return { label: 'Closed', type: 'default' };
      case 'Draft':
      default:
        return { label: 'Draft', type: 'warning' };
    }
  };

  const statusConfig = getStatusBadgeConfig(status);

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} />

      {/* 1. Modern Custom Top Bar (Clean & Focused) */}
      <SafeAreaView edges={['top']} style={[styles.topSafeArea, { backgroundColor: isDark ? colors.surface : colors.surface, borderBottomColor: colors.border }]}>
        <View style={styles.topNavRow}>
          {/* Back Button */}
          <TouchableOpacity
            onPress={() => navigation.goBack()}
            style={styles.navBtn}
            activeOpacity={0.7}
          >
            <MaterialCommunityIcons name="arrow-left" size={24} color={colors.text} />
          </TouchableOpacity>

          {/* Center Title, Order Code & Status Badge */}
          <View style={styles.navTitleContainer}>
            <View style={styles.titleBadgeRow}>
              <Text style={[styles.navTitleText, { color: colors.text }]} numberOfLines={1}>
                {orderCode}
              </Text>
              <AppStatusBadge label={statusConfig.label} type={statusConfig.type} />
            </View>
            <Text style={[styles.navSubtitleText, { color: colors.textSecondary }]} numberOfLines={1}>
              {projectName} • <Text style={{ fontWeight: '600', color: colors.text }}>{customerName}</Text>
            </Text>
          </View>

          {/* Top Right Three-Dot Action Menu Button */}
          <TouchableOpacity
            onPress={() => setIsMenuVisible(true)}
            style={styles.navBtn}
            activeOpacity={0.7}
          >
            <MaterialCommunityIcons name="dots-vertical" size={24} color={colors.text} />
          </TouchableOpacity>
        </View>
      </SafeAreaView>

      {/* 2. Top-Right Action Menu Popup Modal */}
      <Modal
        visible={isMenuVisible}
        transparent
        animationType="fade"
        statusBarTranslucent={true}
        onRequestClose={() => setIsMenuVisible(false)}
      >
        <TouchableOpacity
          style={styles.modalBackdrop}
          activeOpacity={1}
          onPress={() => setIsMenuVisible(false)}
        >
          <View
            style={[
              styles.menuCard,
              {
                backgroundColor: isDark ? colors.surface : '#ffffff',
                borderColor: colors.border,
              },
            ]}
          >
            {/* Header info in menu */}
            <View style={[styles.menuHeader, { borderBottomColor: colors.border }]}>
              <Text style={[styles.menuHeaderTitle, { color: colors.textSecondary }]}>
                ORDER OPTIONS
              </Text>
              <AppStatusBadge label={statusConfig.label} type={statusConfig.type} />
            </View>

            {/* Edit Order Option */}
            {permissions.canUpdate && (
              <TouchableOpacity
                style={[styles.menuItem, { borderBottomColor: isDark ? 'rgba(255, 255, 255, 0.06)' : 'rgba(0, 0, 0, 0.05)' }]}
                activeOpacity={0.7}
                onPress={() => {
                  setIsMenuVisible(false);
                  handleEditOrder();
                }}
              >
                <Text style={[styles.menuItemTitle, { color: colors.text }]}>Edit Order</Text>
                <Text style={[styles.menuItemSubtitle, { color: colors.textSecondary }]}>Edit customer or project details</Text>
              </TouchableOpacity>
            )}

            {/* Finalize Order Option (Draft & Has Items) */}
            {isDraft && hasItems && permissions.canUpdate && (
              <TouchableOpacity
                style={[styles.menuItem, { borderBottomColor: isDark ? 'rgba(255, 255, 255, 0.06)' : 'rgba(0, 0, 0, 0.05)' }]}
                activeOpacity={0.7}
                onPress={() => {
                  setIsMenuVisible(false);
                  handleFinalizeOrder();
                }}
              >
                <Text style={[styles.menuItemTitle, { color: colors.primary }]}>Finalize Order</Text>
                <Text style={[styles.menuItemSubtitle, { color: colors.textSecondary }]}>Lock prices & send to production</Text>
              </TouchableOpacity>
            )}

            {/* Reopen Order Option (Admin Only when not in Draft) */}
            {!isDraft && isAdmin && (
              <TouchableOpacity
                style={[styles.menuItem, { borderBottomColor: isDark ? 'rgba(255, 255, 255, 0.06)' : 'rgba(0, 0, 0, 0.05)' }]}
                activeOpacity={0.7}
                onPress={() => {
                  setIsMenuVisible(false);
                  handleReopenOrder();
                }}
              >
                <Text style={[styles.menuItemTitle, { color: '#f59e0b' }]}>Reopen Order</Text>
                <Text style={[styles.menuItemSubtitle, { color: colors.textSecondary }]}>Revert to Draft (Admin only)</Text>
              </TouchableOpacity>
            )}

            {/* Export Order Items Option */}
            {hasItems && permissions.canExport && (
              <TouchableOpacity
                style={[styles.menuItem, { borderBottomColor: isDark ? 'rgba(255, 255, 255, 0.06)' : 'rgba(0, 0, 0, 0.05)' }]}
                activeOpacity={0.7}
                onPress={() => {
                  setIsMenuVisible(false);
                  handleExportItems();
                }}
              >
                <Text style={[styles.menuItemTitle, { color: colors.text }]}>Export Order Items</Text>
                <Text style={[styles.menuItemSubtitle, { color: colors.textSecondary }]}>Export full Excel (.xlsx) summary</Text>
              </TouchableOpacity>
            )}

            {/* QC Report PDF Option with 2 Sub-options */}
            {hasItems && (
              <TouchableOpacity
                style={[styles.menuItem, { borderBottomColor: isDark ? 'rgba(255, 255, 255, 0.06)' : 'rgba(0, 0, 0, 0.05)' }]}
                activeOpacity={0.7}
                onPress={() => {
                  setIsMenuVisible(false);
                  Alert.alert(
                    'Download QC Report',
                    'Choose report scope:',
                    [
                      { text: 'Cancel', style: 'cancel' },
                      { text: 'QC Approved Items', onPress: () => handleExportQCPdf('approved') },
                      { text: 'All Items', onPress: () => handleExportQCPdf('all') },
                    ]
                  );
                }}
              >
                <Text style={[styles.menuItemTitle, { color: '#ef4444' }]}>QC Report (.pdf)</Text>
                <Text style={[styles.menuItemSubtitle, { color: colors.textSecondary }]}>Export official QC inspection report</Text>
              </TouchableOpacity>
            )}

            {/* Delete Order Option */}
            {permissions.canDelete && (
              <TouchableOpacity
                style={[styles.menuItem, { borderBottomWidth: 0 }]}
                activeOpacity={0.7}
                onPress={() => {
                  setIsMenuVisible(false);
                  handleDeleteOrder();
                }}
              >
                <Text style={[styles.menuItemTitle, { color: '#ef4444' }]}>Delete Order</Text>
                <Text style={[styles.menuItemSubtitle, { color: colors.textSecondary }]}>Permanently remove order & items</Text>
              </TouchableOpacity>
            )}
          </View>
        </TouchableOpacity>
      </Modal>

      {/* 3. Search Bar */}
      <View style={[styles.searchSection, { backgroundColor: isDark ? colors.surface : colors.surface, borderBottomColor: colors.border }]}>
        <AppTextInput
          placeholder={
            activeItemSubTab === 'active'
              ? 'Search item code, product name, factory...'
              : 'Search removed items...'
          }
          icon="magnify"
          value={searchText}
          onChangeText={setSearchText}
          style={{ marginBottom: 0 }}
        />
      </View>

      {/* 3.1. Sub-Tabs: Active vs Removed (Permanent Parity with Web ERP) */}
      <View style={[styles.subTabsContainer, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}>
        <TouchableOpacity
          onPress={() => {
            setActiveItemSubTab('active');
            setSelectedItemIds([]);
          }}
          style={[
            styles.subTabItem,
            activeItemSubTab === 'active' && {
              borderBottomColor: colors.primary,
              borderBottomWidth: 2.5,
            },
          ]}
          activeOpacity={0.7}
        >
          <Text
            style={[
              styles.subTabText,
              {
                color: activeItemSubTab === 'active' ? colors.primary : colors.textSecondary,
                fontWeight: activeItemSubTab === 'active' ? '700' : '500',
              },
            ]}
          >
            Active ({orderItems.length})
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          onPress={() => {
            setActiveItemSubTab('deleted');
            setSelectedItemIds([]);
          }}
          style={[
            styles.subTabItem,
            activeItemSubTab === 'deleted' && {
              borderBottomColor: '#ef4444',
              borderBottomWidth: 2.5,
            },
          ]}
          activeOpacity={0.7}
        >
          <Text
            style={[
              styles.subTabText,
              {
                color: activeItemSubTab === 'deleted' ? '#ef4444' : colors.textSecondary,
                fontWeight: activeItemSubTab === 'deleted' ? '700' : '500',
              },
            ]}
          >
            Removed ({deletedItems.length})
          </Text>
        </TouchableOpacity>
      </View>

      {/* 3.2. Bulk QC Floating Action Bar (Web ERP Parity) */}
      {selectedItemIds.length > 0 && activeItemSubTab === 'active' && !isDraft && permissions.canUpdate && (
        <View style={[styles.bulkQcBar, { backgroundColor: isDark ? colors.surface : '#ffffff', borderColor: colors.border }]}>
          <View style={styles.bulkQcLeft}>
            <Text style={[styles.bulkCountText, { color: colors.text }]}>
              {selectedItemIds.length} selected
            </Text>
            <TouchableOpacity
              onPress={() => setSelectedItemIds([])}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            >
              <Text style={[styles.clearText, { color: colors.textTertiary }]}>Clear</Text>
            </TouchableOpacity>
          </View>

          <TouchableOpacity
            onPress={handleBulkApproveQC}
            disabled={isBulkApprovingQC}
            style={styles.bulkApproveBtn}
            activeOpacity={0.8}
          >
            {isBulkApprovingQC ? (
              <ActivityIndicator size="small" color="#ffffff" />
            ) : (
              <>
                <MaterialCommunityIcons name="check-circle" size={16} color="#ffffff" />
                <Text style={styles.bulkApproveBtnText}>
                  Approve QC ({selectedItemIds.length})
                </Text>
              </>
            )}
          </TouchableOpacity>
        </View>
      )}

      {/* 4. Order Items List */}
      {loading && !refreshing ? (
        <View style={styles.centerContainer}>
          <ActivityIndicator size="large" color={colors.primary} />
          <Text style={[styles.loadingText, { color: colors.textSecondary }]}>
            Loading Order Items...
          </Text>
        </View>
      ) : (
        <FlatList
          data={activeItemSubTab === 'active' ? filteredItems : filteredDeletedItems}
          keyExtractor={(item, idx) => String(item.OrderItemId || item.id || `item-${idx}`)}
          renderItem={({ item }) => (
            <OrderItemCard
              orderItem={item}
              serviceChargePercent={Number(order?.ServiceChargePercent ?? 5)}
              orderAttachments={order?.Attachments || []}
              isDraft={isDraft}
              selectable={activeItemSubTab === 'active' && !isDraft && permissions.canUpdate}
              isSelected={selectedItemIds.includes(item.OrderItemId)}
              onToggleSelect={() => {
                setSelectedItemIds((prev) =>
                  prev.includes(item.OrderItemId)
                    ? prev.filter((id) => id !== item.OrderItemId)
                    : [...prev, item.OrderItemId]
                );
              }}
              onEdit={activeItemSubTab === 'active' && permissions.canUpdate ? handleEditItem : undefined}
              onRestore={activeItemSubTab === 'deleted' && permissions.canUpdate ? handleRestoreItem : undefined}
            />
          )}
          contentContainerStyle={styles.listContent}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              colors={[colors.primary]}
              tintColor={colors.primary}
            />
          }
          ListHeaderComponent={
            <View style={styles.listHeaderRow}>
              <View style={styles.listCountChip}>
                <MaterialCommunityIcons name="format-list-bulleted" size={14} color={colors.primary} />
                <Text style={[styles.listCountText, { color: colors.text }]}>
                  {activeItemSubTab === 'active' ? filteredItems.length : filteredDeletedItems.length}{' '}
                  {(activeItemSubTab === 'active' ? filteredItems.length : filteredDeletedItems.length) === 1 ? 'Item' : 'Items'}
                </Text>
              </View>
              {searchText ? (
                <Text style={[styles.filterIndicator, { color: colors.textSecondary }]}>
                  Filtered results
                </Text>
              ) : null}
            </View>
          }
          ListEmptyComponent={
            <View style={styles.emptyContainer}>
              <MaterialCommunityIcons
                name={activeItemSubTab === 'active' ? 'package-variant-closed' : 'delete-empty-outline'}
                size={54}
                color={colors.textTertiary}
                style={{ marginBottom: 12 }}
              />
              <Text style={[styles.emptyTitle, { color: colors.text }]}>
                {activeItemSubTab === 'active' ? 'No Items Found' : 'No Removed Items'}
              </Text>
              <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
                {searchText
                  ? 'No items match your search filter.'
                  : activeItemSubTab === 'active'
                  ? isDraft
                    ? 'Add catalog items to this order using the plus button below.'
                    : 'No items in this order.'
                  : 'Items removed from this order will appear here.'}
              </Text>
            </View>
          }
        />
      )}

      {/* 5. Floating Action Button (FAB) - Strictly shown ONLY in Draft with Create Access and Active Tab */}
      {isDraft && permissions.canCreate && activeItemSubTab === 'active' && (
        <TouchableOpacity
          onPress={handleAddItem}
          style={[
            styles.fab,
            {
              backgroundColor: colors.primary,
              shadowColor: '#000000',
            },
          ]}
          activeOpacity={0.85}
        >
          <MaterialCommunityIcons name="plus" size={30} color="#ffffff" />
        </TouchableOpacity>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  topSafeArea: {
    borderBottomWidth: 1,
  },
  topNavRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 10,
    gap: 12,
  },
  navBtn: {
    padding: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  navTitleContainer: {
    flex: 1,
  },
  titleBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  navTitleText: {
    fontSize: 16,
    fontWeight: '800',
    letterSpacing: 0.2,
  },
  navSubtitleText: {
    fontSize: 12,
    marginTop: 2,
  },
  searchSection: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderBottomWidth: 1,
  },
  listContent: {
    padding: 14,
    paddingBottom: 90,
  },
  listHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
    paddingHorizontal: 2,
  },
  listCountChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  listCountText: {
    fontSize: 13,
    fontWeight: '700',
  },
  filterIndicator: {
    fontSize: 11,
    fontStyle: 'italic',
  },
  centerContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 40,
  },
  loadingText: {
    marginTop: 12,
    fontSize: 13,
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
    bottom: 22,
    right: 20,
    width: 58,
    height: 58,
    borderRadius: 29,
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
    backgroundColor: 'rgba(0, 0, 0, 0.4)',
    justifyContent: 'flex-start',
    alignItems: 'flex-end',
    paddingTop: 56,
    paddingRight: 16,
  },
  menuCard: {
    width: 240,
    borderRadius: 14,
    borderWidth: 1,
    paddingVertical: 4,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.25,
    shadowRadius: 10,
    elevation: 10,
  },
  menuHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
  menuHeaderTitle: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  menuItem: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  menuItemTitle: {
    fontSize: 14,
    fontWeight: '700',
  },
  menuItemSubtitle: {
    fontSize: 11,
    marginTop: 2,
  },
  subTabsContainer: {
    flexDirection: 'row',
    borderBottomWidth: 1,
    paddingHorizontal: 16,
  },
  subTabItem: {
    paddingVertical: 10,
    paddingHorizontal: 12,
    marginRight: 8,
  },
  subTabText: {
    fontSize: 13,
  },
  bulkQcBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
  bulkQcLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  bulkCountText: {
    fontSize: 13,
    fontWeight: '700',
  },
  clearText: {
    fontSize: 12,
    fontWeight: '600',
  },
  bulkApproveBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#059669',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 8,
    gap: 6,
  },
  bulkApproveBtnText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '700',
  },
});



