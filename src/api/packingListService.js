import { Platform } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';
import AsyncStorage from '@react-native-async-storage/async-storage';
import apiClient, { API_BASE_URL } from './apiClient';
import { saveFileToDownloads } from '../utils/exportHelper';

/**
 * Mobile Packing List API Service
 * 100% Web Parity: Full CRUD, Python Gemini extraction, and order items reconciliation.
 */
export const packingListService = {
  // 1. Get all Packing Lists
  getAll: async (params = {}) => {
    const res = await apiClient.get('/packing-lists/getAll', { params });
    return res.data?.data || res.data || [];
  },

  // 2. Get Single Packing List by ID with items & headers
  getById: async (id) => {
    const res = await apiClient.get(`/packing-lists/getById/${id}`);
    return res.data?.data || res.data;
  },

  // 3. Get Packing Lists by Order ID
  getAllByOrderId: async (orderId) => {
    const res = await apiClient.get(`/packing-lists/getAllByOrderId/${orderId}`);
    return res.data?.data || res.data || [];
  },

  // 4. Get Packing Lists by Factory ID
  getAllByFactoryId: async (factoryId) => {
    const res = await apiClient.get(`/packing-lists/getAllByFactoryId/${factoryId}`);
    return res.data?.data || res.data || [];
  },

  // 5. Create Packing List (supports JSON or multipart FormData)
  create: async (payload) => {
    const isFormData = payload instanceof FormData;
    const config = isFormData
      ? {
          headers: { 'Content-Type': 'multipart/form-data' },
          transformRequest: (data) => data,
        }
      : {};
    const res = await apiClient.post('/packing-lists/create', payload, config);
    return res.data?.data || res.data;
  },

  // 5b. Bulk Create Packing Lists (multipart FormData with multiple files & mappings)
  bulkCreate: async (formData) => {
    const res = await apiClient.post('/packing-lists/bulk-create', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
      transformRequest: (data) => data,
      timeout: 90000,
    });
    return res.data?.data || res.data;
  },

  // 5c. Get Bulk Extraction Status by Job ID
  getBulkExtractionStatus: async (jobId) => {
    const res = await apiClient.get(`/packing-lists/bulk-extraction-status/${jobId}`);
    return res.data?.data || res.data;
  },

  // 6. Update Packing List
  update: async (id, payload) => {
    const res = await apiClient.put(`/packing-lists/update/${id}`, payload);
    return res.data?.data || res.data;
  },

  // 7. Delete Packing List
  delete: async (id) => {
    const res = await apiClient.delete(`/packing-lists/delete/${id}`);
    return res.data?.data || res.data;
  },

  // 8. Extract items from Document (PDF/Excel) using Backend Python Gemini Extractor
  extract: async (fileUri, fileName, mimeType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', factoryName = '') => {
    const formData = new FormData();
    const cleanUri = Platform.OS === 'android' ? fileUri : fileUri.replace('file://', '');
    const name = fileName || `packing_list_${Date.now()}.xlsx`;

    formData.append('file', {
      uri: cleanUri,
      name,
      type: mimeType,
    });

    if (factoryName) {
      formData.append('factoryName', factoryName);
    }

    const res = await apiClient.post('/packing-lists/extract', formData, {
      headers: {
        'Content-Type': 'multipart/form-data',
      },
      transformRequest: (data) => data,
      timeout: 90000, // Generous timeout for AI vision / document parsing
    });

    return res.data;
  },

  // 9. Reconcile extracted items with QC-Approved Order Items
  reconcile: async (items, factoryId, orderId, claimedOrderItemIds = [], packingListId = null) => {
    const isIdIn4thSlot = typeof claimedOrderItemIds === 'string' || typeof claimedOrderItemIds === 'number';
    const cleanClaimed = Array.isArray(claimedOrderItemIds) ? claimedOrderItemIds : [];
    const cleanPlId = isIdIn4thSlot ? claimedOrderItemIds : packingListId;

    const payload = {
      items,
      FactoryId: factoryId,
      OrderId: orderId,
      claimedOrderItemIds: cleanClaimed,
      PackingListId: cleanPlId || null,
    };
    const res = await apiClient.post('/packing-lists/reconcile', payload);
    return res.data;
  },

  // 10. Bulk Approve Matched Items
  bulkApprove: async (itemIds = []) => {
    const res = await apiClient.post('/packing-list-items/bulk-approve', { itemIds });
    return res.data;
  },

  // 11. Fetch Order Items for Reconciliation (Matches OrderItemsDrawer)
  getOrderItems: async ({ orderId, factoryId = '', packingListId = '' }) => {
    const res = await apiClient.get('/packing-lists/order-items', {
      params: {
        orderId,
        factoryId: factoryId || '',
        packingListId: packingListId || '',
      },
    });
    return res.data?.data || res.data || [];
  },

  // 12. Generate and Download Landscape Carton Sticker Labels PDF
  downloadCartonLabelsPdf: async (packingListId, customFilename = null) => {
    if (!packingListId) {
      throw new Error('Packing list ID is required to download carton labels.');
    }
    const token = await AsyncStorage.getItem('@access_token');
    const cleanId = String(packingListId).replace(/^PL-/i, '');
    const url = `${API_BASE_URL}/packing-lists/${cleanId}/carton-labels-pdf`;
    const filename = customFilename || `Carton_Labels_PL_${cleanId}.pdf`;
    const baseDir = FileSystem.documentDirectory || FileSystem.cacheDirectory;
    if (!baseDir) {
      throw new Error('Device storage directory is unavailable.');
    }
    const localUri = `${baseDir}${filename}`;

    const downloadRes = await FileSystem.downloadAsync(url, localUri, {
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
    });

    if (downloadRes.status !== 200) {
      throw new Error('Failed to generate carton labels PDF');
    }

    return await saveFileToDownloads(
      downloadRes.uri,
      filename,
      'application/pdf',
      'com.adobe.pdf'
    );
  },
};

export default packingListService;
