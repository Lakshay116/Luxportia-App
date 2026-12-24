import apiClient from './apiClient';

export const factoryService = {
  getAll: async (params = {}) => {
    const res = await apiClient.get('/factories/getAll', { params });
    return res.data;
  },

  getById: async (id) => {
    const res = await apiClient.get(`/factories/getById/${id}`);
    return res.data?.data || res.data;
  },

  create: async (factoryData) => {
    const res = await apiClient.post('/factories/create', factoryData);
    return res.data?.data || res.data;
  },

  update: async (id, factoryData) => {
    const res = await apiClient.put(`/factories/update/${id}`, factoryData);
    return res.data?.data || res.data;
  },

  delete: async (id) => {
    const res = await apiClient.delete(`/factories/delete/${id}`);
    return res.data?.data || res.data;
  },
};

export default factoryService;
