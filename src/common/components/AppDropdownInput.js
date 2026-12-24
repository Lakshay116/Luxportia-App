import React, { useState, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  ScrollView,
  Modal,
  Dimensions,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAppTheme } from '../../theme/ThemeContext';

/**
 * Enterprise Floating Popover Dropdown Component for Mobile
 * Renders as an elevated, floating overlay (via transparent Modal)
 * with zero layout shift, modern card elevation, and smart directional positioning.
 */
export default function AppDropdownInput({
  label,
  value,
  onSelect = () => {},
  onChange,
  options = [],
  placeholder = 'Select an option...',
  error,
  searchable = undefined,
  creatable = false,
  allowClear = false,
  footerAction = null,
  compact = false,
  style,
  disabled = false,
}) {
  const { colors, isDark } = useAppTheme();
  const triggerRef = useRef(null);

  const [isOpen, setIsOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [coords, setCoords] = useState({ x: 0, y: 0, width: 0, height: 48 });

  // Normalize options: supports array of strings or array of { label, value }
  const formattedOptions = options.map((opt) => {
    if (typeof opt === 'string') {
      return { label: opt, value: opt };
    }
    return opt;
  });

  const selectedOption = formattedOptions.find((opt) => opt.value === value);
  const displayLabel = selectedOption ? selectedOption.label : value || '';

  const trimmedQuery = searchQuery.trim();
  const hasExactMatch = formattedOptions.some(
    (opt) => opt.label.toLowerCase() === trimmedQuery.toLowerCase()
  );
  const showCreateOption = creatable && trimmedQuery.length > 0 && !hasExactMatch;

  // Determine if search input should be visible (auto for > 5 options, or always if creatable)
  const showSearch = searchable !== undefined ? searchable : (creatable || formattedOptions.length > 5);

  const filteredOptions = formattedOptions.filter((opt) =>
    opt.label.toLowerCase().includes(trimmedQuery.toLowerCase())
  );

  const handleToggle = () => {
    if (disabled) return;
    if (isOpen) {
      setIsOpen(false);
      return;
    }

    if (triggerRef.current?.measureInWindow) {
      triggerRef.current.measureInWindow((x, y, width, height) => {
        const { width: winWidth } = Dimensions.get('window');
        setCoords({
          x: typeof x === 'number' && !isNaN(x) ? x : 16,
          y: typeof y === 'number' && !isNaN(y) ? y : 100,
          width: typeof width === 'number' && width > 0 ? width : winWidth - 32,
          height: typeof height === 'number' && height > 0 ? height : 48,
        });
        setIsOpen(true);
        setSearchQuery('');
      });
    } else {
      setIsOpen(true);
      setSearchQuery('');
    }
  };

  const handleSelect = (optValue) => {
    onSelect(optValue);
    if (typeof onChange === 'function') {
      onChange(optValue);
    }
    setIsOpen(false);
    setSearchQuery('');
  };

  const dropdownBgColor = disabled
    ? (colors.inputDisabledBg || colors.surfaceSecondary)
    : (colors.inputBg || colors.surface);

  const dropdownBorderColor = error
    ? colors.error
    : disabled
    ? (colors.inputDisabledBorder || colors.border)
    : isOpen
    ? colors.primary
    : colors.border;

  const valueTextColor = disabled
    ? (colors.inputDisabledText || colors.textSecondary)
    : displayLabel
    ? colors.text
    : colors.textTertiary;

  const chevronColor = disabled
    ? (colors.inputDisabledText || colors.textTertiary)
    : isOpen
    ? colors.primary
    : colors.textSecondary;

  // Coordinate Calculations for Floating Overlay
  const { width: SCREEN_WIDTH, height: SCREEN_HEIGHT } = Dimensions.get('window');
  const dropdownWidth = Math.min(Math.max(coords.width, 240), SCREEN_WIDTH - 24);

  let dropdownLeft = coords.x;
  if (dropdownLeft + dropdownWidth > SCREEN_WIDTH - 12) {
    dropdownLeft = SCREEN_WIDTH - dropdownWidth - 12;
  }
  if (dropdownLeft < 12) {
    dropdownLeft = 12;
  }

  // Calculate dynamic content height for positioning
  const estimatedListHeight = Math.min(
    filteredOptions.length * 44 + (showCreateOption ? 48 : 0),
    190
  );
  const totalMenuHeight =
    (showSearch ? 52 : 0) +
    Math.max(estimatedListHeight, 56) +
    (footerAction ? 44 : 0) +
    16;

  const spaceBelow = SCREEN_HEIGHT - (coords.y + coords.height);
  const spaceAbove = coords.y;
  const openAbove = spaceBelow < totalMenuHeight + 20 && spaceAbove > totalMenuHeight;

  const dropdownTop = openAbove
    ? Math.max(24, coords.y - totalMenuHeight - 6)
    : Math.min(coords.y + coords.height + 6, SCREEN_HEIGHT - totalMenuHeight - 24);

  return (
    <View style={[styles.container, compact && styles.containerCompact, style]}>
      {label ? (
        <Text
          style={[
            styles.label,
            compact && styles.labelCompact,
            { color: error ? colors.error : colors.textSecondary },
          ]}
        >
          {label}
        </Text>
      ) : null}

      {/* Main Input Box (Trigger) - Fixed dimensions to prevent layout shifts */}
      <View
        ref={triggerRef}
        collapsable={false}
        style={[
          styles.inputBox,
          compact && styles.inputBoxCompact,
          {
            backgroundColor: dropdownBgColor,
            borderColor: dropdownBorderColor,
            opacity: disabled ? 0.85 : 1,
          },
        ]}
      >
        <TouchableOpacity
          onPress={handleToggle}
          activeOpacity={0.8}
          disabled={disabled}
          style={styles.triggerTouch}
        >
          <Text
            style={[
              styles.valueText,
              compact && styles.valueTextCompact,
              {
                flex: 0,
                color: valueTextColor,
                fontWeight: displayLabel && !disabled ? '600' : '400',
              },
            ]}
            numberOfLines={1}
          >
            {displayLabel || placeholder}
          </Text>
        </TouchableOpacity>

        {allowClear && Boolean(displayLabel) && !disabled ? (
          <TouchableOpacity
            onPress={() => handleSelect('')}
            hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }}
            style={styles.clearBtn}
          >
            <MaterialCommunityIcons
              name="close-circle"
              size={16}
              color={colors.textTertiary}
            />
          </TouchableOpacity>
        ) : null}

        <TouchableOpacity
          onPress={handleToggle}
          activeOpacity={0.8}
          disabled={disabled}
          hitSlop={{ top: 8, bottom: 8, left: 4, right: 8 }}
        >
          <MaterialCommunityIcons
            name={isOpen ? 'chevron-up' : 'chevron-down'}
            size={20}
            color={chevronColor}
          />
        </TouchableOpacity>
      </View>

      {/* Floating Modern Dropdown Menu (Over/Above Inputs with Zero Layout Shift) */}
      <Modal
        visible={isOpen}
        transparent={true}
        animationType="fade"
        statusBarTranslucent={true}
        onRequestClose={() => setIsOpen(false)}
      >
        <View style={styles.modalOverlay}>
          {/* Outside Dismiss Backdrop */}
          <TouchableOpacity
            style={StyleSheet.absoluteFill}
            activeOpacity={1}
            onPress={() => setIsOpen(false)}
          />

          {/* Elevated Floating Popover Card */}
          <View
            style={[
              styles.floatingCard,
              {
                top: dropdownTop,
                left: dropdownLeft,
                width: dropdownWidth,
                backgroundColor: isDark ? colors.card : colors.surface,
                borderColor: isDark ? 'rgba(255, 255, 255, 0.12)' : colors.border,
                shadowOpacity: isDark ? 0.45 : 0.15,
              },
            ]}
          >
            {/* Inline Modern Search Bar (If searchable) */}
            {showSearch && (
              <View
                style={[
                  styles.searchBox,
                  {
                    backgroundColor: isDark ? 'rgba(255, 255, 255, 0.06)' : colors.surfaceSecondary,
                    borderColor: colors.border,
                  },
                ]}
              >
                <MaterialCommunityIcons
                  name="magnify"
                  size={16}
                  color={colors.textTertiary}
                  style={{ marginRight: 6 }}
                />
                <TextInput
                  style={[styles.searchInput, { color: colors.text }]}
                  placeholder="Search options..."
                  placeholderTextColor={colors.textTertiary}
                  value={searchQuery}
                  onChangeText={setSearchQuery}
                  autoCorrect={false}
                  autoCapitalize="none"
                />
                {searchQuery ? (
                  <TouchableOpacity
                    onPress={() => setSearchQuery('')}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  >
                    <MaterialCommunityIcons
                      name="close-circle"
                      size={16}
                      color={colors.textTertiary}
                    />
                  </TouchableOpacity>
                ) : null}
              </View>
            )}

            {/* Options Scroll List */}
            <ScrollView
              style={styles.optionsList}
              nestedScrollEnabled={true}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={true}
            >
              {showCreateOption && (
                <TouchableOpacity
                  onPress={() => handleSelect(trimmedQuery)}
                  activeOpacity={0.7}
                  style={[
                    styles.optionItem,
                    styles.createOptionItem,
                    {
                      backgroundColor: isDark ? 'rgba(99, 102, 241, 0.18)' : '#eef2ff',
                      borderBottomWidth: 1,
                      borderBottomColor: colors.border,
                    },
                  ]}
                >
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
                    <MaterialCommunityIcons
                      name="plus-circle"
                      size={17}
                      color={colors.primary}
                    />
                    <Text
                      style={[
                        styles.optionText,
                        {
                          color: colors.primary,
                          fontWeight: '700',
                        },
                      ]}
                      numberOfLines={1}
                    >
                      Create "{trimmedQuery}"
                    </Text>
                  </View>
                </TouchableOpacity>
              )}

              {filteredOptions.length > 0 ? (
                filteredOptions.map((opt) => {
                  const isSelected = opt.value === value;
                  return (
                    <TouchableOpacity
                      key={String(opt.value)}
                      onPress={() => handleSelect(opt.value)}
                      activeOpacity={0.7}
                      style={[
                        styles.optionItem,
                        {
                          backgroundColor: isSelected
                            ? isDark
                              ? 'rgba(99, 102, 241, 0.16)'
                              : 'rgba(99, 102, 241, 0.08)'
                            : 'transparent',
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.optionText,
                          {
                            color: isSelected ? colors.primary : colors.text,
                            fontWeight: isSelected ? '700' : '500',
                          },
                        ]}
                        numberOfLines={1}
                      >
                        {opt.label}
                      </Text>

                      {isSelected ? (
                        <MaterialCommunityIcons
                          name="check"
                          size={16}
                          color={colors.primary}
                        />
                      ) : null}
                    </TouchableOpacity>
                  );
                })
              ) : !showCreateOption ? (
                <View style={styles.emptyContainer}>
                  <Text style={[styles.emptyText, { color: colors.textTertiary }]}>
                    No matching options
                  </Text>
                </View>
              ) : null}
            </ScrollView>

            {/* Sticky Bottom Footer Action (e.g. "+ Add Color") */}
            {footerAction && (
              <View
                style={[
                  styles.footerActionWrap,
                  { borderTopColor: colors.border },
                ]}
              >
                <TouchableOpacity
                  onPress={() => {
                    setIsOpen(false);
                    setSearchQuery('');
                    if (footerAction.onPress) {
                      footerAction.onPress();
                    }
                  }}
                  activeOpacity={0.75}
                  style={[
                    styles.footerActionButton,
                    {
                      backgroundColor: isDark ? 'rgba(99, 102, 241, 0.14)' : 'rgba(99, 102, 241, 0.08)',
                    },
                  ]}
                >
                  <MaterialCommunityIcons
                    name={footerAction.icon || 'plus'}
                    size={16}
                    color={colors.primary}
                  />
                  <Text style={[styles.footerActionText, { color: colors.primary }]}>
                    {footerAction.label || 'Add New'}
                  </Text>
                </TouchableOpacity>
              </View>
            )}
          </View>
        </View>
      </Modal>

      {/* Error Message */}
      {error ? (
        <Text style={[styles.errorText, { color: colors.error }]}>{error}</Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    marginBottom: 16,
  },
  containerCompact: {
    marginBottom: 0,
  },
  label: {
    fontSize: 13,
    fontWeight: '600',
    marginBottom: 6,
  },
  labelCompact: {
    fontSize: 12,
    marginBottom: 4,
  },
  inputBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    height: 48,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 14,
  },
  inputBoxCompact: {
    height: 36,
    borderRadius: 8,
    paddingHorizontal: 10,
  },
  valueText: {
    fontSize: 14,
    flex: 1,
    marginRight: 8,
  },
  valueTextCompact: {
    fontSize: 13,
    marginRight: 4,
  },
  triggerTouch: {
    flex: 1,
    height: '100%',
    justifyContent: 'center',
  },
  clearBtn: {
    marginRight: 4,
  },
  errorText: {
    fontSize: 11,
    marginTop: 4,
    fontWeight: '500',
  },
  modalOverlay: {
    flex: 1,
  },
  floatingCard: {
    position: 'absolute',
    borderWidth: 1,
    borderRadius: 14,
    paddingVertical: 8,
    paddingHorizontal: 8,
    maxHeight: 280,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowRadius: 18,
    elevation: 16,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 38,
    borderRadius: 8,
    borderWidth: 1,
    paddingHorizontal: 10,
    marginBottom: 6,
    marginTop: 2,
  },
  searchInput: {
    flex: 1,
    fontSize: 13,
    paddingVertical: 0,
  },
  optionsList: {
    maxHeight: 210,
  },
  optionItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    paddingHorizontal: 10,
    borderRadius: 8,
    marginVertical: 1.5,
  },
  createOptionItem: {
    marginBottom: 4,
  },
  optionText: {
    fontSize: 13,
    flex: 1,
    marginRight: 8,
  },
  emptyContainer: {
    paddingVertical: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyText: {
    fontSize: 12,
  },
  footerActionWrap: {
    borderTopWidth: 1,
    paddingTop: 6,
    marginTop: 4,
  },
  footerActionButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 9,
    paddingHorizontal: 10,
    borderRadius: 8,
  },
  footerActionText: {
    fontSize: 13,
    fontWeight: '700',
  },
});
