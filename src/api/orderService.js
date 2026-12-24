import { Platform } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import AsyncStorage from '@react-native-async-storage/async-storage';
import apiClient, { API_BASE_URL } from './apiClient';
import { saveFileToDownloads } from '../utils/exportHelper';

export const orderService = {
  // Orders
  getAll: async (params = {}) => {
    const res = await apiClient.get('/orders/getAll', { params });
    return res.data;
  },

  getById: async (id) => {
    const res = await apiClient.get(`/orders/getById/${id}`);
    return res.data?.data || res.data;
  },

  create: async (orderData) => {
    const res = await apiClient.post('/orders/create', orderData);
    return res.data?.data || res.data;
  },

  update: async (id, orderData) => {
    const res = await apiClient.put(`/orders/update/${id}`, orderData);
    return res.data?.data || res.data;
  },

  delete: async (id) => {
    const res = await apiClient.delete(`/orders/delete/${id}`);
    return res.data?.data || res.data;
  },

  // Order Items
  getAllItemsByOrderId: async (orderId) => {
    const res = await apiClient.get(`/order-items/getAllByOrderId/${orderId}`);
    return res.data?.data || res.data || [];
  },

  createItem: async (itemData) => {
    const res = await apiClient.post('/order-items/create', itemData);
    return res.data?.data || res.data;
  },

  updateItem: async (id, itemData) => {
    const res = await apiClient.put(`/order-items/update/${id}`, itemData);
    return res.data?.data || res.data;
  },

  deleteItem: async (id) => {
    const res = await apiClient.delete(`/order-items/delete/${id}`);
    return res.data?.data || res.data;
  },

  restoreItem: async (id) => {
    const res = await apiClient.put(`/order-items/restore/${id}`);
    return res.data?.data || res.data;
  },

  // Export PI (.xlsx) and trigger native share
  exportPI: async (orderId, piType = 'LUXPORTIA', groupBy = 'PLACEMENT', factoryId = null, placementOrder = null) => {
    const token = await AsyncStorage.getItem('@access_token');
    const cleanId = String(orderId).replace(/^SO-/i, '');
    const tokenParam = token ? `&token=${encodeURIComponent(token)}` : '';
    let queryParams = `type=${encodeURIComponent(piType)}&groupBy=${encodeURIComponent(groupBy)}`;
    if (factoryId) {
      queryParams += `&factoryId=${encodeURIComponent(factoryId)}`;
    }
    if (Array.isArray(placementOrder) && placementOrder.length > 0) {
      queryParams += `&placementOrder=${encodeURIComponent(JSON.stringify(placementOrder))}`;
    } else if (typeof placementOrder === 'string' && placementOrder) {
      queryParams += `&placementOrder=${encodeURIComponent(placementOrder)}`;
    }
    const url = `${API_BASE_URL}/orders/${cleanId}/export-pi?${queryParams}${tokenParam}`;
    const filename = factoryId
      ? `Luxportia_Order_${orderId}_Factory_${factoryId}_PI.xlsx`
      : `Luxportia_Order_${orderId}_${piType}_${groupBy}_PI.xlsx`;
    const localUri = `${FileSystem.documentDirectory}${filename}`;

    const downloadRes = await FileSystem.downloadAsync(url, localUri, {
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
    });

    if (downloadRes.status !== 200) {
      throw new Error('Failed to generate Proforma Invoice spreadsheet');
    }

    return await saveFileToDownloads(
      downloadRes.uri,
      filename,
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'com.microsoft.excel.xlsx'
    );
  },

  // Export QC Inspection Report (.pdf) and save directly to Downloads
  exportQCPdf: async (orderId, options = {}) => {
    const token = await AsyncStorage.getItem('@access_token');
    const cleanId = String(orderId).replace(/^SO-/i, '');
    const tokenParam = token ? `&token=${encodeURIComponent(token)}` : '';
    const filterParam = options?.filter ? `&filter=${encodeURIComponent(options.filter)}` : '';
    const url = `${API_BASE_URL}/orders/${cleanId}/export-qc-pdf?download=true${tokenParam}${filterParam}`;
    const filename = options?.filter === 'approved'
      ? `Order_${cleanId}_QC_Approved_Report.pdf`
      : `Order_${cleanId}_QC_Report.pdf`;
    const localUri = `${FileSystem.documentDirectory}${filename}`;

    const downloadRes = await FileSystem.downloadAsync(url, localUri, {
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
    });

    if (downloadRes.status !== 200) {
      throw new Error('Failed to generate QC report PDF');
    }

    return await saveFileToDownloads(
      downloadRes.uri,
      filename,
      'application/pdf',
      'com.adobe.pdf'
    );
  },

  // Generate On-Demand Gemini AI Insights for QC photos
  generateQcAiInsights: async (orderId) => {
    const cleanId = String(orderId).replace(/^SO-/i, '');
    const res = await apiClient.post(`/orders/${cleanId}/generate-qc-ai-insights`);
    return res.data;
  },

  // Factory PI Reconciliation
  reconcileFactoryPI: async (orderId, formData) => {
    const cleanId = String(orderId).replace(/^SO-/i, '');
    const res = await apiClient.post(`/orders/${cleanId}/reconcile-factory-pi`, formData, {
      headers: {
        'Content-Type': 'multipart/form-data',
      },
      timeout: 60000,
    });
    return res.data?.data || res.data;
  },

  getSavedFactoryPIReconciliation: async (orderId, factoryId) => {
    const cleanId = String(orderId).replace(/^SO-/i, '');
    const url = `/orders/${cleanId}/reconcile-factory-pi${factoryId ? `?factoryId=${factoryId}` : ''}`;
    const res = await apiClient.get(url);
    return res.data?.data || res.data;
  },

  applyFactoryPIReconciliation: async (orderId, payload) => {
    const cleanId = String(orderId).replace(/^SO-/i, '');
    const body = Array.isArray(payload) ? { overrides: payload } : payload;
    const res = await apiClient.post(`/orders/${cleanId}/apply-factory-pi-reconciliation`, body);
    return res.data?.data || res.data;
  },

  // Multi-File Background PI Extraction (1:1 parity with Web)
  bulkPiCreate: async (formData) => {
    const res = await apiClient.post('/orders/bulk-pi-create', formData, {
      headers: {
        'Content-Type': 'multipart/form-data',
      },
      timeout: 120000,
    });
    return res.data;
  },

  bulkPiAdd: async (orderId, formData) => {
    const cleanId = String(orderId).replace(/^SO-/i, '');
    const res = await apiClient.post(`/orders/${cleanId}/bulk-pi-add`, formData, {
      headers: {
        'Content-Type': 'multipart/form-data',
      },
      timeout: 120000,
    });
    return res.data;
  },

  getPiExtractionStatus: async (orderId) => {
    const cleanId = String(orderId).replace(/^SO-/i, '');
    const res = await apiClient.get(`/orders/${cleanId}/pi-extraction-status`);
    return res.data;
  },

  reextractPi: async (orderId, attachmentId, factoryId) => {
    const cleanId = String(orderId).replace(/^SO-/i, '');
    const res = await apiClient.post(`/orders/${cleanId}/reextract-pi/${attachmentId}`, { factoryId }, {
      timeout: 600000,
    });
    return res.data;
  },

  getOrderPiAttachments: async (orderId) => {
    const cleanId = String(orderId).replace(/^SO-/i, '');
    const res = await apiClient.get(`/attachments/getAllByOrderId/${cleanId}`, {
      params: { type: 'ORDER_PI' },
    });
    return res.data?.data || res.data || [];
  },

  // Export Orders Master Report (.xlsx) with active filters (1:1 Web parity)
  exportOrders: async (params = {}) => {
    const token = await AsyncStorage.getItem('@access_token');
    const queryParts = ['export=true'];
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') {
        queryParts.push(`${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`);
      }
    });
    if (token) queryParts.push(`token=${encodeURIComponent(token)}`);
    const url = `${API_BASE_URL}/orders/getAll?${queryParts.join('&')}`;
    const filename = 'Orders_Master_Report.xlsx';
    const localUri = `${FileSystem.documentDirectory}${filename}`;

    const downloadRes = await FileSystem.downloadAsync(url, localUri, {
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
    });

    if (downloadRes.status !== 200) {
      throw new Error('Failed to export orders report');
    }

    return await saveFileToDownloads(
      downloadRes.uri,
      filename,
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'com.microsoft.excel.xlsx'
    );
  },
};

export default orderService;

