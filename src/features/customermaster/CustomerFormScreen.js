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
import AppDateInput from '../../common/components/AppDateInput';
import { showToast, showConfirm } from '../../common/components';
import { formatAddress, parseAddressObj } from '../../utils/addressHelper';
import { getCountries, getStates } from '../../services/locationService';
import customerService from '../../api/customerService';
import authService from '../../api/authService';
import { getFormPermissions } from '../../utils/permissions';

// Exact 1:1 parity with Web CustomerMasterForm.js options
const CUSTOMER_TYPES = [
  'Builder / Developer',
  'Interior Design Studio',
  'Architect & PMC',
  'HNI Luxury Villa Owner',
  'Commercial & Hospitality',
  'Retail Client',
];

export default function CustomerFormScreen({
  route,
  navigation,
}) {
  const { colors, isDark } = useAppTheme();
  const editingCustomer = route?.params?.customer || null;
  const isEditMode = Boolean(editingCustomer && editingCustomer.CustomerId);

  // General Customer Information
  const [customerName, setCustomerName] = useState('');
  const [customerType, setCustomerType] = useState('Builder / Developer');
  const [contactPerson, setContactPerson] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [gstin, setGstin] = useState('');
  const [dateOfOnboarding, setDateOfOnboarding] = useState(() => new Date().toISOString().split('T')[0]);

  // Structured Billing Address
  const [billingCountry, setBillingCountry] = useState('India');
  const [billingStreet1, setBillingStreet1] = useState('');
  const [billingStreet2, setBillingStreet2] = useState('');
  const [billingCity, setBillingCity] = useState('');
  const [billingState, setBillingState] = useState('');
  const [billingPincode, setBillingPincode] = useState('');
  const [billingPhone, setBillingPhone] = useState('');

  // Shipping Address Same as Billing Toggle
  const [isSameAddress, setIsSameAddress] = useState(true);

  // Structured Shipping Address (Visible when isSameAddress is false)
  const [shippingCountry, setShippingCountry] = useState('India');
  const [shippingStreet1, setShippingStreet1] = useState('');
  const [shippingStreet2, setShippingStreet2] = useState('');
  const [shippingCity, setShippingCity] = useState('');
  const [shippingState, setShippingState] = useState('');
  const [shippingPincode, setShippingPincode] = useState('');
  const [shippingPhone, setShippingPhone] = useState('');

  // Dynamic Geographic Lists
  const [countries, setCountries] = useState([]);
  const [billingStates, setBillingStates] = useState([]);
  const [shippingStates, setShippingStates] = useState([]);

  const [loading, setLoading] = useState(false);
  const [errors, setErrors] = useState({});
  const [currentUser, setCurrentUser] = useState(null);

  // Fetch current user permissions
  useEffect(() => {
    authService.getCurrentUser().then(setCurrentUser);
  }, []);

  const permissions = getFormPermissions(currentUser, 'CustomerMaster');
  const canSubmit = isEditMode ? permissions.canUpdate : permissions.canCreate;

  // 1. Fetch country list on mount
  useEffect(() => {
    let isMounted = true;
    getCountries().then((list) => {
      if (isMounted && Array.isArray(list) && list.length > 0) {
        setCountries(list.map((c) => c.name));
      }
    });
    return () => {
      isMounted = false;
    };
  }, []);

  // 2. State loading helpers
  const loadBillingStates = useCallback(async (countryName) => {
    if (!countryName) {
      setBillingStates([]);
      return;
    }
    try {
      const states = await getStates(countryName);
      setBillingStates((states || []).map((s) => s.name));
    } catch {
      setBillingStates([]);
    }
  }, []);

  const loadShippingStates = useCallback(async (countryName) => {
    if (!countryName) {
      setShippingStates([]);
      return;
    }
    try {
      const states = await getStates(countryName);
      setShippingStates((states || []).map((s) => s.name));
    } catch {
      setShippingStates([]);
    }
  }, []);

  // 3. Hydrate form on edit or reset on create
  useEffect(() => {
    if (editingCustomer && editingCustomer.CustomerId) {
      const bill = parseAddressObj(editingCustomer.BillingAddress || editingCustomer.Address);
      const ship = parseAddressObj(
        editingCustomer.ShippingAddress || editingCustomer.BillingAddress || editingCustomer.Address
      );

      const areAddressesIdentical =
        !editingCustomer.ShippingAddress ||
        (bill.street1 === ship.street1 &&
          bill.street2 === ship.street2 &&
          bill.city === ship.city &&
          bill.state === ship.state &&
          bill.pincode === ship.pincode &&
          bill.country === ship.country);

      setIsSameAddress(areAddressesIdentical);

      setCustomerName(editingCustomer.CustomerName || '');
      setCustomerType(editingCustomer.CustomerType || 'Builder / Developer');
      setContactPerson(editingCustomer.ContactPerson || '');
      setPhone(editingCustomer.Phone || '');
      setEmail(editingCustomer.Email || '');
      setGstin(editingCustomer.GSTIN || '');
      setDateOfOnboarding(
        editingCustomer.DateOfOnboarding
          ? String(editingCustomer.DateOfOnboarding).split('T')[0]
          : ''
      );

      // Billing fields
      setBillingCountry(bill.country || 'India');
      setBillingStreet1(bill.street1 || '');
      setBillingStreet2(bill.street2 || '');
      setBillingCity(bill.city || '');
      setBillingState(bill.state || '');
      setBillingPincode(bill.pincode || '');
      setBillingPhone(bill.phone || '');

      // Shipping fields
      setShippingCountry(ship.country || 'India');
      setShippingStreet1(ship.street1 || '');
      setShippingStreet2(ship.street2 || '');
      setShippingCity(ship.city || '');
      setShippingState(ship.state || '');
      setShippingPincode(ship.pincode || '');
      setShippingPhone(ship.phone || '');

      // Load states
      loadBillingStates(bill.country || 'India');
      loadShippingStates(ship.country || 'India');
    } else {
      // Create mode defaults
      setCustomerName('');
      setCustomerType('Builder / Developer');
      setContactPerson('');
      setPhone('');
      setEmail('');
      setGstin('');
      setDateOfOnboarding(new Date().toISOString().split('T')[0]);

      setBillingCountry('India');
      setBillingStreet1('');
      setBillingStreet2('');
      setBillingCity('');
      setBillingState('');
      setBillingPincode('');
      setBillingPhone('');

      setIsSameAddress(true);

      setShippingCountry('India');
      setShippingStreet1('');
      setShippingStreet2('');
      setShippingCity('');
      setShippingState('');
      setShippingPincode('');
      setShippingPhone('');

      loadBillingStates('India');
      loadShippingStates('India');
    }
    setErrors({});
  }, [editingCustomer, route.params, loadBillingStates, loadShippingStates]);

  // Country change handlers
  const handleBillingCountryChange = (countryName) => {
    setBillingCountry(countryName);
    setBillingState('');
    loadBillingStates(countryName);
    if (isSameAddress) {
      setShippingCountry(countryName);
      setShippingState('');
      loadShippingStates(countryName);
    }
  };

  const handleShippingCountryChange = (countryName) => {
    setShippingCountry(countryName);
    setShippingState('');
    loadShippingStates(countryName);
  };

  const handleToggleSameAddress = (checked) => {
    setIsSameAddress(checked);
    if (checked) {
      setShippingCountry(billingCountry);
      setShippingStreet1(billingStreet1);
      setShippingStreet2(billingStreet2);
      setShippingCity(billingCity);
      setShippingState(billingState);
      setShippingPincode(billingPincode);
      setShippingPhone(billingPhone);
      loadShippingStates(billingCountry);
    }
  };

  // Header Title & Delete Action (1:1 with Web Drawer)
  const customerCode = isEditMode && editingCustomer?.CustomerId
    ? `CUST-${String(editingCustomer.CustomerId).padStart(4, '0')}`
    : 'New Customer';

  const handleDelete = useCallback(() => {
    if (!editingCustomer?.CustomerId) return;

    showConfirm.delete({
      title: 'Delete Customer',
      message: `Are you sure you want to delete "${customerName || editingCustomer.CustomerName || 'this customer'}"? This cannot be undone.`,
      confirmText: 'Delete',
      onConfirm: async () => {
        setLoading(true);
        try {
          await customerService.delete(editingCustomer.CustomerId);
          showToast.success('Customer deleted successfully');
          navigation.goBack();
        } catch (err) {
          showToast.error(err.message || 'Failed to delete customer');
        } finally {
          setLoading(false);
        }
      },
    });
  }, [editingCustomer, customerName, navigation]);

  useLayoutEffect(() => {
    navigation.setOptions({
      title: customerCode,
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
  }, [navigation, customerCode, isEditMode, permissions.canDelete, handleDelete]);

  // Validation (1:1 with Web Rules)
  const validate = () => {
    const errs = {};
    if (!customerName.trim()) {
      errs.customerName = 'Please enter customer name';
    }
    if (!customerType) {
      errs.customerType = 'Please select customer type';
    }
    if (!phone.trim()) {
      errs.phone = 'Please enter phone number';
    }
    if (email.trim()) {
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!emailRegex.test(email.trim())) {
        errs.email = 'Please enter a valid email address';
      }
    }
    setErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const handleSave = async () => {
    if (!validate()) return;

    setLoading(true);
    try {
      const billingObj = {
        country: billingCountry || 'India',
        street1: billingStreet1.trim(),
        street2: billingStreet2.trim(),
        city: billingCity.trim(),
        state: billingState || '',
        pincode: billingPincode.trim(),
        phone: billingPhone.trim(),
      };

      const shippingObj = isSameAddress
        ? { ...billingObj }
        : {
            country: shippingCountry || 'India',
            street1: shippingStreet1.trim(),
            street2: shippingStreet2.trim(),
            city: shippingCity.trim(),
            state: shippingState || '',
            pincode: shippingPincode.trim(),
            phone: shippingPhone.trim(),
          };

      const payload = {
        CustomerName: customerName.trim(),
        CustomerType: customerType,
        ContactPerson: contactPerson.trim() || null,
        Phone: phone.trim(),
        Email: email.trim() || null,
        Address: formatAddress(billingObj),
        BillingAddress: billingObj,
        ShippingAddress: shippingObj,
        GSTIN: gstin.trim() || null,
        DateOfOnboarding: dateOfOnboarding || null,
      };

      if (isEditMode) {
        await customerService.update(editingCustomer.CustomerId, payload);
        showToast.success(`Customer "${payload.CustomerName}" updated successfully!`);
      } else {
        await customerService.create(payload);
        showToast.success(`Customer "${payload.CustomerName}" registered successfully!`);
      }

      navigation.goBack();
    } catch (err) {
      showToast.error(err.message || 'Failed to save customer');
    } finally {
      setLoading(false);
    }
  };

  return (
    <SafeAreaView edges={['bottom']} style={[styles.container, { backgroundColor: colors.background }]}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={{ flex: 1 }}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* Customer Name */}
          <AppTextInput
            label="Customer Name *"
            placeholder="e.g. Prestige Estates & Luxury Living"
            value={customerName}
            onChangeText={(val) => {
              setCustomerName(val);
              if (errors.customerName) setErrors((prev) => ({ ...prev, customerName: null }));
            }}
            error={errors.customerName}
          />

          {/* Customer Type Dropdown */}
          <AppDropdownInput
            label="Customer Type *"
            value={customerType}
            options={CUSTOMER_TYPES}
            onSelect={(val) => {
              setCustomerType(val);
              if (errors.customerType) setErrors((prev) => ({ ...prev, customerType: null }));
            }}
            error={errors.customerType}
            placeholder="Select type"
          />

          {/* GSTIN */}
          <AppTextInput
            label="GSTIN"
            placeholder="e.g. 29AAAAA0000A1Z5"
            value={gstin}
            onChangeText={setGstin}
            autoCapitalize="characters"
          />

          {/* Contact Person */}
          <AppTextInput
            label="Contact Person"
            placeholder="e.g. Rajesh Sharma"
            value={contactPerson}
            onChangeText={setContactPerson}
          />

          {/* Phone */}
          <AppTextInput
            label="Phone *"
            placeholder="e.g. +91 98765 43210"
            value={phone}
            onChangeText={(val) => {
              setPhone(val);
              if (errors.phone) setErrors((prev) => ({ ...prev, phone: null }));
            }}
            keyboardType="phone-pad"
            error={errors.phone}
          />

          {/* Email Address */}
          <AppTextInput
            label="Email Address"
            placeholder="e.g. procurement@prestigeestates.com"
            value={email}
            onChangeText={(val) => {
              setEmail(val);
              if (errors.email) setErrors((prev) => ({ ...prev, email: null }));
            }}
            keyboardType="email-address"
            autoCapitalize="none"
            error={errors.email}
          />

          {/* Date Of Onboarding (1:1 with Web) */}
          <AppDateInput
            label="Date Of Onboarding"
            placeholder="Select onboarding date"
            value={dateOfOnboarding}
            onChange={setDateOfOnboarding}
          />

          {/* ═══════════════════════════════════════════════════
              BILLING ADDRESS (1:1 with Web)
              ═══════════════════════════════════════════════════ */}
          <View style={styles.sectionHeaderWrap}>
            <Text style={[styles.sectionHeaderText, { color: isDark ? '#a8a29e' : '#78716c' }]}>
              BILLING ADDRESS
            </Text>
          </View>

          {/* Billing Country */}
          <AppDropdownInput
            label="Country"
            value={billingCountry}
            options={countries}
            onSelect={handleBillingCountryChange}
            placeholder="Select country"
            searchable={true}
          />

          {/* Billing Street 1 */}
          <AppTextInput
            label="Address"
            placeholder="Street 1"
            value={billingStreet1}
            onChangeText={setBillingStreet1}
            multiline
            numberOfLines={2}
            style={{ minHeight: 60 }}
            inputStyle={{ height: 60, textAlignVertical: 'top' }}
          />

          {/* Billing Street 2 */}
          <AppTextInput
            placeholder="Street 2"
            value={billingStreet2}
            onChangeText={setBillingStreet2}
            multiline
            numberOfLines={2}
            style={{ minHeight: 60 }}
            inputStyle={{ height: 60, textAlignVertical: 'top' }}
          />

          {/* Billing City & State */}
          <View style={styles.twoColumnRow}>
            <View style={{ flex: 1 }}>
              <AppTextInput
                label="City"
                placeholder="City"
                value={billingCity}
                onChangeText={setBillingCity}
              />
            </View>
            <View style={{ flex: 1 }}>
              <AppDropdownInput
                label="State"
                value={billingState}
                options={billingStates}
                onSelect={setBillingState}
                placeholder="Select state"
                searchable={true}
              />
            </View>
          </View>

          {/* Billing Pin Code & Phone */}
          <View style={styles.twoColumnRow}>
            <View style={{ flex: 1 }}>
              <AppTextInput
                label="Pin Code"
                placeholder="Pin Code"
                value={billingPincode}
                onChangeText={setBillingPincode}
              />
            </View>
            <View style={{ flex: 1 }}>
              <AppTextInput
                label="Phone"
                placeholder="Phone"
                value={billingPhone}
                onChangeText={setBillingPhone}
                keyboardType="phone-pad"
              />
            </View>
          </View>

          {/* ═══════════════════════════════════════════════════
              TOGGLE: IS SHIPPING ADDRESS SAME AS BILLING ADDRESS?
              ═══════════════════════════════════════════════════ */}
          <View
            style={[
              styles.toggleCard,
              {
                backgroundColor: colors.surface,
                borderColor: colors.border,
              },
            ]}
          >
            <View style={{ flex: 1, paddingRight: 12 }}>
              <Text style={[styles.toggleTitle, { color: colors.text }]}>
                Is Shipping Address Same as Billing Address?
              </Text>
              <Text style={[styles.toggleSubtitle, { color: isDark ? '#a8a29e' : '#78716c' }]}>
                {isSameAddress
                  ? 'Shipping address automatically mirrors the billing address'
                  : 'Enter separate delivery / site location below'}
              </Text>
            </View>
            <Switch
              value={isSameAddress}
              onValueChange={handleToggleSameAddress}
              trackColor={{ false: isDark ? '#44403c' : '#d6d3d1', true: colors.primary }}
              thumbColor="#ffffff"
            />
          </View>

          {/* ═══════════════════════════════════════════════════
              SHIPPING ADDRESS (SHOWN ONLY WHEN TOGGLE IS OFF)
              ═══════════════════════════════════════════════════ */}
          {!isSameAddress && (
            <View style={styles.shippingSection}>
              <View style={styles.sectionHeaderWrap}>
                <Text style={[styles.sectionHeaderText, { color: isDark ? '#a8a29e' : '#78716c' }]}>
                  SHIPPING ADDRESS
                </Text>
              </View>

              {/* Shipping Country */}
              <AppDropdownInput
                label="Country/Region"
                value={shippingCountry}
                options={countries}
                onSelect={handleShippingCountryChange}
                placeholder="Select country"
                searchable={true}
              />

              {/* Shipping Street 1 */}
              <AppTextInput
                label="Address"
                placeholder="Street 1"
                value={shippingStreet1}
                onChangeText={setShippingStreet1}
                multiline
                numberOfLines={2}
                style={{ minHeight: 60 }}
                inputStyle={{ height: 60, textAlignVertical: 'top' }}
              />

              {/* Shipping Street 2 */}
              <AppTextInput
                placeholder="Street 2"
                value={shippingStreet2}
                onChangeText={setShippingStreet2}
                multiline
                numberOfLines={2}
                style={{ minHeight: 60 }}
                inputStyle={{ height: 60, textAlignVertical: 'top' }}
              />

              {/* Shipping City & State */}
              <View style={styles.twoColumnRow}>
                <View style={{ flex: 1 }}>
                  <AppTextInput
                    label="City"
                    placeholder="City"
                    value={shippingCity}
                    onChangeText={setShippingCity}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <AppDropdownInput
                    label="State"
                    value={shippingState}
                    options={shippingStates}
                    onSelect={setShippingState}
                    placeholder="Select state"
                    searchable={true}
                  />
                </View>
              </View>

              {/* Shipping Pin Code & Phone */}
              <View style={styles.twoColumnRow}>
                <View style={{ flex: 1 }}>
                  <AppTextInput
                    label="Pin Code"
                    placeholder="Pin Code"
                    value={shippingPincode}
                    onChangeText={setShippingPincode}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <AppTextInput
                    label="Phone"
                    placeholder="Phone"
                    value={shippingPhone}
                    onChangeText={setShippingPhone}
                    keyboardType="phone-pad"
                  />
                </View>
              </View>
            </View>
          )}
        </ScrollView>

        {/* Sticky Fixed Bottom Action Bar (1:1 with Web Drawer Submit Text) */}
        <View
          style={[
            styles.bottomBar,
            {
              backgroundColor: colors.surface,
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
                title={isEditMode ? 'Save Changes' : 'Register Customer'}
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
    paddingBottom: 28,
  },
  sectionHeaderWrap: {
    marginTop: 18,
    marginBottom: 10,
  },
  sectionHeaderText: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 1.2,
    textTransform: 'uppercase',
  },
  twoColumnRow: {
    flexDirection: 'row',
    gap: 12,
  },
  toggleCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 14,
    borderRadius: 12,
    borderWidth: 1,
    marginVertical: 14,
  },
  toggleTitle: {
    fontSize: 14,
    fontWeight: '600',
  },
  toggleSubtitle: {
    fontSize: 11,
    marginTop: 2,
  },
  shippingSection: {
    marginTop: 4,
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
