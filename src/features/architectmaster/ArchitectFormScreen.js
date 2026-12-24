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
import { parseAddressObj } from '../../utils/addressHelper';
import { getCountries, getStates } from '../../services/locationService';
import architectService from '../../api/architectService';
import authService from '../../api/authService';
import { getFormPermissions } from '../../utils/permissions';

export default function ArchitectFormScreen({ route, navigation }) {
  const { colors, isDark } = useAppTheme();
  const editingArchitect = route?.params?.architect || null;
  const isEditMode = Boolean(editingArchitect && editingArchitect.ArchitectId);

  // Form State - Exact 1:1 parity with Web ArchitectMasterForm.js
  const [name, setName] = useState('');
  const [firmName, setFirmName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [isPortalAccess, setIsPortalAccess] = useState(false);

  // Address Information
  const [addressCountry, setAddressCountry] = useState('India');
  const [addressStreet1, setAddressStreet1] = useState('');
  const [addressStreet2, setAddressStreet2] = useState('');
  const [addressCity, setAddressCity] = useState('');
  const [addressState, setAddressState] = useState('');
  const [addressPincode, setAddressPincode] = useState('');
  const [addressPhone, setAddressPhone] = useState('');

  // Dropdown data
  const [countries, setCountries] = useState([]);
  const [states, setStates] = useState([]);
  const [loadingStates, setLoadingStates] = useState(false);

  const [loading, setLoading] = useState(false);
  const [errors, setErrors] = useState({});
  const [currentUser, setCurrentUser] = useState(null);

  // Fetch current user permissions
  useEffect(() => {
    authService.getCurrentUser().then(setCurrentUser);
  }, []);

  const permissions = getFormPermissions(currentUser, 'ArchitectMaster');
  const canSubmit = isEditMode ? permissions.canUpdate : permissions.canCreate;

  // 1. Fetch countries on mount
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

  // 2. Load states when country changes
  const loadStateList = useCallback(async (countryName) => {
    if (!countryName) {
      setStates([]);
      return;
    }
    setLoadingStates(true);
    try {
      const stateList = await getStates(countryName);
      setStates((stateList || []).map((s) => s.name));
    } catch {
      setStates([]);
    } finally {
      setLoadingStates(false);
    }
  }, []);

  // 3. Hydrate form on edit or reset on create
  useEffect(() => {
    if (editingArchitect && editingArchitect.ArchitectId) {
      setName(editingArchitect.Name || '');
      setFirmName(editingArchitect.FirmName || '');
      setPhone(editingArchitect.Phone || '');
      setEmail(editingArchitect.Email || '');
      setPassword('');
      const portal = Boolean(editingArchitect.IsPortalAccess);
      setIsPortalAccess(portal);

      const addr = parseAddressObj(editingArchitect.Address);
      setAddressCountry(addr.country || 'India');
      setAddressStreet1(addr.street1 || '');
      setAddressStreet2(addr.street2 || '');
      setAddressCity(addr.city || '');
      setAddressState(addr.state || '');
      setAddressPincode(addr.pincode || '');
      setAddressPhone(addr.phone || '');

      loadStateList(addr.country || 'India');
    } else {
      setName('');
      setFirmName('');
      setPhone('');
      setEmail('');
      setPassword('');
      setIsPortalAccess(false);
      setAddressCountry('India');
      setAddressStreet1('');
      setAddressStreet2('');
      setAddressCity('');
      setAddressState('');
      setAddressPincode('');
      setAddressPhone('');
      loadStateList('India');
    }
  }, [editingArchitect, loadStateList]);

  // Country selection handler
  const handleCountrySelect = (selectedCountry) => {
    setAddressCountry(selectedCountry);
    setAddressState('');
    loadStateList(selectedCountry);
  };

  // Header Title
  const screenTitle = isEditMode
    ? `ARCH-${String(editingArchitect.ArchitectId).padStart(4, '0')}`
    : 'New Architect';

  useLayoutEffect(() => {
    navigation.setOptions({
      headerTitle: screenTitle,
      headerLeft: () => (
        <TouchableOpacity
          onPress={() => navigation.goBack()}
          style={styles.headerButton}
          activeOpacity={0.7}
        >
          <MaterialCommunityIcons name="arrow-left" size={24} color={colors.text} />
        </TouchableOpacity>
      ),
      headerRight: () =>
        isEditMode && permissions.canDelete ? (
          <TouchableOpacity
            onPress={handleDelete}
            style={styles.headerButton}
            activeOpacity={0.7}
          >
            <MaterialCommunityIcons name="delete-outline" size={24} color={colors.error || '#ef4444'} />
          </TouchableOpacity>
        ) : null,
    });
  }, [navigation, screenTitle, isEditMode, permissions.canDelete, colors]);

  // Validation
  const validate = () => {
    const errs = {};
    if (!name.trim()) {
      errs.name = 'Please enter architect name';
    }

    if (isPortalAccess) {
      if (!email.trim()) {
        errs.email = 'Email address is mandatory when Portal Access is enabled';
      } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
        errs.email = 'Please enter a valid email address';
      }
    } else if (email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      errs.email = 'Please enter a valid email address';
    }

    setErrors(errs);
    return Object.keys(errs).length === 0;
  };

  // Submit Handler
  const handleSubmit = async () => {
    if (!validate()) {
      return;
    }

    setLoading(true);
    try {
      const addressObj = {
        country: addressCountry || 'India',
        street1: addressStreet1.trim() || '',
        street2: addressStreet2.trim() || '',
        city: addressCity.trim() || '',
        state: addressState || '',
        pincode: addressPincode.trim() || '',
        phone: addressPhone.trim() || '',
      };

      const payload = {
        Name: name.trim(),
        FirmName: firmName.trim() || null,
        Phone: phone.trim() || null,
        Email: email.trim() || null,
        Password: password.trim() || null,
        IsPortalAccess: Boolean(isPortalAccess),
        Address: addressObj,
      };

      if (isEditMode) {
        await architectService.update(editingArchitect.ArchitectId, payload);
        showToast.success('Architect updated successfully');
      } else {
        await architectService.create(payload);
        showToast.success('Architect registered successfully');
      }

      navigation.goBack();
    } catch (err) {
      const msg = err.response?.data?.message || err.message || 'Operation failed';
      showToast.error(msg);
    } finally {
      setLoading(false);
    }
  };

  // Delete Handler
  const handleDelete = () => {
    showConfirm.delete({
      title: 'Delete Architect',
      message: `Are you sure you want to delete ${name || 'this architect'}? This action cannot be undone.`,
      confirmText: 'Delete',
      onConfirm: async () => {
        setLoading(true);
        try {
          await architectService.delete(editingArchitect.ArchitectId);
          showToast.success('Architect deleted successfully');
          navigation.goBack();
        } catch (err) {
          const msg = err.response?.data?.message || err.message || 'Failed to delete architect';
          showToast.error(msg);
        } finally {
          setLoading(false);
        }
      },
    });
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]} edges={['bottom']}>
      <KeyboardAvoidingView
        style={styles.keyboardContainer}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          {/* Section: Primary Details */}


          <AppTextInput
            label="Architect Name *"
            value={name}
            onChangeText={(t) => {
              setName(t);
              if (errors.name) setErrors({ ...errors, name: null });
            }}
            placeholder="e.g. Ar. Sanjay Puri / Rajesh Varma"
            error={errors.name}
            leftIcon={<MaterialCommunityIcons name="account-tie" size={20} color={colors.textSecondary} />}
          />

          <View style={styles.row}>
            <View style={styles.halfCol}>
              <AppTextInput
                label="Firm Name"
                value={firmName}
                onChangeText={setFirmName}
                placeholder="e.g. Studio Morphogenesis"
                leftIcon={<MaterialCommunityIcons name="office-building" size={20} color={colors.textSecondary} />}
              />
            </View>
            <View style={styles.halfCol}>
              <AppTextInput
                label="Mobile No."
                value={phone}
                onChangeText={setPhone}
                placeholder="e.g. +91 98765 43210"
                keyboardType="phone-pad"
                leftIcon={<MaterialCommunityIcons name="phone" size={20} color={colors.textSecondary} />}
              />
            </View>
          </View>

          {/* Portal Access Toggle Box */}
          <View
            style={[
              styles.portalBox,
              {
                backgroundColor: isDark ? colors.surfaceAlt || '#1e293b' : '#f8fafc',
                borderColor: isPortalAccess
                  ? (colors.primary || '#6366f1')
                  : (colors.border || '#e2e8f0'),
              },
            ]}
          >
            <View style={styles.portalTextCol}>
              <View style={styles.portalHeadingRow}>
                <MaterialCommunityIcons
                  name="shield-account"
                  size={20}
                  color={isPortalAccess ? (colors.primary || '#6366f1') : colors.textSecondary}
                  style={{ marginRight: 6 }}
                />
                <Text style={[styles.portalTitle, { color: colors.text }]}>
                  Portal Access
                </Text>
              </View>
            </View>
            <Switch
              value={isPortalAccess}
              onValueChange={(val) => {
                setIsPortalAccess(val);
                if (!val && errors.email) {
                  setErrors({ ...errors, email: null });
                }
              }}
              trackColor={{ false: isDark ? '#334155' : '#cbd5e1', true: colors.primary || '#6366f1' }}
              thumbColor="#ffffff"
            />
          </View>

          {/* Email Address (Dynamically Mandatory when Portal Access is ON) */}
          <AppTextInput
            label={isPortalAccess ? 'Email Address *' : 'Email Address'}
            value={email}
            onChangeText={(t) => {
              setEmail(t);
              if (errors.email) setErrors({ ...errors, email: null });
            }}
            placeholder="e.g. architect@studiomorph.com"
            keyboardType="email-address"
            autoCapitalize="none"
            error={errors.email}
            helperText={
              isPortalAccess ? 'Used as the login username for portal authentication.' : undefined
            }
            leftIcon={<MaterialCommunityIcons name="email-outline" size={20} color={colors.textSecondary} />}
          />

          {/* Portal Password (Visible when Portal Access is ON) */}
          {isPortalAccess && (
            <AppTextInput
              label="Portal Password"
              value={password}
              onChangeText={setPassword}
              placeholder="Leave blank for default ('Architect@123')"
              secureTextEntry
              helperText="Leave blank to use default password ('Architect@123') or keep existing password."
              leftIcon={<MaterialCommunityIcons name="lock-outline" size={20} color={colors.textSecondary} />}
            />
          )}

          {/* Section: Structured Address */}
          <Text style={[styles.sectionTitle, { color: colors.textSecondary, marginTop: 24 }]}>
            ADDRESS INFORMATION
          </Text>

          <AppDropdownInput
            label="Country"
            value={addressCountry}
            onSelect={handleCountrySelect}
            options={countries.map((c) => ({ label: c, value: c }))}
            placeholder="Select Country"
          />

          <AppTextInput
            label="Address"
            value={addressStreet1}
            onChangeText={setAddressStreet1}
            placeholder="K9/40, DLF Phase 2"
            multiline
            numberOfLines={2}
          />

          <AppTextInput
            label="Street 2"
            value={addressStreet2}
            onChangeText={setAddressStreet2}
            placeholder="Street 2 / Suite / Landmark"
            multiline
            numberOfLines={2}
          />

          <View style={styles.row}>
            <View style={styles.halfCol}>
              <AppTextInput
                label="City"
                value={addressCity}
                onChangeText={setAddressCity}
                placeholder="City"
              />
            </View>
            <View style={styles.halfCol}>
              <AppDropdownInput
                label="State"
                value={addressState}
                onSelect={setAddressState}
                options={states.map((s) => ({ label: s, value: s }))}
                placeholder={loadingStates ? 'Loading states...' : 'Select State'}
              />
            </View>
          </View>

          <View style={styles.row}>
            <View style={styles.halfCol}>
              <AppTextInput
                label="Pin Code"
                value={addressPincode}
                onChangeText={setAddressPincode}
                placeholder="Pin Code"
                keyboardType="numeric"
              />
            </View>
            <View style={styles.halfCol}>
              <AppTextInput
                label="Phone"
                value={addressPhone}
                onChangeText={setAddressPhone}
                placeholder="Phone"
                keyboardType="phone-pad"
              />
            </View>
          </View>

          <View style={{ height: 40 }} />
        </ScrollView>

        {/* Footer Submit Bar */}
        {canSubmit && (
          <View
            style={[
              styles.footer,
              {
                backgroundColor: colors.surface,
                borderTopColor: colors.border,
              },
            ]}
          >
            <AppButton
              title={isEditMode ? 'Save Changes' : 'Register Architect'}
              onPress={handleSubmit}
              loading={loading}
              disabled={loading}
              type="primary"
              style={styles.submitBtn}
            />
          </View>
        )}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  keyboardContainer: {
    flex: 1,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 24,
  },
  headerButton: {
    padding: 8,
    marginHorizontal: 4,
  },
  sectionTitle: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.8,
    marginBottom: 12,
  },
  row: {
    flexDirection: 'row',
    marginHorizontal: -6,
  },
  halfCol: {
    flex: 1,
    paddingHorizontal: 6,
  },
  portalBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 14,
    borderRadius: 12,
    borderWidth: 1,
    marginVertical: 10,
  },
  portalTextCol: {
    flex: 1,
    paddingRight: 12,
  },
  portalHeadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 4,
  },
  portalTitle: {
    fontSize: 14,
    fontWeight: '700',
  },
  portalDesc: {
    fontSize: 12,
    lineHeight: 17,
  },
  footer: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  submitBtn: {
    width: '100%',
  },
});
