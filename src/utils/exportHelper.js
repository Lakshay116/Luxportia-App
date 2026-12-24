import { Alert, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import * as XLSX from 'xlsx';

const DOWNLOADS_DIR_STORAGE_KEY = '@app_downloads_directory_saf_uri';

/**
 * Enterprise Mobile Excel Export Utility (Genuine .xlsx Direct Download to Downloads)
 * Generates true .xlsx binary workbook and automatically saves to user's device Downloads folder.
 * 
 * @param {Array<Object>} data - The dataset to export
 * @param {Array<{key: string, label: string, render?: Function}>} columns - Column definitions
 * @param {string} filename - Base filename without extension
 * @param {string} sheetName - Optional worksheet tab title
 */
export async function exportReportToCSV(data, columns, filename = 'export', sheetName = 'Sheet1') {
  if (!data || !data.length) {
    Alert.alert('No Data', 'There is no data available to export.');
    return;
  }

  try {
    // 1. Format Data into array of objects with user-friendly column headers
    const formattedRows = data.map((item) => {
      const row = {};
      columns.forEach((col) => {
        const header = col.label || col.key;
        let val = item[col.key];
        if (typeof col.render === 'function') {
          val = col.render(val, item);
        }
        if (val === null || val === undefined) {
          val = '';
        }
        row[header] = val;
      });
      return row;
    });

    // 2. Compute Automatic Totals Row for numeric/aggregatable columns
    const aggregatableKeys = ['Quantity', 'TotalCBM', 'TotalMRP', 'OwnerPrice', 'CustomerPrice', 'MRP', 'CBM'];
    const hasAggregatable = columns.some((col) => aggregatableKeys.includes(col.key));

    if (hasAggregatable && formattedRows.length > 0) {
      const totalsRow = {};
      columns.forEach((col, index) => {
        const header = col.label || col.key;
        if (index === 0) {
          totalsRow[header] = 'TOTALS';
        } else if (aggregatableKeys.includes(col.key)) {
          const sum = data.reduce((acc, item) => {
            let rawVal = item[col.key];
            if (typeof col.render === 'function') {
              rawVal = col.render(rawVal, item);
            }
            const num = typeof rawVal === 'number' ? rawVal : parseFloat(String(rawVal || 0).replace(/[^0-9.-]+/g, ''));
            return acc + (isNaN(num) ? 0 : num);
          }, 0);

          if (col.key === 'TotalCBM' || col.key === 'CBM') {
            totalsRow[header] = `${sum.toFixed(3)} m³`;
          } else if (col.key === 'Quantity') {
            totalsRow[header] = sum;
          } else {
            totalsRow[header] = `₹ ${Math.round(sum).toLocaleString('en-IN')}`;
          }
        } else {
          totalsRow[header] = '';
        }
      });
      formattedRows.push(totalsRow);
    }

    // 3. Create SheetJS Workbook
    const worksheet = XLSX.utils.json_to_sheet(formattedRows);

    // Auto-fit column widths based on content
    const colWidths = columns.map((col) => {
      const header = col.label || col.key;
      let maxLen = header.length;
      formattedRows.forEach((r) => {
        const cellVal = String(r[header] || '');
        if (cellVal.length > maxLen) maxLen = cellVal.length;
      });
      return { wch: Math.min(Math.max(maxLen + 2, 12), 45) };
    });
    worksheet['!cols'] = colWidths;

    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, sheetName);

    // 3. Generate Base64 binary Excel string
    const base64Data = XLSX.write(workbook, {
      type: 'base64',
      bookType: 'xlsx',
    });

    const baseFilename = `${filename}_${new Date().toISOString().slice(0, 10)}`;
    const fullFilename = `${baseFilename}.xlsx`;
    const mimeType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

    // 4. Android: Automatically save directly to Downloads folder via StorageAccessFramework
    if (Platform.OS === 'android' && FileSystem.StorageAccessFramework) {
      try {
        let directoryUri = await AsyncStorage.getItem(DOWNLOADS_DIR_STORAGE_KEY);

        // Try writing to previously authorized Downloads directory
        if (directoryUri) {
          try {
            const createdUri = await FileSystem.StorageAccessFramework.createFileAsync(
              directoryUri,
              baseFilename,
              mimeType
            );
            await FileSystem.writeAsStringAsync(createdUri, base64Data, {
              encoding: FileSystem.EncodingType.Base64,
            });
            Alert.alert('Download Complete', `Excel spreadsheet (.xlsx) downloaded successfully to your Downloads folder:\n\n${fullFilename}`);
            return;
          } catch (existingUriErr) {
            console.warn('Saved directory URI expired or invalid, requesting new permission:', existingUriErr.message);
            await AsyncStorage.removeItem(DOWNLOADS_DIR_STORAGE_KEY);
            directoryUri = null;
          }
        }

        // First-time permission: prompt user once to select/confirm the Downloads folder
        let initialUri = null;
        try {
          initialUri = FileSystem.StorageAccessFramework.getUriForDirectoryInRoot('Download');
        } catch {}

        const permissions = await FileSystem.StorageAccessFramework.requestDirectoryPermissionsAsync(initialUri);
        if (permissions.granted) {
          await AsyncStorage.setItem(DOWNLOADS_DIR_STORAGE_KEY, permissions.directoryUri);
          const createdUri = await FileSystem.StorageAccessFramework.createFileAsync(
            permissions.directoryUri,
            baseFilename,
            mimeType
          );
          await FileSystem.writeAsStringAsync(createdUri, base64Data, {
            encoding: FileSystem.EncodingType.Base64,
          });
          Alert.alert('Download Complete', `Excel spreadsheet (.xlsx) downloaded successfully to your Downloads folder:\n\n${fullFilename}`);
          return;
        } else {
          Alert.alert('Download Cancelled', 'Permission is required to save files directly into the Downloads folder.');
          return;
        }
      } catch (safErr) {
        console.warn('SAF download error:', safErr.message);
      }
    }

    // 5. iOS: Save and prompt direct file save
    const docUri = `${FileSystem.documentDirectory || FileSystem.cacheDirectory}${fullFilename}`;
    await FileSystem.writeAsStringAsync(docUri, base64Data, {
      encoding: FileSystem.EncodingType.Base64,
    });

    if (Platform.OS === 'ios') {
      const isAvailable = await Sharing.isAvailableAsync();
      if (isAvailable) {
        await Sharing.shareAsync(docUri, {
          mimeType,
          dialogTitle: `Save ${fullFilename}`,
          UTI: 'com.microsoft.excel.xlsx',
        });
        return;
      }
    }

    Alert.alert('Download Complete', `Excel spreadsheet (.xlsx) saved successfully:\n\n${fullFilename}`);
  } catch (err) {
    console.warn('Export error:', err.message);
    Alert.alert('Export Error', err.message || 'Failed to download Excel file.');
  }
}

/**
 * Saves a local file (from FileSystem) directly to Android's public Downloads directory using StorageAccessFramework (SAF).
 * If SAF is unavailable or permission denied, falls back to native Sharing.
 *
 * @param {string} fileUri - The local URI of the file (e.g. downloadRes.uri or documentDirectory file)
 * @param {string} filename - The target filename with extension (e.g. Order_123_QC_Report.pdf)
 * @param {string} mimeType - The MIME type (e.g. 'application/pdf', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
 * @param {string} uti - The UTI for iOS sharing (e.g. 'com.adobe.pdf', 'com.microsoft.excel.xlsx')
 * @returns {Promise<{ uri: string, filename: string, savedToDownloads: boolean }>}
 */
export async function saveFileToDownloads(fileUri, filename, mimeType, uti) {
  let savedToDownloads = false;
  const baseFilename = filename.replace(/\.[^/.]+$/, '');

  if (Platform.OS === 'android' && FileSystem.StorageAccessFramework) {
    try {
      let directoryUri = await AsyncStorage.getItem(DOWNLOADS_DIR_STORAGE_KEY);
      if (directoryUri) {
        try {
          const base64Data = await FileSystem.readAsStringAsync(fileUri, {
            encoding: FileSystem.EncodingType.Base64,
          });
          const createdUri = await FileSystem.StorageAccessFramework.createFileAsync(
            directoryUri,
            baseFilename,
            mimeType
          );
          await FileSystem.writeAsStringAsync(createdUri, base64Data, {
            encoding: FileSystem.EncodingType.Base64,
          });
          savedToDownloads = true;
        } catch (existingSafErr) {
          console.warn('Saved directory URI expired or invalid, requesting new permission:', existingSafErr.message);
          await AsyncStorage.removeItem(DOWNLOADS_DIR_STORAGE_KEY);
          directoryUri = null;
        }
      }

      if (!directoryUri) {
        let initialUri = null;
        try {
          initialUri = FileSystem.StorageAccessFramework.getUriForDirectoryInRoot('Download');
        } catch (_) {}
        const permissions = await FileSystem.StorageAccessFramework.requestDirectoryPermissionsAsync(initialUri);
        if (permissions.granted) {
          await AsyncStorage.setItem(DOWNLOADS_DIR_STORAGE_KEY, permissions.directoryUri);
          const base64Data = await FileSystem.readAsStringAsync(fileUri, {
            encoding: FileSystem.EncodingType.Base64,
          });
          const createdUri = await FileSystem.StorageAccessFramework.createFileAsync(
            permissions.directoryUri,
            baseFilename,
            mimeType
          );
          await FileSystem.writeAsStringAsync(createdUri, base64Data, {
            encoding: FileSystem.EncodingType.Base64,
          });
          savedToDownloads = true;
        }
      }
    } catch (safErr) {
      console.warn('SAF save error, falling back to Sharing:', safErr);
    }
  }

  if (!savedToDownloads && (await Sharing.isAvailableAsync())) {
    await Sharing.shareAsync(fileUri, {
      mimeType,
      dialogTitle: `Share ${filename}`,
      UTI: uti,
    });
  }

  return {
    uri: fileUri,
    filename,
    savedToDownloads,
  };
}

export default exportReportToCSV;
