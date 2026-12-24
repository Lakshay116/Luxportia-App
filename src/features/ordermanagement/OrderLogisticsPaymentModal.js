import React, { useState, useEffect, useMemo } from 'react';
import {
  Modal,
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme } from '../../theme/ThemeContext';
import AppTextInput from '../../common/components/AppTextInput';
import AppDropdownInput from '../../common/components/AppDropdownInput';
import AppAttachmentInput from '../../common/components/AppAttachmentInput';
import AppButton from '../../common/components/AppButton';
import { showToast, showConfirm } from '../../common/components';
import paymentService from '../../api/paymentService';
import currencyService from '../../api/currencyService';
import { getCurrencySymbol } from '../../utils/currencyHelper';

const ACCOUNT_TYPES = [
  { label: 'Cash', value: 'Cash' },
  { label: 'Bank', value: 'Bank' },
];

const LOGISTICS_PAYMENT_MODES = [
  'Bank Transfer',
  'NEFT',
  'Bank Remittance',
  'Cash',
  'Cheque',
  'UPI',
];

/**
 * Mobile Order Logistics Payment Bottom-Sheet Modal
 * 1:1 visual & behavioral parity with OrderPaymentModal (FP-61) & Web OrderLogisticsPaymentForm
 */
export default function OrderLogisticsPaymentModal({
  visible = false,
  onClose = () => {},
  order = null,
  initialPayment = null,
  isViewOnly = false,
  onSuccess = () => {},
  onDeleteSuccess = () => {},
}) {
  const { colors, isDark } = useAppTheme();
  const insets = useSafeAreaInsets();
  const curSym = getCurrencySymbol('CNY');

  const [currencies, setCurrencies] = useState([]);
  const [submitting, setSubmitting] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [errors, setErrors] = useState({});

  const [reconciling, setReconciling] = useState(false);
  const [reconcileResult, setReconcileResult] = useState(null);

  const [paymentDate, setPaymentDate] = useState(new Date().toISOString().split('T')[0]);
  const [paymentMode, setPaymentMode] = useState('');
  const [accountType, setAccountType] = useState('');
  const [exchangeRate, setExchangeRate] = useState('14.1300');
  const [amount, setAmount] = useState('');
  const [paymentReference, setPaymentReference] = useState('');
  const [receiptUrl, setReceiptUrl] = useState('');
  const [remarks, setRemarks] = useState('');

  const orderCode =
    order?.OrderCode ||
    initialPayment?.OrderCode ||
    (order?.OrderId ? `SO-${String(order.OrderId).padStart(3, '0')}` : 'SO');

  useEffect(() => {
    if (!visible) return;
    currencyService
      .getAll()
      .then((res) => {
        const list = Array.isArray(res) ? res : res?.data || [];
        setCurrencies(list);
      })
      .catch(() => {});
  }, [visible]);

  useEffect(() => {
    if (!visible) return;
    if (initialPayment) {
      setPaymentDate(
        initialPayment.PaymentDate
          ? String(initialPayment.PaymentDate).split('T')[0]
          : new Date().toISOString().split('T')[0]
      );
      setPaymentMode(initialPayment.PaymentMode || '');
      setAccountType(initialPayment.AccountType || 'Bank');
      setExchangeRate(
        initialPayment.ExchangeRate !== undefined && initialPayment.ExchangeRate !== null
          ? Number(initialPayment.ExchangeRate).toFixed(4)
          : '14.1300'
      );
      setAmount(
        initialPayment.Amount !== undefined && initialPayment.Amount !== null
          ? String(initialPayment.Amount)
          : ''
      );
      setPaymentReference(initialPayment.PaymentReference || '');
      setReceiptUrl(initialPayment.ReceiptURL || '');
      setRemarks(initialPayment.Remarks || '');
      setReconcileResult(initialPayment.ReconciledData || null);
      setReconciling(false);
      setErrors({});
    } else {
      const orderExchNum = Number(order?.ExchangeRate || 0);
      setPaymentDate(new Date().toISOString().split('T')[0]);
      setPaymentMode('');
      setAccountType('');
      setExchangeRate(orderExchNum > 0 ? orderExchNum.toFixed(4) : '14.1300');
      setAmount('');
      setPaymentReference('');
      setReceiptUrl('');
      setRemarks(`Logistics payment for Order ${orderCode}`);
      setReconcileResult(null);
      setReconciling(false);
      setErrors({});
    }
  }, [visible, initialPayment, order?.ExchangeRate, orderCode]);

  const isCashMode = String(paymentMode || '').toUpperCase() === 'CASH';
  const numAmount = parseFloat(amount) || 0;
  const numExRate = parseFloat(exchangeRate) || 0;
  const eqInr = numAmount * (numExRate > 0 ? numExRate : 1);

  const receiptAmount = useMemo(() => {
    return reconcileResult?.amount !== undefined &&
      reconcileResult?.amount !== null &&
      !isNaN(Number(reconcileResult.amount))
      ? Number(reconcileResult.amount)
      : null;
  }, [reconcileResult]);

  const amountDiff = useMemo(() => {
    if (receiptAmount === null) return null;
    return Math.round((receiptAmount - numAmount) * 100) / 100;
  }, [receiptAmount, numAmount]);

  const isAmountMismatch = useMemo(() => {
    if (receiptAmount === null) return false;
    return amountDiff < -50.0 || amountDiff > 0.05;
  }, [receiptAmount, amountDiff]);

  const isDateMismatch = useMemo(() => {
    if (!reconcileResult?.paymentDate || !paymentDate) return false;
    return String(reconcileResult.paymentDate).slice(0, 10) !== String(paymentDate).slice(0, 10);
  }, [reconcileResult?.paymentDate, paymentDate]);

  const handleReceiptChange = async (url) => {
    setReceiptUrl(url);
    if (errors.receipt) setErrors((prev) => ({ ...prev, receipt: null }));
    if (!url) {
      setReconcileResult(null);
      return;
    }

    setReconciling(true);
    try {
      const aiData = await paymentService.reconcileReceipt(url);
      if (aiData) {
        const rawAmount =
          aiData?.amount !== undefined && aiData?.amount !== null && !isNaN(Number(aiData.amount))
            ? Number(aiData.amount)
            : null;
        const extractedDate = aiData?.paymentDate ? String(aiData.paymentDate).trim() : null;
        const extractedRef = aiData?.reference ? String(aiData.reference).trim() : null;

        setReconcileResult({
          amount: rawAmount,
          paymentDate: extractedDate,
          reference: extractedRef,
          currency: aiData?.currency,
        });

        if (extractedRef) setPaymentReference(extractedRef);
        if (rawAmount !== null && !amount) setAmount(String(rawAmount));
        if (extractedDate) setPaymentDate(extractedDate);
        showToast.success('Receipt verified with AI!');
      }
    } catch (err) {
      console.warn('AI receipt reconciliation error:', err);
    } finally {
      setReconciling(false);
    }
  };

  const handleDelete = () => {
    if (!initialPayment?.PaymentId) return;
    const voucherCode = `LP-${initialPayment.PaymentId}`;
    showConfirm.delete({
      title: 'Delete Logistics Payment',
      message: `Are you sure you want to delete "${voucherCode}"? This will also update the cash flow ledger.`,
      confirmText: 'Delete',
      onConfirm: async () => {
        setDeleting(true);
        try {
          await paymentService.delete(initialPayment.PaymentId);
          showToast.success('Logistics payment deleted successfully!');
          onDeleteSuccess();
          onClose();
        } catch (err) {
          showToast.error(err?.message || 'Failed to delete logistics payment');
        } finally {
          setDeleting(false);
        }
      },
    });
  };

  const handleSubmit = async () => {
    if (isViewOnly) return;
    const newErrors = {};
    if (!paymentDate) newErrors.paymentDate = 'Payment date is required';
    if (!paymentMode) newErrors.paymentMode = 'Select payment mode';
    if (!accountType) newErrors.accountType = 'Select account type';
    if (!numExRate || numExRate <= 0) newErrors.exchangeRate = 'Enter valid exchange rate';
    if (!numAmount || numAmount <= 0) newErrors.amount = 'Enter valid amount';
    if (!paymentReference.trim()) newErrors.paymentReference = 'Enter payment reference';
    if (!isCashMode && !receiptUrl) newErrors.receipt = 'Attachment is mandatory for non-cash payments';

    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors);
      showToast.error('Please fill all required fields');
      return;
    }
    if (isAmountMismatch) {
      showToast.error('Receipt amount does not match entered payment amount.');
      return;
    }
    if (isDateMismatch) {
      showToast.error(`Receipt date (${reconcileResult.paymentDate}) does not match payment date (${paymentDate}).`);
      return;
    }

    setSubmitting(true);
    try {
      const cnyObj = currencies.find((c) => c.CurrencyCode === 'CNY');
      const payload = {
        PaymentType: 'LOGISTICS',
        FactoryPaymentType: 'Logistics',
        PaymentDate: paymentDate,
        PaymentMode: paymentMode,
        AccountType: accountType,
        CurrencyId: cnyObj ? cnyObj.CurrencyId : null,
        Currency: 'CNY',
        ExchangeRate: numExRate,
        ReceiptURL: receiptUrl || null,
        items: [
          {
            OrderId: order?.OrderId,
            FactoryId: null,
            CustomerId: order?.CustomerId || null,
            Amount: Math.round(numAmount * 100) / 100,
            PaymentReference: paymentReference.trim(),
            Remarks: remarks.trim() || `Logistics payment for Order ${orderCode}`,
            ReceiptURL: receiptUrl || null,
            FactoryPaymentType: 'Logistics',
          },
        ],
      };

      const res = await paymentService.create(payload);
      const createdList = Array.isArray(res?.data) ? res.data : res?.data ? [res.data] : [];
      createdList.forEach((rec) => {
        if (rec?.PaymentId && rec?.ReceiptURL) {
          paymentService.reconcile(rec.PaymentId).catch(() => {});
        }
      });

      showToast.success('Logistics payment recorded successfully!');
      onSuccess();
      onClose();
    } catch (err) {
      showToast.error(err?.response?.data?.message || err?.message || 'Failed to save logistics payment');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" transparent={true} onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={styles.backdrop}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View
          style={[
            styles.sheetContent,
            {
              backgroundColor: isDark ? colors.card : colors.surface,
              borderColor: colors.border,
              paddingBottom: Math.max(insets.bottom, 16),
            },
          ]}
        >
          {/* Header (1:1 FP-61 Style) */}
          <View style={styles.headerRow}>
            <View style={{ flex: 1, marginRight: 8 }}>
              <Text style={[styles.title, { color: colors.text }]}>
                {initialPayment ? `LP-${initialPayment.PaymentId}` : 'New Logistics Payment'}
              </Text>
              <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
                {orderCode}
              </Text>
            </View>

            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              {isViewOnly && initialPayment?.PaymentId && (
                <TouchableOpacity
                  onPress={handleDelete}
                  style={[
                    styles.headerActionBtn,
                    { backgroundColor: isDark ? 'rgba(239, 68, 68, 0.15)' : '#fee2e2' },
                  ]}
                  activeOpacity={0.7}
                  disabled={deleting}
                >
                  {deleting ? (
                    <ActivityIndicator size="small" color="#ef4444" />
                  ) : (
                    <MaterialCommunityIcons name="delete-outline" size={20} color="#ef4444" />
                  )}
                </TouchableOpacity>
              )}

              <TouchableOpacity
                onPress={onClose}
                style={[styles.closeBtn, { backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : '#f1f5f9' }]}
                activeOpacity={0.7}
              >
                <MaterialCommunityIcons name="close" size={18} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>
          </View>

          {/* Scrollable Form Body */}
          <ScrollView
            style={styles.formScroll}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
          >
            {/* 1. Payment Type (Locked Logistics) */}
            <View style={{ marginBottom: 12 }}>
              <AppDropdownInput
                label="Payment Type *"
                options={[{ label: 'Logistics', value: 'Logistics' }]}
                value="Logistics"
                disabled={true}
                onSelect={() => {}}
              />
            </View>

            {/* 2. Payment Date & Payment Mode */}
            <View style={styles.twoColRow}>
              <View style={{ flex: 1, marginRight: 6 }}>
                <AppTextInput
                  label="Payment Date *"
                  placeholder="YYYY-MM-DD"
                  value={paymentDate}
                  onChangeText={(val) => {
                    setPaymentDate(val);
                    if (errors.paymentDate) setErrors((p) => ({ ...p, paymentDate: null }));
                  }}
                  editable={!isViewOnly}
                  error={errors.paymentDate}
                />
              </View>
              <View style={{ flex: 1, marginLeft: 6 }}>
                <AppDropdownInput
                  label="Payment Mode *"
                  placeholder="Select mode"
                  value={paymentMode}
                  onSelect={(val) => {
                    setPaymentMode(val);
                    const isCash = String(val || '').toUpperCase() === 'CASH';
                    setAccountType(isCash ? 'Cash' : 'Bank');
                    setErrors((p) => ({ ...p, paymentMode: null, accountType: null }));
                  }}
                  options={LOGISTICS_PAYMENT_MODES.map((m) => ({ label: m, value: m }))}
                  disabled={isViewOnly}
                  error={errors.paymentMode}
                />
              </View>
            </View>

            {/* 3. Account Type (Full Width matching FP-61) */}
            <View style={{ marginBottom: 12 }}>
              <AppDropdownInput
                label="Account Type *"
                placeholder="Select Account Type"
                value={accountType}
                onSelect={(val) => {
                  setAccountType(val);
                  if (errors.accountType) setErrors((p) => ({ ...p, accountType: null }));
                }}
                options={ACCOUNT_TYPES}
                disabled={isViewOnly}
                error={errors.accountType}
              />
            </View>

            {/* 4. Currency (Locked CNY) & Exchange Rate */}
            <View style={styles.twoColRow}>
              <View style={{ flex: 1, marginRight: 6 }}>
                <AppDropdownInput
                  label="Currency *"
                  options={[{ label: 'CNY (¥)', value: 'CNY' }]}
                  value="CNY"
                  disabled={true}
                  onSelect={() => {}}
                />
              </View>
              <View style={{ flex: 1, marginLeft: 6 }}>
                <AppTextInput
                  label="Exchange Rate *"
                  placeholder="14.1300"
                  value={exchangeRate}
                  onChangeText={(val) => {
                    setExchangeRate(val);
                    if (errors.exchangeRate) setErrors((p) => ({ ...p, exchangeRate: null }));
                  }}
                  keyboardType="decimal-pad"
                  editable={!isViewOnly}
                  error={errors.exchangeRate}
                />
                {numExRate > 0 ? (
                  <Text style={[styles.rateHint, { color: colors.textSecondary }]}>
                    {`1 ¥ = ₹${numExRate.toFixed(4)}`}
                  </Text>
                ) : null}
              </View>
            </View>

            {/* 5. Amount to be Paid (¥) & Equivalent in INR (₹) */}
            <View style={styles.twoColRow}>
              <View style={{ flex: 1, marginRight: 6 }}>
                <AppTextInput
                  label={`Amount to be Paid (${curSym}) *`}
                  placeholder="0.00"
                  value={amount}
                  onChangeText={(val) => {
                    setAmount(val);
                    if (errors.amount) setErrors((p) => ({ ...p, amount: null }));
                  }}
                  keyboardType="decimal-pad"
                  editable={!isViewOnly}
                  error={errors.amount}
                />
              </View>
              <View style={{ flex: 1, marginLeft: 6 }}>
                <AppTextInput
                  label="Equivalent in INR (₹)"
                  value={`₹ ${eqInr.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
                  editable={false}
                />
              </View>
            </View>

            {/* 6. Payment Reference */}
            <AppTextInput
              label="Payment Reference *"
              placeholder="UTR / Ref No."
              value={paymentReference}
              onChangeText={(val) => {
                setPaymentReference(val);
                if (errors.paymentReference) setErrors((p) => ({ ...p, paymentReference: null }));
              }}
              editable={!isViewOnly}
              error={errors.paymentReference}
            />

            {/* 7. Attachment + AI Reconcile */}
            <AppAttachmentInput
              label={isCashMode ? 'Attachment (Optional)' : 'Attachment *'}
              value={receiptUrl}
              onChange={handleReceiptChange}
              disabled={isViewOnly}
              error={errors.receipt}
            />

            {reconciling && (
              <View style={[styles.aiBox, { backgroundColor: isDark ? 'rgba(59,130,246,0.14)' : '#eff6ff', borderColor: '#93c5fd' }]}>
                <ActivityIndicator size="small" color={colors.primary} style={{ marginRight: 8 }} />
                <Text style={[styles.aiBoxText, { color: colors.text }]}>
                  AI Reconciliation verifying receipt...
                </Text>
              </View>
            )}

            {!reconciling && reconcileResult && (
              <View
                style={[
                  styles.aiBox,
                  {
                    backgroundColor:
                      isAmountMismatch || isDateMismatch
                        ? isDark ? 'rgba(239,68,68,0.16)' : '#fef2f2'
                        : isDark ? 'rgba(16,185,129,0.16)' : '#ecfdf5',
                    borderColor: isAmountMismatch || isDateMismatch ? '#fca5a5' : '#6ee7b7',
                  },
                ]}
              >
                <View style={{ flex: 1 }}>
                  <Text
                    style={[
                      styles.aiBoxTitle,
                      { color: isAmountMismatch || isDateMismatch ? '#dc2626' : '#059669' },
                    ]}
                  >
                    {isAmountMismatch || isDateMismatch ? 'AI Reconciliation Mismatch' : 'AI Receipt Reconciled'}
                  </Text>
                  {receiptAmount !== null && (
                    <Text style={[styles.aiBoxText, { color: colors.textSecondary }]}>
                      {`Receipt Amount: ${curSym}${receiptAmount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
                    </Text>
                  )}
                  {reconcileResult.paymentDate ? (
                    <Text style={[styles.aiBoxText, { color: colors.textSecondary }]}>
                      {`Receipt Date: ${reconcileResult.paymentDate}`}
                    </Text>
                  ) : null}
                </View>
              </View>
            )}

            {/* 8. Remarks */}
            <AppTextInput
              label="Remarks"
              placeholder="Additional notes..."
              value={remarks}
              onChangeText={setRemarks}
              multiline
              numberOfLines={3}
              editable={!isViewOnly}
            />
          </ScrollView>

          {/* Footer (1:1 FP-61 Style) */}
          <View style={[styles.footerRow, { borderTopColor: colors.border }]}>
            {isViewOnly ? (
              <TouchableOpacity
                onPress={onClose}
                style={[
                  styles.closeFooterBtn,
                  {
                    backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : '#f1f5f9',
                    borderColor: colors.border,
                  },
                ]}
                activeOpacity={0.75}
              >
                <Text style={[styles.closeFooterBtnText, { color: colors.text }]}>Close</Text>
              </TouchableOpacity>
            ) : (
              <>
                <AppButton title="Cancel" variant="outline" onPress={onClose} disabled={submitting} style={{ flex: 1 }} />
                <AppButton
                  title="Submit Payment"
                  variant="primary"
                  loading={submitting || reconciling}
                  disabled={submitting || reconciling || isAmountMismatch || isDateMismatch}
                  onPress={handleSubmit}
                  style={{ flex: 1 }}
                />
              </>
            )}
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'flex-end',
  },
  sheetContent: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    maxHeight: '92%',
    paddingHorizontal: 18,
    paddingTop: 18,
    borderTopWidth: 1,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  title: {
    fontSize: 18,
    fontWeight: '700',
  },
  subtitle: {
    fontSize: 13,
    fontWeight: '600',
    marginTop: 2,
  },
  headerActionBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  formScroll: {
    maxHeight: '78%',
  },
  twoColRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginBottom: 4,
  },
  rateHint: {
    fontSize: 11,
    marginTop: -6,
    marginBottom: 8,
  },
  aiBox: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
    marginBottom: 12,
  },
  aiBoxTitle: {
    fontSize: 12,
    fontWeight: '700',
    marginBottom: 2,
  },
  aiBoxText: {
    fontSize: 12,
  },
  footerRow: {
    flexDirection: 'row',
    gap: 10,
    paddingTop: 12,
    marginTop: 8,
    borderTopWidth: 1,
  },
  closeFooterBtn: {
    flex: 1,
    paddingVertical: 13,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeFooterBtnText: {
    fontSize: 15,
    fontWeight: '700',
  },
});
