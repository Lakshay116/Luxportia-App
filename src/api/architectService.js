import apiClient from './apiClient';

/**
 * Enterprise Architect Master Service for Mobile (Tbl_Architect)
 */
export const architectService = {
  getAll: async (params = {}) => {
    const res = await apiClient.get('/architects', { params });
    return res.data?.data || res.data || [];
  },

  getById: async (id) => {
    const res = await apiClient.get(`/architects/${id}`);
    return res.data?.data || res.data;
  },

  create: async (data) => {
    const res = await apiClient.post('/architects', data);
    return res.data?.data || res.data;
  },

  update: async (id, data) => {
    const res = await apiClient.put(`/architects/${id}`, data);
    return res.data?.data || res.data;
  },

  delete: async (id) => {
    const res = await apiClient.delete(`/architects/${id}`);
    return res.data?.data || res.data;
  },
};

export default architectService;
