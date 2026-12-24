import apiClient from './apiClient';

/**
 * Enterprise Color Master Service for Mobile (Tbl_Color)
 */
export const colorService = {
  getAll: async (params = {}) => {
    const res = await apiClient.get('/colors', { params });
    return res.data?.data || res.data || [];
  },

  getByFactoryId: async (factoryId) => {
    const res = await apiClient.get(`/colors/factory/${factoryId}`);
    return res.data?.data || res.data || [];
  },

  getById: async (id) => {
    const res = await apiClient.get(`/colors/${id}`);
    return res.data?.data || res.data;
  },

  create: async (data) => {
    const res = await apiClient.post('/colors', data);
    return res.data?.data || res.data;
  },

  update: async (id, data) => {
    const res = await apiClient.put(`/colors/${id}`, data);
    return res.data?.data || res.data;
  },

  delete: async (id) => {
    const res = await apiClient.delete(`/colors/${id}`);
    return res.data?.data || res.data;
  },
};

export default colorService;
