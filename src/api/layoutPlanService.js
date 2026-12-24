import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FileSystem from 'expo-file-system/legacy';
import apiClient, { API_BASE_URL } from './apiClient';
import { saveFileToDownloads } from '../utils/exportHelper';

const SETTING_DEFAULTS = Object.freeze({
  ServiceChargePercent: 5,
  PlanMaxFileMb: 60,
});

const unwrap = (res) => res?.data?.data ?? res?.data ?? res;

// Per-sheet CAD pieces cache (matching Web layoutPlanService.js PR #44)
const floors = new Map();
const forgetFloor = (sheetId, result) => {
  floors.delete(sheetId);
  return result;
};

export function decodeFileName(name) {
  if (!name) return '';
  try {
    return decodeURIComponent(String(name));
  } catch {
    return String(name);
  }
}

function buildFileFormData(fileAsset) {
  const formData = new FormData();
  const rawUri = fileAsset?.uri || '';
  const cleanUri = Platform.OS === 'android' ? rawUri : rawUri.replace('file://', '');
  const name = decodeFileName(fileAsset?.name || `plan_${Date.now()}`);
  const type =
    fileAsset?.mimeType ||
    (/\.pdf$/i.test(name)
      ? 'application/pdf'
      : /\.png$/i.test(name)
        ? 'image/png'
        : /\.jpe?g$/i.test(name)
          ? 'image/jpeg'
          : /\.dxf$/i.test(name)
            ? 'application/dxf'
            : 'application/octet-stream');

  formData.append('file', {
    uri: cleanUri,
    name,
    type,
  });
  return formData;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export const layoutPlanService = {
  getAll: async () => {
    const res = await apiClient.get('/layout-plans/getAll');
    const data = unwrap(res);
    return Array.isArray(data) ? data : [];
  },

  getById: async (id) => {
    const res = await apiClient.get(`/layout-plans/getById/${id}`);
    return unwrap(res);
  },

  getSettingValues: async () => {
    try {
      const res = await apiClient.get('/settings');
      const values = res?.data?.data?.values || res?.data?.values || {};
      return { ...SETTING_DEFAULTS, ...values };
    } catch {
      return { ...SETTING_DEFAULTS };
    }
  },

  uploadPlan: async (fileAsset) => {
    const formData = buildFileFormData(fileAsset);
    const res = await apiClient.post('/upload/plan', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: 180000,
      transformRequest: (data) => data,
    });
    return unwrap(res);
  },

  uploadPlanCad: async (fileAsset) => {
    const formData = buildFileFormData(fileAsset);
    const res = await apiClient.post('/upload/plan-cad', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: 180000,
      transformRequest: (data) => data,
    });
    return unwrap(res);
  },

  uploadAndAnalyze: async (
    {
      cadFiles,
      cadFile,
      plans,
      projectName,
      budget,
      serviceChargePercent,
      logisticsPercent,
      conversionRate,
      architectId,
      customerId,
    },
    { onProgress } = {}
  ) => {
    const filesToUpload = Array.isArray(cadFiles) && cadFiles.length > 0
      ? cadFiles
      : Array.isArray(plans) && plans.length > 0
        ? plans.map((p) => p?.cadFile).filter(Boolean)
        : cadFile
          ? [cadFile]
          : [];
    const sent = [];

    for (let i = 0; i < filesToUpload.length; i += 1) {
      const f = filesToUpload[i];
      onProgress?.(
        filesToUpload.length > 1
          ? `Uploading CAD file ${i + 1} of ${filesToUpload.length}`
          : 'Uploading the CAD file'
      );
      const cad = await layoutPlanService.uploadPlanCad(f);
      sent.push({
        CadFileUrl: cad.url,
        CadFileName: decodeFileName(cad.originalName || f?.name || ''),
      });
    }

    onProgress?.('Starting');
    const payload = {
      ProjectName: projectName,
      BudgetAmount: budget > 0 ? budget : null,
      ServiceChargePercent: serviceChargePercent ?? null,
      LogisticsPercent: logisticsPercent ?? null,
      ConversionRate: conversionRate > 0 ? conversionRate : null,
      ...(architectId ? { ArchitectId: architectId } : {}),
      ...(customerId ? { CustomerId: customerId } : {}),
      FromCad: true,
      Files: sent,
    };

    const res = await apiClient.post('/layout-plans/create', payload);
    return unwrap(res);
  },

  // ---- Background job polling ----
  getJobById: async (jobId) => {
    const res = await apiClient.get(`/jobs/getById/${jobId}`);
    return unwrap(res);
  },

  waitForJob: async (jobId, { onUpdate, intervalMs = 2500, timeoutMs = 15 * 60 * 1000, isCancelled } = {}) => {
    const started = Date.now();
    while (Date.now() - started < timeoutMs) {
      if (isCancelled?.()) return null;
      const job = await layoutPlanService.getJobById(jobId);
      onUpdate?.(job);
      const st = String(job?.Status || '');
      if (st === 'Succeeded' || st === 'Completed' || st === 'Done') return job;
      if (st === 'Failed' || st === 'Cancelled') {
        throw new Error(job?.ErrorMessage || 'Background job failed');
      }
      await sleep(intervalMs);
    }
    throw new Error('Job timed out');
  },

  // ---- Plan Review Actions ----
  catalogNames: async () => {
    const res = await apiClient.get('/layout-plans/catalog-names');
    const data = unwrap(res);
    return Array.isArray(data) ? data : [];
  },

  cadPieces: async (planId) => {
    const res = await apiClient.get(`/layout-plans/cad-pieces/${planId}`);
    return unwrap(res) || {};
  },

  reanalyze: async (planId) => {
    const res = await apiClient.post(`/layout-plans/reanalyze/${planId}`);
    return unwrap(res);
  },

  relink: async (planId, { onProgress, isCancelled } = {}) => {
    const res = await apiClient.post(`/layout-plans/relink/${planId}`);
    const job = unwrap(res);
    if (job?.JobId) {
      await layoutPlanService.waitForJob(job.JobId, {
        onUpdate: (j) => j?.Progress && onProgress?.(j.Progress),
        timeoutMs: 6 * 60 * 1000,
        isCancelled,
      });
    }
    return job;
  },

  updateTerms: async (planId, terms) => {
    const res = await apiClient.put(`/layout-plans/terms/${planId}`, terms);
    return unwrap(res);
  },

  confirmList: async (planId, mode = undefined) => {
    const res = await apiClient.post(
      `/layout-plans/confirm-list/${planId}`,
      mode ? { Mode: mode } : {}
    );
    return unwrap(res);
  },

  renameRoom: async (roomId, name) => {
    const res = await apiClient.put(`/layout-lines/room/${roomId}`, { Name: name });
    return unwrap(res);
  },

  makeRoom: async (planId, layoutSheetId, name) => {
    const res = await apiClient.post('/layout-lines/room', {
      LayoutPlanId: planId,
      LayoutSheetId: layoutSheetId,
      Name: name,
    });
    return unwrap(res);
  },

  nameLooseRoom: async (planId, layoutSheetId, name) => {
    const res = await apiClient.post('/layout-lines/room-for-loose', {
      LayoutPlanId: planId,
      LayoutSheetId: layoutSheetId,
      Name: name,
    });
    return unwrap(res);
  },

  attachCad: async (planId, fileAsset) => {
    const up = await layoutPlanService.uploadPlanCad(fileAsset);
    const res = await apiClient.put(`/layout-plans/cad-file/${planId}`, {
      CadFileUrl: up.url,
      CadFileName: decodeFileName(up.originalName || fileAsset?.name || ''),
    });
    return unwrap(res);
  },

  downloadListExcel: async (planId, projectName = 'Furniture_list') => {
    const safeName = `${String(projectName || 'Furniture_list').replace(/[^a-zA-Z0-9_-]/g, '_')}_list.xlsx`;
    const fileUri = `${FileSystem.documentDirectory}${safeName}`;
    const url = `${API_BASE_URL}/layout-plans/export-list/${planId}`;

    let token = await AsyncStorage.getItem('@access_token');
    let dl = await FileSystem.downloadAsync(url, fileUri, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (dl.status === 401) {
      await apiClient.get(`/layout-plans/getById/${planId}`);
      token = await AsyncStorage.getItem('@access_token');
      dl = await FileSystem.downloadAsync(url, fileUri, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
    }
    if (dl.status < 200 || dl.status >= 300) {
      throw new Error(`Could not download list (HTTP ${dl.status})`);
    }
    return saveFileToDownloads(
      dl.uri,
      safeName,
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'com.microsoft.excel.xlsx'
    );
  },

  // ---- Line CRUD ----
  createLine: async (data) => {
    const res = await apiClient.post('/layout-lines/create', data);
    return unwrap(res);
  },

  identifyAt: async (data) => {
    const res = await apiClient.post('/layout-lines/identify', data, { timeout: 90000 });
    return unwrap(res);
  },

  updateLine: async (lineId, patch) => {
    const res = await apiClient.put(`/layout-lines/update/${lineId}`, patch);
    return unwrap(res);
  },

  excludeLine: async (lineId) => {
    const res = await apiClient.delete(`/layout-lines/delete/${lineId}`);
    return unwrap(res);
  },

  restoreLine: async (lineId) => {
    const res = await apiClient.put(`/layout-lines/restore/${lineId}`);
    return unwrap(res);
  },

  // ---- CAD Plan Edit Board (Remove Furniture + Add from Photo) ----
  editDraw: async (sheetId) => {
    const res = await apiClient.get(`/layout-plans/edit/${sheetId}`, { timeout: 90000 });
    return unwrap(res);
  },

  editPieces: async (sheetId) => {
    const res = await apiClient.get(`/layout-plans/edit/${sheetId}/pieces`, { timeout: 90000 });
    return unwrap(res);
  },

  editRemove: async (sheetId, body) => {
    const res = await apiClient.post(`/layout-plans/edit/${sheetId}/removals`, body, { timeout: 90000 });
    return unwrap(res);
  },

  editUndo: async (sheetId) => {
    const res = await apiClient.delete(`/layout-plans/edit/${sheetId}/removals/last`, { timeout: 90000 });
    return unwrap(res);
  },

  editPhoto: async (imageBase64) => {
    const res = await apiClient.post('/layout-plans/edit/photo', { image: imageBase64 }, { timeout: 90000 });
    return unwrap(res);
  },

  editAddFurniture: async (sheetId, body) => {
    const res = await apiClient.post(`/layout-plans/edit/${sheetId}/furniture`, body, { timeout: 90000 });
    return unwrap(res);
  },

  editUpdateFurniture: async (furnitureId, body) => {
    const res = await apiClient.put(`/layout-plans/edit/furniture/${furnitureId}`, body);
    return unwrap(res);
  },

  editDeleteFurniture: async (furnitureId) => {
    const res = await apiClient.delete(`/layout-plans/edit/furniture/${furnitureId}`);
    return unwrap(res);
  },

  // ---- Step 2: Match with Item Master ----
  getMatches: async (planId) => {
    const res = await apiClient.get(`/layout-plans/matches/${planId}`, { timeout: 90000 });
    return unwrap(res);
  },

  searchMatches: async (planId, groupKey, q) => {
    const res = await apiClient.get(
      `/layout-plans/match-search/${planId}?group=${encodeURIComponent(groupKey)}&q=${encodeURIComponent(q || '')}`,
      { timeout: 60000 }
    );
    const data = unwrap(res);
    return Array.isArray(data) ? data : [];
  },

  setSelection: async (planId, data) => {
    const res = await apiClient.put(`/layout-plans/selection/${planId}`, data);
    return unwrap(res);
  },

  notSameProduct: async (itemId) => {
    const res = await apiClient.put(`/layout-plans/item-group/${itemId}/split`);
    return unwrap(res);
  },

  reopen: async (planId) => {
    const res = await apiClient.post(`/layout-plans/reopen/${planId}`);
    return unwrap(res);
  },

  deletePlan: async (planId) => {
    const res = await apiClient.delete(`/layout-plans/delete/${planId}`);
    return unwrap(res);
  },

  moveNumber: async (lineId, x, y) => {
    const res = await apiClient.put(`/layout-lines/marker/${lineId}`, {
      MarkerX: x,
      MarkerY: y,
    });
    return unwrap(res);
  },

  // ---- BOQ / Order / Export ----
  planTable: async (planId) => {
    const res = await apiClient.get(`/boqs/export-plan-table/${planId}`);
    return unwrap(res);
  },

  createOrderFromPlan: async (planId, data = {}) => {
    const res = await apiClient.post(`/boqs/create-order/${planId}`, data, { timeout: 90000 });
    return unwrap(res);
  },

  downloadPlanExcel: async (planId, projectName = 'BOQ') => {
    const safeName = `${String(projectName || 'BOQ').replace(/[^a-zA-Z0-9_-]/g, '_')}.xlsx`;
    const fileUri = `${FileSystem.documentDirectory}${safeName}`;
    const url = `${API_BASE_URL}/boqs/export-plan/${planId}`;

    let token = await AsyncStorage.getItem('@access_token');
    let dl = await FileSystem.downloadAsync(url, fileUri, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (dl.status === 401) {
      // Trigger silent token refresh via apiClient, then retry download once
      await apiClient.get(`/layout-plans/getById/${planId}`);
      token = await AsyncStorage.getItem('@access_token');
      dl = await FileSystem.downloadAsync(url, fileUri, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
    }
    if (dl.status < 200 || dl.status >= 300) {
      throw new Error(`Could not export Excel (HTTP ${dl.status})`);
    }
    return saveFileToDownloads(
      dl.uri,
      safeName,
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'com.microsoft.excel.xlsx'
    );
  },

  // ---- Step 3: View in Plan / Visualize in Room Workspace ----
  getRequirements: async (planId) => {
    const res = await apiClient.get(`/layout-plans/requirements/${planId}`);
    return unwrap(res);
  },

  getBoard: async (planId) => {
    const res = await apiClient.get(`/layout-plans/board/${planId}`);
    return unwrap(res);
  },

  boardCadScale: async (sheetId) => {
    const res = await apiClient.post(`/layout-plans/board/sheets/${sheetId}/cad-scale`, {}, { timeout: 90000 });
    return unwrap(res);
  },

  boardCadPieces: (sheetId, savedOnly = false) => {
    if (savedOnly) {
      return apiClient
        .get(`/layout-plans/board/sheets/${sheetId}/cad-pieces?saved=1`, { timeout: 90000 })
        .then(unwrap);
    }
    if (!floors.has(sheetId)) {
      const asked = apiClient
        .get(`/layout-plans/board/sheets/${sheetId}/cad-pieces`, { timeout: 90000 })
        .then(unwrap)
        .then(
          (r) => {
            if (floors.get(sheetId) === asked) {
              if (r?.ok) floors.set(sheetId, r);
              else floors.delete(sheetId);
            }
            return r;
          },
          (e) => {
            floors.delete(sheetId);
            throw e;
          }
        );
      floors.set(sheetId, asked);
    }
    return Promise.resolve(floors.get(sheetId));
  },

  loadedFloor: (sheetId) => {
    const v = floors.get(sheetId);
    return v && !v.then ? v : null;
  },

  preloadFloor: async (sheetId) => {
    if (floors.has(sheetId)) return;
    const r = await apiClient
      .get(`/layout-plans/board/sheets/${sheetId}/cad-pieces?saved=1`, { timeout: 90000 })
      .then(unwrap);
    if (r?.ok && !floors.has(sheetId)) floors.set(sheetId, r);
  },

  forgetFloors: () => {
    floors.clear();
  },

  boardRemove: async (sheetId, body) => {
    const res = await apiClient.post(`/layout-plans/board/sheets/${sheetId}/removals`, body, { timeout: 90000 });
    return forgetFloor(sheetId, unwrap(res));
  },

  boardUndoRemove: async (sheetId) => {
    const res = await apiClient.delete(`/layout-plans/board/sheets/${sheetId}/removals/last`, { timeout: 90000 });
    return forgetFloor(sheetId, unwrap(res));
  },

  boardRestoreRemoved: async (sheetId) => {
    const res = await apiClient.delete(`/layout-plans/board/sheets/${sheetId}/removals`, { timeout: 90000 });
    return forgetFloor(sheetId, unwrap(res));
  },

  setColor: async (planId, data) => {
    const res = await apiClient.put(`/layout-plans/color/${planId}`, data);
    return unwrap(res);
  },

  addExtraFurniture: async (planId, roomId, itemId) => {
    const res = await apiClient.post(`/layout-plans/board/${planId}/rooms/${roomId}/extra`, {
      ItemId: itemId,
    });
    return unwrap(res);
  },

  saveRoomPieces: async (planId, roomId, pieces) => {
    const res = await apiClient.put(`/layout-plans/board/${planId}/rooms/${roomId}/pieces`, {
      pieces,
    });
    return unwrap(res);
  },

  boardDimensions: async (sheetId) => {
    const res = await apiClient.get(`/layout-plans/board/sheets/${sheetId}/dimensions`);
    return unwrap(res);
  },

  saveSheetScale: async (sheetId, pageWidthMm, source = 'manual') => {
    const res = await apiClient.put(`/boq-plan/sheets/${sheetId}/scale`, {
      pageWidthMm,
      source,
    });
    return unwrap(res);
  },

  saveRoomOutline: async (roomId, points, source = 'user') => {
    const res = await apiClient.put(`/boq-plan/rooms/${roomId}/outline`, {
      points,
      source,
    });
    return unwrap(res);
  },

  // ---- Room Visualization Item Master Search & Photo AI ----
  searchRoomVizItems: async (q = '', filters = {}) => {
    const extra = ['factory', 'min', 'max']
      .filter((k) => filters[k] !== undefined && filters[k] !== null && String(filters[k]).trim() !== '')
      .map((k) => `&${k}=${encodeURIComponent(String(filters[k]).trim())}`)
      .join('');
    const res = await apiClient.get(`/room-viz/items?q=${encodeURIComponent(q || '')}${extra}`);
    const data = unwrap(res);
    return Array.isArray(data) ? data : [];
  },

  getRoomVizFactories: async () => {
    const res = await apiClient.get('/room-viz/items/factories');
    const data = unwrap(res);
    return Array.isArray(data) ? data : [];
  },

  createRoomVizItem: async (payload) => {
    const res = await apiClient.post('/room-viz/items', payload);
    return unwrap(res);
  },

  getRoomVizItemsByIds: async (ids = []) => {
    if (!ids.length) return [];
    const res = await apiClient.get(`/room-viz/items/by-ids?ids=${ids.join(',')}`);
    const data = unwrap(res);
    return Array.isArray(data) ? data : [];
  },

  readFurniturePhoto: async (imageBase64) => {
    const res = await apiClient.post('/room-viz/furniture-photo', { image: imageBase64 }, { timeout: 90000 });
    return unwrap(res);
  },

  matchFurniturePhoto: async (fileAsset, { threshold = 50, limit = 8, includeSimilar = true } = {}) => {
    const formData = new FormData();
    const rawUri = fileAsset?.uri || '';
    const cleanUri = Platform.OS === 'android' ? rawUri : rawUri.replace('file://', '');
    formData.append('image', {
      uri: cleanUri,
      name: fileAsset?.fileName || fileAsset?.name || `photo_${Date.now()}.jpg`,
      type: fileAsset?.mimeType || 'image/jpeg',
    });
    const res = await apiClient.post(
      `/items/search-by-image?threshold=${threshold}&limit=${limit}&includeSimilar=${includeSimilar}`,
      formData,
      {
        headers: { 'Content-Type': 'multipart/form-data' },
        timeout: 90000,
        transformRequest: (d) => d,
      }
    );
    const body = res?.data || {};
    const found = (Array.isArray(body.data) ? body.data : []).filter(
      (m) => Number(m.Similarity || 0) >= threshold
    );
    if (!found.length) return [];
    const same = await layoutPlanService.getRoomVizItemsByIds(found.map((m) => m.ItemId));
    const sim = new Map(found.map((m) => [String(m.ItemId), Number(m.Similarity)]));
    return same
      .map((it) => ({ ...it, Similarity: sim.get(String(it.ItemId)) || 0 }))
      .sort((a, b) => b.Similarity - a.Similarity);
  },

  uploadItemImage: async (fileAsset) => {
    const formData = new FormData();
    const rawUri = fileAsset?.uri || '';
    const cleanUri = Platform.OS === 'android' ? rawUri : rawUri.replace('file://', '');
    formData.append('image', {
      uri: cleanUri,
      name: fileAsset?.fileName || fileAsset?.name || `furniture_${Date.now()}.jpg`,
      type: fileAsset?.mimeType || 'image/jpeg',
    });
    const res = await apiClient.post('/upload/image?folder=items', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: 60000,
      transformRequest: (d) => d,
    });
    const d = unwrap(res);
    return d?.url || d?.fileUrl || d?.s3Url || '';
  },

  downloadLayoutReportPdf: async (payload, projectName = 'Layout_Report') => {
    const res = await apiClient.post('/room-viz/report-pdf', payload, { timeout: 120000 });
    const data = unwrap(res);
    const pdfBase64 = data?.pdf;
    if (!pdfBase64) throw new Error('Could not generate Layout Report PDF');
    const safeName = `furniture-selection-${String(projectName || 'plan').replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`;
    const fileUri = `${FileSystem.documentDirectory}${safeName}`;
    await FileSystem.writeAsStringAsync(fileUri, pdfBase64, {
      encoding: FileSystem.EncodingType.Base64,
    });
    return saveFileToDownloads(fileUri, safeName, 'application/pdf');
  },
};

export default layoutPlanService;
