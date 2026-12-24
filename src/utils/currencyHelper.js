/**
 * Central Currency Helper Utility for Mobile
 * Resolves currency symbols and codes across Item Master, Factory Master, and Order Management.
 * 1:1 Parity with Web ERP frontend/utils/currencyHelper.js
 */

/**
 * Returns the currency symbol for a given currency code.
 * @param {string} currencyCode - e.g. 'CNY', 'USD', 'INR', 'EUR', 'GBP', 'AED'
 * @returns {string} - e.g. '¥', '$', '₹', '€', '£', 'AED'
 */
export const getCurrencySymbol = (currencyCode) => {
  if (!currencyCode) return '¥';
  const code = String(currencyCode).trim().toUpperCase();
  switch (code) {
    case 'CNY':
    case 'RMB':
      return '¥';
    case 'USD':
      return '$';
    case 'INR':
      return '₹';
    case 'EUR':
      return '€';
    case 'GBP':
      return '£';
    case 'AED':
      return 'AED';
    default:
      return code;
  }
};

/**
 * Formats an amount with a currency symbol and locale thousand separators.
 * @param {number|string} amount
 * @param {string} currencyCode - e.g. 'CNY', 'USD', 'INR'
 * @param {number} decimals - default 2
 * @returns {string} - e.g. '¥ 1,250.00' or '$ 450.00'
 */
export const formatAmountWithCurrency = (amount, currencyCode = 'CNY', decimals = 2) => {
  const num = Number(amount || 0);
  const symbol = getCurrencySymbol(currencyCode);
  const formattedNumber = num.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  return `${symbol} ${formattedNumber}`;
};

/**
 * Returns the MaterialCommunityIcons icon name for a given currency code.
 * @param {string} currencyCode - e.g. 'CNY', 'USD', 'INR', 'EUR', 'GBP'
 * @returns {string} - MaterialCommunityIcons icon name
 */
export const getCurrencyIcon = (currencyCode) => {
  if (!currencyCode) return 'currency-cny';
  const code = String(currencyCode).trim().toUpperCase();
  switch (code) {
    case 'CNY':
    case 'RMB':
      return 'currency-cny';
    case 'USD':
      return 'currency-usd';
    case 'INR':
      return 'currency-inr';
    case 'EUR':
      return 'currency-eur';
    case 'GBP':
      return 'currency-gbp';
    default:
      return 'cash-multiple';
  }
};

export default {
  getCurrencySymbol,
  formatAmountWithCurrency,
  getCurrencyIcon,
};
