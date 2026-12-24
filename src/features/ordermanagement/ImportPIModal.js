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
  Linking,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import * as DocumentPicker from 'expo-document-picker';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme } from '../../theme/ThemeContext';
import AppButton from '../../common/components/AppButton';
import AppDropdownInput from '../../common/components/AppDropdownInput';
import AppTextInput from '../../common/components/AppTextInput';
import { showToast } from '../../common/components/AppToast';
import factoryService from '../../api/factoryService';
import orderService from '../../api/orderService';
import { resolveMediaUrl } from '../../api/apiClient';

const formatFileSize = (bytes) => {
  if (!bytes) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

const getFileIconMeta = (fileName = '') => {
  const ext = fileName.split('.').pop()?.toLowerCase();
  if (ext === 'pdf') return { name: 'file-pdf-box', color: '#ef4444' };
  if (['xlsx', 'xls', 'csv'].includes(ext)) return { name: 'file-excel-box', color: '#10b981' };
  if (['png', 'jpg', 'jpeg', 'webp', 'bmp'].includes(ext)) return { name: 'file-image', color: '#3b82f6' };
  return { name: 'file-document-outline', color: '#64748b' };
};

const VALID_EXTENSIONS = ['xlsx', 'xls', 'csv', 'pdf', 'png', 'jpg', 'jpeg', 'webp', 'bmp'];

export default function ImportPIModal({
  visible,
  orderId = null,
  formValues = {},
  onClose = () => {},
  onOrderCreated = null,
  onRefresh = () => {},
}) {
  const { colors, isDark } = useAppTheme();
  const insets = useSafeAreaInsets();

  const [factories, setFactories] = useState([]);
  const [fileList, setFileList] = useState([]);
  const [activeOrderId, setActiveOrderId] = useState(orderId);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isPollingActive, setIsPollingActive] = useState(false);
  const [reextractingFileId, setReextractingFileId] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');

  const pollingTimerRef = useRef(null);
  const onRefreshRef = useRef(onRefresh);
  const onOrderCreatedRef = useRef(onOrderCreated);

  useEffect(() => {
    onRefreshRef.current = onRefresh;
  }, [onRefresh]);

  useEffect(() => {
    onOrderCreatedRef.current = onOrderCreated;
  }, [onOrderCreated]);

  useEffect(() => {
    if (orderId) setActiveOrderId(orderId);
  }, [orderId]);

  const effectiveOrderId = orderId || activeOrderId;

  const stopPolling = useCallback(() => {
    if (pollingTimerRef.current) {
      clearInterval(pollingTimerRef.current);
      pollingTimerRef.current = null;
    }
    setIsPollingActive(false);
  }, []);

  // Load existing ORDER_PI attachments for an order
  const loadExistingAttachments = useCallback(async (targetOrderId) => {
    if (!targetOrderId) return;
    try {
      const attachments = await orderService.getOrderPiAttachments(targetOrderId);
      const list = Array.isArray(attachments) ? attachments : [];

      setFileList((prev) => {
        const pendingNewFiles = prev.filter((f) => !f.isExisting);
        const existingItems = list.map((att) => {
          const insight = att.AiInsight || {};
          return {
            id: `att_${att.AttachmentId}`,
            attachmentId: att.AttachmentId,
            file: null,
            name: att.FileName,
            size: att.FileSize || null,
            fileUrl: att.FileUrl,
            factoryId: insight.factoryId || null,
            status: insight.status || 'done',
            itemsCount: insight.itemsCount ?? 0,
            sheetStats: Array.isArray(insight.sheetStats) ? insight.sheetStats : [],
            sheetLogs: Array.isArray(insight.sheetLogs) ? insight.sheetLogs : [],
            error: insight.error || null,
            isExisting: true,
          };
        });
        return [...existingItems, ...pendingNewFiles];
      });
    } catch (err) {
      console.warn('[Mobile ImportPIModal] Failed to load existing PI attachments:', err.message);
    }
  }, []);

  // Poll backend background extraction status
  const checkExtractionStatus = useCallback(
    async (targetOrderId) => {
      const idToPoll = targetOrderId || effectiveOrderId;
      if (!idToPoll) return;
      try {
        const res = await orderService.getPiExtractionStatus(idToPoll);
        if (!res?.success) return;

        const isStillRunning = res.orderStatus === 'In Progress' || res.jobStatus === 'Running';

        if (!isStillRunning) {
          stopPolling();
          await loadExistingAttachments(idToPoll);
          showToast.success('PI extraction completed! Order items updated.');
          if (typeof onRefreshRef.current === 'function') {
            onRefreshRef.current();
          }
          return;
        }

        if (Array.isArray(res.files) && res.files.length > 0) {
          setFileList((prev) =>
            prev.map((f) => {
              const match = res.files.find(
                (rf) =>
                  (rf.attachmentId && f.attachmentId && String(rf.attachmentId) === String(f.attachmentId)) ||
                  (rf.fileName && f.name && rf.fileName === f.name)
              );
              if (match) {
                return {
                  ...f,
                  status: match.status,
                  itemsCount: match.itemsCount ?? f.itemsCount,
                  sheetStats: match.sheetStats || f.sheetStats || [],
                  sheetLogs: match.sheetLogs || f.sheetLogs || [],
                  error: match.error ?? f.error,
                };
              }
              return f;
            })
          );
        }
      } catch (err) {
        console.warn('[Mobile ImportPIModal] Polling error:', err.message);
      }
    },
    [effectiveOrderId, loadExistingAttachments, stopPolling]
  );

  const startPolling = useCallback(
    (targetOrderId) => {
      if (!targetOrderId) return;
      stopPolling();
      setIsPollingActive(true);
      pollingTimerRef.current = setInterval(() => {
        checkExtractionStatus(targetOrderId);
      }, 2500);
      checkExtractionStatus(targetOrderId);
    },
    [checkExtractionStatus, stopPolling]
  );

  // Initialize on modal open / cleanup on close
  useEffect(() => {
    if (visible) {
      factoryService
        .getAll()
        .then((res) => {
          const list = Array.isArray(res) ? res : res?.data || [];
          const formatted = list.map((f) => ({
            label: f.FactoryName,
            value: f.FactoryId,
          }));
          setFactories(formatted);
        })
        .catch((err) => {
          console.warn('[Mobile ImportPIModal] Failed to load factories:', err.message);
        });

      const targetId = orderId || activeOrderId;
      if (targetId) {
        loadExistingAttachments(targetId);
        orderService
          .getPiExtractionStatus(targetId)
          .then((res) => {
            if (res?.success && (res.orderStatus === 'In Progress' || res.jobStatus === 'Running')) {
              startPolling(targetId);
            }
          })
          .catch(() => {});
      }
    } else {
      stopPolling();
      setIsSubmitting(false);
      setReextractingFileId(null);
      if (!orderId) {
        setActiveOrderId(null);
        setFileList([]);
      }
    }
    return () => {
      if (pollingTimerRef.current) {
        clearInterval(pollingTimerRef.current);
        pollingTimerRef.current = null;
      }
    };
  }, [visible, orderId]);

  // Pick multiple PI files at once
  const handlePickFiles = async () => {
    if (isSubmitting || isPollingActive) return;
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

      if (!res.canceled && Array.isArray(res.assets) && res.assets.length > 0) {
        const defaultFactoryId = factories.length > 0 ? factories[0].value : null;

        setFileList((prev) => {
          const existingKeys = new Set(prev.map((f) => `${f.name}_${f.size || 0}`));
          const freshItems = [];

          for (const asset of res.assets) {
            if (!asset?.name) continue;
            const ext = asset.name.split('.').pop()?.toLowerCase();
            if (!VALID_EXTENSIONS.includes(ext)) {
              showToast.error(`Unsupported file format: ${asset.name}`);
              continue;
            }
            const key = `${asset.name}_${asset.size || 0}`;
            if (existingKeys.has(key)) continue;
            existingKeys.add(key);

            freshItems.push({
              id: `pi_file_${Date.now()}_${Math.random().toString(36).substring(5)}`,
              file: asset,
              name: asset.name,
              size: asset.size || 0,
              factoryId: defaultFactoryId,
              status: 'idle', // 'idle' | 'extracting' | 'done' | 'error'
              itemsCount: 0,
              sheetStats: [],
              sheetLogs: [],
              error: null,
              isExisting: false,
            });
          }

          return [...prev, ...freshItems];
        });
      }
    } catch (err) {
      console.warn('[Mobile ImportPIModal] Document picker error:', err);
      showToast.error('Failed to select file(s)');
    }
  };

  const handleRowFactoryChange = (fileId, newFactoryId) => {
    if (isSubmitting || isPollingActive) return;
    setFileList((prev) =>
      prev.map((f) => (f.id === fileId ? { ...f, factoryId: newFactoryId } : f))
    );
  };

  const handleRemoveFile = (fileId) => {
    if (isSubmitting || isPollingActive) return;
    setFileList((prev) => prev.filter((f) => f.id !== fileId));
  };

  const handleClearNewFiles = () => {
    if (isSubmitting || isPollingActive) return;
    setFileList((prev) => prev.filter((f) => f.isExisting));
  };

  // Re-extract single failed existing PI attachment
  const handleReextract = async (row) => {
    const targetId = effectiveOrderId;
    if (!targetId || !row.attachmentId || reextractingFileId || isSubmitting) return;

    if (!row.factoryId) {
      showToast.warning(`Please select a factory for ${row.name} before retrying.`);
      return;
    }

    setReextractingFileId(row.id);
    setFileList((prev) =>
      prev.map((f) => (f.id === row.id ? { ...f, status: 'extracting', error: null } : f))
    );

    try {
      const res = await orderService.reextractPi(targetId, row.attachmentId, row.factoryId);
      if (res?.success) {
        const itemsCount = res.itemsCount ?? (Array.isArray(res.items) ? res.items.length : 0);
        setFileList((prev) =>
          prev.map((f) =>
            f.id === row.id
              ? {
                  ...f,
                  status: 'done',
                  itemsCount,
                  sheetStats: res.sheetStats || f.sheetStats || [],
                  sheetLogs: res.sheetLogs || f.sheetLogs || [],
                  error: null,
                }
              : f
          )
        );
        showToast.success(`Re-extracted ${itemsCount} item(s) from ${row.name}!`);
        if (typeof onRefreshRef.current === 'function') {
          onRefreshRef.current();
        }
      } else {
        throw new Error(res?.message || 'Re-extraction failed');
      }
    } catch (err) {
      const msg = err?.response?.data?.message || err.message || 'Re-extraction failed';
      setFileList((prev) =>
        prev.map((f) => (f.id === row.id ? { ...f, status: 'error', error: msg } : f))
      );
      showToast.error(msg);
    } finally {
      setReextractingFileId(null);
    }
  };

  // Build React Native FormData matching Web 1:1
  const buildBatchFormData = (newFiles, includeOrderHeader = false) => {
    const formData = new FormData();

    if (includeOrderHeader) {
      formData.append('CustomerId', String(formValues.CustomerId));
      if (formValues?.ArchitectId) formData.append('ArchitectId', String(formValues.ArchitectId));
      if (formValues?.ProjectName) formData.append('ProjectName', String(formValues.ProjectName));
      if (formValues?.Remarks) formData.append('Remarks', String(formValues.Remarks));
      if (formValues?.ServiceChargePercent !== undefined && formValues?.ServiceChargePercent !== '') {
        formData.append('ServiceChargePercent', String(formValues.ServiceChargePercent));
      }
      if (formValues?.LogisticChargePercent !== undefined && formValues?.LogisticChargePercent !== '') {
        formData.append('LogisticChargePercent', String(formValues.LogisticChargePercent));
      }
    }

    const mappings = {};
    newFiles.forEach((item, idx) => {
      const asset = item.file;
      const cleanUri =
        Platform.OS === 'android' ? asset.uri : asset.uri.replace('file://', '');

      formData.append('files', {
        uri: cleanUri,
        name: asset.name,
        type:
          asset.mimeType ||
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      mappings[item.name] = item.factoryId;
      mappings[String(idx)] = item.factoryId;
    });

    formData.append('factoryMappings', JSON.stringify(mappings));
    return formData;
  };

  // Start background batch extraction
  const handleStartBatchExtraction = async () => {
    if (isSubmitting || isPollingActive) return;

    const newFiles = fileList.filter((f) => !f.isExisting);
    if (newFiles.length === 0) {
      showToast.warning('Please select at least one new Proforma Invoice file.');
      return;
    }

    if (newFiles.some((f) => !f.factoryId)) {
      showToast.warning('Please select a factory for all uploaded PI files.');
      return;
    }

    if (!effectiveOrderId && !formValues?.CustomerId) {
      showToast.warning('Please select a Customer on the order before importing PIs.');
      return;
    }

    setIsSubmitting(true);
    try {
      if (!effectiveOrderId) {
        const formData = buildBatchFormData(newFiles, true);
        const res = await orderService.bulkPiCreate(formData);
        if (res?.success && res.orderId) {
          showToast.success(
            `Order ${res.orderCode || ''} created! Extraction is processing in the background.`
          );
          setActiveOrderId(res.orderId);
          setFileList((prev) =>
            prev.map((f) => (!f.isExisting ? { ...f, status: 'extracting', isExisting: true } : f))
          );
          if (typeof onOrderCreatedRef.current === 'function') {
            onOrderCreatedRef.current(res.orderId);
          }
          startPolling(res.orderId);
        } else {
          throw new Error(res?.message || 'Failed to create order from proforma invoices.');
        }
      } else {
        const formData = buildBatchFormData(newFiles, false);
        const res = await orderService.bulkPiAdd(effectiveOrderId, formData);
        if (res?.success) {
          showToast.success('Files uploaded! Background extraction in progress...');
          setFileList((prev) =>
            prev.map((f) => (!f.isExisting ? { ...f, status: 'extracting', isExisting: true } : f))
          );
          startPolling(effectiveOrderId);
        } else {
          throw new Error(res?.message || 'Failed to upload files for extraction.');
        }
      }
    } catch (err) {
      const msg = err?.response?.data?.message || err.message || 'Failed to start PI extraction.';
      showToast.error(msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCloseModal = () => {
    if (isSubmitting) return;
    if (isPollingActive) {
      showToast.info('Extraction is running in the background. You can navigate freely.');
    }
    onClose();
  };

  const newFilesCount = fileList.filter((f) => !f.isExisting).length;

  const filteredFileList = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    if (!q) return fileList;
    return fileList.filter((item) => {
      const nameMatch = (item.name || '').toLowerCase().includes(q);
      const facObj = factories.find((fac) => String(fac.value) === String(item.factoryId));
      const facMatch = (facObj?.label || '').toLowerCase().includes(q);
      return nameMatch || facMatch;
    });
  }, [fileList, searchQuery, factories]);

  const handleOpenFile = async (item) => {
    const url = item?.fileUrl ? resolveMediaUrl(item.fileUrl) : null;
    if (!url) return;
    try {
      await Linking.openURL(url);
    } catch (_) {
      showToast.error('Unable to open file preview.');
    }
  };

  const renderStatusBadge = (item) => {
    if (item.status === 'extracting') {
      return (
        <View style={[styles.statusBadge, { backgroundColor: isDark ? 'rgba(59,130,246,0.2)' : '#eff6ff' }]}>
          <ActivityIndicator size={11} color="#2563eb" />
          <Text style={[styles.statusBadgeText, { color: '#2563eb' }]}>Extracting...</Text>
        </View>
      );
    }
    if (item.status === 'done') {
      return (
        <View style={[styles.statusBadge, { backgroundColor: isDark ? 'rgba(16,185,129,0.2)' : '#ecfdf5' }]}>
          <MaterialCommunityIcons name="check-circle" size={13} color="#10b981" />
          <Text style={[styles.statusBadgeText, { color: '#10b981' }]}>
            {item.itemsCount || 0} {item.itemsCount === 1 ? 'item' : 'items'}
          </Text>
        </View>
      );
    }
    if (item.status === 'error') {
      return (
        <View style={styles.errorStatusRow}>
          <View style={[styles.statusBadge, { backgroundColor: isDark ? 'rgba(239,68,68,0.2)' : '#fef2f2' }]}>
            <MaterialCommunityIcons name="alert-circle" size={13} color="#ef4444" />
            <Text style={[styles.statusBadgeText, { color: '#ef4444' }]}>Failed</Text>
          </View>
          {item.isExisting && item.attachmentId && (
            <TouchableOpacity
              onPress={() => handleReextract(item)}
              disabled={Boolean(reextractingFileId) || isSubmitting}
              style={[styles.retryBtn, { borderColor: colors.primary }]}
            >
              <MaterialCommunityIcons name="refresh" size={12} color={colors.primary} />
              <Text style={[styles.retryBtnText, { color: colors.primary }]}>Retry</Text>
            </TouchableOpacity>
          )}
        </View>
      );
    }
    return (
      <View style={[styles.statusBadge, { backgroundColor: isDark ? 'rgba(148,163,184,0.18)' : '#f1f5f9' }]}>
        <Text style={[styles.statusBadgeText, { color: colors.textSecondary }]}>Ready</Text>
      </View>
    );
  };

  if (!visible) return null;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      statusBarTranslucent={true}
      onRequestClose={handleCloseModal}
    >
      <View style={styles.overlay}>
        <TouchableOpacity
          style={StyleSheet.absoluteFillObject}
          activeOpacity={1}
          onPress={handleCloseModal}
        />

        <View
          style={[
            styles.sheetContainer,
            {
              backgroundColor: isDark ? colors.surface : '#ffffff',
              borderTopColor: colors.border,
              paddingBottom: Math.max(insets.bottom, 16),
            },
          ]}
        >
          {/* Header */}
          <View style={[styles.headerRow, { borderBottomColor: colors.border }]}>
            <View style={styles.headerTitleRow}>
              <Text style={[styles.headerTitle, { color: colors.text }]}>
                Extract Proforma Invoices (PI)
              </Text>
              {fileList.length > 0 && (
                <View style={[styles.countPill, { backgroundColor: isDark ? 'rgba(59,130,246,0.2)' : '#eff6ff' }]}>
                  <Text style={[styles.countPillText, { color: colors.primary }]}>
                    {fileList.length} Files{newFilesCount > 0 ? ` (${newFilesCount} New)` : ''}
                  </Text>
                </View>
              )}
            </View>
            <TouchableOpacity
              onPress={handleCloseModal}
              disabled={isSubmitting}
              style={styles.closeBtn}
            >
              <MaterialCommunityIcons name="close" size={20} color={colors.textSecondary} />
            </TouchableOpacity>
          </View>

          <ScrollView
            contentContainerStyle={styles.content}
            keyboardShouldPersistTaps="handled"
          >
            {/* Background Processing Banner */}
            {isPollingActive && (
              <View
                style={[
                  styles.pollingBanner,
                  {
                    backgroundColor: isDark ? 'rgba(59,130,246,0.15)' : '#eff6ff',
                    borderColor: isDark ? 'rgba(59,130,246,0.35)' : '#bfdbfe',
                  },
                ]}
              >
                <ActivityIndicator size="small" color={colors.primary} />
                <View style={{ flex: 1 }}>
                  <Text style={[styles.pollingTitle, { color: colors.primary }]}>
                    Background Extraction Running
                  </Text>
                  <Text style={[styles.pollingSub, { color: colors.textSecondary }]}>
                    Processing on server. You can close this sheet and navigate freely.
                  </Text>
                </View>
              </View>
            )}

            {/* Multi-File Upload Box (matches Web dropzone) */}
            <TouchableOpacity
              onPress={handlePickFiles}
              disabled={isSubmitting || isPollingActive}
              style={[
                styles.dropzoneBox,
                {
                  borderColor: colors.border,
                  backgroundColor: isDark ? 'rgba(255, 255, 255, 0.03)' : '#f8fafc',
                  opacity: isSubmitting || isPollingActive ? 0.55 : 1,
                },
              ]}
              activeOpacity={0.7}
            >
              <MaterialCommunityIcons name="inbox-arrow-up-outline" size={28} color={colors.primary} />
              <Text style={[styles.dropzoneTitle, { color: colors.text }]}>
                Tap to select Proforma Invoices
              </Text>
              <Text style={[styles.dropzoneSub, { color: colors.textSecondary }]}>
                Supports multiple .xlsx, .xls, .csv, .pdf & image files
              </Text>
            </TouchableOpacity>

            {/* Files List Header + Search Bar */}
            {fileList.length > 0 && (
              <>
                <View style={styles.listHeaderRow}>
                  <Text style={[styles.listHeaderTitle, { color: colors.textSecondary }]}>
                    ATTACHED FILES ({filteredFileList.length})
                  </Text>
                  {newFilesCount > 0 && !isSubmitting && !isPollingActive && (
                    <TouchableOpacity onPress={handleClearNewFiles} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                      <Text style={styles.clearNewText}>Clear New Files</Text>
                    </TouchableOpacity>
                  )}
                </View>
                <AppTextInput
                  placeholder="Search by file name, factory..."
                  icon="magnify"
                  value={searchQuery}
                  onChangeText={setSearchQuery}
                  style={{ marginBottom: 0 }}
                />
              </>
            )}

            {/* Flat File Cards with per-file Factory Selector & Status */}
            {filteredFileList.map((item, idx) => {
              const iconMeta = getFileIconMeta(item.name);
              const isLocked = item.isExisting || isSubmitting || isPollingActive;

              return (
                <View
                  key={item.id}
                  style={[
                    styles.fileCard,
                    {
                      borderColor: colors.border,
                      backgroundColor: isDark ? 'rgba(255, 255, 255, 0.03)' : '#ffffff',
                    },
                  ]}
                >
                  {/* Top Row: # + Icon + Name/Size + Status + Delete */}
                  <View style={styles.fileCardTop}>
                    <Text style={[styles.indexText, { color: colors.textSecondary }]}>{idx + 1}.</Text>
                    <MaterialCommunityIcons name={iconMeta.name} size={22} color={iconMeta.color} />
                    <TouchableOpacity
                      style={styles.fileInfo}
                      disabled={!item.fileUrl}
                      onPress={() => handleOpenFile(item)}
                      activeOpacity={0.7}
                    >
                      <Text
                        style={[
                          styles.fileName,
                          { color: item.fileUrl ? colors.primary : colors.text },
                        ]}
                        numberOfLines={1}
                      >
                        {item.name}
                      </Text>
                      {item.size ? (
                        <Text style={[styles.fileSize, { color: colors.textSecondary }]}>
                          {formatFileSize(item.size)}
                        </Text>
                      ) : null}
                    </TouchableOpacity>
                    {renderStatusBadge(item)}
                    {!item.isExisting && !isSubmitting && !isPollingActive && (
                      <TouchableOpacity
                        onPress={() => handleRemoveFile(item.id)}
                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                        style={styles.deleteBtn}
                      >
                        <MaterialCommunityIcons name="trash-can-outline" size={18} color="#ef4444" />
                      </TouchableOpacity>
                    )}
                  </View>

                  {/* Per-File Factory Dropdown */}
                  <AppDropdownInput
                    label="Factory"
                    placeholder="Select factory..."
                    searchable={true}
                    options={factories}
                    value={item.factoryId}
                    onSelect={(val) => handleRowFactoryChange(item.id, val)}
                    disabled={isLocked && item.status !== 'error'}
                  />

                  {/* Error Message */}
                  {item.status === 'error' && item.error ? (
                    <Text style={styles.errorText} numberOfLines={2}>
                      {item.error}
                    </Text>
                  ) : null}

                  {/* Multi-Sheet Extraction Logs */}
                  {Array.isArray(item.sheetLogs) && item.sheetLogs.length > 0 && (
                    <View
                      style={[
                        styles.sheetLogsBox,
                        {
                          backgroundColor: isDark ? 'rgba(255,255,255,0.03)' : '#f8fafc',
                          borderColor: colors.border,
                        },
                      ]}
                    >
                      {item.sheetLogs.map((log, lIdx) => (
                        <Text
                          key={lIdx}
                          style={[styles.sheetLogLine, { color: colors.textSecondary }]}
                          numberOfLines={1}
                        >
                          • {log}
                        </Text>
                      ))}
                    </View>
                  )}
                </View>
              );
            })}
          </ScrollView>

          {/* Footer Actions */}
          <View style={[styles.footerRow, { borderTopColor: colors.border }]}>
            <AppButton
              title={isPollingActive ? 'Close (Runs in Background)' : 'Cancel'}
              variant="outline"
              onPress={handleCloseModal}
              disabled={isSubmitting}
              style={{ flex: 1 }}
            />
            {newFilesCount > 0 && (
              <AppButton
                title={isSubmitting ? 'Uploading...' : `Extract & Add (${newFilesCount})`}
                onPress={handleStartBatchExtraction}
                loading={isSubmitting}
                disabled={isSubmitting || isPollingActive}
                style={{ flex: 1.3 }}
              />
            )}
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
  },
  sheetContainer: {
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderTopWidth: 1,
    maxHeight: '88%',
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderBottomWidth: 1,
  },
  headerTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
    flexWrap: 'wrap',
  },
  headerTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  countPill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 10,
  },
  countPillText: {
    fontSize: 11,
    fontWeight: '700',
  },
  closeBtn: {
    padding: 4,
  },
  content: {
    padding: 16,
    gap: 12,
  },
  pollingBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: 10,
    borderWidth: 1,
  },
  pollingTitle: {
    fontSize: 13,
    fontWeight: '700',
  },
  pollingSub: {
    fontSize: 11,
    marginTop: 2,
  },
  dropzoneBox: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderRadius: 12,
    paddingVertical: 18,
    paddingHorizontal: 14,
  },
  dropzoneTitle: {
    fontSize: 14,
    fontWeight: '600',
    marginTop: 2,
  },
  dropzoneSub: {
    fontSize: 11,
    textAlign: 'center',
  },
  listHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 2,
  },
  listHeaderTitle: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  clearNewText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#ef4444',
  },
  fileCard: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    gap: 10,
  },
  fileCardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  indexText: {
    fontSize: 12,
    fontWeight: '700',
    minWidth: 18,
  },
  fileInfo: {
    flex: 1,
  },
  fileName: {
    fontSize: 13,
    fontWeight: '600',
  },
  fileSize: {
    fontSize: 11,
    marginTop: 1,
  },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
  statusBadgeText: {
    fontSize: 11,
    fontWeight: '600',
  },
  errorStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  retryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 6,
    borderWidth: 1,
  },
  retryBtnText: {
    fontSize: 11,
    fontWeight: '700',
  },
  deleteBtn: {
    padding: 4,
  },
  errorText: {
    fontSize: 11,
    color: '#ef4444',
  },
  sheetLogsBox: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    gap: 2,
  },
  sheetLogLine: {
    fontSize: 11,
  },
  footerRow: {
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: 16,
    paddingTop: 12,
    borderTopWidth: 1,
  },
});
