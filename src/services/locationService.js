/**
 * High-Precision GPS Acquisition & 4-Segment Reverse Geocoding Service
 *
 * Implements a multi-tiered architecture:
 * 1. Hardware GPS fix with 0 cached age (maxAge = 0) formatted to 7 decimal places.
 * 2. 4-Segment Reverse Geocoding:
 *    - Segment 1: Street (house_number + street / road / thoroughfare)
 *    - Segment 2: Sub-Locality (neighborhood / colony / sector / suburb / quarter)
 *    - Segment 3: Sub-Administrative Area (City / District / Town)
 *    - Segment 4: Postal Code (PIN code / postcode)
 * 3. Fallback Hierarchy: Native Geocoder (expo-location) -> OpenStreetMap (Nominatim) -> BigDataCloud.
 */

import { Platform } from 'react-native';
import { COUNTRIES as FALLBACK_COUNTRIES, INDIAN_STATES as FALLBACK_INDIAN_STATES } from '../utils/addressHelper';

const CSC_API_BASE = 'https://api.countrystatecity.in/v1';
const CSC_API_KEY = '5399858b13c007a2140dece8a7aa2cef92635db26fb0e5dc38174237b0418b46';

// In-memory cache for countries and states
let countriesCache = null;
const statesCache = {};
const citiesCache = {};

/**
 * Fetch all countries worldwide
 * @returns {Promise<Array<{ name: string, iso2: string, emoji?: string }>>}
 */
export async function getCountries() {
  if (countriesCache && countriesCache.length > 0) {
    return countriesCache;
  }

  try {
    const res = await fetch(`${CSC_API_BASE}/countries`, {
      headers: {
        'X-CSCAPI-KEY': CSC_API_KEY,
      },
    });

    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data) && data.length > 0) {
        const mapped = data.map((c) => ({
          name: c.name,
          iso2: c.iso2,
          emoji: c.emoji || '',
          phonecode: c.phonecode || '',
        }));
        countriesCache = mapped;
        return mapped;
      }
    }
  } catch (err) {
    console.warn('[LocationService] Failed to load countries from API, using fallback:', err.message);
  }

  // Return fallback if API fails
  return FALLBACK_COUNTRIES.map((c) => ({
    name: c,
    iso2: c === 'India' ? 'IN' : c === 'United States' ? 'US' : c === 'United Arab Emirates' ? 'AE' : c.slice(0, 2).toUpperCase(),
    emoji: '',
  }));
}

/**
 * Find Country ISO2 by name or code
 * @param {string} countryNameOrCode
 * @returns {string} ISO2 code (e.g. "IN", "US")
 */
export function resolveCountryIso2(countryNameOrCode) {
  if (!countryNameOrCode) return 'IN';
  const clean = countryNameOrCode.trim();
  if (clean.length === 2 && clean === clean.toUpperCase()) {
    return clean;
  }

  if (countriesCache) {
    const found = countriesCache.find(
      (c) => c.name.toLowerCase() === clean.toLowerCase() || c.iso2.toLowerCase() === clean.toLowerCase()
    );
    if (found) return found.iso2;
  }

  const map = {
    india: 'IN',
    'united states': 'US',
    usa: 'US',
    'united arab emirates': 'AE',
    uae: 'AE',
    'united kingdom': 'GB',
    uk: 'GB',
    canada: 'CA',
    australia: 'AU',
    germany: 'DE',
    italy: 'IT',
    singapore: 'SG',
    china: 'CN',
    'saudi arabia': 'SA',
    qatar: 'QA',
    oman: 'OM',
    kuwait: 'KW',
  };

  return map[clean.toLowerCase()] || clean.slice(0, 2).toUpperCase();
}

/**
 * Fetch states for a given country
 * @param {string} countryNameOrCode - e.g. "India" or "IN"
 * @returns {Promise<Array<{ name: string, iso2: string }>>}
 */
export async function getStates(countryNameOrCode) {
  const iso2 = resolveCountryIso2(countryNameOrCode);
  if (!iso2) return [];

  if (statesCache[iso2]) {
    return statesCache[iso2];
  }

  try {
    const res = await fetch(`${CSC_API_BASE}/countries/${iso2}/states`, {
      headers: {
        'X-CSCAPI-KEY': CSC_API_KEY,
      },
    });

    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data)) {
        const mapped = data.map((s) => ({
          name: s.name,
          iso2: s.iso2,
        }));
        statesCache[iso2] = mapped;
        return mapped;
      }
    }
  } catch (err) {
    console.warn(`[LocationService] Failed to load states for ${iso2} from API:`, err.message);
  }

  if (iso2 === 'IN') {
    return FALLBACK_INDIAN_STATES.map((s) => ({ name: s, iso2: s.slice(0, 2).toUpperCase() }));
  }

  return [];
}

/**
 * Fetch cities for a given country and state
 * @param {string} countryNameOrCode
 * @param {string} stateNameOrCode
 * @returns {Promise<Array<{ name: string }>>}
 */
export async function getCities(countryNameOrCode, stateNameOrCode) {
  const cIso = resolveCountryIso2(countryNameOrCode);
  if (!cIso || !stateNameOrCode) return [];

  let sIso = stateNameOrCode;
  const states = statesCache[cIso];
  if (states) {
    const matched = states.find((s) => s.name.toLowerCase() === stateNameOrCode.toLowerCase() || s.iso2 === stateNameOrCode);
    if (matched) sIso = matched.iso2;
  }

  const key = `${cIso}_${sIso}`;
  if (citiesCache[key]) {
    return citiesCache[key];
  }

  try {
    const res = await fetch(`${CSC_API_BASE}/countries/${cIso}/states/${sIso}/cities`, {
      headers: {
        'X-CSCAPI-KEY': CSC_API_KEY,
      },
    });

    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data)) {
        const mapped = data.map((c) => ({ name: c.name }));
        citiesCache[key] = mapped;
        return mapped;
      }
    }
  } catch (err) {
    console.warn(`[LocationService] Failed to load cities for ${key}:`, err.message);
  }

  return [];
}

// Ensure Platform is present on expo module to prevent "Cannot read property 'OS' of undefined" in expo-location
try {
  const expoModule = require('expo');
  if (expoModule && !expoModule.Platform && Platform) {
    expoModule.Platform = Platform;
  }
} catch (_) {}

let expoLocationModule = null;
try {
  expoLocationModule = require('expo-location');
} catch (_) {
  // Gracefully fallback if expo-location is loading or unavailable
}

/**
 * Checks and requests location permissions.
 * Verifies both fine and coarse location access.
 */
export async function requestLocationPermissions() {
  if (expoLocationModule && typeof expoLocationModule.requestForegroundPermissionsAsync === 'function') {
    try {
      const { status } = await expoLocationModule.requestForegroundPermissionsAsync();
      return status === 'granted';
    } catch (err) {
      console.warn('[LocationService] Permission request warning:', err.message);
    }
  }
  return true;
}

/**
 * Fetches fresh satellite / fused GPS coordinates.
 * Configured with PRIORITY_HIGH_ACCURACY and maxAge = 0 (strictly zero cached age).
 * Coordinates are formatted to 7 decimal places.
 *
 * @returns {Promise<{ latitude: string, longitude: string, accuracy: number|null, timestamp: number }>}
 */
export async function fetchHighPrecisionLocation() {
  const hasPermission = await requestLocationPermissions();
  if (!hasPermission) {
    throw new Error('Location permission was denied. Please allow location access in device settings.');
  }

  // 1. Hardware GPS via expo-location (FusedLocationProviderClient / Native GPS)
  if (expoLocationModule && typeof expoLocationModule.getCurrentPositionAsync === 'function') {
    try {
      // Check if GPS hardware provider is active on the device
      if (typeof expoLocationModule.hasServicesEnabledAsync === 'function') {
        const servicesEnabled = await expoLocationModule.hasServicesEnabledAsync();
        if (!servicesEnabled) {
          console.warn('[LocationService] Device location services are currently disabled.');
        }
      }

      const position = await expoLocationModule.getCurrentPositionAsync({
        accuracy: expoLocationModule.Accuracy.Highest || expoLocationModule.Accuracy.High,
        maxAge: 0, // Strictly fresh satellite position, 0 cached age
        timeout: 10000,
      });

      if (position && position.coords) {
        const lat = Number(position.coords.latitude);
        const lon = Number(position.coords.longitude);
        if (!isNaN(lat) && !isNaN(lon) && (lat !== 0 || lon !== 0)) {
          return {
            latitude: lat.toFixed(7),
            longitude: lon.toFixed(7),
            accuracy: position.coords.accuracy ? Math.round(position.coords.accuracy * 10) / 10 : null,
            altitude: position.coords.altitude || null,
            timestamp: position.timestamp || Date.now(),
          };
        }
      }
    } catch (expoErr) {
      console.warn('[LocationService] expo-location getCurrentPositionAsync failed, trying fallback:', expoErr.message);
    }
  }

  // 2. Native Geolocation Web / React Native Polyfill Fallback
  if (typeof navigator !== 'undefined' && navigator.geolocation) {
    return new Promise((resolve, reject) => {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const lat = Number(pos.coords.latitude);
          const lon = Number(pos.coords.longitude);
          resolve({
            latitude: lat.toFixed(7),
            longitude: lon.toFixed(7),
            accuracy: pos.coords.accuracy ? Math.round(pos.coords.accuracy * 10) / 10 : null,
            altitude: pos.coords.altitude || null,
            timestamp: pos.timestamp || Date.now(),
          });
        },
        (geoErr) => {
          reject(new Error(`GPS acquisition failed: ${geoErr.message || 'Position unavailable'}`));
        },
        {
          enableHighAccuracy: true,
          timeout: 12000,
          maximumAge: 0,
        }
      );
    });
  }

  throw new Error('Hardware GPS acquisition is not available on this device.');
}

/**
 * Reverse geocodes coordinates into 4 distinct address segments with multi-tier fallback.
 *
 * Segments:
 * 1. Street: house_number + road/thoroughfare
 * 2. Sub-Locality: neighborhood, colony, sector, suburb, village
 * 3. Sub-Administrative Area: City / District / Town
 * 4. Postal Code: PIN code / postcode
 *
 * @param {string|number} latitude
 * @param {string|number} longitude
 * @returns {Promise<{ formattedAddress: string, segments: { street: string, subLocality: string, subAdministrativeArea: string, postalCode: string }, provider: string }>}
 */
export async function reverseGeocodeCoordinates(latitude, longitude) {
  const latNum = Number(latitude);
  const lonNum = Number(longitude);

  if (isNaN(latNum) || isNaN(lonNum) || (latNum === 0 && lonNum === 0)) {
    return {
      formattedAddress: '',
      segments: { street: '', subLocality: '', subAdministrativeArea: '', postalCode: '' },
      provider: 'none',
    };
  }

  // Tier 1: Native Geocoder via expo-location (Android Address object / iOS CLGeocoder)
  if (
    expoLocationModule &&
    typeof expoLocationModule.reverseGeocodeAsync === 'function' &&
    Platform.OS !== 'web'
  ) {
    try {
      const results = await expoLocationModule.reverseGeocodeAsync({
        latitude: latNum,
        longitude: lonNum,
      });

      if (Array.isArray(results) && results.length > 0) {
        const r = results[0];

        // Segment 1: Street
        const streetNum = r.streetNumber || r.subThoroughfare || '';
        const streetName = r.street || r.thoroughfare || r.name || '';
        const street = [streetNum, streetName].filter(Boolean).join(' ').trim();

        // Segment 2: Sub-Locality (neighborhood, colony, sector)
        const subLocality = (r.subLocality || r.district || '').trim();

        // Segment 3: Sub-Administrative Area (City / District)
        const subAdministrativeArea = (r.subregion || r.subAdminArea || r.city || '').trim();

        // Segment 4: Postal Code (PIN code)
        const postalCode = (r.postalCode || '').trim();

        const parts = [street, subLocality, subAdministrativeArea, postalCode].filter(Boolean);
        if (parts.length > 0) {
          return {
            formattedAddress: parts.join(', '),
            segments: { street, subLocality, subAdministrativeArea, postalCode },
            provider: 'native',
          };
        }
      }
    } catch (_) {
      // Gracefully fall through to Nominatim & BigDataCloud HTTP tiers
    }
  }

  // Tier 2: OpenStreetMap (Nominatim) Fallback
  try {
    const nominatimUrl = `https://nominatim.openstreetmap.org/reverse?format=json&lat=${latNum}&lon=${lonNum}&addressdetails=1`;
    const res = await fetch(nominatimUrl, {
      headers: {
        'User-Agent': 'LuxportiaMobile/1.0 (contact@luxportia.com)',
        'Accept-Language': 'en',
      },
    });

    if (res.ok) {
      const data = await res.json();
      const addr = data?.address || {};

      // Segment 1: Street
      const houseNum = addr.house_number || '';
      const road = addr.road || addr.street || addr.lane || addr.pedestrian || addr.footway || '';
      const street = [houseNum, road].filter(Boolean).join(' ').trim();

      // Segment 2: Sub-Locality
      const subLocality = (addr.suburb || addr.neighbourhood || addr.quarter || addr.residential || addr.village || '').trim();

      // Segment 3: Sub-Administrative Area
      const subAdministrativeArea = (addr.city || addr.town || addr.municipality || addr.district || addr.subdistrict || addr.county || '').trim();

      // Segment 4: Postal Code
      const postalCode = (addr.postcode || '').trim();

      const parts = [street, subLocality, subAdministrativeArea, postalCode].filter(Boolean);
      if (parts.length > 0) {
        return {
          formattedAddress: parts.join(', '),
          segments: { street, subLocality, subAdministrativeArea, postalCode },
          provider: 'nominatim',
        };
      }
    }
  } catch (nomErr) {
    console.warn('[LocationService] Nominatim reverse geocode failed:', nomErr.message);
  }

  // Tier 3: BigDataCloud Reverse Geocoder Fallback
  try {
    const bdcUrl = `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${latNum}&longitude=${lonNum}&localityLanguage=en`;
    const bdcRes = await fetch(bdcUrl);

    if (bdcRes.ok) {
      const bdcData = await bdcRes.json();

      // Segment 1: Street
      const street = (bdcData.street || bdcData.lookupSource || '').trim();

      // Segment 2: Sub-Locality
      const subLocality = (bdcData.locality || '').trim();

      // Segment 3: Sub-Administrative Area
      const subAdministrativeArea = (bdcData.city || bdcData.principalSubdivision || '').trim();

      // Segment 4: Postal Code
      const postalCode = (bdcData.postcode || '').trim();

      const parts = [street, subLocality, subAdministrativeArea, postalCode].filter(Boolean);
      if (parts.length > 0) {
        return {
          formattedAddress: parts.join(', '),
          segments: { street, subLocality, subAdministrativeArea, postalCode },
          provider: 'bigdatacloud',
        };
      }
    }
  } catch (bdcErr) {
    console.warn('[LocationService] BigDataCloud reverse geocode failed:', bdcErr.message);
  }

  // Fallback: raw formatted coordinates string
  const rawCoordsStr = `${latNum.toFixed(7)}, ${lonNum.toFixed(7)}`;
  return {
    formattedAddress: rawCoordsStr,
    segments: { street: '', subLocality: '', subAdministrativeArea: '', postalCode: '' },
    provider: 'coordinates_only',
  };
}

/**
 * Unified helper: Acquires fresh high-precision GPS coordinates and resolves 4-segment address.
 *
 * @returns {Promise<{
 *   latitude: string,
 *   longitude: string,
 *   accuracy: number|null,
 *   formattedAddress: string,
 *   address: string,
 *   segments: { street: string, subLocality: string, subAdministrativeArea: string, postalCode: string },
 *   timestamp: number
 * }>}
 */
export async function getHighPrecisionLocationAndAddress() {
  const coords = await fetchHighPrecisionLocation();
  const geoResult = await reverseGeocodeCoordinates(coords.latitude, coords.longitude);

  return {
    latitude: coords.latitude,
    longitude: coords.longitude,
    accuracy: coords.accuracy,
    formattedAddress: geoResult.formattedAddress,
    address: geoResult.formattedAddress,
    segments: geoResult.segments,
    provider: geoResult.provider,
    timestamp: coords.timestamp,
  };
}

export default {
  getCountries,
  getStates,
  getCities,
  resolveCountryIso2,
  requestLocationPermissions,
  fetchHighPrecisionLocation,
  reverseGeocodeCoordinates,
  getHighPrecisionLocationAndAddress,
};
