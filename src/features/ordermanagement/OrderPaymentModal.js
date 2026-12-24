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
import AppStatusBadge from '../../common/components/AppStatusBadge';
import { showToast, showConfirm } from '../../common/components';
import paymentService from '../../api/paymentService';
import currencyService from '../../api/currencyService';
import { getCurrencySymbol } from '../../utils/currencyHelper';

const ACCOUNT_TYPES = [
  { label: 'Cash', value: 'Cash' },
  { label: 'Bank', value: 'Bank' },
];

const CUSTOMER_PAYMENT_MODES = [
  'Bank Transfer',
  'NEFT',
  'RTGS',
  'Cheque',
  'Cash',
  'UPI',
  'Credit Card',
  'Wire Transfer',
];

const FACTORY_PAYMENT_MODES = [
  'Bank Remittance / TT',
  'Bank Transfer',
  'NEFT',
  'RTGS',
  'Cash',
  'Cheque',
  'UPI',
];

/**
 * Enterprise Mobile Order Payment Modal (Customer & Factory)
 * 1:1 Parity with Web ERP OrderCustomerPaymentForm & OrderFactoryPaymentForm
 * - Mandatory receipt for non-cash transactions
 * - Cash transactions: receipt optional
 * - AI Gemini Vision receipt reconciliation with live match/mismatch banners
 */
export default function OrderPaymentModal({
  visible = false,
  onClose = () => { },
  paymentType = 'CUSTOMER', // 'CUSTOMER' | 'FACTORY'
  order = null,
  factories = [],
  factoryRows = [],
  defaultFactoryId = null,
  customerFinancials = null,
  orderCurrency = 'RMB',
  initialPayment = null,
  isViewOnly = false,
  onSuccess = () => { },
  onDeleteSuccess = () => { },
}) {
  const { colors, isDark } = useAppTheme();
  const insets = useSafeAreaInsets();

  const effectivePaymentType = initialPayment
    ? String(initialPayment.PaymentType || paymentType).toUpperCase()
    : paymentType;
  const isCustomer = effectivePaymentType === 'CUSTOMER';
  const currencySymbol = useMemo(() => getCurrencySymbol(orderCurrency), [orderCurrency]);

  const [currencies, setCurrencies] = useState([]);
  const [submitting, setSubmitting] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [errors, setErrors] = useState({});

  // AI Reconciliation States
  const [reconciling, setReconciling] = useState(false);
  const [reconcileResult, setReconcileResult] = useState(null);

  const orderItemsCount = useMemo(() => {
    return Array.isArray(order?.OrderItems)
      ? order.OrderItems.filter((oi) => !oi.IsDeleted && oi.Status !== 'Deleted').length
      : (factoryRows && factoryRows.length > 0 ? factoryRows.length : 0);
  }, [order?.OrderItems, factoryRows]);

  const [factoryPaymentType, setFactoryPaymentType] = useState(() => {
    if (initialPayment) {
      const rawType = String(initialPayment.FactoryPaymentType || initialPayment.factoryPaymentType || '').toLowerCase().trim();
      const isOrderFactory = initialPayment.FactoryId && Array.isArray(order?.OrderItems) && order.OrderItems.some((oi) => String(oi.FactoryId || oi.Item?.FactoryId) === String(initialPayment.FactoryId));
      const isToken = rawType === 'token' || (Array.isArray(order?.OrderItems) && order.OrderItems.length === 0) || (initialPayment.FactoryId && !isOrderFactory);
      return isToken ? 'Token' : 'Order';
    }
    return orderItemsCount === 0 ? 'Token' : 'Order';
  });

  useEffect(() => {
    if (initialPayment) {
      const rawType = String(initialPayment.FactoryPaymentType || initialPayment.factoryPaymentType || '').toLowerCase().trim();
      const isOrderFactory = initialPayment.FactoryId && Array.isArray(order?.OrderItems) && order.OrderItems.some((oi) => String(oi.FactoryId || oi.Item?.FactoryId) === String(initialPayment.FactoryId));
      const isToken = rawType === 'token' || (Array.isArray(order?.OrderItems) && order.OrderItems.length === 0) || (initialPayment.FactoryId && !isOrderFactory);
      setFactoryPaymentType(isToken ? 'Token' : 'Order');
      if (initialPayment.FactoryId) {
        setSelectedFactoryId(initialPayment.FactoryId);
      }
    }
  }, [initialPayment, order?.OrderItems]);

  const effectiveFactoryList = useMemo(() => {
    if (factoryPaymentType === 'Token') {
      return (factories && factories.length > 0) ? factories : factoryRows;
    }
    return factoryRows;
  }, [factoryPaymentType, factories, factoryRows]);

  // Factory Selection State (for Factory payments)
  const factoryOptions = useMemo(() => {
    let list = effectiveFactoryList ? [...effectiveFactoryList] : [];
    if (initialPayment?.FactoryId && !list.some((f) => String(f.FactoryId) === String(initialPayment.FactoryId))) {
      const facName = initialPayment.Factory?.FactoryName || `Factory #${initialPayment.FactoryId}`;
      list.unshift({ FactoryId: initialPayment.FactoryId, FactoryName: facName, Currency: initialPayment.Currency || 'RMB', balance: 0 });
    }
    if (factoryPaymentType === 'Token') {
      return list.map((fac) => ({
        label: `${fac.FactoryName} (${fac.Currency || 'RMB'})`,
        value: fac.FactoryId,
      }));
    }
    return list.map((row) => ({
      label: `${row.FactoryName} (Due: ${currencySymbol}${Number(row.balance || 0).toLocaleString()})`,
      value: row.FactoryId,
    }));
  }, [factoryPaymentType, effectiveFactoryList, currencySymbol, initialPayment]);

  const [selectedFactoryId, setSelectedFactoryId] = useState(
    defaultFactoryId || (factoryOptions.length > 0 ? factoryOptions[0].value : null)
  );

  useEffect(() => {
    if (defaultFactoryId) {
      setSelectedFactoryId(defaultFactoryId);
    } else if (factoryOptions.length > 0 && (!selectedFactoryId || !factoryOptions.some((o) => o.value === selectedFactoryId))) {
      setSelectedFactoryId(factoryOptions[0].value);
    }
  }, [defaultFactoryId, factoryOptions, factoryPaymentType]);

  const selectedFactoryRow = useMemo(() => {
    if (!selectedFactoryId) return null;
    return (effectiveFactoryList || []).find((r) => String(r.FactoryId) === String(selectedFactoryId)) || null;
  }, [selectedFactoryId, effectiveFactoryList]);

  // Max Payable Balance Calculation
  const maxBalance = useMemo(() => {
    if (isCustomer) {
      return Number(customerFinancials?.balancePending || 0);
    }
    if (factoryPaymentType === 'Token') {
      return 0; // Token has no cap against item balances
    }
    return Number(selectedFactoryRow?.balance || 0);
  }, [isCustomer, customerFinancials, selectedFactoryRow, factoryPaymentType]);

  const advanceTarget = useMemo(() => {
    if (isCustomer) {
      return Number(customerFinancials?.advance50Target || 0);
    }
    return Number(selectedFactoryRow?.pendingAdvance || 0);
  }, [isCustomer, customerFinancials, selectedFactoryRow]);

  // Form Fields
  const todayStr = new Date().toISOString().split('T')[0];
  const [paymentDate, setPaymentDate] = useState(todayStr);
  const [paymentMode, setPaymentMode] = useState(isCustomer ? 'Bank Transfer' : 'Bank Remittance / TT');
  const [accountType, setAccountType] = useState('Bank');
  const [currency, setCurrency] = useState('CNY');
  const orderExchNum = parseFloat(order?.ExchangeRate);
  const hasOrderExchangeRate = !isNaN(orderExchNum) && orderExchNum > 0;
  const [exchangeRate, setExchangeRate] = useState(hasOrderExchangeRate ? orderExchNum.toFixed(4) : '1.0000');
  const [amount, setAmount] = useState('');
  const [paymentReference, setPaymentReference] = useState('');
  const [receiptUrl, setReceiptUrl] = useState('');
  const [remarks, setRemarks] = useState('');

  // Cash Mode Detection
  const isCashMode = String(paymentMode || '').trim().toUpperCase() === 'CASH';

  // Fetch Active Currencies
  useEffect(() => {
    currencyService
      .getAllActive()
      .then((list) => {
        if (Array.isArray(list) && list.length > 0) {
          setCurrencies(list);
        }
      })
      .catch((err) => {
        console.warn('[OrderPaymentModal] Failed to load active currencies:', err?.message);
      });
  }, []);

  // Set default initial amount and auto-formatted reference when modal opens
  useEffect(() => {
    if (visible) {
      if (initialPayment) {
        const initMode = initialPayment.PaymentMode || (isCustomer ? 'Bank Transfer' : 'Bank Remittance / TT');
        setPaymentDate(initialPayment.PaymentDate ? new Date(initialPayment.PaymentDate).toISOString().split('T')[0] : todayStr);
        setPaymentMode(initMode);
        setAccountType(
          initialPayment.AccountType ||
            (String(initMode).trim().toLowerCase() === 'cash' ? 'Cash' : 'Bank')
        );
        setCurrency(initialPayment.Currency || initialPayment.BaseCurrency || orderCurrency || 'RMB');
        setExchangeRate(String(initialPayment.ExchangeRate || '1.0000'));
        setAmount(String(initialPayment.Amount || ''));
        setPaymentReference(initialPayment.PaymentReference || '');
        setReceiptUrl(initialPayment.ReceiptURL || '');
        setRemarks(initialPayment.Remarks || '');
        if (initialPayment.FactoryId) {
          setSelectedFactoryId(initialPayment.FactoryId);
        }
        setErrors({});
        setReconcileResult(null);
        setReconciling(false);
      } else {
        const orderCode = order?.OrderCode || (order?.OrderId ? `SO-${order.OrderId}` : 'SO');
        const paymentsCount = Array.isArray(order?.Payments)
          ? order.Payments.filter((p) => String(p.PaymentType || '').toUpperCase() === paymentType).length
          : 0;
        const seq = String(paymentsCount + 1).padStart(2, '0');

        if (isCustomer) {
          const custName = order?.Customer?.CustomerName || order?.CustomerName || 'Customer';
          setPaymentReference(`${orderCode}/${custName}/${seq}`);
          if (maxBalance > 0) {
            setAmount(String(maxBalance));
          }
        } else {
          const facName = selectedFactoryRow?.FactoryName || 'Factory';
          setPaymentReference(`${orderCode}/${facName}/${seq}`);
          if (maxBalance > 0 && factoryPaymentType === 'Order') {
            setAmount(String(maxBalance));
          }
        }
        setCurrency('CNY');
        if (hasOrderExchangeRate) {
          setExchangeRate(orderExchNum.toFixed(4));
        }
        setPaymentDate(new Date().toISOString().split('T')[0]);
        setReceiptUrl('');
        setRemarks('');
        setErrors({});
        setReconcileResult(null);
        setReconciling(false);
      }
    }
  }, [visible, initialPayment, isCustomer, order, paymentType, maxBalance, selectedFactoryRow, factoryPaymentType]);

  // Handle Delete with Confirmation Modal (for view-only saved payments)
  const handleDelete = () => {
    if (!initialPayment?.PaymentId) return;
    const voucherCode = initialPayment.PaymentCode || (isCustomer ? `CP-${initialPayment.PaymentId}` : `FP-${initialPayment.PaymentId}`);

    showConfirm.delete({
      title: 'Delete Payment Voucher',
      message: `Are you sure you want to delete payment voucher "${voucherCode}"? The order balance will be automatically restored.`,
      confirmText: 'Delete',
      onConfirm: async () => {
        setDeleting(true);
        try {
          await paymentService.delete(initialPayment.PaymentId);
          showToast.success('Payment voucher deleted successfully! Balance restored.');
          onDeleteSuccess();
          onClose();
        } catch (err) {
          console.warn('Failed to delete payment voucher:', err);
          showToast.error(err.message || 'Failed to delete payment voucher');
        } finally {
          setDeleting(false);
        }
      },
    });
  };

  // When factory selection changes, update default reference and amount
  const handleFactoryChange = (newFactoryId) => {
    setSelectedFactoryId(newFactoryId);
    const row = (factoryRows || []).find((r) => String(r.FactoryId) === String(newFactoryId));
    if (row) {
      const orderCode = order?.OrderCode || (order?.OrderId ? `SO-${order.OrderId}` : 'SO');
      const paymentsCount = Array.isArray(order?.Payments)
        ? order.Payments.filter((p) => String(p.PaymentType || '').toUpperCase() === 'FACTORY').length
        : 0;
      const seq = String(paymentsCount + 1).padStart(2, '0');
      setPaymentReference(`${orderCode}/${row.FactoryName}/${seq}`);
      setAmount(String(row.balance > 0 ? row.balance : ''));
    }
  };

  // Quick Amount Selector
  const handleQuickAmount = (type) => {
    if (type === 'balance') {
      setAmount(String(maxBalance > 0 ? maxBalance : ''));
    } else if (type === 'advance') {
      setAmount(String(advanceTarget > 0 ? advanceTarget : ''));
    }
  };

  // AI Receipt Upload & Reconciliation Handler
  const handleReceiptChange = async (url) => {
    setReceiptUrl(url);
    if (errors.receipt) {
      setErrors((prev) => ({ ...prev, receipt: null }));
    }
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

        if (extractedRef) {
          setPaymentReference(extractedRef);
        }
        if (rawAmount !== null && (!amount || Number(amount) === maxBalance)) {
          setAmount(String(rawAmount));
        }
        if (extractedDate) {
          setPaymentDate(extractedDate);
        }
        showToast.success('Receipt verified with AI!');
      }
    } catch (err) {
      console.warn('AI receipt reconciliation error:', err);
    } finally {
      setReconciling(false);
    }
  };

  // Submit Handler
  const handleSubmit = async () => {
    const errs = {};
    if (!paymentDate?.trim()) {
      errs.paymentDate = 'Please select payment date';
    }
    if (!paymentMode) {
      errs.paymentMode = 'Please select payment mode';
    }
    if (!accountType) {
      errs.accountType = 'Please select account type';
    }
    if (!isCustomer && !selectedFactoryId) {
      errs.factory = 'Please select a factory';
    }
    const parsedAmount = parseFloat(amount);
    if (!amount || isNaN(parsedAmount) || parsedAmount <= 0) {
      errs.amount = 'Please enter a valid payment amount';
    } else if (!isCustomer && factoryPaymentType === 'Order' && maxBalance > 0 && parsedAmount > maxBalance + 0.05) {
      errs.amount = `Amount exceeds balance due (${currencySymbol}${maxBalance.toLocaleString()})`;
    } else if (isCustomer && maxBalance > 0 && parsedAmount > maxBalance + 0.05) {
      errs.amount = `Amount exceeds balance due (${currencySymbol}${maxBalance.toLocaleString()})`;
    }

    const parsedRate = parseFloat(exchangeRate);
    if (!exchangeRate || isNaN(parsedRate) || parsedRate <= 0) {
      errs.exchangeRate = 'Please enter a valid exchange rate';
    }

    if (!paymentReference?.trim()) {
      errs.paymentReference = 'Please enter payment reference / UTR';
    }

    // Receipt mandatory check (Cash exempt)
    if (!isCashMode && !receiptUrl?.trim()) {
      errs.receipt = 'Payment receipt / voucher is mandatory for non-cash transactions';
    }

    // AI Reconcile Validations (1:1 with Web ERP)
    if (reconcileResult?.amount !== null && reconcileResult?.amount !== undefined) {
      if (Math.abs(reconcileResult.amount - parsedAmount) > 0.05) {
        errs.amount = `Entered amount must match verified receipt amount (${currencySymbol}${reconcileResult.amount.toLocaleString()})`;
      }
    }
    if (reconcileResult?.paymentDate && paymentDate !== reconcileResult.paymentDate) {
      errs.paymentDate = `Payment date must match receipt date (${reconcileResult.paymentDate})`;
    }

    if (Object.keys(errs).length > 0) {
      setErrors(errs);
      return;
    }
    setErrors({});
    setSubmitting(true);

    try {
      const itemOrderId = order?.OrderId || order?.id;
      if (!itemOrderId) {
        showToast.error('Order ID is missing from active order.');
        setSubmitting(false);
        return;
      }

      const itemPayload = {
        OrderId: itemOrderId,
        CustomerId: isCustomer ? (order?.CustomerId || null) : null,
        FactoryId: !isCustomer ? selectedFactoryId : null,
        FactoryPaymentType: !isCustomer ? factoryPaymentType : 'Order',
        Amount: parsedAmount,
        PaymentReference: paymentReference.trim() || paymentMode || 'Direct',
        Remarks: remarks.trim() || null,
        ReceiptURL: receiptUrl || null,
      };

      const resolvedCurrency = currency || orderCurrency || 'CNY';
      const matchedCurr = currencies.find(
        (c) => String(c.CurrencyCode || '').toUpperCase() === String(resolvedCurrency).toUpperCase()
      );

      const payload = {
        PaymentDate: paymentDate,
        PaymentMode: paymentMode,
        AccountType: accountType,
        PaymentType: paymentType,
        FactoryPaymentType: !isCustomer ? factoryPaymentType : 'Order',
        CurrencyId: matchedCurr?.CurrencyId || null,
        Currency: resolvedCurrency,
        ExchangeRate: parsedRate || 1.0,
        ReceiptURL: receiptUrl || null,
        items: [itemPayload],
      };

      await paymentService.createBulkPayment(payload);
      showToast.success(
        isCustomer
          ? `Customer payment of ${currencySymbol}${parsedAmount.toLocaleString()} recorded successfully!`
          : `Factory remittance of ${currencySymbol}${parsedAmount.toLocaleString()} recorded successfully!`
      );
      onSuccess();
      onClose();
    } catch (err) {
      console.warn('Payment recording error:', err);
      showToast.error(err.message || 'Failed to record payment');
    } finally {
      setSubmitting(false);
    }
  };

  const currencyOptions = useMemo(() => {
    if (currencies.length > 0) {
      return currencies.map((c) => ({
        label: `${c.CurrencyCode} (${c.CurrencySymbol || c.CurrencyCode})`,
        value: c.CurrencyCode,
      }));
    }
    return [
      { label: 'CNY / RMB (¥)', value: 'RMB' },
      { label: 'INR (₹)', value: 'INR' },
      { label: 'USD ($)', value: 'USD' },
      { label: 'EUR (€)', value: 'EUR' },
    ];
  }, [currencies]);

  const modeOptions = isCustomer ? CUSTOMER_PAYMENT_MODES : FACTORY_PAYMENT_MODES;

  return (
    <Modal
      visible={visible}
      transparent={true}
      animationType="slide"
      onRequestClose={onClose}
    >
      <View style={styles.overlay}>
        <TouchableOpacity
          style={StyleSheet.absoluteFill}
          activeOpacity={1}
          onPress={onClose}
        />

        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={styles.sheetContainer}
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
            {/* Header */}
            <View style={styles.headerRow}>
              <View style={{ flex: 1, marginRight: 8 }}>
                <Text style={[styles.title, { color: colors.text }]}>
                  {initialPayment
                    ? (initialPayment.PaymentCode || (isCustomer ? `CP-${initialPayment.PaymentId}` : `FP-${initialPayment.PaymentId}`))
                    : (isCustomer ? 'Record Customer Payment' : 'New Factory Payment')}
                </Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 4 }}>
                  <Text style={[styles.subtitle, { color: colors.textSecondary, fontWeight: '600' }]}>
                    {order?.OrderCode || (order?.OrderId ? `SO-${order.OrderId}` : 'Order')}
                    {isCustomer && (order?.Customer?.CustomerName || initialPayment?.Customer?.CustomerName)
                      ? ` · ${order?.Customer?.CustomerName || initialPayment?.Customer?.CustomerName}`
                      : ''}
                  </Text>
                  {/* {!isCustomer && (
                    <AppStatusBadge
                      label={factoryPaymentType === 'Token' ? 'Token' : 'Order'}
                      type={factoryPaymentType === 'Token' ? 'purple' : 'neutral'}
                    />
                  )} */}
                </View>
              </View>

              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                {isViewOnly && initialPayment?.PaymentId && (
                  <TouchableOpacity
                    onPress={handleDelete}
                    style={[
                      styles.headerActionBtn,
                      {
                        backgroundColor: isDark ? 'rgba(239, 68, 68, 0.15)' : '#fee2e2',
                      },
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

            <ScrollView
              style={styles.formScroll}
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
            >
              {/* 1. Payment Type Dropdown (Factory Payments only) */}
              {!isCustomer && (
                <View style={{ marginBottom: 12 }}>
                  <AppDropdownInput
                    label="Payment Type *"
                    options={[
                      { label: 'Order', value: 'Order' },
                      { label: 'Token', value: 'Token' },
                    ]}
                    value={factoryPaymentType}
                    disabled={isViewOnly}
                    onSelect={(val) => {
                      if (val === 'Order' && orderItemsCount === 0) {
                        showToast.warning('Cannot select Order payment because this order has no items yet.');
                        return;
                      }
                      setFactoryPaymentType(val);
                    }}
                    placeholder="Select payment type..."
                  />
                </View>
              )}

              {/* 2. Factory Selector (Factory Payments only) */}
              {!isCustomer && (
                <View style={{ marginBottom: 12 }}>
                  <AppDropdownInput
                    label="Select Factory *"
                    options={factoryOptions}
                    value={selectedFactoryId}
                    disabled={isViewOnly}
                    onSelect={handleFactoryChange}
                    placeholder="Choose factory..."
                    error={errors.factory}
                  />
                </View>
              )}

              {/* 3. Payment Date & Mode Row */}
              <View style={styles.twoColRow}>
                <View style={{ flex: 1, marginRight: 6 }}>
                  <AppTextInput
                    label="Payment Date *"
                    placeholder="YYYY-MM-DD"
                    value={paymentDate}
                    onChangeText={setPaymentDate}
                    editable={!isViewOnly}
                    disabled={isViewOnly}
                    error={errors.paymentDate}
                  />
                </View>

                <View style={{ flex: 1, marginLeft: 6 }}>
                  <AppDropdownInput
                    label="Payment Mode *"
                    options={modeOptions}
                    value={paymentMode}
                    disabled={isViewOnly}
                    onSelect={(val) => {
                      setPaymentMode(val);
                      setAccountType(String(val || '').trim().toLowerCase() === 'cash' ? 'Cash' : 'Bank');
                      if (errors.paymentMode || errors.accountType) {
                        setErrors((prev) => ({ ...prev, paymentMode: null, accountType: null }));
                      }
                    }}
                    error={errors.paymentMode}
                  />
                </View>
              </View>

              {/* Account Type Dropdown */}
              <View style={{ marginBottom: 12 }}>
                <AppDropdownInput
                  label="Account Type *"
                  options={ACCOUNT_TYPES}
                  value={accountType}
                  disabled={isViewOnly}
                  searchable={false}
                  placeholder="Select Account Type"
                  onSelect={(val) => {
                    setAccountType(val);
                    if (errors.accountType) setErrors((prev) => ({ ...prev, accountType: null }));
                  }}
                  error={errors.accountType}
                />
              </View>

              {/* 4. Currency & Exchange Rate Row */}
              <View style={[styles.twoColRow, { marginBottom: 4 }]}>
                <View style={{ flex: 1, marginRight: 6 }}>
                  <AppDropdownInput
                    label="Currency *"
                    options={currencyOptions}
                    value={currency}
                    disabled={true}
                    onSelect={() => {}}
                  />
                </View>

                <View style={{ flex: 1, marginLeft: 6 }}>
                  <AppTextInput
                    label="Exchange Rate *"
                    placeholder="1.0000"
                    value={exchangeRate}
                    onChangeText={setExchangeRate}
                    editable={!(isViewOnly || (isCustomer && hasOrderExchangeRate))}
                    disabled={isViewOnly || (isCustomer && hasOrderExchangeRate)}
                    keyboardType="decimal-pad"
                    error={errors.exchangeRate}
                  />
                  {Number(exchangeRate) > 1 && (
                    <Text style={{ fontSize: 11, color: colors.textTertiary, marginTop: -6, marginBottom: 8 }}>
                      {`1 ${currencySymbol} = ₹${exchangeRate}`}
                    </Text>
                  )}
                </View>
              </View>

              {/* 5. Amount & Equivalent in INR Section (1:1 Web Parity) */}
              {/* Balance Due indicator right-aligned above Amount (when Order / Customer) */}
              {(isCustomer || factoryPaymentType !== 'Token') && (
                <View style={{ flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', marginBottom: 6, marginTop: 4 }}>
                  <Text style={{ fontSize: 11, color: colors.textSecondary }}>
                    Balance Due:{' '}
                    <Text style={{ fontWeight: '700', color: colors.text }}>
                      {`${currencySymbol} ${maxBalance.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
                    </Text>
                    {Number(exchangeRate) > 1 && maxBalance > 0 && (
                      <Text style={{ color: colors.textSecondary }}>
                        {` (₹${(maxBalance * Number(exchangeRate)).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })})`}
                      </Text>
                    )}
                  </Text>
                </View>
              )}

              {/* Token Info Pill when Token is selected */}


              {/* Amount & Equivalent in INR Two-Column Row */}
              <View style={styles.twoColRow}>
                <View style={{ flex: 1, marginRight: 6 }}>
                  <AppTextInput
                    label={
                      !isCustomer && factoryPaymentType === 'Token'
                        ? `Amount (${currencySymbol}) *`
                        : `Amount to be Paid (${currencySymbol}) *`
                    }
                    placeholder="0.00"
                    value={amount}
                    onChangeText={setAmount}
                    editable={!isViewOnly}
                    disabled={isViewOnly}
                    keyboardType="decimal-pad"
                    error={errors.amount}
                  />
                </View>

                <View style={{ flex: 1, marginLeft: 6 }}>
                  <AppTextInput
                    label="Equivalent in INR (₹)"
                    placeholder="₹ 0.00"
                    value={`₹ ${(Number(amount || 0) * (Number(exchangeRate) > 0 ? Number(exchangeRate) : 1)).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
                    editable={false}
                    disabled={true}
                  />
                </View>
              </View>

              {/* 6. Payment Reference */}
              <AppTextInput
                label="Payment Reference *"
                placeholder="UTR / Ref No."
                value={paymentReference}
                onChangeText={setPaymentReference}
                editable={!isViewOnly}
                disabled={isViewOnly}
                error={errors.paymentReference}
              />

              {/* Receipt Uploader (Mandatory for non-cash, optional for cash) */}
              <View style={{ marginBottom: 12 }}>
                <AppAttachmentInput
                  label={`Payment Receipt / Voucher ${isCashMode ? '(Optional for Cash)' : '*'}`}
                  value={receiptUrl}
                  onChange={handleReceiptChange}
                  disabled={isViewOnly}
                  fileType="receipt"
                  placeholder="Attach receipt image or PDF..."
                />
                {errors.receipt ? (
                  <Text style={[styles.errorText, { color: colors.error }]}>{errors.receipt}</Text>
                ) : null}
              </View>

              {/* AI Gemini Vision Reconciliation Live Status Banners (Only during new recording) */}
              {!isViewOnly && reconciling && (
                <View
                  style={[
                    styles.aiBanner,
                    {
                      backgroundColor: isDark ? 'rgba(99, 102, 241, 0.15)' : '#eef2ff',
                      borderColor: colors.primary,
                    },
                  ]}
                >
                  <ActivityIndicator size="small" color={colors.primary} style={{ marginRight: 8 }} />
                  <Text style={[styles.aiBannerText, { color: colors.primary, fontWeight: '600' }]}>
                    Verifying receipt with AI (Gemini Vision)...
                  </Text>
                </View>
              )}

              {!isViewOnly && reconcileResult?.amount !== null && reconcileResult?.amount !== undefined && (
                <View
                  style={[
                    styles.aiBanner,
                    {
                      backgroundColor:
                        Math.abs(reconcileResult.amount - Number(amount)) <= 0.05
                          ? isDark ? 'rgba(16, 185, 129, 0.15)' : '#ecfdf5'
                          : isDark ? 'rgba(239, 68, 68, 0.15)' : '#fef2f2',
                      borderColor:
                        Math.abs(reconcileResult.amount - Number(amount)) <= 0.05 ? '#10b981' : '#ef4444',
                    },
                  ]}
                >
                  <MaterialCommunityIcons
                    name={Math.abs(reconcileResult.amount - Number(amount)) <= 0.05 ? 'check-circle' : 'alert-circle'}
                    size={18}
                    color={Math.abs(reconcileResult.amount - Number(amount)) <= 0.05 ? '#10b981' : '#ef4444'}
                    style={{ marginRight: 8 }}
                  />
                  <View style={{ flex: 1 }}>
                    <Text
                      style={[
                        styles.aiBannerTitle,
                        {
                          color:
                            Math.abs(reconcileResult.amount - Number(amount)) <= 0.05 ? '#059669' : '#dc2626',
                        },
                      ]}
                    >
                      {Math.abs(reconcileResult.amount - Number(amount)) <= 0.05
                        ? 'Receipt Verified with AI'
                        : 'Receipt Amount Mismatch'}
                    </Text>
                    <Text
                      style={[
                        styles.aiBannerText,
                        {
                          color:
                            Math.abs(reconcileResult.amount - Number(amount)) <= 0.05
                              ? isDark ? '#a7f3d0' : '#047857'
                              : isDark ? '#fca5a5' : '#b91c1c',
                        },
                      ]}
                    >
                      {Math.abs(reconcileResult.amount - Number(amount)) <= 0.05
                        ? `Receipt amount matches entered payment (${currencySymbol}${reconcileResult.amount.toLocaleString()}).`
                        : `Receipt shows ${currencySymbol}${reconcileResult.amount.toLocaleString()}, but entered amount is ${currencySymbol}${amount || '0'}.`}
                    </Text>
                  </View>
                  {Math.abs(reconcileResult.amount - Number(amount)) > 0.05 && (
                    <TouchableOpacity
                      onPress={() => setAmount(String(reconcileResult.amount))}
                      style={[styles.syncBtn, { borderColor: '#ef4444' }]}
                      activeOpacity={0.7}
                    >
                      <Text style={[styles.syncBtnText, { color: '#ef4444' }]}>Sync</Text>
                    </TouchableOpacity>
                  )}
                </View>
              )}

              {!isViewOnly && reconcileResult?.paymentDate && reconcileResult.paymentDate !== paymentDate && (
                <View
                  style={[
                    styles.aiBanner,
                    {
                      backgroundColor: isDark ? 'rgba(245, 158, 11, 0.15)' : '#fef3c7',
                      borderColor: '#f59e0b',
                    },
                  ]}
                >
                  <MaterialCommunityIcons name="calendar-alert" size={18} color="#d97706" style={{ marginRight: 8 }} />
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.aiBannerTitle, { color: '#d97706' }]}>Date Mismatch</Text>
                    <Text style={[styles.aiBannerText, { color: isDark ? '#fde68a' : '#92400e' }]}>
                      {`Receipt date is ${reconcileResult.paymentDate}, but entered date is ${paymentDate}.`}
                    </Text>
                  </View>
                  <TouchableOpacity
                    onPress={() => setPaymentDate(reconcileResult.paymentDate)}
                    style={[styles.syncBtn, { borderColor: '#d97706' }]}
                    activeOpacity={0.7}
                  >
                    <Text style={[styles.syncBtnText, { color: '#d97706' }]}>Sync Date</Text>
                  </TouchableOpacity>
                </View>
              )}

              {/* Remarks */}
              <AppTextInput
                label="Notes / Remarks"
                placeholder="Additional payment notes or remittance remarks..."
                value={remarks}
                onChangeText={setRemarks}
                editable={!isViewOnly}
                disabled={isViewOnly}
                multiline={true}
                numberOfLines={2}
                style={{ minHeight: 64 }}
              />
            </ScrollView>

            {/* Bottom Actions */}
            <View style={styles.footerRow}>
              {isViewOnly ? (
                <AppButton
                  title="Close"
                  variant="secondary"
                  onPress={onClose}
                  style={{ flex: 1 }}
                />
              ) : (
                <>
                  <TouchableOpacity
                    onPress={onClose}
                    style={[styles.cancelBtn, { borderColor: colors.border }]}
                    activeOpacity={0.7}
                  >
                    <Text style={[styles.cancelBtnText, { color: colors.textSecondary }]}>Cancel</Text>
                  </TouchableOpacity>

                  <AppButton
                    title={submitting ? 'Recording...' : 'Record Payment'}
                    icon="check"
                    onPress={handleSubmit}
                    loading={submitting}
                    style={{ flex: 1 }}
                  />
                </>
              )}
            </View>
          </View>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
    justifyContent: 'flex-end',
  },
  sheetContainer: {
    width: '100%',
    maxHeight: '92%',
    minHeight: '90%',
  },
  sheetContent: {
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderTopWidth: 1,
    paddingTop: 16,
    paddingHorizontal: 16,
    maxHeight: '100%',
    minHeight: '90%',

  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(150, 150, 150, 0.2)',
    marginBottom: 12,
  },
  title: {
    fontSize: 16,
    fontWeight: '700',
  },
  subtitle: {
    fontSize: 12,
    marginTop: 2,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerActionBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  formScroll: {
    // maxHeight: ,
    // paddingBottom: 16,
  },
  balanceBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 12,
    borderRadius: 10,
    borderWidth: 1,
    marginBottom: 12,
  },
  balanceBannerLabel: {
    fontSize: 11,
    fontWeight: '600',
    marginBottom: 2,
  },
  balanceBannerVal: {
    fontSize: 16,
    fontWeight: '800',
  },
  advanceBadgeLabel: {
    fontSize: 10,
    fontWeight: '500',
    marginBottom: 2,
  },
  advanceBadgeVal: {
    fontSize: 13,
    fontWeight: '700',
  },
  quickChipsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 12,
  },
  quickChipsLabel: {
    fontSize: 11,
    fontWeight: '600',
  },
  quickChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 16,
    borderWidth: 1,
    backgroundColor: 'transparent',
  },
  quickChipText: {
    fontSize: 11,
    fontWeight: '700',
  },
  twoColRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  errorText: {
    fontSize: 11,
    marginTop: 4,
    fontWeight: '500',
  },
  aiBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 10,
    borderRadius: 8,
    borderWidth: 1,
    marginBottom: 12,
  },
  aiBannerTitle: {
    fontSize: 12,
    fontWeight: '700',
    marginBottom: 1,
  },
  aiBannerText: {
    fontSize: 11,
  },
  syncBtn: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 6,
    borderWidth: 1,
    marginLeft: 8,
  },
  syncBtnText: {
    fontSize: 11,
    fontWeight: '700',
  },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(150, 150, 150, 0.2)',
  },
  cancelBtn: {
    paddingHorizontal: 16,
    height: 44,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelBtnText: {
    fontSize: 13,
    fontWeight: '600',
  },
  fieldLabel: {
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 6,
  },
  typeSegmentContainer: {
    flexDirection: 'row',
    borderRadius: 8,
    borderWidth: 1,
    padding: 3,
    gap: 4,
  },
  typeSegmentBtn: {
    flex: 1,
    paddingVertical: 7,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  typeSegmentBtnActive: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 2,
    elevation: 2,
  },
  typeSegmentText: {
    fontSize: 12,
    fontWeight: '700',
  },
  tokenNoticeText: {
    fontSize: 11,
    marginTop: 2,
    lineHeight: 15,
  },
});
