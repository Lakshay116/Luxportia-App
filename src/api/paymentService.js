import apiClient from './apiClient';

/**
 * Mobile Payment API Service
 * Full 1:1 Parity with Web ERP paymentService.
 */
export const paymentService = {
  // 1. Get All Payments with filters (paymentType = 'CUSTOMER' | 'FACTORY', etc.)
  getAll: async (params = {}) => {
    const res = await apiClient.get('/payments/getAll', { params });
    return res.data?.data || res.data || [];
  },

  // 2. Get Open Orders Available for Payment
  getOpenOrders: async (type = 'CUSTOMER') => {
    const res = await apiClient.get('/payments/open-orders', {
      params: { paymentType: type },
    });
    return res.data?.data || res.data || [];
  },

  // 3. Get Payment Details by ID
  getById: async (id) => {
    const res = await apiClient.get(`/payments/getById/${id}`);
    return res.data?.data || res.data;
  },

  // 4. Create Bulk/Single Payment
  createBulkPayment: async (data) => {
    const res = await apiClient.post('/payments/bulk-create', data);
    return res.data?.data || res.data;
  },

  // 5. Delete Payment
  delete: async (id) => {
    const res = await apiClient.delete(`/payments/delete/${id}`);
    return res.data?.data || res.data;
  },

  // 6. AI Reconcile Receipt (Gemini Vision)
  reconcileReceipt: async (receiptUrl) => {
    const res = await apiClient.post('/payments/reconcile-receipt', { receiptUrl });
    return res.data?.data || res.data;
  },

  // 7. Payment Milestones (1:1 Web Parity)
  getMilestones: async (params = {}) => {
    const res = await apiClient.get('/payments/milestones', { params });
    return res.data?.data || res.data || [];
  },

  createMilestone: async (data) => {
    const res = await apiClient.post('/payments/milestones', data);
    return res.data?.data || res.data;
  },

  updateMilestone: async (id, data) => {
    const res = await apiClient.put(`/payments/milestones/${id}`, data);
    return res.data?.data || res.data;
  },

  deleteMilestone: async (id) => {
    const res = await apiClient.delete(`/payments/milestones/${id}`);
    return res.data?.data || res.data;
  },
};

export default paymentService;
