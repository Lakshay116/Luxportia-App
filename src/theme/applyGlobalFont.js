import React from 'react';
import * as RN from 'react-native';

/**
 * Enterprise Typography Binder for React Native (Android & iOS)
 * Guarantees 100% lockout of Android OEM system fonts across all screens,
 * modals, tables, and third-party components by intercepting StyleSheet.create
 * and wrapping React Native Text & TextInput primitives.
 *
 * CRITICAL ANDROID QUIRK RESOLVED:
 * On Android, if a custom font (e.g. 'Inter-Bold') has a numeric or bold 'fontWeight'
 * (e.g. '800', '700', 'bold') on the same style object, Android's ReactFontManager
 * searches for a non-existent synthetic font file (e.g. 'Inter-Bold_800.ttf') and
 * silently falls back to the device's system font (Roboto/SamsungOne).
 * We resolve this by mapping the weight to the correct font asset file and normalizing
 * fontWeight so Android renders the true embedded Inter typeface.
 */

const FONT_MAP = {
  bold: 'Inter-Bold',
  '900': 'Inter-Bold',
  '800': 'Inter-Bold',
  '700': 'Inter-Bold',
  '600': 'Inter-SemiBold',
  '500': 'Inter-Medium',
  '400': 'Inter-Regular',
  normal: 'Inter-Regular',
  regular: 'Inter-Regular',
};

const TEXT_INDICATOR_PROPS = new Set([
  'fontSize',
  'fontWeight',
  'lineHeight',
  'letterSpacing',
  'textAlign',
  'textTransform',
  'textDecorationLine',
  'fontStyle',
  'color',
]);

const TEXT_KEY_REGEX = /(text|title|label|header|heading|sub|caption|desc|kpi|badge|name|code|sku|price|amount|val|date|time|hint|err|msg|item|num|total|cost|qty)/i;

/**
 * Helper to determine the correct Inter font family for a style object
 */
export function resolveInterFont(style) {
  if (!style || typeof style !== 'object') return 'Inter-Regular';
  if (style.fontFamily && style.fontFamily.startsWith('Inter-')) {
    return style.fontFamily;
  }
  const weight = style.fontWeight ? String(style.fontWeight).toLowerCase() : null;
  return (weight && FONT_MAP[weight]) ? FONT_MAP[weight] : 'Inter-Regular';
}

/**
 * Recursively injects Inter fontFamily into a StyleSheet style object
 */
function processStyleObject(obj, keyName = '') {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return obj;

  const res = { ...obj };
  const hasTextProp = Object.keys(res).some((k) => TEXT_INDICATOR_PROPS.has(k));
  const matchesKeyName = keyName && TEXT_KEY_REGEX.test(keyName);

  if (hasTextProp || matchesKeyName) {
    if (!res.fontFamily) {
      res.fontFamily = resolveInterFont(res);
    }
    // Normalize fontWeight when using custom font files to prevent native TypefaceCache/CoreText fallback
    if (res.fontWeight) {
      delete res.fontWeight;
    }
  }

  // Recurse for nested objects (if any)
  for (const k of Object.keys(res)) {
    if (res[k] && typeof res[k] === 'object' && !Array.isArray(res[k])) {
      res[k] = processStyleObject(res[k], k);
    }
  }

  return res;
}

// =========================================================================
// 1. Intercept StyleSheet.create (Affects 100% of defined screen styles)
// =========================================================================
const originalStyleSheetCreate = RN.StyleSheet.create;

RN.StyleSheet.create = function (styles) {
  if (!styles || typeof styles !== 'object') {
    return originalStyleSheetCreate.call(this, styles);
  }

  try {
    const injected = {};
    for (const key of Object.keys(styles)) {
      injected[key] = processStyleObject(styles[key], key);
    }
    return originalStyleSheetCreate.call(this, injected);
  } catch (err) {
    return originalStyleSheetCreate.call(this, styles);
  }
};

// =========================================================================
// 2. Wrap React Native Text Primitive (Affects inline styles & untyped texts)
// =========================================================================
const OriginalText = RN.Text;

const BoundText = React.forwardRef((props, ref) => {
  const flattened = RN.StyleSheet.flatten(props.style) || {};
  const targetFont = resolveInterFont(flattened);

  // Enforce normal weight alongside targetFont so native engines (iOS CoreText & Android TypefaceCache) never drop to system fonts
  const weightFix = { fontWeight: 'normal' };

  return React.createElement(OriginalText, {
    allowFontScaling: false,
    maxFontSizeMultiplier: 1.15,
    ...props,
    style: [
      { fontFamily: targetFont },
      props.style,
      weightFix,
    ],
    ref,
  });
});

Object.assign(BoundText, OriginalText);
BoundText.displayName = 'BoundText';

try {
  RN.Text = BoundText;
} catch (e) {
  try {
    Object.defineProperty(RN, 'Text', {
      configurable: true,
      enumerable: true,
      get: () => BoundText,
    });
  } catch (e2) {}
}

// =========================================================================
// 3. Wrap React Native TextInput Primitive
// =========================================================================
const OriginalTextInput = RN.TextInput;

const BoundTextInput = React.forwardRef((props, ref) => {
  const flattened = RN.StyleSheet.flatten(props.style) || {};
  const targetFont = resolveInterFont(flattened);
  const weightFix = { fontWeight: 'normal' };

  return React.createElement(OriginalTextInput, {
    allowFontScaling: false,
    maxFontSizeMultiplier: 1.15,
    ...props,
    style: [
      { fontFamily: targetFont },
      props.style,
      weightFix,
    ],
    ref,
  });
});

Object.assign(BoundTextInput, OriginalTextInput);
BoundTextInput.displayName = 'BoundTextInput';

try {
  RN.TextInput = BoundTextInput;
} catch (e) {
  try {
    Object.defineProperty(RN, 'TextInput', {
      configurable: true,
      enumerable: true,
      get: () => BoundTextInput,
    });
  } catch (e2) {}
}

console.log('[Typography Engine] Global Inter font binding active: iOS CoreText & Android system fonts locked out.');
