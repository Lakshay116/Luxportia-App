import * as FileSystem from 'expo-file-system/legacy';
import AsyncStorage from '@react-native-async-storage/async-storage';
import apiClient, { API_BASE_URL } from './apiClient';
import { saveFileToDownloads } from '../utils/exportHelper';

/**
 * Mobile Reports API Service
 * 1:1 Parity with Web frontend/services/reportService.js & exportService.js
 */
export const reportService = {
  getCashFlow: async (params = {}) => {
    const cleanParams = {};
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') {
        cleanParams[k] = v;
      }
    });
    const res = await apiClient.get('/reports/cashflow', { params: cleanParams });
    return res.data?.data || res.data;
  },

  exportCashFlow: async (params = {}) => {
    const token = await AsyncStorage.getItem('@access_token');
    const queryParts = ['export=true'];
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') {
        queryParts.push(`${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`);
      }
    });
    if (token) queryParts.push(`token=${encodeURIComponent(token)}`);

    const url = `${API_BASE_URL}/reports/cashflow?${queryParts.join('&')}`;
    const fyPart = params.fyKey ? `FY_${params.fyKey}_` : '';
    const filename = `CashFlow_Report_INR_${fyPart}${new Date().toISOString().slice(0, 10)}.xlsx`;
    const localUri = `${FileSystem.documentDirectory}${filename}`;

    const downloadRes = await FileSystem.downloadAsync(url, localUri, {
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
    });

    if (downloadRes.status !== 200) {
      throw new Error('Failed to export Cash Flow report');
    }

    return await saveFileToDownloads(
      downloadRes.uri,
      filename,
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'com.microsoft.excel.xlsx'
    );
  },

  getForexSummary: async (params = {}) => {
    const cleanParams = {};
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') {
        cleanParams[k] = v;
      }
    });
    const res = await apiClient.get('/reports/forex/summary', { params: cleanParams });
    return res.data?.data || res.data;
  },

  getForexReport: async (params = {}) => {
    const cleanParams = {};
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') {
        cleanParams[k] = v;
      }
    });
    const res = await apiClient.get('/reports/forex', { params: cleanParams });
    return res.data?.data || res.data;
  },

  exportForexReport: async (orderId) => {
    const token = await AsyncStorage.getItem('@access_token');
    const queryParts = ['export=true'];
    if (orderId !== undefined && orderId !== null && orderId !== '') {
      queryParts.push(`orderId=${encodeURIComponent(String(orderId))}`);
    }
    if (token) queryParts.push(`token=${encodeURIComponent(token)}`);

    const url = `${API_BASE_URL}/reports/forex?${queryParts.join('&')}`;
    const orderTag = orderId ? `SO-${String(orderId).padStart(3, '0')}_` : '';
    const filename = `Forex_Report_${orderTag}${new Date().toISOString().slice(0, 10)}.xlsx`;
    const localUri = `${FileSystem.documentDirectory}${filename}`;

    const downloadRes = await FileSystem.downloadAsync(url, localUri, {
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
    });

    if (downloadRes.status !== 200) {
      throw new Error('Failed to export Forex report');
    }

    return await saveFileToDownloads(
      downloadRes.uri,
      filename,
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'com.microsoft.excel.xlsx'
    );
  },
};

export default reportService;
