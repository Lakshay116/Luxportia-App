import apiClient from './apiClient';

/**
 * Enterprise Currency Master Service for Mobile (Tbl_Currency)
 */
export const currencyService = {
  getAll: async (params = {}) => {
    const res = await apiClient.get('/currencies', { params });
    return res.data?.data || res.data || [];
  },

  getAllActive: async () => {
    try {
      const res = await apiClient.get('/currencies/active');
      const list = res.data?.data || res.data || [];
      return Array.isArray(list) ? list : [];
    } catch (err) {
      console.warn('[CurrencyService] Failed to fetch active currencies:', err.message);
      return [];
    }
  },

  getById: async (id) => {
    const res = await apiClient.get(`/currencies/${id}`);
    return res.data?.data || res.data;
  },

  create: async (currencyData) => {
    const res = await apiClient.post('/currencies', currencyData);
    return res.data?.data || res.data;
  },

  update: async (id, currencyData) => {
    const res = await apiClient.put(`/currencies/${id}`, currencyData);
    return res.data?.data || res.data;
  },

  toggleActive: async (id) => {
    const res = await apiClient.patch(`/currencies/${id}/toggle-active`);
    return res.data?.data || res.data;
  },

  delete: async (id) => {
    const res = await apiClient.delete(`/currencies/${id}`);
    return res.data?.data || res.data;
  },
};

export default currencyService;
