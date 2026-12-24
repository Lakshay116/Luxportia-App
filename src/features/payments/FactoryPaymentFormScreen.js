import React, { useState, useEffect, useLayoutEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme } from '../../theme/ThemeContext';
import AppTextInput from '../../common/components/AppTextInput';
import AppDropdownInput from '../../common/components/AppDropdownInput';
import AppAttachmentInput from '../../common/components/AppAttachmentInput';
import AppCard from '../../common/components/AppCard';
import { showToast, showConfirm } from '../../common/components';
import paymentService from '../../api/paymentService';
import currencyService from '../../api/currencyService';
import { formatAmountWithCurrency, getCurrencySymbol } from '../../utils/currencyHelper';

const PAYMENT_MODES = [
  'Bank Remittance / TT',
  'Bank Transfer',
  'NEFT',
  'RTGS',
  'Cash',
  'Cheque',
  'UPI',
];

const CURRENCY_OPTIONS = [
  { label: 'CNY (¥)', value: 'CNY' },
  { label: 'INR (₹)', value: 'INR' },
  { label: 'USD ($)', value: 'USD' },
  { label: 'EUR (€)', value: 'EUR' },
];

/**
 * Mobile Factory Payment & Forex Remittance Form Screen
 * Supports both creating new remittance and view-only inspection with header delete action.
 * Exact 1:1 Parity with Web ERP CreatePaymentFormView (paymentType='FACTORY').
 */
export default function FactoryPaymentFormScreen({ route, navigation }) {
  const { colors, isDark } = useAppTheme();
  const insets = useSafeAreaInsets();

  const selectedOrders = route.params?.selectedOrders || [];
  const paymentRecord = route.params?.payment || null;
  const isViewOnly = Boolean(route.params?.isViewOnly || paymentRecord);

  const [currencies, setCurrencies] = useState([]);
  const [submitting, setSubmitting] = useState(false);

  // Form State
  const todayStr = new Date().toISOString().split('T')[0];
  const [paymentDate, setPaymentDate] = useState(() => {
    if (paymentRecord?.PaymentDate) {
      return String(paymentRecord.PaymentDate).split('T')[0];
    }
    return todayStr;
  });

  const [paymentMode, setPaymentMode] = useState(() => paymentRecord?.PaymentMode || '');
  const [accountType, setAccountType] = useState(() => {
    if (paymentRecord?.AccountType) return paymentRecord.AccountType;
    if (paymentRecord?.PaymentMode) {
      return String(paymentRecord.PaymentMode).trim().toLowerCase() === 'cash' ? 'Cash' : 'Bank';
    }
    return '';
  });

  const initialBaseCurr = useMemo(() => {
    if (paymentRecord?.Currency) return paymentRecord.Currency;
    return 'CNY';
  }, [paymentRecord]);

  const [currency, setCurrency] = useState(initialBaseCurr);
  const [exchangeRate, setExchangeRate] = useState(() => {
    if (paymentRecord?.ExchangeRate) {
      return String(paymentRecord.ExchangeRate);
    }
    return '1.0000';
  });
  const [receiptUrl, setReceiptUrl] = useState(() => paymentRecord?.ReceiptURL || '');
  const [errors, setErrors] = useState({});

  // Allocation rows state
  const [allocationItems, setAllocationItems] = useState(() => {
    if (paymentRecord) {
      return [
        {
          key: paymentRecord.PaymentId || 'pay-fac-1',
          OrderId: paymentRecord.OrderId,
          FactoryId: paymentRecord.FactoryId || null,
          CustomerId: paymentRecord.CustomerId || null,
          OrderCode: paymentRecord.OrderCode || (paymentRecord.OrderId ? `SO-${paymentRecord.OrderId}` : '—'),
          FactoryName: paymentRecord.Factory?.FactoryName || '—',
          CustomerName: paymentRecord.Customer?.CustomerName || '—',
          TotalAmount: Number(paymentRecord.Amount || 0),
          BalanceDue: 0,
          payValue: String(paymentRecord.Amount || 0),
          reference: paymentRecord.PaymentReference || '—',
          remarks: paymentRecord.Remarks || '',
        },
      ];
    }
    return selectedOrders.map((ord) => {
      const rawBal =
        ord.RemainingPayable !== undefined && ord.RemainingPayable !== null
          ? Number(ord.RemainingPayable)
          : Number(ord.TotalAmount || 0);
      const baseBal = Math.max(0, rawBal);
      return {
        key: ord.key || (ord.FactoryId ? `${ord.OrderId}_${ord.FactoryId}` : ord.OrderId),
        OrderId: ord.OrderId,
        FactoryId: ord.FactoryId || null,
        CustomerId: ord.CustomerId || null,
        OrderCode: ord.OrderCode || `SO-${ord.OrderId}`,
        FactoryName: ord.FactoryName || '—',
        CustomerName: ord.CustomerName || '—',
        TotalAmount: Number(ord.TotalAmount || 0),
        BalanceDue: baseBal,
        payValue: '',
        reference: '',
        remarks: '',
      };
    });
  });

  // Fetch active currencies
  useEffect(() => {
    currencyService
      .getAllActive()
      .then((res) => {
        const list = Array.isArray(res) ? res : res?.data || [];
        setCurrencies(list);
      })
      .catch((err) => {
        console.warn('Currency load warning:', err.message);
      });
  }, []);

  // Handle Delete with Confirmation Modal
  const handleDelete = useCallback(() => {
    if (!paymentRecord?.PaymentId) return;

    showConfirm.delete({
      title: 'Delete Remittance Voucher',
      message: 'Are you sure you want to delete this payment record? The order balance will be automatically restored.',
      confirmText: 'Delete',
      onConfirm: async () => {
        try {
          await paymentService.delete(paymentRecord.PaymentId);
          showToast.success('Factory remittance deleted successfully!');
          navigation.goBack();
        } catch (err) {
          showToast.error(err.message || 'Failed to delete remittance');
        }
      },
    });
  }, [paymentRecord, navigation]);

  // Header Title & Top-Right Delete Action
  useLayoutEffect(() => {
    navigation.setOptions({
      title: isViewOnly
        ? (paymentRecord?.PaymentCode || 'View Factory Payment')
        : 'Record Remittance',
      headerRight: () =>
        isViewOnly && paymentRecord?.PaymentId ? (
          <TouchableOpacity
            onPress={handleDelete}
            style={styles.headerDeleteBtn}
            activeOpacity={0.7}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <MaterialCommunityIcons name="trash-can-outline" size={22} color="#ef4444" />
          </TouchableOpacity>
        ) : null,
    });
  }, [navigation, isViewOnly, paymentRecord, handleDelete]);

  // Currency symbol
  const currencySymbol = useMemo(() => {
    return getCurrencySymbol(currency);
  }, [currency]);

  // Handle currency change with rate multiplier
  const handleCurrencyChange = (newCurr) => {
    if (isViewOnly) return;
    setCurrency(newCurr);
    let newRate = 1.0;
    if (newCurr === initialBaseCurr) {
      newRate = 1.0;
    } else if (initialBaseCurr === 'CNY' && newCurr === 'INR') {
      newRate = 12.15;
    } else if (initialBaseCurr === 'USD' && newCurr === 'INR') {
      newRate = 86.5;
    } else if (initialBaseCurr === 'EUR' && newCurr === 'INR') {
      newRate = 92.0;
    }
    setExchangeRate(newRate.toFixed(4));
    if (errors.currency) setErrors((prev) => ({ ...prev, currency: null }));
    if (errors.exchangeRate) setErrors((prev) => ({ ...prev, exchangeRate: null }));
  };

  // Live total paying amount
  const totalPayingAmount = useMemo(() => {
    if (paymentRecord?.Amount) {
      return Number(paymentRecord.Amount || 0);
    }
    return allocationItems.reduce((sum, it) => sum + (parseFloat(it.payValue) || 0), 0);
  }, [paymentRecord, allocationItems]);

  const entityTitle = useMemo(() => {
    if (paymentRecord?.Factory?.FactoryName) {
      return paymentRecord.Factory.FactoryName;
    }
    return selectedOrders[0]?.FactoryName || 'Factory / Supplier';
  }, [paymentRecord, selectedOrders]);

  // Submit Handler for Create Mode
  const handleSubmitPayment = async () => {
    if (isViewOnly) return;

    const errs = {};
    if (!paymentDate?.trim()) {
      errs.paymentDate = 'Please select a Payment Date';
    }
    if (!paymentMode) {
      errs.paymentMode = 'Please select a Payment Mode';
    }
    if (!accountType) {
      errs.accountType = 'Please select an Account Type';
    }
    if (!currency) {
      errs.currency = 'Please select a Currency';
    }
    const parsedRate = parseFloat(exchangeRate);
    if (!exchangeRate || isNaN(parsedRate) || parsedRate <= 0) {
      errs.exchangeRate = 'Please enter a valid Exchange Rate';
    }

    const rateMult = parsedRate || 1.0;

    for (let i = 0; i < allocationItems.length; i++) {
      const it = allocationItems[i];
      const val = parseFloat(it.payValue || 0);
      const maxPayable = Math.round(it.BalanceDue * rateMult * 100) / 100;

      if (!it.payValue || isNaN(val) || val <= 0) {
        errs[`payValue_${i}`] = 'Please enter an amount to be remitted';
      } else if (val > maxPayable + 0.05) {
        errs[`payValue_${i}`] = `Amount exceeds balance due (${formatAmountWithCurrency(maxPayable, currency)})`;
      }
    }

    if (Object.keys(errs).length > 0) {
      setErrors(errs);
      return;
    }
    setErrors({});

    const itemsPayload = selectedOrders.map((ord, idx) => {
      const alloc = allocationItems[idx] || {};
      return {
        OrderId: ord.OrderId,
        FactoryId: ord.FactoryId || null,
        CustomerId: ord.CustomerId || null,
        Amount: parseFloat(alloc.payValue || 0),
        PaymentReference: alloc.reference?.trim() || paymentMode || 'Remittance',
        Remarks: alloc.remarks?.trim() || null,
        ReceiptURL: receiptUrl || null,
      };
    });

    const matchedCurr = currencies.find((c) => c.CurrencyCode === currency);

    const payload = {
      PaymentType: 'FACTORY',
      PaymentDate: paymentDate || todayStr,
      PaymentMode: paymentMode,
      AccountType: accountType,
      CurrencyId: matchedCurr?.CurrencyId || null,
      Currency: currency,
      ExchangeRate: rateMult,
      ReceiptURL: receiptUrl || null,
      items: itemsPayload,
    };

    setSubmitting(true);
    try {
      await paymentService.createBulkPayment(payload);
      showToast.success('Factory remittance voucher recorded successfully!');
      navigation.navigate('FactoryPaymentsList');
    } catch (err) {
      console.warn('Payment recording error:', err);
      showToast.error(err.message || 'Failed to record factory remittance');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          {
            paddingBottom: isViewOnly
              ? Math.max(insets.bottom, 16) + 24
              : Math.max(insets.bottom, 16) + 80,
          },
        ]}
        showsVerticalScrollIndicator={false}
      >
        {/* 1. Subtitle Banner */}
        <View
          style={[
            styles.subtitleBanner,
            {
              backgroundColor: isDark ? colors.surface : '#ffffff',
              borderBottomColor: colors.border,
            },
          ]}
        >
          <Text style={[styles.subtitleText, { color: colors.textSecondary }]}>
            {isViewOnly
              ? 'Review factory remittance details.'
              : 'Record factory payment remittance vouchers with forex conversion.'}
          </Text>
        </View>

        {/* 2. Top Summary Card */}
        <AppCard style={styles.summaryCard}>
          <View style={styles.summaryLeft}>
            <Text style={[styles.summaryCustomerName, { color: colors.text }]} numberOfLines={1}>
              {entityTitle}
            </Text>
            <Text style={[styles.summaryOrdersCount, { color: colors.textSecondary }]}>
              {isViewOnly
                ? `Remittance: ${paymentRecord?.PaymentCode || 'PV'}`
                : `Supplier Account • ${selectedOrders.length} ${selectedOrders.length === 1 ? 'Order' : 'Orders'}`}
            </Text>
          </View>

          <View style={styles.summaryRight}>
            <Text style={[styles.summaryTotalLabel, { color: colors.textTertiary }]}>TOTAL REMITTING</Text>
            <Text style={[styles.summaryTotalValue, { color: colors.text }]}>
              {formatAmountWithCurrency(totalPayingAmount, currency)}
            </Text>
          </View>
        </AppCard>

        {/* 3. Global Remittance Details Form Card */}
        <AppCard style={styles.formCard}>
          <Text style={[styles.sectionTitle, { color: colors.text }]}>REMITTANCE DETAILS</Text>

          {/* Payment Date */}
          <AppTextInput
            label="Payment Date *"
            value={paymentDate}
            onChangeText={(val) => {
              if (isViewOnly) return;
              setPaymentDate(val);
              if (errors.paymentDate) setErrors((prev) => ({ ...prev, paymentDate: null }));
            }}
            error={errors.paymentDate}
            placeholder="YYYY-MM-DD"
            icon="calendar"
            disabled={isViewOnly}
            editable={!isViewOnly}
          />

          {/* Payment Mode */}
          <AppDropdownInput
            label="Payment Mode *"
            value={paymentMode}
            onSelect={(val) => {
              if (isViewOnly) return;
              setPaymentMode(val);
              setAccountType(String(val || '').trim().toLowerCase() === 'cash' ? 'Cash' : 'Bank');
              if (errors.paymentMode || errors.accountType) {
                setErrors((prev) => ({ ...prev, paymentMode: null, accountType: null }));
              }
            }}
            error={errors.paymentMode}
            options={PAYMENT_MODES}
            placeholder="Select Mode"
            disabled={isViewOnly}
          />

          <AppDropdownInput
            label="Account Type *"
            value={accountType}
            onSelect={(val) => {
              if (isViewOnly) return;
              setAccountType(val);
              if (errors.accountType) setErrors((prev) => ({ ...prev, accountType: null }));
            }}
            error={errors.accountType}
            options={['Cash', 'Bank']}
            searchable={false}
            placeholder="Select Account Type"
            disabled={isViewOnly}
          />

          {/* Currency Dropdown (Locked to RMB/CNY for Factory Payments) */}
          <AppDropdownInput
            label="Remittance Currency *"
            value={currency}
            onSelect={handleCurrencyChange}
            error={errors.currency}
            options={CURRENCY_OPTIONS}
            placeholder="Select Currency"
            disabled={true}
          />

          {/* Exchange Rate */}
          <AppTextInput
            label={`Exchange Rate * (Base: ${initialBaseCurr})`}
            value={exchangeRate}
            onChangeText={(val) => {
              if (isViewOnly) return;
              setExchangeRate(val);
              if (errors.exchangeRate) setErrors((prev) => ({ ...prev, exchangeRate: null }));
            }}
            error={errors.exchangeRate}
            placeholder="1.0000"
            keyboardType="numeric"
            icon="swap-horizontal"
            disabled={isViewOnly}
            editable={!isViewOnly}
          />

          {/* Receipt Attachment Upload */}
          <AppAttachmentInput
            label="Remittance Advice / Receipt"
            value={receiptUrl}
            onChange={setReceiptUrl}
            buttonText="Upload TT Advice"
            folder="attachments"
            disabled={isViewOnly}
          />
        </AppCard>

        {/* 4. Order Allocations Breakdown */}
        <View style={styles.allocationsHeaderRow}>
          <Text style={[styles.sectionTitle, { color: colors.text, marginBottom: 0 }]}>
            ORDER ALLOCATIONS ({allocationItems.length})
          </Text>
        </View>

        {allocationItems.map((item, idx) => (
          <AppCard key={`alloc-fac-${item.key || idx}`} style={styles.allocCard}>
            <View style={styles.allocHeader}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.allocOrderCode, { color: colors.text }]}>{item.OrderCode}</Text>
                <Text style={[styles.allocCustomer, { color: colors.textSecondary }]}>
                  {item.FactoryName}
                  {item.CustomerName && item.CustomerName !== '—' ? ` (${item.CustomerName})` : ''}
                </Text>
              </View>

              <View style={styles.allocBalWrap}>
                <Text style={[styles.allocBalLabel, { color: colors.textTertiary }]}>
                  {isViewOnly ? 'AMOUNT' : 'BALANCE DUE'}
                </Text>
                <Text style={[styles.allocBalVal, { color: isViewOnly ? colors.primary : '#ef4444' }]}>
                  {formatAmountWithCurrency(isViewOnly ? Number(item.payValue || 0) : item.BalanceDue, currency)}
                </Text>
              </View>
            </View>

            {/* Editable or View-Only Amount */}
            <AppTextInput
              label={`Amount ${isViewOnly ? 'Remitted' : 'to be Remitted'} (${currencySymbol}) *`}
              value={item.payValue}
              onChangeText={(val) => {
                if (isViewOnly) return;
                setAllocationItems((prev) =>
                  prev.map((it, i) => (i === idx ? { ...it, payValue: val } : it))
                );
                if (errors[`payValue_${idx}`]) {
                  setErrors((prev) => ({ ...prev, [`payValue_${idx}`]: null }));
                }
              }}
              error={errors[`payValue_${idx}`]}
              placeholder="0.00"
              keyboardType="numeric"
              icon="cash"
              disabled={isViewOnly}
              editable={!isViewOnly}
            />

            {/* Payment Reference */}
            <AppTextInput
              label="Remittance Reference / UTR"
              value={item.reference}
              onChangeText={(val) => {
                if (isViewOnly) return;
                setAllocationItems((prev) =>
                  prev.map((it, i) => (i === idx ? { ...it, reference: val } : it))
                );
              }}
              placeholder="Enter UTR / Ref No."
              icon="tag-outline"
              disabled={isViewOnly}
              editable={!isViewOnly}
            />

            {/* Remarks */}
            <AppTextInput
              label="Remarks"
              value={item.remarks}
              onChangeText={(val) => {
                if (isViewOnly) return;
                setAllocationItems((prev) =>
                  prev.map((it, i) => (i === idx ? { ...it, remarks: val } : it))
                );
              }}
              placeholder="Remittance remarks..."
              icon="note-text-outline"
              disabled={isViewOnly}
              editable={!isViewOnly}
            />
          </AppCard>
        ))}
      </ScrollView>

      {/* 5. Fixed Bottom Action Dock (Only rendered in create mode) */}
      {!isViewOnly && (
        <View
          style={[
            styles.bottomDock,
            {
              backgroundColor: isDark ? colors.surface : '#ffffff',
              borderTopColor: colors.border,
              paddingBottom: Math.max(insets.bottom, 12),
            },
          ]}
        >
          <TouchableOpacity
            onPress={() => navigation.goBack()}
            disabled={submitting}
            style={[styles.cancelBtn, { borderColor: colors.border }]}
            activeOpacity={0.8}
          >
            <Text style={[styles.cancelBtnText, { color: colors.textSecondary }]}>Cancel</Text>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={handleSubmitPayment}
            disabled={submitting}
            style={[styles.submitBtn, { backgroundColor: '#4f46e5' }]}
            activeOpacity={0.8}
          >
            {submitting ? (
              <ActivityIndicator size="small" color="#ffffff" />
            ) : (
              <>
                <MaterialCommunityIcons name="check-circle-outline" size={16} color="#ffffff" />
                <Text style={styles.submitBtnText}>Submit Remittance</Text>
              </>
            )}
          </TouchableOpacity>
        </View>
      )}
    </View>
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
    padding: 14,
    gap: 12,
  },
  subtitleBanner: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 8,
    borderBottomWidth: 1,
  },
  subtitleText: {
    fontSize: 12,
  },
  summaryCard: {
    padding: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  summaryLeft: {
    flex: 1,
    marginRight: 12,
  },
  summaryCustomerName: {
    fontSize: 15,
    fontWeight: '700',
    marginBottom: 2,
  },
  summaryOrdersCount: {
    fontSize: 11,
  },
  summaryRight: {
    alignItems: 'flex-end',
  },
  summaryTotalLabel: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.8,
  },
  summaryTotalValue: {
    fontSize: 18,
    fontWeight: '800',
  },
  formCard: {
    padding: 14,
  },
  sectionTitle: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.8,
    marginBottom: 12,
  },
  allocationsHeaderRow: {
    marginTop: 4,
  },
  allocCard: {
    padding: 14,
  },
  allocHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 12,
    paddingBottom: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(150, 150, 150, 0.2)',
  },
  allocOrderCode: {
    fontSize: 14,
    fontWeight: '700',
  },
  allocCustomer: {
    fontSize: 12,
    marginTop: 2,
  },
  allocBalWrap: {
    alignItems: 'flex-end',
  },
  allocBalLabel: {
    fontSize: 9,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  allocBalVal: {
    fontSize: 14,
    fontWeight: '700',
    marginTop: 1,
  },
  bottomDock: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 10,
    paddingHorizontal: 16,
    paddingTop: 12,
    borderTopWidth: 1,
  },
  cancelBtn: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 8,
    borderWidth: 1,
  },
  cancelBtnText: {
    fontSize: 13,
    fontWeight: '600',
  },
  submitBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 8,
  },
  submitBtnText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '700',
  },
});
