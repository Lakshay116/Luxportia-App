import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Modal,
} from 'react-native';
import { Calendar } from 'react-native-calendars';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAppTheme } from '../../theme/ThemeContext';

/**
 * Enterprise Themed Date Input Primitive with Calendar Modal
 * 1:1 Parity with Web DateInput
 */
export default function AppDateInput({
  label,
  value,
  onChange = () => {},
  placeholder = 'Select date',
  error,
  disabled = false,
  style,
  minDate,
  maxDate,
  title,
}) {
  const { colors, typography, isDark } = useAppTheme();
  const [isOpen, setIsOpen] = useState(false);

  const todayStr = new Date().toISOString().split('T')[0];
  const selectedDateStr = value ? String(value).split('T')[0] : '';

  const getBorderColor = () => {
    if (error) return colors.error;
    if (disabled) return colors.inputDisabledBorder || colors.border;
    if (isOpen) return colors.primary;
    return colors.border;
  };

  const inputBgColor = disabled
    ? (colors.inputDisabledBg || colors.surfaceSecondary)
    : (colors.inputBg || colors.surface);

  const textColor = disabled
    ? (colors.inputDisabledText || colors.textSecondary)
    : (selectedDateStr ? colors.text : colors.textTertiary);

  const handleOpen = () => {
    if (disabled) return;
    setIsOpen(true);
  };

  const handleSelectDay = (day) => {
    if (day && day.dateString) {
      onChange(day.dateString);
    }
    setIsOpen(false);
  };

  const handleSelectToday = () => {
    onChange(todayStr);
    setIsOpen(false);
  };

  const handleClear = () => {
    onChange('');
    setIsOpen(false);
  };

  const markedDates = selectedDateStr
    ? {
        [selectedDateStr]: {
          selected: true,
          selectedColor: colors.primary,
          selectedTextColor: '#ffffff',
        },
      }
    : {};

  return (
    <View style={[styles.container, style]}>
      {label ? (
        <Text
          allowFontScaling={false}
          style={[
            styles.label,
            { color: error ? colors.error : colors.textSecondary, fontFamily: typography.semiBold },
          ]}
        >
          {label}
        </Text>
      ) : null}

      <TouchableOpacity
        activeOpacity={disabled ? 1 : 0.75}
        onPress={handleOpen}
        style={[
          styles.inputContainer,
          {
            backgroundColor: inputBgColor,
            borderColor: getBorderColor(),
            opacity: disabled ? 0.85 : 1,
          },
        ]}
      >
        <Text
          allowFontScaling={false}
          style={[
            styles.dateText,
            {
              color: textColor,
              fontFamily: typography.regular,
            },
          ]}
          numberOfLines={1}
        >
          {selectedDateStr || placeholder}
        </Text>

        <View style={styles.actionRow}>
          {selectedDateStr && !disabled ? (
            <TouchableOpacity
              onPress={(e) => {
                e.stopPropagation();
                handleClear();
              }}
              style={styles.clearBtn}
              activeOpacity={0.7}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            >
              <MaterialCommunityIcons name="close-circle" size={17} color={colors.textTertiary} />
            </TouchableOpacity>
          ) : null}

          <MaterialCommunityIcons
            name="calendar-blank-outline"
            size={20}
            color={isOpen ? colors.primary : colors.textTertiary}
          />
        </View>
      </TouchableOpacity>

      {error ? (
        <Text
          allowFontScaling={false}
          style={[styles.errorText, { color: colors.error, fontFamily: typography.medium }]}
        >
          {error}
        </Text>
      ) : null}

      {/* Calendar Picker Modal */}
      <Modal
        visible={isOpen}
        transparent
        animationType="fade"
        statusBarTranslucent={true}
        onRequestClose={() => setIsOpen(false)}
      >
        <TouchableOpacity
          style={styles.modalBackdrop}
          activeOpacity={1}
          onPress={() => setIsOpen(false)}
        >
          <TouchableOpacity
            activeOpacity={1}
            style={[
              styles.modalCard,
              {
                backgroundColor: isDark ? colors.surface : '#ffffff',
                borderColor: colors.border,
              },
            ]}
          >
            {/* Modal Header */}
            <View style={[styles.modalHeader, { borderBottomColor: colors.border }]}>
              <View style={styles.titleWithIcon}>
                <MaterialCommunityIcons
                  name="calendar-month-outline"
                  size={20}
                  color={colors.primary}
                  style={{ marginRight: 8 }}
                />
                <Text
                  allowFontScaling={false}
                  style={[styles.modalTitle, { color: colors.text, fontFamily: typography.bold }]}
                >
                  {title || label || 'Select Date'}
                </Text>
              </View>

              <TouchableOpacity
                onPress={() => setIsOpen(false)}
                style={styles.closeBtn}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <MaterialCommunityIcons name="close" size={20} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            {/* Wix Calendar */}
            <View style={styles.calendarContainer}>
              <Calendar
                current={selectedDateStr || todayStr}
                markedDates={markedDates}
                onDayPress={handleSelectDay}
                minDate={minDate}
                maxDate={maxDate}
                enableSwipeMonths={true}
                theme={{
                  backgroundColor: 'transparent',
                  calendarBackground: 'transparent',
                  textSectionTitleColor: isDark ? '#a8a29e' : '#78716c',
                  selectedDayBackgroundColor: colors.primary,
                  selectedDayTextColor: '#ffffff',
                  todayTextColor: colors.primary,
                  dayTextColor: isDark ? '#f5f5f4' : '#1c1917',
                  textDisabledColor: isDark ? '#52525b' : '#d4d4d8',
                  dotColor: colors.primary,
                  selectedDotColor: '#ffffff',
                  arrowColor: colors.primary,
                  monthTextColor: isDark ? '#ffffff' : '#1c1917',
                  indicatorColor: colors.primary,
                  textDayFontSize: 14,
                  textMonthFontSize: 15,
                  textDayHeaderFontSize: 12,
                }}
              />
            </View>

            {/* Modal Footer */}
            <View style={[styles.modalFooter, { borderTopColor: colors.border }]}>
              {selectedDateStr ? (
                <TouchableOpacity
                  onPress={handleClear}
                  style={[
                    styles.footerBtn,
                    {
                      borderColor: isDark ? 'rgba(239, 68, 68, 0.4)' : '#fecaca',
                      backgroundColor: isDark ? 'rgba(239, 68, 68, 0.12)' : '#fef2f2',
                    },
                  ]}
                  activeOpacity={0.7}
                >
                  <Text style={[styles.footerBtnText, { color: '#ef4444' }]}>Clear</Text>
                </TouchableOpacity>
              ) : null}

              <TouchableOpacity
                onPress={handleSelectToday}
                style={[
                  styles.footerBtn,
                  {
                    borderColor: colors.border,
                    backgroundColor: isDark ? colors.surfaceSecondary : '#f4f4f5',
                  },
                ]}
                activeOpacity={0.7}
              >
                <Text style={[styles.footerBtnText, { color: colors.text }]}>Today</Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => setIsOpen(false)}
                style={[
                  styles.footerBtn,
                  styles.primaryFooterBtn,
                  { backgroundColor: colors.primary },
                ]}
                activeOpacity={0.8}
              >
                <Text style={styles.primaryFooterBtnText}>Done</Text>
              </TouchableOpacity>
            </View>
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    marginBottom: 16,
    width: '100%',
  },
  label: {
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 6,
    letterSpacing: 0.2,
  },
  inputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1.2,
    borderRadius: 10,
    paddingHorizontal: 12,
    height: 48,
  },
  dateText: {
    flex: 1,
    fontSize: 14,
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  clearBtn: {
    padding: 2,
  },
  errorText: {
    fontSize: 11,
    marginTop: 4,
    fontWeight: '500',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalCard: {
    width: '100%',
    maxWidth: 360,
    borderRadius: 16,
    borderWidth: 1,
    overflow: 'hidden',
    elevation: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 12,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
  },
  titleWithIcon: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  modalTitle: {
    fontSize: 15,
    fontWeight: '700',
  },
  closeBtn: {
    padding: 4,
  },
  calendarContainer: {
    paddingHorizontal: 8,
    paddingVertical: 10,
  },
  modalFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderTopWidth: 1,
    gap: 10,
  },
  footerBtn: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1,
  },
  footerBtnText: {
    fontSize: 13,
    fontWeight: '600',
  },
  primaryFooterBtn: {
    borderWidth: 0,
    paddingHorizontal: 18,
  },
  primaryFooterBtnText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '700',
  },
});
