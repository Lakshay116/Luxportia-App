import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Linking } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import AppCard from '../../common/components/AppCard';
import AppStatusBadge from '../../common/components/AppStatusBadge';
import { formatAddress } from '../../utils/addressHelper';

export default function CustomerCard({
  customer,
  onEdit = () => {},
}) {
  const { colors, isDark } = useAppTheme();

  const customerCode = customer?.CustomerCode || `CUST-${String(customer?.CustomerId || customer?.id || '000').padStart(4, '0')}`;
  const customerName = customer?.CustomerName || 'Unnamed Client';
  const customerType = customer?.CustomerType || 'B2B Client';
  const contactPerson = customer?.ContactPerson || '—';
  const phone = customer?.Phone || '—';
  const email = customer?.Email || '—';
  const gstin = customer?.GSTIN || '';
  const address = formatAddress(customer?.Address || customer?.BillingAddress);
  const discount = customer?.CustomerDiscountPercent ? Number(customer.CustomerDiscountPercent) : 0;
  
  // Resolve creator full name if enriched, or fallback gracefully
  const createdBy = customer?.CreatedByName || customer?.CreatedBy || 'Admin';

  // Format creation and onboarding dates if available
  const formattedDate = customer?.CreatedDate
    ? new Date(customer.CreatedDate).toLocaleDateString('en-GB', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      })
    : null;

  const formattedOnboardingDate = customer?.DateOfOnboarding
    ? new Date(customer.DateOfOnboarding).toLocaleDateString('en-GB', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      })
    : null;

  const handleCall = () => {
    if (phone && phone !== '—') {
      Linking.openURL(`tel:${phone}`);
    }
  };

  const handleEmail = () => {
    if (email && email !== '—') {
      Linking.openURL(`mailto:${email}`);
    }
  };

  return (
    <TouchableOpacity
      activeOpacity={0.92}
      onPress={() => onEdit(customer)}
      style={{ marginBottom: 10 }}
    >
      <AppCard style={styles.card}>
        {/* 1. Top Section: Code + Name on Left, Type Pill & Discount on Right */}
        <View style={styles.headerRow}>
          {/* Left: Code, Name */}
          <View style={styles.headerLeft}>
            <Text style={[styles.codeText, { color: colors.text }]} numberOfLines={1}>
              {customerCode}
            </Text>
            <Text style={[styles.customerName, { color: colors.textSecondary }]} numberOfLines={1}>
              {customerName}
            </Text>
          </View>

          {/* Right: Category Pill on top, then Discount badge below */}
          <View style={styles.headerRight}>
            <AppStatusBadge label={customerType} type="info" />
            {discount > 0 ? (
              <View
                style={[
                  styles.discountBadge,
                  {
                    backgroundColor: isDark ? 'rgba(16, 185, 129, 0.15)' : '#ecfdf5',
                    borderColor: isDark ? 'rgba(16, 185, 129, 0.3)' : '#bbf7d0',
                  },
                ]}
              >
                <Text style={[styles.discountText, { color: colors.success }]}>
                  {discount}% Off
                </Text>
              </View>
            ) : null}
          </View>
        </View>

        {/* 2. Compact Grid Data Layout (No top separator line) */}
        <View style={styles.dataGrid}>
          {/* Row 1: Contact & Phone */}
          <View style={styles.gridRow}>
            <View style={styles.col}>
              <Text style={[styles.labelText, { color: colors.textTertiary }]}>Contact: </Text>
              <Text style={[styles.valueText, { color: colors.textSecondary }]} numberOfLines={1}>
                {contactPerson}
              </Text>
            </View>

            <TouchableOpacity
              style={styles.col}
              onPress={handleCall}
              disabled={phone === '—'}
              activeOpacity={0.7}
            >
              <Text style={[styles.labelText, { color: colors.textTertiary }]}>Phone: </Text>
              <Text style={[styles.valueText, { color: colors.textSecondary }]} numberOfLines={1}>
                {phone}
              </Text>
            </TouchableOpacity>
          </View>

          {/* Row 2: Email & GSTIN */}
          {(email && email !== '—') || gstin ? (
            <View style={styles.gridRow}>
              {email && email !== '—' ? (
                <TouchableOpacity
                  style={styles.col}
                  onPress={handleEmail}
                  activeOpacity={0.7}
                >
                  <Text style={[styles.labelText, { color: colors.textTertiary }]}>Email: </Text>
                  <Text style={[styles.valueText, { color: colors.textSecondary }]} numberOfLines={1}>
                    {email}
                  </Text>
                </TouchableOpacity>
              ) : <View style={styles.col} />}

              {gstin ? (
                <View style={styles.col}>
                  <Text style={[styles.labelText, { color: colors.textTertiary }]}>GSTIN: </Text>
                  <Text style={[styles.valueText, { color: colors.textSecondary }]} numberOfLines={1}>
                    {gstin}
                  </Text>
                </View>
              ) : null}
            </View>
          ) : null}

          {/* Row 3: Address (Single Truncated Line) */}
          {address ? (
            <View style={styles.addressRow}>
              <Text style={[styles.labelText, { color: colors.textTertiary }]}>Address: </Text>
              <Text style={[styles.valueText, { color: colors.textSecondary, flex: 1 }]} numberOfLines={1}>
                {address}
              </Text>
            </View>
          ) : null}
        </View>

        {/* 3. Separate Dedicated "Created By" / "Onboarded" Bottom Row */}
        <View style={[styles.footerRow, { borderTopColor: colors.border }]}>
          <Text style={[styles.footerText, { color: colors.textSecondary }]}>
            Created by: <Text style={{ color: colors.text, fontWeight: '600' }}>{createdBy}</Text>
          </Text>
          {formattedOnboardingDate ? (
            <Text style={[styles.footerText, { color: colors.textSecondary }]}>
              Onboarded: <Text style={{ color: colors.text, fontWeight: '600' }}>{formattedOnboardingDate}</Text>
            </Text>
          ) : formattedDate ? (
            <Text style={[styles.footerText, { color: colors.textTertiary }]}>
              {formattedDate}
            </Text>
          ) : null}
        </View>
      </AppCard>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingTop: 10,
    paddingBottom: 6,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 8,
  },
  headerLeft: {
    flex: 1,
    gap: 2,
  },
  codeText: {
    fontSize: 15,
    fontWeight: '800',
    letterSpacing: -0.2,
  },
  customerName: {
    fontSize: 13,
    fontWeight: '600',
    letterSpacing: -0.1,
  },
  badgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 1,
  },
  headerRight: {
    alignItems: 'flex-end',
    justifyContent: 'flex-start',
    gap: 4,
    paddingTop: 1,
  },
  discountBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    borderWidth: 1,
  },
  discountText: {
    fontSize: 11,
    fontWeight: '800',
  },
  dataGrid: {
    marginTop: 8,
    gap: 4,
  },
  gridRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  col: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
  },
  labelText: {
    fontSize: 11,
    fontWeight: '600',
  },
  valueText: {
    fontSize: 12,
    flexShrink: 1,
  },
  addressRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 1,
  },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    marginTop: 7,
    paddingTop: 5,
    paddingBottom: 2,
  },
  footerText: {
    fontSize: 10,
  },
});
