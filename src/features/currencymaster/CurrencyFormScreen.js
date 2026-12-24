import React, { useState, useEffect, useLayoutEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  TouchableOpacity,
  Switch,
  Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAppTheme } from '../../theme/ThemeContext';
import AppButton from '../../common/components/AppButton';
import AppTextInput from '../../common/components/AppTextInput';
import AppDropdownInput from '../../common/components/AppDropdownInput';
import { showToast, showConfirm } from '../../common/components';
import currencyService from '../../api/currencyService';
import authService from '../../api/authService';
import currencyLocales from '../../utils/currencyLocales.json';
import { getFormPermissions } from '../../utils/permissions';

function formatCurrencySample(amount, symbol, locale, decimals) {
  try {
    const formattedNum = new Intl.NumberFormat(locale || 'en-US', {
      minimumFractionDigits: Number(decimals) || 0,
      maximumFractionDigits: Number(decimals) || 0,
    }).format(amount);
    return `${symbol || ''}${formattedNum}`;
  } catch {
    return `${symbol || ''}${amount.toFixed(Number(decimals) || 2)}`;
  }
}

export default function CurrencyFormScreen({ route, navigation }) {
  const { colors, isDark } = useAppTheme();
  const editingCurrency = route?.params?.currency || null;
  const isEditMode = Boolean(editingCurrency && editingCurrency.CurrencyId);

  // Form Fields (1:1 with Web CurrencyForm.js)
  const [selectedIso, setSelectedIso] = useState(editingCurrency?.CurrencyCode || null);
  const [currencyCode, setCurrencyCode] = useState(editingCurrency?.CurrencyCode || '');
  const [currencySymbol, setCurrencySymbol] = useState(editingCurrency?.CurrencySymbol || '');
  const [currencyName, setCurrencyName] = useState(editingCurrency?.CurrencyName || '');
  const [currencyFormat, setCurrencyFormat] = useState(editingCurrency?.CurrencyFormat || '');
  const [decimalPlaces, setDecimalPlaces] = useState(
    editingCurrency?.DecimalPlaces !== undefined ? String(editingCurrency.DecimalPlaces) : '2'
  );
  const [isActive, setIsActive] = useState(
    editingCurrency?.IsActive !== undefined ? Boolean(editingCurrency.IsActive) : true
  );
  const [isDefault, setIsDefault] = useState(
    editingCurrency?.IsDefault !== undefined ? Boolean(editingCurrency.IsDefault) : false
  );

  const [loading, setLoading] = useState(false);
  const [errors, setErrors] = useState({});
  const [currentUser, setCurrentUser] = useState(null);

  useEffect(() => {
    authService.getCurrentUser().then(setCurrentUser);
  }, []);

  const permissions = getFormPermissions(currentUser, 'CurrencyMaster');
  const canSubmit = isEditMode ? permissions.canUpdate : permissions.canCreate;

  // Initialize fields
  useEffect(() => {
    if (editingCurrency && editingCurrency.CurrencyId) {
      setSelectedIso(editingCurrency.CurrencyCode || null);
      setCurrencyCode(editingCurrency.CurrencyCode || '');
      setCurrencySymbol(editingCurrency.CurrencySymbol || '');
      setCurrencyName(editingCurrency.CurrencyName || '');
      setCurrencyFormat(editingCurrency.CurrencyFormat || 'en-US');
      setDecimalPlaces(
        editingCurrency.DecimalPlaces !== undefined ? String(editingCurrency.DecimalPlaces) : '2'
      );
      setIsActive(editingCurrency.IsActive !== undefined ? Boolean(editingCurrency.IsActive) : true);
      setIsDefault(editingCurrency.IsDefault !== undefined ? Boolean(editingCurrency.IsDefault) : false);
    } else {
      setSelectedIso(null);
      setCurrencyCode('');
      setCurrencySymbol('');
      setCurrencyName('');
      setCurrencyFormat('');
      setDecimalPlaces('2');
      setIsActive(true);
      setIsDefault(false);
    }
    setErrors({});
  }, [editingCurrency, route.params]);

  // Handle Quick Auto-Fill from ISO Standard
  const handleIsoSelect = (code) => {
    setSelectedIso(code);
    const matched = currencyLocales.find((c) => c.code === code);
    if (matched) {
      setCurrencyCode(matched.code);
      setCurrencyName(matched.name);
      setCurrencySymbol(matched.symbol);
      setCurrencyFormat(matched.locale);
      setDecimalPlaces(String(matched.decimalPlaces !== undefined ? matched.decimalPlaces : 2));
      setErrors((prev) => ({
        ...prev,
        selectedIso: null,
        currencyCode: null,
        currencyName: null,
        currencySymbol: null,
        currencyFormat: null,
      }));
    }
  };

  const isoOptions = currencyLocales.map((c) => ({
    label: `${c.code} · ${c.name} (${c.symbol})`,
    value: c.code,
  }));

  // Header title & Delete button
  const formTitle = isEditMode
    ? (editingCurrency?.CurrencyCode ? `${editingCurrency.CurrencyCode} (${editingCurrency.CurrencySymbol || ''})` : 'Edit Currency')
    : 'Add New Currency';

  const handleDelete = useCallback(() => {
    if (!editingCurrency?.CurrencyId) return;

    showConfirm.delete({
      title: 'Delete Currency',
      message: 'Are you sure you want to delete this currency? This action cannot be undone if not linked to active entities.',
      confirmText: 'Delete',
      onConfirm: async () => {
        setLoading(true);
        try {
          await currencyService.delete(editingCurrency.CurrencyId);
          showToast.success('Currency deleted successfully');
          navigation.goBack();
        } catch (err) {
          showToast.error(err.message || 'Failed to delete currency');
        } finally {
          setLoading(false);
        }
      },
    });
  }, [editingCurrency, navigation]);

  useLayoutEffect(() => {
    navigation.setOptions({
      title: formTitle,
      headerRight: () =>
        isEditMode && permissions.canDelete ? (
          <TouchableOpacity
            onPress={handleDelete}
            style={styles.headerDeleteBtn}
            activeOpacity={0.7}
          >
            <MaterialCommunityIcons name="trash-can-outline" size={22} color="#ef4444" />
          </TouchableOpacity>
        ) : null,
    });
  }, [navigation, formTitle, isEditMode, permissions.canDelete, handleDelete]);

  // Validation
  const validate = () => {
    const errs = {};
    if (!selectedIso && !currencyCode.trim()) {
      errs.selectedIso = 'Please select a currency';
    }
    if (!currencyCode.trim()) {
      errs.currencyCode = 'Please enter currency code';
    } else if (currencyCode.trim().length > 10) {
      errs.currencyCode = 'Max 10 characters';
    }
    if (!currencySymbol.trim()) {
      errs.currencySymbol = 'Please enter symbol';
    }
    if (!currencyName.trim()) {
      errs.currencyName = 'Please enter currency name';
    }
    if (!currencyFormat.trim()) {
      errs.currencyFormat = 'Please specify locale';
    }
    const dec = parseInt(decimalPlaces, 10);
    if (isNaN(dec) || dec < 0 || dec > 4) {
      errs.decimalPlaces = 'Must be between 0 and 4';
    }
    setErrors(errs);
    return Object.keys(errs).length === 0;
  };

  // Submit Handler (Strict 1:1 Payload Parity)
  const handleSave = async () => {
    if (!validate()) return;

    setLoading(true);
    try {
      const payload = {
        CurrencyCode: currencyCode.trim().toUpperCase(),
        CurrencyName: currencyName.trim(),
        CurrencySymbol: currencySymbol.trim(),
        DecimalPlaces: parseInt(decimalPlaces, 10) || 2,
        CurrencyFormat: currencyFormat.trim() || 'en-US',
        IsActive: Boolean(isActive),
        IsDefault: Boolean(editingCurrency?.IsDefault),
      };

      if (isEditMode) {
        await currencyService.update(editingCurrency.CurrencyId, payload);
        showToast.success(`Currency "${payload.CurrencyCode}" updated successfully!`);
      } else {
        await currencyService.create(payload);
        showToast.success(`Currency "${payload.CurrencyCode}" created successfully!`);
      }

      navigation.goBack();
    } catch (err) {
      showToast.error(err.message || 'Failed to save currency');
    } finally {
      setLoading(false);
    }
  };

  return (
    <SafeAreaView edges={['bottom']} style={[styles.container, { backgroundColor: colors.background }]}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={{ flex: 1 }}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* Currency Dropdown Selector */}
          <AppDropdownInput
            label="Currency *"
            placeholder="Select currency..."
            value={selectedIso}
            options={isoOptions}
            onSelect={handleIsoSelect}
            error={errors.selectedIso}
            searchable={true}
          />

          {/* Currency Code & Symbol Row */}
          <View style={styles.twoColumnRow}>
            <View style={{ flex: 1, marginRight: 8 }}>
              <AppTextInput
                label="Currency Code *"
                placeholder="e.g. USD, INR"
                value={currencyCode}
                onChangeText={(val) => {
                  setCurrencyCode(val.toUpperCase());
                  if (errors.currencyCode) setErrors((prev) => ({ ...prev, currencyCode: null }));
                }}
                autoCapitalize="characters"
                error={errors.currencyCode}
              />
            </View>

            <View style={{ flex: 1, marginLeft: 8 }}>
              <AppTextInput
                label="Currency Symbol *"
                placeholder="e.g. $, ₹, ¥"
                value={currencySymbol}
                onChangeText={(val) => {
                  setCurrencySymbol(val);
                  if (errors.currencySymbol) setErrors((prev) => ({ ...prev, currencySymbol: null }));
                }}
                error={errors.currencySymbol}
              />
            </View>
          </View>

          {/* Currency Name */}
          <AppTextInput
            label="Currency Name *"
            placeholder="e.g. United States Dollar"
            value={currencyName}
            onChangeText={(val) => {
              setCurrencyName(val);
              if (errors.currencyName) setErrors((prev) => ({ ...prev, currencyName: null }));
            }}
            error={errors.currencyName}
          />

          {/* Format Locale & Decimals */}
          <View style={styles.twoColumnRow}>
            <View style={{ flex: 1, marginRight: 8 }}>
              <AppTextInput
                label="Format Locale *"
                placeholder="e.g. en-US, en-IN"
                value={currencyFormat}
                onChangeText={(val) => {
                  setCurrencyFormat(val);
                  if (errors.currencyFormat) setErrors((prev) => ({ ...prev, currencyFormat: null }));
                }}
                error={errors.currencyFormat}
              />
            </View>

            <View style={{ flex: 1, marginLeft: 8 }}>
              <AppTextInput
                label="Decimal Places *"
                placeholder="2"
                value={decimalPlaces}
                onChangeText={(val) => {
                  setDecimalPlaces(val);
                  if (errors.decimalPlaces) setErrors((prev) => ({ ...prev, decimalPlaces: null }));
                }}
                keyboardType="numeric"
                error={errors.decimalPlaces}
              />
            </View>
          </View>

          {/* Is Active Switch */}
          <View
            style={[
              styles.switchRow,
              {
                backgroundColor: isDark ? colors.surface : colors.surface,
                borderColor: colors.border,
              },
            ]}
          >
            <View style={{ flex: 1, marginRight: 12 }}>
              <Text style={[styles.switchTitle, { color: colors.text }]}>Is Active</Text>
              <Text style={[styles.switchDesc, { color: colors.textTertiary }]}>
                Allow this currency across orders and catalogs
              </Text>
            </View>
            <Switch
              value={isActive}
              onValueChange={setIsActive}
              thumbColor={isActive ? colors.primary : '#ffffff'}
              trackColor={{ false: '#cbd5e1', true: 'rgba(99, 102, 241, 0.5)' }}
            />
          </View>
        </ScrollView>

        {/* Sticky Fixed Bottom Bar */}
        <View
          style={[
            styles.bottomBar,
            {
              backgroundColor: isDark ? colors.surface : colors.surface,
              borderTopColor: colors.border,
            },
          ]}
        >
          <View style={styles.actionButtonsRow}>
            <AppButton
              title="Cancel"
              variant="outline"
              onPress={() => navigation.goBack()}
              style={{ flex: 1 }}
            />

            {canSubmit && (
              <AppButton
                title={isEditMode ? 'Save Changes' : 'Submit'}
                onPress={handleSave}
                loading={loading}
                style={{ flex: 1.5 }}
              />
            )}
          </View>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  headerDeleteBtn: {
    padding: 6,
    marginRight: 8,
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 24,
  },
  helperBox: {
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 16,
  },
  helperHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 8,
  },
  helperTitle: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
  },
  twoColumnRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  previewContainer: {
    marginVertical: 12,
  },
  previewHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 6,
  },
  previewTitle: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.8,
  },
  previewCard: {
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  previewItemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  previewLabel: {
    fontSize: 12,
  },
  previewBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    borderWidth: 1,
  },
  previewValue: {
    fontSize: 13,
    fontWeight: '700',
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 14,
    borderRadius: 12,
    borderWidth: 1,
  },
  switchTitle: {
    fontSize: 13,
    fontWeight: '600',
  },
  switchDesc: {
    fontSize: 11,
    marginTop: 2,
  },
  bottomBar: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderTopWidth: 1,
  },
  actionButtonsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
});
