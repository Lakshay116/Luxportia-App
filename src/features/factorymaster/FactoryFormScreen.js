import React, { useState, useEffect, useLayoutEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  TouchableOpacity,
  ActivityIndicator,
  Linking,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import * as DocumentPicker from 'expo-document-picker';
import { useAppTheme } from '../../theme/ThemeContext';
import AppButton from '../../common/components/AppButton';
import AppTextInput from '../../common/components/AppTextInput';
import AppDropdownInput from '../../common/components/AppDropdownInput';
import { showToast, showConfirm } from '../../common/components';
import factoryService from '../../api/factoryService';
import currencyService from '../../api/currencyService';
import authService from '../../api/authService';
import uploadService from '../../api/uploadService';
import { resolveMediaUrl } from '../../api/apiClient';
import { getFormPermissions } from '../../utils/permissions';

const DEFAULT_CURRENCIES = [
  { CurrencyId: 3, CurrencyCode: 'CNY', CurrencySymbol: '¥' },
  { CurrencyId: 1, CurrencyCode: 'USD', CurrencySymbol: '$' },
  { CurrencyId: 2, CurrencyCode: 'INR', CurrencySymbol: '₹' },
  { CurrencyId: 4, CurrencyCode: 'EUR', CurrencySymbol: '€' },
  { CurrencyId: 5, CurrencyCode: 'GBP', CurrencySymbol: '£' },
  { CurrencyId: 6, CurrencyCode: 'AED', CurrencySymbol: 'د.إ' },
];

const PRICE_POLICY_OPTIONS = [
  { label: 'MRP', value: 'MRP' },
  { label: 'Net Price', value: 'Net Price' },
];

export default function FactoryFormScreen({
  route,
  navigation,
}) {
  const { colors, isDark } = useAppTheme();
  const editingFactory = route?.params?.factory || null;
  const isEditMode = Boolean(editingFactory && editingFactory.FactoryId);

  // Form Fields (1:1 with Web FactoryMasterForm.js)
  const [factoryName, setFactoryName] = useState('');
  const [contactPerson, setContactPerson] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [currency, setCurrency] = useState('CNY');
  const [currencyId, setCurrencyId] = useState(3);
  const [currencies, setCurrencies] = useState(DEFAULT_CURRENCIES);

  const [orderCompletionDays, setOrderCompletionDays] = useState('');
  const [advancePercentage, setAdvancePercentage] = useState('0');
  const [pricePolicy, setPricePolicy] = useState('MRP');
  const [marginPercent, setMarginPercent] = useState('15.0');
  const [factoryDiscount, setFactoryDiscount] = useState('0');
  const [customerDiscount, setCustomerDiscount] = useState('0');

  const [loading, setLoading] = useState(false);
  const [attachments, setAttachments] = useState([]);
  const [isUploadingAttachment, setIsUploadingAttachment] = useState(false);
  const [errors, setErrors] = useState({});
  const [currentUser, setCurrentUser] = useState(null);

  // 1. Fetch current user & permissions
  useEffect(() => {
    authService.getCurrentUser().then(setCurrentUser);
  }, []);

  const permissions = getFormPermissions(currentUser, 'FactoryMaster');
  const canSubmit = isEditMode ? permissions.canUpdate : permissions.canCreate;

  // 2. Fetch Active Currencies dynamically from backend (matching Web)
  useEffect(() => {
    let isMounted = true;
    currencyService
      .getAllActive()
      .then((list) => {
        if (isMounted && Array.isArray(list) && list.length > 0) {
          setCurrencies(list);
        }
      })
      .catch((err) => {
        console.warn('[FactoryFormScreen] Currency fetch note:', err.message);
      });

    return () => {
      isMounted = false;
    };
  }, []);

  // 3. Reset or populate fields whenever route params change (1:1 with Web form.setFieldsValue)
  useEffect(() => {
    if (editingFactory && editingFactory.FactoryId) {
      setFactoryName(editingFactory.FactoryName || '');
      setContactPerson(editingFactory.ContactPerson || '');
      setPhone(editingFactory.Phone || '');
      setEmail(editingFactory.Email || '');
      setCurrency(editingFactory.Currency || 'CNY');
      setCurrencyId(editingFactory.CurrencyId ? Number(editingFactory.CurrencyId) : 3);

      setOrderCompletionDays(
        editingFactory.OrderCompletionDays !== null && editingFactory.OrderCompletionDays !== undefined
          ? String(editingFactory.OrderCompletionDays)
          : ''
      );

      const pol = editingFactory.PricePolicy === 'Net Price' ? 'Net Price' : 'MRP';
      setPricePolicy(pol);

      setMarginPercent(
        editingFactory.MarginPercent !== null && editingFactory.MarginPercent !== undefined
          ? String(editingFactory.MarginPercent)
          : '15.0'
      );

      const factDisc =
        editingFactory.FactoryDiscountPercent !== null && editingFactory.FactoryDiscountPercent !== undefined
          ? String(editingFactory.FactoryDiscountPercent)
          : String(editingFactory.DiscountPercentage ?? '0');
      setFactoryDiscount(factDisc);

      const custDisc =
        editingFactory.CustomerDiscountPercent !== null && editingFactory.CustomerDiscountPercent !== undefined
          ? String(editingFactory.CustomerDiscountPercent)
          : '0';
      setCustomerDiscount(custDisc);

      const adv =
        editingFactory.AdvancePercentage !== null && editingFactory.AdvancePercentage !== undefined
          ? String(editingFactory.AdvancePercentage)
          : '0';
      setAdvancePercentage(adv);

      const existingAtts = Array.isArray(editingFactory.Attachments) ? editingFactory.Attachments : [];
      setAttachments(
        existingAtts
          .filter((att) => !att.IsDeleted && (!att.Type || att.Type === 'FACTORY_MASTER_ATTACHMENT'))
          .map((att) => ({
            AttachmentId: att.AttachmentId,
            FileName: att.FileName || 'Attachment',
            FileUrl: att.FileUrl,
            Type: 'FACTORY_MASTER_ATTACHMENT',
          }))
      );
    } else {
      setFactoryName('');
      setContactPerson('');
      setPhone('');
      setEmail('');
      setCurrency('CNY');
      setCurrencyId(3);
      setOrderCompletionDays('');
      setPricePolicy('MRP');
      setMarginPercent('15.0');
      setFactoryDiscount('0');
      setCustomerDiscount('0');
      setAdvancePercentage('0');
      setAttachments([]);
    }
    setErrors({});
  }, [editingFactory, route.params]);

  const handlePickAttachments = async () => {
    if (isUploadingAttachment || !canSubmit) return;
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: '*/*',
        multiple: true,
        copyToCacheDirectory: true,
      });
      if (result.canceled || !Array.isArray(result.assets) || result.assets.length === 0) return;

      setIsUploadingAttachment(true);
      const uploaded = [];
      for (const asset of result.assets) {
        const fileUrl = await uploadService.uploadFile(
          asset.uri,
          asset.name || `factory_att_${Date.now()}`,
          asset.mimeType || 'application/octet-stream',
          'attachments'
        );
        if (fileUrl) {
          uploaded.push({
            AttachmentId: null,
            FileName: asset.name || 'Attachment',
            FileUrl: fileUrl,
            Type: 'FACTORY_MASTER_ATTACHMENT',
          });
        }
      }
      if (uploaded.length > 0) {
        setAttachments((prev) => [...prev, ...uploaded]);
        showToast.success(`Uploaded ${uploaded.length} attachment(s)`);
      }
    } catch (err) {
      showToast.error(err?.message || 'Failed to upload attachment');
    } finally {
      setIsUploadingAttachment(false);
    }
  };

  const handleRemoveAttachment = (index) => {
    setAttachments((prev) => prev.filter((_, idx) => idx !== index));
  };

  // 4. Set Header Title and Delete Icon (Matching Web drawerTitle & deleteTitle)
  const factoryCode = isEditMode && editingFactory?.FactoryId
    ? `FAC-${String(editingFactory.FactoryId).padStart(4, '0')}`
    : 'Add New Factory';

  const handleDelete = useCallback(() => {
    if (!editingFactory?.FactoryId) return;

    showConfirm.delete({
      title: 'Delete Factory',
      message: 'Are you sure you want to delete this manufacturer? This cannot be undone.',
      confirmText: 'Delete',
      onConfirm: async () => {
        setLoading(true);
        try {
          await factoryService.delete(editingFactory.FactoryId);
          showToast.success('Factory deleted successfully');
          navigation.goBack();
        } catch (err) {
          showToast.error(err.message || 'Failed to delete factory');
        } finally {
          setLoading(false);
        }
      },
    });
  }, [editingFactory, navigation]);

  useLayoutEffect(() => {
    navigation.setOptions({
      title: factoryCode,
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
  }, [navigation, factoryCode, isEditMode, permissions.canDelete, handleDelete]);

  // 5. Handle Currency Dropdown Selection (Resolves both Currency Code & CurrencyId)
  const handleCurrencySelect = (selectedCode) => {
    setCurrency(selectedCode);
    const matched = currencies.find(
      (c) => c.CurrencyCode === selectedCode || Number(c.CurrencyId) === Number(selectedCode)
    );
    if (matched) {
      setCurrencyId(Number(matched.CurrencyId));
      setCurrency(matched.CurrencyCode);
    }
    if (errors.currency) setErrors((prev) => ({ ...prev, currency: null }));
  };

  const currencyOptions = currencies.map((c) => ({
    label: `${c.CurrencyCode} (${c.CurrencySymbol || ''})`,
    value: c.CurrencyCode,
  }));

  // 6. Validation (Matching Web Ant Design rules)
  const validate = () => {
    const errs = {};
    if (!factoryName.trim()) {
      errs.factoryName = 'Please enter the factory name';
    }
    if (!phone.trim()) {
      errs.phone = 'Please enter the phone number';
    }
    if (email.trim()) {
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!emailRegex.test(email.trim())) {
        errs.email = 'Please enter a valid email address';
      }
    }
    if (!currency) {
      errs.currency = 'Select currency';
    }
    if (orderCompletionDays.trim()) {
      const daysNum = parseInt(orderCompletionDays, 10);
      if (isNaN(daysNum) || daysNum < 0) {
        errs.orderCompletionDays = 'Must be 0 or greater';
      }
    }
    const advNum = parseFloat(advancePercentage);
    if (isNaN(advNum) || advNum < 0 || advNum > 100) {
      errs.advancePercentage = 'Must be between 0% and 100%';
    }

    if (pricePolicy === 'Net Price') {
      const marginNum = parseFloat(marginPercent);
      if (!marginPercent.trim() || isNaN(marginNum) || marginNum < 0 || marginNum >= 100) {
        errs.marginPercent = 'Please enter margin percentage (0 - 99.99%)';
      }
    } else {
      const factNum = parseFloat(factoryDiscount);
      if (isNaN(factNum) || factNum < 0 || factNum > 100) {
        errs.factoryDiscount = 'Must be between 0% and 100%';
      }
      const custNum = parseFloat(customerDiscount);
      if (isNaN(custNum) || custNum < 0 || custNum > 100) {
        errs.customerDiscount = 'Must be between 0% and 100%';
      }
    }

    setErrors(errs);
    return Object.keys(errs).length === 0;
  };

  // 7. Save / Submit Handler (Strict 1:1 Payload Parity with Web handleFinish)
  const handleSave = async () => {
    if (!validate()) return;

    setLoading(true);
    try {
      let matchedCur = currencies.find((c) => c.CurrencyId === Number(currencyId));
      if (!matchedCur && currency) {
        matchedCur = currencies.find((c) => c.CurrencyCode === currency);
      }

      const isNetPrice = pricePolicy === 'Net Price';
      const factDiscNum = isNetPrice ? 0.0 : (parseFloat(factoryDiscount) || 0.0);
      const custDiscNum = isNetPrice ? 0.0 : (parseFloat(customerDiscount) || 0.0);
      const advNum = parseFloat(advancePercentage) || 0.0;
      const marginNum = isNetPrice ? (parseFloat(marginPercent) || 0.0) : 0.0;
      const completionDaysNum =
        orderCompletionDays.trim() !== '' && !isNaN(parseInt(orderCompletionDays, 10))
          ? parseInt(orderCompletionDays, 10)
          : null;

      const payload = {
        FactoryName: factoryName.trim(),
        ContactPerson: contactPerson.trim() || null,
        Phone: phone.trim(),
        Email: email.trim() || null,
        Currency: matchedCur ? matchedCur.CurrencyCode : (currency || 'CNY'),
        CurrencyId: matchedCur ? Number(matchedCur.CurrencyId) : (currencyId || null),
        OrderCompletionDays: completionDaysNum,
        PricePolicy: isNetPrice ? 'Net Price' : 'MRP',
        MarginPercent: marginNum,
        FactoryDiscountPercent: factDiscNum,
        CustomerDiscountPercent: custDiscNum,
        DiscountPercentage: factDiscNum,
        AdvancePercentage: advNum,
        Attachments: attachments.map((att) => ({
          AttachmentId: att.AttachmentId || null,
          FileName: att.FileName,
          FileUrl: att.FileUrl,
          Type: 'FACTORY_MASTER_ATTACHMENT',
        })),
      };

      if (isEditMode) {
        await factoryService.update(editingFactory.FactoryId, payload);
        showToast.success('Factory updated successfully!');
      } else {
        await factoryService.create(payload);
        showToast.success('Factory registered successfully!');
      }

      navigation.goBack();
    } catch (err) {
      const errMsg = err.message || 'Failed to save factory';
      showToast.error(errMsg);
      if (errMsg.toLowerCase().includes('already exists') || errMsg.toLowerCase().includes('factory name')) {
        setErrors((prev) => ({ ...prev, factoryName: errMsg }));
      }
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
          {/* SECTION 1: MANUFACTURER INFORMATION */}
          <AppTextInput
            label="Factory Name *"
            placeholder="e.g. Foshan Shengda Furniture Co., Ltd."
            value={factoryName}
            onChangeText={(val) => {
              setFactoryName(val);
              if (errors.factoryName) setErrors((prev) => ({ ...prev, factoryName: null }));
            }}
            error={errors.factoryName}
          />

          {/* SECTION 2: CONTACT DETAILS */}
          <AppTextInput
            label="Contact Person"
            placeholder="e.g. Andy Liu (Export Director)"
            value={contactPerson}
            onChangeText={setContactPerson}
          />

          <AppTextInput
            label="Phone *"
            placeholder="e.g. +86 757 8821 5566"
            value={phone}
            onChangeText={(val) => {
              setPhone(val);
              if (errors.phone) setErrors((prev) => ({ ...prev, phone: null }));
            }}
            keyboardType="phone-pad"
            error={errors.phone}
          />

          <AppTextInput
            label="Email Address"
            placeholder="e.g. export@shengda-furniture.cn"
            value={email}
            onChangeText={(val) => {
              setEmail(val);
              if (errors.email) setErrors((prev) => ({ ...prev, email: null }));
            }}
            keyboardType="email-address"
            autoCapitalize="none"
            error={errors.email}
          />

          {/* SECTION 3: COMMERCIAL TERMS & PRICING */}
          <AppDropdownInput
            label="Currency *"
            value={currency}
            options={currencyOptions}
            onSelect={handleCurrencySelect}
            placeholder="Select currency..."
            error={errors.currency}
            searchable={currencyOptions.length > 4}
          />

          <AppTextInput
            label="Order Completion Days"
            placeholder="e.g. 45"
            value={orderCompletionDays}
            onChangeText={(val) => {
              setOrderCompletionDays(val);
              if (errors.orderCompletionDays) setErrors((prev) => ({ ...prev, orderCompletionDays: null }));
            }}
            keyboardType="number-pad"
            error={errors.orderCompletionDays}
          />

          <AppTextInput
            label="Advance Deposit (%)"
            placeholder="0.0"
            value={advancePercentage}
            onChangeText={(val) => {
              setAdvancePercentage(val);
              if (errors.advancePercentage) setErrors((prev) => ({ ...prev, advancePercentage: null }));
            }}
            keyboardType="decimal-pad"
            error={errors.advancePercentage}
          />

          <AppDropdownInput
            label="Factory Price Policy *"
            value={pricePolicy}
            options={PRICE_POLICY_OPTIONS}
            onSelect={(val) => {
              setPricePolicy(val);
              if (errors.pricePolicy) setErrors((prev) => ({ ...prev, pricePolicy: null }));
            }}
            placeholder="Select Price Policy"
            error={errors.pricePolicy}
          />

          {pricePolicy === 'Net Price' ? (
            <View>
              <AppTextInput
                label="Margin Percentage (%) *"
                placeholder="e.g. 30.0"
                value={marginPercent}
                onChangeText={(val) => {
                  setMarginPercent(val);
                  if (errors.marginPercent) setErrors((prev) => ({ ...prev, marginPercent: null }));
                }}
                keyboardType="decimal-pad"
                error={errors.marginPercent}
              />
              <Text style={{ fontSize: 11.5, color: colors.textTertiary, marginTop: -4, marginBottom: 10 }}>
                Gross Margin Formula: Customer Price = Rate ÷ (1 − Margin% ÷ 100)
              </Text>
            </View>
          ) : (
            <>
              <AppTextInput
                label="Factory Discount (%)"
                placeholder="0.0"
                value={factoryDiscount}
                onChangeText={(val) => {
                  setFactoryDiscount(val);
                  if (errors.factoryDiscount) setErrors((prev) => ({ ...prev, factoryDiscount: null }));
                }}
                keyboardType="decimal-pad"
                error={errors.factoryDiscount}
              />

              <AppTextInput
                label="Customer Discount (%)"
                placeholder="0.0"
                value={customerDiscount}
                onChangeText={(val) => {
                  setCustomerDiscount(val);
                  if (errors.customerDiscount) setErrors((prev) => ({ ...prev, customerDiscount: null }));
                }}
                keyboardType="decimal-pad"
                error={errors.customerDiscount}
              />
            </>
          )}

          {/* SECTION 4: FACTORY MASTER ATTACHMENTS */}
          <View style={styles.attachmentsSection}>
            <Text style={[styles.attachmentLabel, { color: colors.text }]}>Attachments</Text>
            <TouchableOpacity
              onPress={handlePickAttachments}
              disabled={!canSubmit || isUploadingAttachment}
              activeOpacity={0.7}
              style={[
                styles.uploadBtn,
                {
                  backgroundColor: colors.surface,
                  borderColor: colors.border,
                  opacity: !canSubmit || isUploadingAttachment ? 0.6 : 1,
                },
              ]}
            >
              {isUploadingAttachment ? (
                <ActivityIndicator size="small" color={colors.primary} />
              ) : (
                <MaterialCommunityIcons name="upload" size={18} color={colors.text} />
              )}
              <Text style={[styles.uploadBtnText, { color: colors.text }]}>
                {isUploadingAttachment ? 'Uploading...' : 'Click to Upload'}
              </Text>
            </TouchableOpacity>

            {attachments.length > 0 && (
              <View style={styles.attachmentList}>
                {attachments.map((att, idx) => (
                  <View
                    key={`${att.AttachmentId || 'new'}_${idx}`}
                    style={[
                      styles.attachmentRow,
                      { backgroundColor: colors.surface, borderColor: colors.border },
                    ]}
                  >
                    <TouchableOpacity
                      style={styles.attachmentFileTap}
                      onPress={() => {
                        const url = resolveMediaUrl(att.FileUrl);
                        if (url) Linking.openURL(url).catch(() => {});
                      }}
                    >
                      <MaterialCommunityIcons name="paperclip" size={16} color={colors.primary} />
                      <Text style={[styles.attachmentFileName, { color: colors.text }]} numberOfLines={1}>
                        {att.FileName}
                      </Text>
                    </TouchableOpacity>
                    {canSubmit && (
                      <TouchableOpacity
                        onPress={() => handleRemoveAttachment(idx)}
                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      >
                        <MaterialCommunityIcons name="trash-can-outline" size={18} color="#ef4444" />
                      </TouchableOpacity>
                    )}
                  </View>
                ))}
              </View>
            )}
          </View>
        </ScrollView>

        {/* Sticky Fixed Bottom Action Bar (Matching Web Drawer Footer) */}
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
                loading={loading || isUploadingAttachment}
                disabled={isUploadingAttachment}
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
  sectionTitle: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.8,
    marginBottom: 10,
    textTransform: 'uppercase',
  },
  twoColumnRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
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
  attachmentsSection: {
    marginTop: 6,
    marginBottom: 8,
  },
  attachmentLabel: {
    fontSize: 13,
    fontWeight: '600',
    marginBottom: 8,
  },
  uploadBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 8,
    borderWidth: 1,
  },
  uploadBtnText: {
    fontSize: 13.5,
    fontWeight: '500',
  },
  attachmentList: {
    marginTop: 10,
    gap: 8,
  },
  attachmentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 8,
    borderWidth: 1,
    gap: 10,
  },
  attachmentFileTap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  attachmentFileName: {
    flex: 1,
    fontSize: 13,
  },
});
