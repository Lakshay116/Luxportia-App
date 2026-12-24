import apiClient from './apiClient';

export const containerService = {
  getAll: async (params = {}) => {
    const res = await apiClient.get('/containers/getAll', { params });
    return res.data?.data || res.data || [];
  },

  getById: async (id) => {
    const res = await apiClient.get(`/containers/getById/${id}`);
    return res.data?.data || res.data;
  },

  getOpenApprovedItems: async () => {
    const res = await apiClient.get('/containers/open-approved-items');
    return res.data?.data || res.data || [];
  },

  autoAllocate: async (data) => {
    const res = await apiClient.post('/containers/auto-allocate', data);
    return res.data?.data || res.data;
  },

  create: async (data) => {
    const res = await apiClient.post('/containers/create', data);
    return res.data?.data || res.data;
  },

  update: async (id, data) => {
    const res = await apiClient.put(`/containers/update/${id}`, data);
    return res.data?.data || res.data;
  },

  delete: async (id) => {
    const res = await apiClient.delete(`/containers/delete/${id}`);
    return res.data?.data || res.data;
  },

  updateItemLoadingImages: async (containerItemId, loadingImages) => {
    const res = await apiClient.put(`/containers/items/${containerItemId}/loading-images`, {
      loadingImages,
    });
    return res.data?.data || res.data;
  },
};

export default containerService;
