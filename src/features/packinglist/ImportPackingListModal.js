import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  Platform,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import * as DocumentPicker from 'expo-document-picker';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme } from '../../theme/ThemeContext';
import AppButton from '../../common/components/AppButton';
import AppDropdownInput from '../../common/components/AppDropdownInput';
import { showToast } from '../../common/components/AppToast';
import factoryService from '../../api/factoryService';
import orderService from '../../api/orderService';
import packingListService from '../../api/packingListService';

const formatFileSize = (bytes) => {
  if (!bytes) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

const getFileIconInfo = (fileName) => {
  const ext = (fileName || '').split('.').pop().toLowerCase();
  if (ext === 'pdf') {
    return { name: 'file-pdf-box', color: '#ef4444' };
  }
  if (['xlsx', 'xls', 'csv'].includes(ext)) {
    return { name: 'file-excel-box', color: '#10b981' };
  }
  if (['png', 'jpg', 'jpeg', 'webp', 'bmp'].includes(ext)) {
    return { name: 'file-image', color: '#3b82f6' };
  }
  return { name: 'file-document-outline', color: '#6b7280' };
};

/**
 * Mobile Bulk Packing List Import Modal
 * - Multi-file document picker (Excel, PDF, CSV, Images) via expo-document-picker
 * - Order & Factory selection per file with dynamic dependency filtering
 * - Sequential background worker extraction via PLExtractBatch
 * - Real-time progress polling with non-blocking "Run in Background" execution
 * - 100% Theme & Safe Area integration (Dark / Light mode)
 */
export default function ImportPackingListModal({
  visible = false,
  onClose = () => {},
  onSuccess = () => {},
}) {
  const { colors, isDark } = useAppTheme();
  const insets = useSafeAreaInsets();

  const [factories, setFactories] = useState([]);
  const [orders, setOrders] = useState([]);
  const [files, setFiles] = useState([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isPolling, setIsPolling] = useState(false);
  const [activeJobId, setActiveJobId] = useState(null);

  const pollingTimerRef = useRef(null);

  // Fetch orders and factories when modal opens
  useEffect(() => {
    if (visible) {
      Promise.all([
        orderService.getAll().catch(() => []),
        factoryService.getAll().catch(() => []),
      ]).then(([ordersRes, factoriesRes]) => {
        const oList = Array.isArray(ordersRes)
          ? ordersRes
          : Array.isArray(ordersRes?.data)
          ? ordersRes.data
          : Array.isArray(ordersRes?.orders)
          ? ordersRes.orders
          : Array.isArray(ordersRes?.data?.orders)
          ? ordersRes.data.orders
          : [];

        const fList = Array.isArray(factoriesRes)
          ? factoriesRes
          : Array.isArray(factoriesRes?.data)
          ? factoriesRes.data
          : Array.isArray(factoriesRes?.factories)
          ? factoriesRes.factories
          : [];

        setOrders(oList);
        setFactories(fList);
      });
    } else {
      setFiles([]);
      setIsSubmitting(false);
      setIsPolling(false);
      setActiveJobId(null);
      if (pollingTimerRef.current) {
        clearInterval(pollingTimerRef.current);
        pollingTimerRef.current = null;
      }
    }
  }, [visible]);

  // Clean up timer on unmount
  useEffect(() => {
    return () => {
      if (pollingTimerRef.current) {
        clearInterval(pollingTimerRef.current);
      }
    };
  }, []);

  // Formatted order dropdown options
  const orderOptions = useMemo(() => {
    return (orders || []).map((o) => {
      const code = o.OrderCode || (o.OrderId ? `SO-${String(o.OrderId).padStart(3, '0')}` : 'Order');
      const cust = o.Customer?.CustomerName || '—';
      return {
        label: `${code} (${cust})`,
        value: o.OrderId,
      };
    });
  }, [orders]);

  // Compute available factories for an order
  const getFactoriesForOrder = useCallback((orderId) => {
    if (!orderId) {
      return (factories || []).map((f) => ({ label: f.FactoryName, value: f.FactoryId }));
    }
    const ord = orders.find((o) => String(o.OrderId) === String(orderId));
    if (!ord) {
      return (factories || []).map((f) => ({ label: f.FactoryName, value: f.FactoryId }));
    }

    const orderItems = ord.OrderItems || [];
    const factoryIdSet = new Set();
    const result = [];

    for (const item of orderItems) {
      const fId = item.FactoryId || item.Factory?.FactoryId;
      if (fId && !factoryIdSet.has(String(fId))) {
        factoryIdSet.add(String(fId));
        const matched = factories.find((f) => String(f.FactoryId) === String(fId));
        if (matched) {
          result.push({ label: matched.FactoryName, value: matched.FactoryId });
        } else if (item.Factory?.FactoryName) {
          result.push({ label: item.Factory.FactoryName, value: fId });
        }
      }
    }

    return result.length > 0
      ? result
      : (factories || []).map((f) => ({ label: f.FactoryName, value: f.FactoryId }));
  }, [orders, factories]);

  // Multi-file document picker
  const handlePickFiles = async () => {
    try {
      const res = await DocumentPicker.getDocumentAsync({
        type: [
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'application/vnd.ms-excel',
          'application/pdf',
          'text/csv',
          'image/*',
        ],
        multiple: true,
        copyToCacheDirectory: true,
      });

      if (!res.canceled && res.assets && res.assets.length > 0) {
        const newFiles = res.assets.map((asset) => {
          // Auto-detect order number from file name (e.g. SO-089)
          const nameMatch = (asset.name || '').match(/SO-(\d+)/i);
          let matchedOrderId = null;
          if (nameMatch && nameMatch[1]) {
            const found = orders.find((o) => String(o.OrderId) === String(Number(nameMatch[1])));
            if (found) matchedOrderId = found.OrderId;
          }

          // Auto-detect factory if factory name appears in file name
          let matchedFactoryId = null;
          const lowerName = (asset.name || '').toLowerCase();
          for (const fac of factories) {
            if (fac.FactoryName && lowerName.includes(fac.FactoryName.toLowerCase())) {
              matchedFactoryId = fac.FactoryId;
              break;
            }
          }

          return {
            id: `file_${Date.now()}_${Math.random().toString(36).substring(7)}`,
            name: asset.name,
            size: asset.size,
            uri: asset.uri,
            mimeType: asset.mimeType || 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            orderId: matchedOrderId || null,
            factoryId: matchedFactoryId || null,
            status: 'ready', // 'ready' | 'uploading' | 'extracting' | 'done' | 'error'
            itemsCount: 0,
            error: null,
          };
        });

        // Filter duplicates by name and size
        setFiles((prev) => {
          const existingKeys = new Set(prev.map((f) => `${f.name}_${f.size}`));
          const uniqueNew = newFiles.filter((f) => !existingKeys.has(`${f.name}_${f.size}`));
          return [...prev, ...uniqueNew];
        });
      }
    } catch (err) {
      console.warn('Document picker error:', err);
      showToast.error('Failed to select file(s)');
    }
  };

  const handleRemoveFile = (fileId) => {
    setFiles((prev) => prev.filter((f) => f.id !== fileId));
  };

  const handleOrderChange = (fileId, newOrderId) => {
    setFiles((prev) =>
      prev.map((f) => {
        if (f.id !== fileId) return f;
        const availFactories = getFactoriesForOrder(newOrderId);
        const currentFacValid = availFactories.some((fac) => String(fac.value) === String(f.factoryId));
        return {
          ...f,
          orderId: newOrderId,
          factoryId: currentFacValid ? f.factoryId : (availFactories.length === 1 ? availFactories[0].value : null),
        };
      })
    );
  };

  const handleFactoryChange = (fileId, newFactoryId) => {
    setFiles((prev) =>
      prev.map((f) => (f.id === fileId ? { ...f, factoryId: newFactoryId } : f))
    );
  };

  // Poll background extraction job status
  const pollJobStatus = useCallback(async (jobId) => {
    try {
      const res = await packingListService.getBulkExtractionStatus(jobId);
      const progress = res?.progress || res?.data?.progress;
      const jobStatus = res?.jobStatus || res?.data?.jobStatus;

      if (progress && Array.isArray(progress.fileStates)) {
        setFiles((prev) =>
          prev.map((f, idx) => {
            const state = progress.fileStates[idx];
            if (!state) return f;
            return {
              ...f,
              status: state.status === 'done' ? 'done' : state.status === 'error' ? 'error' : 'extracting',
              itemsCount: state.itemsCount || 0,
              error: state.error || null,
            };
          })
        );
      }

      if (jobStatus === 'Succeeded' || jobStatus === 'Completed' || jobStatus === 'Failed') {
        setIsPolling(false);
        if (pollingTimerRef.current) {
          clearInterval(pollingTimerRef.current);
          pollingTimerRef.current = null;
        }
        if (typeof onSuccess === 'function') {
          onSuccess();
        }
      }
    } catch (err) {
      console.warn('[Mobile PL Polling Note]:', err.message);
    }
  }, [onSuccess]);

  // Submit and start batch extraction
  const handleExtractAndAdd = async () => {
    if (files.length === 0) {
      showToast.warning('Please select at least one packing list file');
      return;
    }

    // Validate that each file has an Order and Factory selected
    const missing = files.find((f) => !f.orderId || !f.factoryId);
    if (missing) {
      showToast.warning(`Please select both Order and Factory for "${missing.name}"`);
      return;
    }

    setIsSubmitting(true);
    try {
      const formData = new FormData();
      const orderMappings = {};
      const factoryMappings = {};
      const nameMappings = {};

      files.forEach((f, idx) => {
        const cleanUri = Platform.OS === 'android' ? f.uri : f.uri.replace('file://', '');
        formData.append('files', {
          uri: cleanUri,
          name: f.name || `packing_list_${idx}.xlsx`,
          type: f.mimeType || 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        });
        orderMappings[String(idx)] = f.orderId;
        factoryMappings[String(idx)] = f.factoryId;
        nameMappings[String(idx)] = (f.name || '').replace(/\.[^/.]+$/, '');
      });

      formData.append('orderMappings', JSON.stringify(orderMappings));
      formData.append('factoryMappings', JSON.stringify(factoryMappings));
      formData.append('nameMappings', JSON.stringify(nameMappings));

      const res = await packingListService.bulkCreate(formData, files);
      const jobId = res?.jobId || res?.data?.jobId;

      showToast.success(`Created ${files.length} packing list(s). Background extraction started.`);

      // Mark files as extracting
      setFiles((prev) => prev.map((f) => ({ ...f, status: 'extracting' })));

      if (typeof onSuccess === 'function') {
        onSuccess(res?.packingLists || res?.data?.packingLists);
      }

      if (jobId) {
        setActiveJobId(jobId);
        setIsPolling(true);
        if (pollingTimerRef.current) clearInterval(pollingTimerRef.current);
        pollingTimerRef.current = setInterval(() => {
          pollJobStatus(jobId);
        }, 2000);
        pollJobStatus(jobId);
      } else {
        // If created via standard endpoints, close modal after short delay and let main screen auto-poll
        setTimeout(() => {
          onClose();
        }, 1200);
      }
    } catch (err) {
      showToast.error(err.message || 'Failed to start packing list extraction');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleClose = () => {
    if (isSubmitting) return;
    if (isPolling) {
      showToast.info('Extraction continues in the background. The packing list table will update automatically.');
    }
    onClose();
  };

  const readyFilesCount = files.filter((f) => f.status === 'ready').length;

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent={true}
      statusBarTranslucent={true}
      onRequestClose={handleClose}
    >
      <View style={styles.overlay}>
        <TouchableOpacity
          style={StyleSheet.absoluteFillObject}
          activeOpacity={1}
          onPress={handleClose}
        />
        <View
          style={[
            styles.sheetContainer,
            {
              backgroundColor: colors.surface,
              borderColor: colors.border,
              paddingBottom: Math.max(insets.bottom, 20),
            },
          ]}
        >
          {/* Header */}
          <View style={[styles.headerRow, { borderBottomColor: colors.border }]}>
            <View style={styles.headerTitleRow}>
              <Text style={[styles.headerTitle, { color: colors.text }]}>
                Extract Packing Lists
              </Text>
              {files.length > 0 && (
                <View style={[styles.badge, { backgroundColor: isDark ? 'rgba(56, 189, 248, 0.2)' : '#e0f2fe' }]}>
                  <Text style={[styles.badgeText, { color: colors.primary }]}>
                    {files.length} Files ({readyFilesCount} Ready)
                  </Text>
                </View>
              )}
            </View>
            <TouchableOpacity
              onPress={handleClose}
              disabled={isSubmitting}
              style={styles.closeBtn}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            >
              <MaterialCommunityIcons name="close" size={22} color={colors.textSecondary} />
            </TouchableOpacity>
          </View>

          <ScrollView
            contentContainerStyle={styles.content}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {/* Top Multi-File Selection Trigger */}
            <TouchableOpacity
              onPress={handlePickFiles}
              disabled={isSubmitting || isPolling}
              style={[
                styles.uploadTriggerBtn,
                {
                  borderColor: colors.primary,
                  backgroundColor: isDark ? 'rgba(56, 189, 248, 0.08)' : 'rgba(56, 189, 248, 0.05)',
                },
              ]}
              activeOpacity={0.7}
            >
              <MaterialCommunityIcons name="file-document-plus-outline" size={24} color={colors.primary} />
              <View style={{ alignItems: 'center' }}>
                <Text style={[styles.uploadTriggerTitle, { color: colors.primary }]}>
                  Select Packing List Files
                </Text>
                <Text style={[styles.uploadTriggerSubtitle, { color: colors.textSecondary }]}>
                  Support for Excel (.xlsx, .xls), PDF, CSV, and Images
                </Text>
              </View>
            </TouchableOpacity>

            {/* Live Polling In-Progress Banner */}
            {isPolling && (
              <View
                style={[
                  styles.progressBanner,
                  {
                    backgroundColor: isDark ? 'rgba(245, 158, 11, 0.15)' : '#fef3c7',
                    borderColor: isDark ? 'rgba(245, 158, 11, 0.4)' : '#fde68a',
                  },
                ]}
              >
                <ActivityIndicator size="small" color="#d97706" />
                <Text style={[styles.progressBannerText, { color: isDark ? '#fbbf24' : '#92400e' }]}>
                  Background AI extraction is actively processing documents...
                </Text>
              </View>
            )}

            {/* File Cards List */}
            {files.map((file, idx) => {
              const iconInfo = getFileIconInfo(file.name);
              const availFactories = getFactoriesForOrder(file.orderId);

              return (
                <View
                  key={file.id}
                  style={[
                    styles.fileCard,
                    {
                      backgroundColor: isDark ? 'rgba(255, 255, 255, 0.03)' : '#ffffff',
                      borderColor: colors.border,
                    },
                  ]}
                >
                  {/* File Header */}
                  <View style={styles.fileCardHeader}>
                    <View style={styles.fileIconRow}>
                      <MaterialCommunityIcons name={iconInfo.name} size={22} color={iconInfo.color} />
                      <View style={{ flex: 1, marginLeft: 8 }}>
                        <Text style={[styles.fileNameText, { color: colors.text }]} numberOfLines={1}>
                          {file.name}
                        </Text>
                        <Text style={[styles.fileSizeText, { color: colors.textTertiary }]}>
                          {formatFileSize(file.size)}
                        </Text>
                      </View>
                    </View>

                    {file.status === 'ready' && !isSubmitting && (
                      <TouchableOpacity
                        onPress={() => handleRemoveFile(file.id)}
                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      >
                        <MaterialCommunityIcons name="trash-can-outline" size={20} color="#ef4444" />
                      </TouchableOpacity>
                    )}
                  </View>

                  {/* Order Selector */}
                  <View style={{ marginTop: 8 }}>
                    <AppDropdownInput
                      label="Order *"
                      placeholder="Select order..."
                      searchable={true}
                      value={file.orderId}
                      onSelect={(val) => handleOrderChange(file.id, val)}
                      options={orderOptions}
                      disabled={file.status === 'extracting' || file.status === 'done' || isSubmitting}
                      style={{ marginBottom: 8 }}
                    />
                  </View>

                  {/* Factory Selector */}
                  <View>
                    <AppDropdownInput
                      label="Factory *"
                      placeholder={file.orderId ? 'Select factory...' : 'Select order first...'}
                      searchable={true}
                      value={file.factoryId}
                      onSelect={(val) => handleFactoryChange(file.id, val)}
                      options={availFactories}
                      disabled={!file.orderId || file.status === 'extracting' || file.status === 'done' || isSubmitting}
                      style={{ marginBottom: 8 }}
                    />
                  </View>

                  {/* Status Badge */}
                  <View style={styles.statusRow}>
                    <Text style={[styles.statusLabel, { color: colors.textSecondary }]}>
                      Status:
                    </Text>
                    {file.status === 'uploading' && (
                      <View style={[styles.statusChip, { backgroundColor: '#e0f2fe' }]}>
                        <ActivityIndicator size="small" color="#0284c7" style={{ marginRight: 4 }} />
                        <Text style={[styles.statusChipText, { color: '#0284c7' }]}>Uploading...</Text>
                      </View>
                    )}
                    {file.status === 'extracting' && (
                      <View style={[styles.statusChip, { backgroundColor: '#fef3c7' }]}>
                        <ActivityIndicator size="small" color="#d97706" style={{ marginRight: 4 }} />
                        <Text style={[styles.statusChipText, { color: '#d97706' }]}>Extracting...</Text>
                      </View>
                    )}
                    {file.status === 'done' && (
                      <View style={[styles.statusChip, { backgroundColor: '#d1fae5' }]}>
                        <MaterialCommunityIcons name="check-circle" size={14} color="#059669" style={{ marginRight: 4 }} />
                        <Text style={[styles.statusChipText, { color: '#059669' }]}>
                          Done ({file.itemsCount} items)
                        </Text>
                      </View>
                    )}
                    {file.status === 'error' && (
                      <View style={[styles.statusChip, { backgroundColor: '#fee2e2' }]}>
                        <MaterialCommunityIcons name="alert-circle" size={14} color="#dc2626" style={{ marginRight: 4 }} />
                        <Text style={[styles.statusChipText, { color: '#dc2626' }]}>
                          Failed
                        </Text>
                      </View>
                    )}
                    {file.status === 'ready' && (
                      <View style={[styles.statusChip, { backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : '#f3f4f6' }]}>
                        <Text style={[styles.statusChipText, { color: colors.textSecondary }]}>Ready</Text>
                      </View>
                    )}
                  </View>
                </View>
              );
            })}

            {/* Actions */}
            <View style={styles.actionRow}>
              <AppButton
                title={isPolling ? 'Run in Background' : 'Cancel'}
                variant="outline"
                onPress={handleClose}
                disabled={isSubmitting}
                style={{ flex: 1, marginRight: 10 }}
              />
              <AppButton
                title={
                  isSubmitting
                    ? 'Processing...'
                    : isPolling
                      ? 'Done'
                      : readyFilesCount > 0
                        ? `Extract & Add (${readyFilesCount})`
                        : 'Done'
                }
                onPress={isPolling || readyFilesCount === 0 ? handleClose : handleExtractAndAdd}
                loading={isSubmitting}
                disabled={files.length === 0 || (readyFilesCount === 0 && !isPolling)}
                style={{ flex: 1.4 }}
              />
            </View>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
  },
  sheetContainer: {
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderTopWidth: 1,
    maxHeight: '90%',
    overflow: 'hidden',
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 14,
    borderBottomWidth: 1,
  },
  headerTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  headerTitle: {
    fontSize: 16,
    fontFamily: 'Inter-Bold',
  },
  badge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 12,
  },
  badgeText: {
    fontSize: 11,
    fontFamily: 'Inter-SemiBold',
  },
  closeBtn: {
    padding: 4,
  },
  content: {
    padding: 16,
    gap: 12,
  },
  uploadTriggerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderRadius: 12,
    paddingVertical: 16,
    paddingHorizontal: 16,
  },
  uploadTriggerTitle: {
    fontSize: 14,
    fontFamily: 'Inter-SemiBold',
  },
  uploadTriggerSubtitle: {
    fontSize: 11,
    fontFamily: 'Inter-Regular',
    marginTop: 2,
  },
  progressBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  progressBannerText: {
    fontSize: 12,
    fontFamily: 'Inter-SemiBold',
    flex: 1,
  },
  fileCard: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
  },
  fileCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  fileIconRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  fileNameText: {
    fontSize: 13,
    fontFamily: 'Inter-SemiBold',
  },
  fileSizeText: {
    fontSize: 11,
    fontFamily: 'Inter-Regular',
    marginTop: 1,
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 4,
    paddingTop: 6,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(150, 150, 150, 0.15)',
  },
  statusLabel: {
    fontSize: 12,
    fontFamily: 'Inter-Medium',
  },
  statusChip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 10,
  },
  statusChipText: {
    fontSize: 11,
    fontFamily: 'Inter-SemiBold',
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 8,
  },
});

