import { Platform } from 'react-native';
import apiClient from './apiClient';

/**
 * Upload Service for Mobile
 * Sends image or document assets to backend upload routes (/api/upload/image & /api/upload/file)
 */
export const uploadService = {
  /**
   * Upload an image to the server
   * @param {string} uri - Local device URI
   * @param {string} fileName - File name
   * @param {string} mimeType - Image mime type
   * @param {string} folder - Destination folder (default: 'items')
   */
  uploadImage: async (uri, fileName, mimeType = 'image/jpeg', folder = 'items') => {
    const formData = new FormData();

    const cleanUri = Platform.OS === 'android' ? uri : uri.replace('file://', '');
    const name = fileName || `img_${Date.now()}.jpg`;

    formData.append('image', {
      uri: cleanUri,
      name,
      type: mimeType,
    });
    formData.append('folder', folder);

    const response = await apiClient.post('/upload/image', formData, {
      headers: {
        'Content-Type': 'multipart/form-data',
      },
      transformRequest: (data) => data,
    });

    return response.data?.data?.url || response.data?.data?.s3Url || response.data?.url;
  },

  /**
   * Upload a generic file (PDF, DOCX, etc.) to the server
   * @param {string} uri - Local device URI
   * @param {string} fileName - File name
   * @param {string} mimeType - File mime type
   * @param {string} folder - Destination folder (default: 'attachments')
   */
  uploadFile: async (uri, fileName, mimeType = 'application/octet-stream', folder = 'attachments') => {
    const formData = new FormData();

    const cleanUri = Platform.OS === 'android' ? uri : uri.replace('file://', '');
    const name = fileName || `file_${Date.now()}`;

    formData.append('file', {
      uri: cleanUri,
      name,
      type: mimeType,
    });
    formData.append('folder', folder);

    const response = await apiClient.post('/upload/file', formData, {
      headers: {
        'Content-Type': 'multipart/form-data',
      },
      transformRequest: (data) => data,
    });

    return response.data?.data?.url || response.data?.data?.s3Url || response.data?.url;
  },

  /**
   * Extract all embedded images or rendered pages from a PDF file (1:1 Web Parity)
   * @param {string} uri - Local device URI of PDF
   * @param {string} fileName - PDF file name
   */
  extractPdfImages: async (uri, fileName = 'qc_document.pdf') => {
    const formData = new FormData();
    const cleanUri = Platform.OS === 'android' ? uri : uri.replace('file://', '');

    formData.append('file', {
      uri: cleanUri,
      name: fileName || `qc_${Date.now()}.pdf`,
      type: 'application/pdf',
    });

    const response = await apiClient.post('/upload/extract-pdf-images', formData, {
      headers: {
        'Content-Type': 'multipart/form-data',
      },
      timeout: 120000,
      transformRequest: (data) => data,
    });

    return response.data?.data || response.data || [];
  },
};

export default uploadService;
