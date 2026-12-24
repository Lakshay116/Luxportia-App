import * as FileSystem from 'expo-file-system/legacy';
import AsyncStorage from '@react-native-async-storage/async-storage';
import apiClient, { API_BASE_URL } from './apiClient';
import { saveFileToDownloads } from '../utils/exportHelper';

/**
 * Mobile Dashboard & P&L API Service
 * 1:1 Parity with Web frontend/services/dashboardService.js & exportService.js
 */
export const dashboardService = {
  getDetailedPnL: async (params = {}) => {
    const res = await apiClient.get('/dashboard/detailed-pnl', { params });
    return res.data?.data || res.data;
  },

  getOrderPnL: async (orderCode) => {
    const res = await apiClient.get(`/dashboard/order-pnl/${encodeURIComponent(orderCode)}`);
    return res.data?.data || res.data;
  },

  exportDetailedPnL: async (params = {}) => {
    const token = await AsyncStorage.getItem('@access_token');
    const queryParts = ['export=true'];
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') {
        queryParts.push(`${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`);
      }
    });
    if (token) queryParts.push(`token=${encodeURIComponent(token)}`);
    const url = `${API_BASE_URL}/dashboard/detailed-pnl?${queryParts.join('&')}`;
    const filename = `Order_Wise_Customer_PnL_${new Date().toISOString().slice(0, 10)}.xlsx`;
    const localUri = `${FileSystem.documentDirectory}${filename}`;

    const downloadRes = await FileSystem.downloadAsync(url, localUri, {
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
    });

    if (downloadRes.status !== 200) {
      throw new Error('Failed to export Order-Wise P&L report');
    }

    return await saveFileToDownloads(
      downloadRes.uri,
      filename,
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'com.microsoft.excel.xlsx'
    );
  },

  exportOrderPnL: async (orderCode) => {
    const token = await AsyncStorage.getItem('@access_token');
    const queryParts = ['export=true'];
    if (token) queryParts.push(`token=${encodeURIComponent(token)}`);
    const url = `${API_BASE_URL}/dashboard/order-pnl/${encodeURIComponent(orderCode)}?${queryParts.join('&')}`;
    const filename = `${orderCode}_PnL_Report_${new Date().toISOString().slice(0, 10)}.xlsx`;
    const localUri = `${FileSystem.documentDirectory}${filename}`;

    const downloadRes = await FileSystem.downloadAsync(url, localUri, {
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
    });

    if (downloadRes.status !== 200) {
      throw new Error(`Failed to export P&L report for ${orderCode}`);
    }

    return await saveFileToDownloads(
      downloadRes.uri,
      filename,
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'com.microsoft.excel.xlsx'
    );
  },
};

export default dashboardService;
