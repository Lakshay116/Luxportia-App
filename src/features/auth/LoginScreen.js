import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  TouchableOpacity,
  StatusBar,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAppTheme } from '../../theme/ThemeContext';
import AppButton from '../../common/components/AppButton';
import AppTextInput from '../../common/components/AppTextInput';
import AppCard from '../../common/components/AppCard';
import LuxportiaLogo from '../../common/components/LuxportiaLogo';
import authService from '../../api/authService';

export default function LoginScreen({ onLoginSuccess }) {
  const { colors, isDark, toggleTheme } = useAppTheme();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  const handleLogin = async () => {
    setErrorMessage('');
    if (!email.trim()) {
      setErrorMessage('Please enter your work email address');
      return;
    }
    if (!password) {
      setErrorMessage('Please enter your account password');
      return;
    }

    setLoading(true);
    try {
      const data = await authService.login({
        email: email.trim().toLowerCase(),
        password,
      });

      if (onLoginSuccess) {
        onLoginSuccess(data.user || data);
      }
    } catch (err) {
      setErrorMessage(err.message || 'Login failed. Please check your credentials.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: colors.background }]}>
      <StatusBar
        barStyle={isDark ? 'light-content' : 'dark-content'}
        backgroundColor={colors.background}
        translucent={false}
      />
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.keyboardView}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
        >
          {/* Top Theme Toggle Header */}
          <View style={styles.topBar}>
            <TouchableOpacity
              onPress={toggleTheme}
              style={[
                styles.themeButton,
                {
                  backgroundColor: isDark ? colors.surfaceSecondary : colors.surface,
                  borderColor: colors.border,
                },
              ]}
              activeOpacity={0.7}
            >
              <MaterialCommunityIcons
                name={isDark ? 'weather-sunny' : 'weather-night'}
                size={20}
                color={isDark ? '#fbbf24' : '#64748b'}
              />
            </TouchableOpacity>
          </View>

          {/* Main Login Card */}
          <View style={styles.centerContainer}>
            <AppCard style={styles.card}>
              {/* Brand Header */}
              <View style={styles.brandHeader}>
                <LuxportiaLogo layout="stacked" size="lg" showSubtitle={true} style={{ marginBottom: 16 }} />

                <Text style={[styles.title, { color: colors.text }]}>
                  Sign In
                </Text>
              </View>

              {/* Error Message Box */}
              {errorMessage ? (
                <View
                  style={[
                    styles.errorBox,
                    {
                      backgroundColor: isDark ? 'rgba(239, 68, 68, 0.12)' : colors.errorLight,
                      borderColor: isDark ? 'rgba(239, 68, 68, 0.3)' : '#fecaca',
                    },
                  ]}
                >
                  <MaterialCommunityIcons
                    name="alert-circle-outline"
                    size={18}
                    color={colors.error}
                    style={styles.errorIcon}
                  />
                  <Text style={[styles.errorBoxText, { color: colors.error }]}>
                    {errorMessage}
                  </Text>
                </View>
              ) : null}

              {/* Input Fields */}
              <AppTextInput
                label="Work Email Address"
                placeholder="e.g. name@company.com"
                icon="email-outline"
                value={email}
                onChangeText={setEmail}
                keyboardType="email-address"
                autoCapitalize="none"
              />

              <AppTextInput
                label="Password"
                placeholder="Enter your account password"
                icon="lock-outline"
                value={password}
                onChangeText={setPassword}
                secureTextEntry
              />

              {/* Sign In Button */}
              <AppButton
                title="Sign In"
                onPress={handleLogin}
                loading={loading}
                size="large"
                style={styles.loginButton}
              />
            </AppCard>

            <Text style={[styles.footerText, { color: colors.textTertiary }]}>
              Enterprise Sourcing & Procurement Management System
            </Text>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
  },
  keyboardView: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    padding: 16,
    justifyContent: 'space-between',
  },
  topBar: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    marginBottom: 8,
  },
  themeButton: {
    width: 40,
    height: 40,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  centerContainer: {
    flex: 1,
    justifyContent: 'center',
    maxWidth: 420,
    width: '100%',
    alignSelf: 'center',
  },
  card: {
    padding: 24,
    borderRadius: 20,
  },
  brandHeader: {
    alignItems: 'center',
    marginBottom: 20,
  },
  tagBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 20,
    borderWidth: 1,
    marginBottom: 12,
  },
  tagText: {
    fontSize: 11,
    fontWeight: '600',
  },
  title: {
    fontSize: 22,
    fontWeight: '700',
    marginBottom: 4,
  },
  subtitle: {
    fontSize: 12,
    textAlign: 'center',
    lineHeight: 16,
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    borderRadius: 10,
    borderWidth: 1,
    marginBottom: 16,
  },
  errorIcon: {
    marginRight: 8,
  },
  errorBoxText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '500',
  },
  loginButton: {
    marginTop: 8,
  },
  footerText: {
    textAlign: 'center',
    fontSize: 11,
    marginTop: 20,
  },
});
