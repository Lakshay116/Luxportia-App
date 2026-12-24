import AsyncStorage from '@react-native-async-storage/async-storage';
import apiClient, { API_BASE_URL } from './apiClient';

const authListeners = new Set();

const notifyAuthStateChanged = (user) => {
  authListeners.forEach((listener) => {
    try {
      listener(user);
    } catch (err) {
      console.warn('[AuthService] Error in auth state listener:', err);
    }
  });
};

export const authService = {
  onAuthStateChanged: (listener) => {
    authListeners.add(listener);
    return () => {
      authListeners.delete(listener);
    };
  },

  notifySessionExpired: async () => {
    try {
      await AsyncStorage.multiRemove([
        '@access_token',
        '@refresh_token',
        '@user_profile',
      ]);
    } catch (err) {
      console.warn('[AuthService] Error clearing auth tokens on session expiry:', err);
    }
    notifyAuthStateChanged(null);
  },

  login: async ({ email, password }) => {
    const response = await apiClient.post('/auth/login', {
      email,
      password,
      deviceType: 'MOBILE',
    });
    const data = response.data?.data || response.data || response;

    const token = data.token || data.accessToken;
    if (token) {
      await AsyncStorage.setItem('@access_token', token);
    }
    if (data.refreshToken) {
      await AsyncStorage.setItem('@refresh_token', data.refreshToken);
    }
    if (data.user) {
      await AsyncStorage.setItem('@user_profile', JSON.stringify(data.user));
      notifyAuthStateChanged(data.user);
    }
    return data;
  },

  refreshToken: async () => {
    const currentRefreshToken = await AsyncStorage.getItem('@refresh_token');
    if (!currentRefreshToken) {
      throw new Error('No refresh token available');
    }

    const response = await apiClient.post('/auth/refresh-token', {
      refreshToken: currentRefreshToken,
      deviceType: 'MOBILE',
    });

    const data = response.data?.data || response.data || {};
    const newAccessToken = data.accessToken || data.token;
    const newRefreshToken = data.refreshToken;

    if (!newAccessToken) {
      throw new Error('Failed to obtain new access token');
    }

    await AsyncStorage.setItem('@access_token', newAccessToken);
    if (newRefreshToken) {
      await AsyncStorage.setItem('@refresh_token', newRefreshToken);
    }

    return newAccessToken;
  },

  getProfile: async () => {
    const response = await apiClient.get('/auth/profile');
    const data = response.data?.data || response.data || response;
    const updatedUser = data?.user || data;

    if (updatedUser) {
      await AsyncStorage.setItem('@user_profile', JSON.stringify(updatedUser));
      notifyAuthStateChanged(updatedUser);
    }
    return updatedUser;
  },

  logout: async () => {
    try {
      await apiClient
        .post('/auth/logout', { deviceType: 'MOBILE' })
        .catch(() => {});

      await AsyncStorage.multiRemove([
        '@access_token',
        '@refresh_token',
        '@user_profile',
      ]);
    } catch (err) {
      console.warn('[AuthService] Error clearing auth tokens:', err);
    } finally {
      notifyAuthStateChanged(null);
    }
  },

  getCurrentUser: async () => {
    try {
      const userStr = await AsyncStorage.getItem('@user_profile');
      return userStr ? JSON.parse(userStr) : null;
    } catch {
      return null;
    }
  },

  isAuthenticated: async () => {
    try {
      const token = await AsyncStorage.getItem('@access_token');
      const refreshToken = await AsyncStorage.getItem('@refresh_token');
      return Boolean(token || refreshToken);
    } catch {
      return false;
    }
  },
};

export default authService;
