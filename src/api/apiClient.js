import axios from 'axios';
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

// Base API URL: Uses EXPO_PUBLIC_API_URL from .env (defaults to production API)
export const API_BASE_URL =
  process.env.EXPO_PUBLIC_API_URL || 'https://api-luxportia.thepvhub.com/api';

/**
 * Resolves local/relative/localhost URLs into reachable mobile URLs using the current API host
 */
export const resolveMediaUrl = (url) => {
  if (!url || typeof url !== 'string') return null;
  if (url.startsWith('blob:') || url.startsWith('data:') || url.startsWith('file:')) return url;

  // Derive backend host origin (e.g., http://192.168.1.2:5000)
  const backendOrigin = API_BASE_URL.replace(/\/api\/?$/, '');

  // Replace localhost or 127.0.0.1 with physical LAN IP
  if (url.includes('localhost:5000') || url.includes('127.0.0.1:5000')) {
    return url
      .replace(/http:\/\/localhost:5000/g, backendOrigin)
      .replace(/http:\/\/127.0.0.1:5000/g, backendOrigin);
  }

  // Handle S3 proxy
  if (url.includes('.amazonaws.com/furniture/')) {
    const s3Path = url.split('.amazonaws.com/furniture/')[1].split('?')[0];
    return `${API_BASE_URL}/upload/media/${s3Path}`;
  }

  // Handle relative paths like /uploads/..., uploads/..., /api/...
  if (url.startsWith('/uploads/') || url.startsWith('uploads/')) {
    const cleanPath = url.startsWith('/') ? url : `/${url}`;
    return `${backendOrigin}${cleanPath}`;
  }
  if (url.startsWith('/')) {
    return `${backendOrigin}${url}`;
  }

  return url;
};

const apiClient = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    'Content-Type': 'application/json',
  },
  timeout: 60000,
});

// Request Interceptor: Attach JWT Bearer Token
apiClient.interceptors.request.use(
  async (config) => {
    try {
      // Do not attach expired token to public login or refresh calls
      if (
        config.url?.includes('/auth/login') ||
        config.url?.includes('/auth/refresh-token')
      ) {
        return config;
      }
      const token = await AsyncStorage.getItem('@access_token');
      if (token) {
        config.headers.Authorization = `Bearer ${token}`;
      }
    } catch (err) {
      console.warn('Error reading token from storage', err);
    }
    return config;
  },
  (error) => Promise.reject(error)
);

// Concurrency control for silent token refresh
let isRefreshing = false;
let failedQueue = [];

const processQueue = (error, token = null) => {
  failedQueue.forEach((prom) => {
    if (error) {
      prom.reject(error);
    } else {
      prom.resolve(token);
    }
  });
  failedQueue = [];
};

// Response Interceptor: Silent Token Refresh & Error Formatting
apiClient.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config;

    // Check if error is 401 Unauthorized and not already retried
    if (
      error.response?.status === 401 &&
      originalRequest &&
      !originalRequest._retry &&
      !originalRequest.url?.includes('/auth/login') &&
      !originalRequest.url?.includes('/auth/refresh-token')
    ) {
      // Lazy import authService to avoid circular dependency
      const authModule = require('./authService');
      const authService =
        authModule.authService || authModule.default || authModule;

      if (isRefreshing) {
        return new Promise((resolve, reject) => {
          failedQueue.push({ resolve, reject });
        })
          .then((token) => {
            originalRequest.headers.Authorization = `Bearer ${token}`;
            return apiClient(originalRequest);
          })
          .catch((err) => Promise.reject(err));
      }

      originalRequest._retry = true;
      isRefreshing = true;

      try {
        const newAccessToken = await authService.refreshToken();
        processQueue(null, newAccessToken);
        isRefreshing = false;

        originalRequest.headers.Authorization = `Bearer ${newAccessToken}`;
        return apiClient(originalRequest);
      } catch (refreshErr) {
        processQueue(refreshErr, null);
        isRefreshing = false;

        // Check if error is genuine authentication rejection from backend (401 / 403)
        // or a raw network/timeout disconnection (e.g. emulator offline, Wi-Fi drop)
        const isAuthExpired =
          refreshErr.response?.status === 401 ||
          refreshErr.response?.status === 403 ||
          (refreshErr.message &&
            (refreshErr.message.includes('expired') ||
              refreshErr.message.includes('revoked') ||
              refreshErr.message.includes('Invalid or expired')));

        // Only clear stored session if backend explicitly rejected the token
        if (isAuthExpired) {
          await authService.notifySessionExpired();
        }

        const message =
          refreshErr.response?.data?.message ||
          refreshErr.message ||
          'Your session has expired. Please log in again.';
        return Promise.reject(new Error(message));
      }
    }

    const errorMsg =
      error.response?.data?.message ||
      error.response?.data?.error ||
      error.message ||
      'An unexpected error occurred';
    return Promise.reject(new Error(errorMsg));
  }
);

export default apiClient;
