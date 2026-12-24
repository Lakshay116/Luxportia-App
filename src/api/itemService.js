import { Platform } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';
import AsyncStorage from '@react-native-async-storage/async-storage';
import apiClient, { API_BASE_URL } from './apiClient';
import { saveFileToDownloads } from '../utils/exportHelper';

export const itemService = {
  getAll: async (params = {}) => {
    const res = await apiClient.get('/items/getAll', { params });
    return res.data;
  },

  getById: async (id) => {
    const res = await apiClient.get(`/items/getById/${id}`);
    return res.data?.data || res.data;
  },

  getAllByFactoryId: async (factoryId) => {
    const res = await apiClient.get(`/items/getAllByFactoryId/${factoryId}`);
    return res.data?.data || res.data || [];
  },

  create: async (itemData) => {
    const res = await apiClient.post('/items/create', itemData);
    return res.data?.data || res.data;
  },

  bulkCreate: async (items, defaultFactoryId) => {
    const res = await apiClient.post('/items/bulkCreate', { items, defaultFactoryId });
    return res.data?.data || res.data || [];
  },

  exportPIExtractedItems: async (items = [], piNumber = 'Draft', piType = 'LUXPORTIA', extra = {}) => {
    const token = await AsyncStorage.getItem('@access_token');
    const cleanPiNumber = String(piNumber || 'PI').replace(/[^a-zA-Z0-9_-]/g, '_');
    const upperType = String(piType || 'LUXPORTIA').toUpperCase();
    const upperGroupBy = String(extra.groupBy || 'PLACEMENT').toUpperCase();
    const filename = `Luxportia_${cleanPiNumber}_${upperType}_${upperGroupBy}_PI.xlsx`;
    const localUri = `${FileSystem.documentDirectory || FileSystem.cacheDirectory}${filename}`;

    const response = await fetch(`${API_BASE_URL}/ai/export-pi-items`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({
        items,
        piNumber,
        piType: upperType,
        factory: extra.factory || null,
        architect: extra.architect || null,
        ExchangeRate: extra.exchangeRate ?? 15.0,
        exchangeRate: extra.exchangeRate ?? 15.0,
        ServiceChargePercent: extra.serviceChargePercent ?? 5.0,
        LogisticChargePercent: extra.logisticChargePercent ?? 25.0,
        PerCbmLogisticRate: extra.perCbmLogisticRate ?? 0.0,
        groupBy: upperGroupBy,
        placementOrder:
          Array.isArray(extra.placementOrder) && extra.placementOrder.length > 0
            ? extra.placementOrder
            : null,
      }),
    });

    if (!response.ok) {
      throw new Error('Failed to generate Proforma Invoice spreadsheet');
    }

    const blob = await response.blob();
    const base64Data = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        const result = String(reader.result || '');
        const base64 = result.includes(',') ? result.split(',')[1] : result;
        resolve(base64);
      };
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });

    await FileSystem.writeAsStringAsync(localUri, base64Data, {
      encoding: FileSystem.EncodingType.Base64,
    });

    return await saveFileToDownloads(
      localUri,
      filename,
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'com.microsoft.excel.xlsx'
    );
  },

  update: async (id, itemData) => {
    const res = await apiClient.put(`/items/update/${id}`, itemData);
    return res.data?.data || res.data;
  },

  delete: async (id) => {
    const res = await apiClient.delete(`/items/delete/${id}`);
    return res.data?.data || res.data;
  },

  searchByImage: async (assetOrUri, fileName, mimeType = 'image/jpeg', options = {}) => {
    // 1. If asset with base64 is provided, send standard JSON to avoid Android multipart socket issues
    const isObject = typeof assetOrUri === 'object' && assetOrUri !== null;
    const base64Data = isObject ? assetOrUri.base64 : null;
    const uri = isObject ? assetOrUri.uri : assetOrUri;
    const resolvedMime = (isObject ? assetOrUri.mimeType : null) || mimeType || 'image/jpeg';

    if (base64Data) {
      const dataUri = base64Data.startsWith('data:')
        ? base64Data
        : `data:${resolvedMime};base64,${base64Data}`;

      const res = await apiClient.post(
        '/items/search-by-image',
        {
          image: dataUri,
          threshold: options.threshold ? Number(options.threshold) : 90,
          limit: options.limit ? Number(options.limit) : 10,
        },
        {
          timeout: 60000,
        }
      );
      return res.data;
    }

    // 2. Fallback to FormData with auto-managed boundary
    const formData = new FormData();
    const cleanUri = Platform.OS === 'android' ? uri : uri.replace('file://', '');
    const name = fileName || `search_${Date.now()}.jpg`;

    formData.append('image', {
      uri: cleanUri,
      name,
      type: resolvedMime,
    });
    if (options.threshold) formData.append('threshold', String(options.threshold));
    if (options.limit) formData.append('limit', String(options.limit));

    const res = await apiClient.post('/items/search-by-image', formData, {
      headers: {
        Accept: 'application/json',
      },
      transformRequest: (data) => data,
      timeout: 60000,
    });
    return res.data;
  },

  startVisualSearchAsync: async (assetOrUri, fileName, mimeType = 'image/jpeg', options = {}) => {
    const isObject = typeof assetOrUri === 'object' && assetOrUri !== null;
    const uri = isObject ? assetOrUri.uri : assetOrUri;
    const resolvedMime = (isObject ? assetOrUri.mimeType : null) || mimeType || 'image/jpeg';

    const formData = new FormData();
    const cleanUri = Platform.OS === 'android' ? uri : String(uri || '').replace('file://', '');
    const name = fileName || `item_lens_${Date.now()}.jpg`;
    formData.append('image', {
      uri: cleanUri,
      name,
      type: resolvedMime,
    });
    formData.append('threshold', String(options.threshold || 60));
    formData.append('limit', String(options.limit || 24));
    formData.append('fileName', name);

    const res = await apiClient.post('/items/search-by-image-async', formData, {
      headers: {
        'Content-Type': 'multipart/form-data',
        Accept: 'application/json',
      },
      transformRequest: (data) => data,
      timeout: 60000,
    });
    return res.data;
  },

  getVisualSearchJob: async (jobId) => {
    const res = await apiClient.get(`/items/visual-search-job/${jobId}`, { timeout: 30000 });
    return res.data;
  },
};

export default itemService;
