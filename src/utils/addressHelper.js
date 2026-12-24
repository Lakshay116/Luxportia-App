/**
 * Enterprise Address Helper Utilities for Mobile
 * Formats JSON or string address objects into clean readable strings,
 * provides parsing and fallback geographic lists (1:1 with Web).
 */

export const COUNTRIES = [
  'India',
  'United Arab Emirates',
  'United States',
  'United Kingdom',
  'Singapore',
  'Saudi Arabia',
  'Qatar',
  'Oman',
  'Kuwait',
  'Australia',
  'Germany',
  'Italy',
  'China',
  'Other',
];

export const INDIAN_STATES = [
  'Andhra Pradesh',
  'Arunachal Pradesh',
  'Assam',
  'Bihar',
  'Chhattisgarh',
  'Goa',
  'Gujarat',
  'Haryana',
  'Himachal Pradesh',
  'Jharkhand',
  'Karnataka',
  'Kerala',
  'Madhya Pradesh',
  'Maharashtra',
  'Manipur',
  'Meghalaya',
  'Mizoram',
  'Nagaland',
  'Odisha',
  'Punjab',
  'Rajasthan',
  'Sikkim',
  'Tamil Nadu',
  'Telangana',
  'Tripura',
  'Uttar Pradesh',
  'Uttarakhand',
  'West Bengal',
  'Delhi',
  'Chandigarh',
  'Jammu and Kashmir',
  'Ladakh',
  'Puducherry',
];

export function parseAddressObj(addr) {
  if (!addr) {
    return { country: 'India', street1: '', street2: '', city: '', state: undefined, pincode: '', phone: '' };
  }
  if (typeof addr === 'object' && addr !== null) {
    return {
      country: addr.country || 'India',
      street1: addr.street1 || '',
      street2: addr.street2 || '',
      city: addr.city || '',
      state: addr.state || undefined,
      pincode: addr.pincode || '',
      phone: addr.phone || '',
    };
  }
  if (typeof addr === 'string') {
    try {
      const parsed = JSON.parse(addr);
      if (typeof parsed === 'object' && parsed !== null) {
        return parseAddressObj(parsed);
      }
    } catch {}
    return { country: 'India', street1: addr, street2: '', city: '', state: undefined, pincode: '', phone: '' };
  }
  return { country: 'India', street1: '', street2: '', city: '', state: undefined, pincode: '', phone: '' };
}

export function formatAddress(addr) {
  if (!addr) return '—';
  if (typeof addr === 'string') {
    try {
      const parsed = JSON.parse(addr);
      if (typeof parsed === 'object' && parsed !== null) {
        return formatAddress(parsed);
      }
    } catch {
      return addr.trim() || '—';
    }
    return addr.trim() || '—';
  }

  if (typeof addr === 'object' && addr !== null) {
    const parts = [];
    if (addr.street1) parts.push(addr.street1);
    if (addr.street2) parts.push(addr.street2);
    if (addr.city) parts.push(addr.city);
    if (addr.state && addr.pincode) {
      parts.push(`${addr.state} - ${addr.pincode}`);
    } else if (addr.state) {
      parts.push(addr.state);
    } else if (addr.pincode) {
      parts.push(addr.pincode);
    }
    if (addr.country && addr.country !== 'India') {
      parts.push(addr.country);
    }
    return parts.length ? parts.join(', ') : '—';
  }

  return '—';
}

export default formatAddress;
