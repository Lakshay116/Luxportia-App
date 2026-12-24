import apiClient from './apiClient';

export const customerService = {
  getAll: async (params = {}) => {
    const res = await apiClient.get('/customers/getAll', { params });
    return res.data;
  },

  getById: async (id) => {
    const res = await apiClient.get(`/customers/getById/${id}`);
    return res.data?.data || res.data;
  },

  create: async (customerData) => {
    const res = await apiClient.post('/customers/create', customerData);
    return res.data?.data || res.data;
  },

  update: async (id, customerData) => {
    const res = await apiClient.put(`/customers/update/${id}`, customerData);
    return res.data?.data || res.data;
  },

  delete: async (id) => {
    const res = await apiClient.delete(`/customers/delete/${id}`);
    return res.data?.data || res.data;
  },
};

export default customerService;
