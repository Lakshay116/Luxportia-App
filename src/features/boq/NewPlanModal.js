import React, { useState, useEffect, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as DocumentPicker from 'expo-document-picker';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAppTheme } from '../../theme/ThemeContext';
import {
  AppTextInput,
  AppDropdownInput,
  AppButton,
  showToast,
} from '../../common/components';
import layoutPlanService, { decodeFileName } from '../../api/layoutPlanService';
import architectService from '../../api/architectService';
import customerService from '../../api/customerService';

const MAX_DXF_MB = 36;
const MAX_PLANS = 5;

const asList = (x) => (Array.isArray(x) ? x : x?.data || []);
const newPlanSlot = () => ({
  key: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
  cadFile: null,
  missing: false,
});

function formatIndian(val) {
  const num = Number(val);
  if (!Number.isFinite(num)) return '';
  return num.toLocaleString('en-IN', { maximumFractionDigits: 2 });
}

function furnitureBudget(budget, servicePct = 5, logisticsPct = 0) {
  return Math.floor((budget * (100 - servicePct - logisticsPct)) / 100 + 1e-9);
}

function parseOptionalNumber(raw) {
  if (raw === null || raw === undefined) return null;
  const cleaned = String(raw).replace(/,/g, '').trim();
  if (cleaned === '') return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : NaN;
}

function problemsOf({ cadFile }) {
  let cadProblem = '';
  if (cadFile) {
    const cadName = decodeFileName(cadFile?.name || '');
    const cadSize = Number(cadFile?.size || 0);
    if (/\.dwg$/i.test(cadName)) {
      cadProblem = 'This is a DWG file. Save it as DXF first (in AutoCAD: Save As, then DXF).';
    } else if (!/\.dxf$/i.test(cadName)) {
      cadProblem = 'The CAD file must be a DXF.';
    } else if (cadSize > MAX_DXF_MB * 1024 * 1024) {
      cadProblem = `The CAD file is ${(cadSize / 1048576).toFixed(1)} MB. The most we can read is ${MAX_DXF_MB} MB.`;
    }
  }

  return { cadProblem };
}

export default function NewPlanModal({ navigation, user }) {
  const { colors } = useAppTheme();
  const insets = useSafeAreaInsets();

  const lockedArchitectId = user?.architectId || user?.ArchitectId || null;

  const [projectName, setProjectName] = useState('');
  const [architectId, setArchitectId] = useState(lockedArchitectId);
  const [customerId, setCustomerId] = useState(null);
  const [budgetText, setBudgetText] = useState('');
  const [serviceText, setServiceText] = useState('5');
  const [logisticsText, setLogisticsText] = useState('0');
  const [conversionText, setConversionText] = useState('');
  const [plans, setPlans] = useState([newPlanSlot()]);

  const [architects, setArchitects] = useState([]);
  const [customers, setCustomers] = useState([]);

  const [fieldErrors, setFieldErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    layoutPlanService
      .getSettingValues()
      .then((v) => {
        if (Number.isFinite(Number(v?.ServiceChargePercent))) {
          setServiceText(String(Number(v.ServiceChargePercent)));
        }
      })
      .catch(() => { });
    architectService.getAll().then((x) => setArchitects(asList(x))).catch(() => { });
    customerService.getAll().then((x) => setCustomers(asList(x))).catch(() => { });
  }, []);

  useEffect(() => {
    navigation?.setOptions?.({
      gestureEnabled: !busy,
      headerBackVisible: !busy,
    });
  }, [navigation, busy]);

  const architectOptions = useMemo(
    () =>
      architects.map((a) => ({
        value: a.ArchitectId,
        label: `${a.Name}${a.FirmName ? ` · ${a.FirmName}` : ''}`,
      })),
    [architects]
  );

  const customerOptions = useMemo(
    () =>
      customers.map((c) => ({
        value: c.CustomerId,
        label: `${c.CustomerName}${c.CustomerType ? ` · ${c.CustomerType}` : ''}`,
      })),
    [customers]
  );

  const several = plans.length > 1;
  const parsedBudget = parseOptionalNumber(budgetText);
  const parsedService = parseOptionalNumber(serviceText);
  const parsedLogistics = parseOptionalNumber(logisticsText);
  const showFurnitureHint =
    parsedBudget !== null &&
    !Number.isNaN(parsedBudget) &&
    parsedBudget > 0 &&
    (parsedService || 0) + (parsedLogistics || 0) <= 100 &&
    (parsedService || 0) >= 0 &&
    (parsedLogistics || 0) >= 0;

  const updatePlanSlot = (key, patch) =>
    setPlans((list) => list.map((p) => (p.key === key ? { ...p, ...patch } : p)));

  const removePlanSlot = (key) =>
    setPlans((list) => list.filter((p) => p.key !== key));

  const pickPlanFile = async (slotKey) => {
    if (busy) return;
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: ['application/pdf', 'image/png', 'image/jpeg'],
        copyToCacheDirectory: true,
        multiple: false,
      });
      if (result.canceled || !result.assets?.[0]) return;
      const asset = result.assets[0];
      updatePlanSlot(slotKey, {
        file: { ...asset, name: decodeFileName(asset.name) },
        missing: false,
      });
    } catch (err) {
      setError(err?.message || 'Could not pick plan file.');
    }
  };

  const pickCadFile = async (slotKey) => {
    if (busy) return;
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: '*/*',
        copyToCacheDirectory: true,
        multiple: false,
      });
      if (result.canceled || !result.assets?.[0]) return;
      const asset = result.assets[0];
      updatePlanSlot(slotKey, {
        cadFile: { ...asset, name: decodeFileName(asset.name) },
        missing: false,
      });
    } catch (err) {
      setError(err?.message || 'Could not pick CAD file.');
    }
  };

  const validateAndSubmit = async () => {
    const errs = {};
    const trimmedName = projectName.trim();
    if (!trimmedName) errs.projectName = 'Please enter the project name';
    if (!architectId) errs.architectId = 'Please choose the architect';
    if (!customerId) errs.customerId = 'Please choose the customer';

    const budgetVal = parseOptionalNumber(budgetText);
    if (budgetVal !== null && (Number.isNaN(budgetVal) || budgetVal < 1)) {
      errs.budget = 'The budget must be above 0, or leave it empty';
    }

    const serviceVal = parseOptionalNumber(serviceText);
    if (serviceVal !== null && (Number.isNaN(serviceVal) || serviceVal < 0 || serviceVal > 100)) {
      errs.service = 'Must be between 0 and 100';
    }

    const logisticsVal = parseOptionalNumber(logisticsText);
    if (logisticsVal !== null && (Number.isNaN(logisticsVal) || logisticsVal < 0 || logisticsVal > 100)) {
      errs.logistics = 'Must be between 0 and 100';
    } else if ((serviceVal || 0) + (logisticsVal || 0) > 100) {
      errs.logistics = 'Together with the service charge it may not pass 100%';
    }

    const convVal = parseOptionalNumber(conversionText);
    if (convVal !== null && (Number.isNaN(convVal) || convVal <= 0)) {
      errs.conversion = 'The rate must be above 0, or leave it empty';
    }

    setFieldErrors(errs);

    const hasMissingFile = plans.some((p) => !p.cadFile);
    if (hasMissingFile) {
      setPlans((list) =>
        list.map((p) => (p.cadFile ? p : { ...p, missing: true }))
      );
    }
    const hasFileProblems = plans.some((p) => Boolean(problemsOf(p).cadProblem));

    if (Object.keys(errs).length > 0 || hasMissingFile || hasFileProblems) {
      return;
    }

    setBusy(true);
    setError('');
    setProgress(
      plans.length > 1
        ? `Uploading CAD file 1 of ${plans.length}`
        : 'Uploading the CAD file'
    );
    try {
      await layoutPlanService.uploadAndAnalyze(
        {
          cadFiles: plans.map((p) => p.cadFile),
          projectName: trimmedName,
          budget: budgetVal,
          serviceChargePercent: serviceVal,
          logisticsPercent: logisticsVal,
          conversionRate: convVal,
          architectId,
          customerId,
        },
        { onProgress: setProgress }
      );
      setBusy(false);
      showToast.success('Plan uploaded successfully.');
      navigation?.goBack?.();
    } catch (err) {
      const msg =
        err?.response?.data?.message ||
        err?.message ||
        'Something went wrong while uploading the files.';
      setError(msg);
      setBusy(false);
    }
  };

  const handleCancel = () => {
    if (busy) return;
    navigation?.goBack?.();
  };

  return (
    <KeyboardAvoidingView
      style={[styles.safeRoot, { backgroundColor: colors.background }]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        style={styles.flex1}
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {/* Project Name */}
        <AppTextInput
          label="Project Name *"
          value={projectName}
          onChangeText={(t) => {
            setProjectName(t);
            if (fieldErrors.projectName) {
              setFieldErrors((prev) => ({ ...prev, projectName: undefined }));
            }
          }}
          placeholder="e.g. Skyline Residence, 27th floor"
          maxLength={200}
          autoCapitalize="sentences"
          disabled={busy}
          error={fieldErrors.projectName}
        />

        {/* Architect & Customer */}
        <AppDropdownInput
          label="Architect *"
          value={architectId}
          onSelect={(val) => {
            setArchitectId(val);
            if (fieldErrors.architectId) {
              setFieldErrors((prev) => ({ ...prev, architectId: undefined }));
            }
          }}
          options={architectOptions}
          placeholder="Choose the architect"
          searchable={true}
          disabled={busy || Boolean(lockedArchitectId)}
          error={fieldErrors.architectId}
        />

        <AppDropdownInput
          label="Customer *"
          value={customerId}
          onSelect={(val) => {
            setCustomerId(val);
            if (fieldErrors.customerId) {
              setFieldErrors((prev) => ({ ...prev, customerId: undefined }));
            }
          }}
          options={customerOptions}
          placeholder="Choose the customer"
          searchable={true}
          disabled={busy}
          error={fieldErrors.customerId}
        />

        {/* Budget (optional) */}
        <AppTextInput
          label="Budget"
          value={budgetText}
          onChangeText={(t) => {
            setBudgetText(t);
            if (fieldErrors.budget) {
              setFieldErrors((prev) => ({ ...prev, budget: undefined }));
            }
          }}
          placeholder="Enter Budget"
          keyboardType="decimal-pad"
          disabled={busy}
          error={fieldErrors.budget}
          style={{ marginBottom: showFurnitureHint ? 4 : 16 }}
        />
        {showFurnitureHint && (
          <Text style={[styles.helperText, { color: colors.textSecondary, marginBottom: 14 }]}>
            Furniture budget:{' '}
            <Text style={{ fontWeight: '700', color: colors.text }}>
              {formatIndian(
                furnitureBudget(parsedBudget, parsedService || 0, parsedLogistics || 0)
              )}
            </Text>{' '}
            after the {parsedService || 0}% service charge
            {(parsedLogistics || 0) > 0
              ? ` and the ${parsedLogistics}% logistics charge`
              : ''}
            .
          </Text>
        )}

        {/* Service charge & Logistics charge */}
        <View style={styles.twoColRow}>
          <View style={styles.twoColItem}>
            <AppTextInput
              label="Service charge"
              value={serviceText}
              onChangeText={(t) => {
                setServiceText(t);
                if (fieldErrors.service || fieldErrors.logistics) {
                  setFieldErrors((prev) => ({
                    ...prev,
                    service: undefined,
                    logistics: undefined,
                  }));
                }
              }}
              placeholder="5.0"
              keyboardType="decimal-pad"
              disabled={busy}
              error={fieldErrors.service}
              rightAccessory={
                <Text style={[styles.suffixText, { color: colors.textSecondary }]}>%</Text>
              }
              style={{ marginBottom: 4 }}
            />
          </View>

          <View style={styles.twoColItem}>
            <AppTextInput
              label="Logistics charge"
              value={logisticsText}
              onChangeText={(t) => {
                setLogisticsText(t);
                if (fieldErrors.logistics) {
                  setFieldErrors((prev) => ({ ...prev, logistics: undefined }));
                }
              }}
              placeholder="0.0"
              keyboardType="decimal-pad"
              disabled={busy}
              error={fieldErrors.logistics}
              rightAccessory={
                <Text style={[styles.suffixText, { color: colors.textSecondary }]}>%</Text>
              }
              style={{ marginBottom: 4 }}
            />
          </View>
        </View>

        <View style={{ marginBottom: 14 }}>
          <AppTextInput
            label="Exchange rate"
            value={conversionText}
            onChangeText={(t) => {
              setConversionText(t);
              if (fieldErrors.conversion) {
                setFieldErrors((prev) => ({ ...prev, conversion: undefined }));
              }
            }}
            placeholder="e.g. 15.4"
            keyboardType="decimal-pad"
            disabled={busy}
            error={fieldErrors.conversion}
            style={{ marginBottom: 4 }}
          />
          <Text style={[styles.microHint, { color: colors.textTertiary }]}>
            1 RMB = INR
          </Text>
        </View>

        {/* Plan Upload Slots (Plan 1 .. Plan 5) */}
        {plans.map((p, idx) => {
          const { cadProblem } = problemsOf(p);
          const showCadErr = Boolean(cadProblem || (p.missing && !p.cadFile));
          return (
            <View
              key={p.key}
              style={[
                styles.planSlotCard,
                { backgroundColor: colors.surface, borderColor: colors.border },
              ]}
            >
              <View style={styles.planSlotHeader}>
                <Text style={[styles.planSlotTitle, { color: colors.text }]}>
                  Plan {idx + 1}
                </Text>
                {plans.length > 1 && (
                  <TouchableOpacity
                    onPress={() => removePlanSlot(p.key)}
                    disabled={busy}
                    activeOpacity={0.7}
                  >
                    <Text style={[styles.removeText, { color: colors.error }]}>Remove</Text>
                  </TouchableOpacity>
                )}
              </View>

              <Text style={[styles.slotFieldLabel, { color: colors.textSecondary }]}>
                CAD file (DXF) *
              </Text>
              <View style={styles.cadRow}>
                <TouchableOpacity
                  onPress={() => pickCadFile(p.key)}
                  disabled={busy}
                  activeOpacity={0.75}
                  style={[
                    styles.cadPickerBtn,
                    {
                      backgroundColor: colors.card,
                      borderColor: showCadErr ? colors.error : colors.borderSecondary,
                    },
                  ]}
                >
                  <MaterialCommunityIcons
                    name="upload"
                    size={16}
                    color={showCadErr ? colors.error : colors.textSecondary}
                  />
                  <Text
                    style={[styles.cadBtnText, { color: colors.text }]}
                    numberOfLines={1}
                  >
                    {p.cadFile ? decodeFileName(p.cadFile.name) : 'Choose a DXF file'}
                  </Text>
                </TouchableOpacity>
                {p.cadFile && (
                  <TouchableOpacity
                    onPress={() => updatePlanSlot(p.key, { cadFile: null })}
                    disabled={busy}
                    style={styles.cadClearBtn}
                  >
                    <Text style={[styles.clearLink, { color: colors.error }]}>Remove</Text>
                  </TouchableOpacity>
                )}
              </View>
              {showCadErr ? (
                <Text style={[styles.errorText, { color: colors.error }]}>
                  {cadProblem || 'Please choose this file'}
                </Text>
              ) : null}
            </View>
          );
        })}

        {/* + Add more plan */}
        <TouchableOpacity
          onPress={() => setPlans((list) => [...list, newPlanSlot()])}
          disabled={busy || plans.length >= MAX_PLANS}
          activeOpacity={0.75}
          style={[
            styles.addMoreBtn,
            {
              borderColor: colors.borderSecondary,
              backgroundColor: colors.surface,
              opacity: busy || plans.length >= MAX_PLANS ? 0.5 : 1,
            },
          ]}
        >
          <Text style={[styles.addMoreText, { color: colors.text }]}>
            + Add more plan{plans.length >= MAX_PLANS ? ` (up to ${MAX_PLANS})` : ''}
          </Text>
        </TouchableOpacity>

        {/* Upload Progress */}
        {busy && (
          <View
            style={[
              styles.progressBox,
              { backgroundColor: colors.infoLight, borderColor: colors.info },
            ]}
          >
            <ActivityIndicator size="small" color={colors.info} />
            <Text style={[styles.progressText, { color: colors.text }]}>
              {progress || 'Starting'}... Reading the plan then continues in the background. You
              can work in other modules and come back.
            </Text>
          </View>
        )}

        {/* Error Banner */}
        {Boolean(error) && (
          <View
            style={[
              styles.errorBox,
              { backgroundColor: colors.errorLight, borderColor: colors.error },
            ]}
          >
            <Text style={[styles.errorBannerText, { color: colors.error }]}>{error}</Text>
          </View>
        )}
      </ScrollView>

      {/* Flush Full-Width Footer with Proper Safe-Area Bottom Padding */}
      <View
        style={[
          styles.footer,
          {
            backgroundColor: colors.surface,
            borderTopColor: colors.border,
            paddingBottom: Math.max(insets.bottom, 16) + 8,
          },
        ]}
      >
        <AppButton
          title="Cancel"
          variant="outline"
          onPress={handleCancel}
          disabled={busy}
          style={styles.footerBtn}
        />
        <AppButton
          title={
            busy
              ? 'Uploading...'
              : several
                ? `Upload ${plans.length} plans`
                : 'Upload plan'
          }
          variant="primary"
          loading={busy}
          onPress={validateAndSubmit}
          style={styles.footerBtn}
        />
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  safeRoot: {
    flex: 1,
  },
  flex1: {
    flex: 1,
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 28,
  },
  helperText: {
    fontSize: 12,
    lineHeight: 17,
  },
  microHint: {
    fontSize: 11,
    lineHeight: 15,
  },
  twoColRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 12,
  },
  twoColItem: {
    flex: 1,
  },
  suffixText: {
    fontSize: 13,
    fontWeight: '600',
    paddingHorizontal: 10,
  },
  planSlotCard: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    marginBottom: 12,
  },
  planSlotHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  planSlotTitle: {
    fontSize: 14,
    fontWeight: '700',
  },
  removeText: {
    fontSize: 12,
    fontWeight: '600',
  },
  slotFieldLabel: {
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 6,
  },
  dropZone: {
    borderWidth: 1,
    borderStyle: 'dashed',
    borderRadius: 10,
    paddingVertical: 16,
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  dropTitle: {
    fontSize: 13,
    fontWeight: '600',
    textAlign: 'center',
  },
  dropHint: {
    fontSize: 11,
    lineHeight: 16,
    textAlign: 'center',
    marginTop: 2,
  },
  fileActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginTop: 2,
  },
  fileMeta: {
    fontSize: 12,
  },
  clearLink: {
    fontSize: 12,
    fontWeight: '600',
  },
  cadRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  cadPickerBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  cadBtnText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '500',
  },
  cadClearBtn: {
    paddingVertical: 6,
    paddingHorizontal: 4,
  },
  addMoreBtn: {
    borderWidth: 1,
    borderStyle: 'dashed',
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  addMoreText: {
    fontSize: 13,
    fontWeight: '600',
  },
  progressBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderRadius: 10,
    padding: 12,
    marginBottom: 12,
  },
  progressText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 17,
  },
  errorBox: {
    borderWidth: 1,
    borderRadius: 10,
    padding: 12,
    marginBottom: 12,
  },
  errorBannerText: {
    fontSize: 12,
    fontWeight: '600',
    lineHeight: 17,
  },
  errorText: {
    fontSize: 11,
    marginTop: 4,
    fontWeight: '500',
  },
  footer: {
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: 16,
    paddingTop: 12,
    borderTopWidth: 1,
  },
  footerBtn: {
    flex: 1,
  },
});
