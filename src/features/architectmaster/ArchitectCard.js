import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Linking } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAppTheme } from '../../theme/ThemeContext';
import AppCard from '../../common/components/AppCard';
import AppStatusBadge from '../../common/components/AppStatusBadge';
import { parseAddressObj, formatAddress } from '../../utils/addressHelper';

export default function ArchitectCard({ architect, onEdit, onPress }) {
  const { colors, isDark } = useAppTheme();

  const handleCardPress = onEdit || onPress || (() => {});

  const code = `ARCH-${String(architect?.ArchitectId || '000').padStart(4, '0')}`;
  const name = architect?.Name || 'Unnamed Architect';
  const firm = architect?.FirmName || '';
  const phone = architect?.Phone || '';
  const email = architect?.Email || '';
  const isPortal = Boolean(architect?.IsPortalAccess);

  const addressObj = parseAddressObj(architect?.Address);
  const formattedAddr = formatAddress(addressObj);

  const handlePhonePress = () => {
    if (phone) {
      const clean = phone.replace(/[^\d+]/g, '');
      Linking.openURL(`tel:${clean}`).catch(() => {});
    }
  };

  const handleEmailPress = () => {
    if (email) {
      Linking.openURL(`mailto:${email}`).catch(() => {});
    }
  };

  return (
    <TouchableOpacity
      activeOpacity={0.92}
      onPress={() => handleCardPress(architect)}
      style={{ marginBottom: 10 }}
    >
      <AppCard style={styles.card}>
        {/* Header: Code, Name, Firm, Portal Badge */}
        <View style={styles.headerRow}>
          <View style={styles.headerLeft}>
            <Text style={[styles.codeText, { color: colors.textTertiary }]}>{code}</Text>
            <Text style={[styles.nameText, { color: colors.text }]} numberOfLines={1}>
              {name}
            </Text>
            {firm ? (
              <Text style={[styles.firmText, { color: colors.textSecondary }]} numberOfLines={1}>
                {firm}
              </Text>
            ) : null}
          </View>

          <AppStatusBadge
            label={isPortal ? 'Portal Active' : 'Portal Off'}
            type={isPortal ? 'success' : 'neutral'}
          />
        </View>

        {/* Contacts Grid */}
        <View style={styles.dataGrid}>
          {phone ? (
            <TouchableOpacity
              onPress={handlePhonePress}
              activeOpacity={0.7}
              style={styles.contactRow}
            >
              <MaterialCommunityIcons name="phone-outline" size={15} color={colors.primary} />
              <Text style={[styles.contactText, { color: colors.text }]}>{phone}</Text>
            </TouchableOpacity>
          ) : null}

          {email ? (
            <TouchableOpacity
              onPress={handleEmailPress}
              activeOpacity={0.7}
              style={[styles.contactRow, { marginTop: phone ? 4 : 0 }]}
            >
              <MaterialCommunityIcons name="email-outline" size={15} color={colors.primary} />
              <Text style={[styles.contactText, { color: colors.text }]} numberOfLines={1}>
                {email}
              </Text>
            </TouchableOpacity>
          ) : null}

          {/* Address Line */}
          {formattedAddr ? (
            <View style={[styles.contactRow, { marginTop: 6 }]}>
              <MaterialCommunityIcons name="map-marker-outline" size={15} color={colors.textTertiary} />
              <Text style={[styles.addressText, { color: colors.textSecondary }]} numberOfLines={2}>
                {formattedAddr}
              </Text>
            </View>
          ) : null}
        </View>
      </AppCard>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 12,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  headerLeft: {
    flex: 1,
    marginRight: 8,
  },
  codeText: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  nameText: {
    fontSize: 15,
    fontWeight: '700',
    marginTop: 1,
  },
  firmText: {
    fontSize: 12,
    marginTop: 1,
  },
  dataGrid: {
    borderTopWidth: 1,
    borderTopColor: 'rgba(150, 150, 150, 0.1)',
    paddingTop: 8,
  },
  contactRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  contactText: {
    fontSize: 12,
    fontWeight: '500',
  },
  addressText: {
    fontSize: 12,
    flex: 1,
  },
});
