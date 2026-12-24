import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TouchableOpacity,
  ActivityIndicator,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAppTheme } from '../../theme/ThemeContext';

// Central event emitter for global imperative showConfirm dialogs
const confirmListeners = new Set();
export const confirmEmitter = {
  subscribe: (fn) => {
    confirmListeners.add(fn);
    return () => confirmListeners.delete(fn);
  },
  emit: (event, data) => {
    confirmListeners.forEach((fn) => {
      try {
        fn(event, data);
      } catch (e) {
        console.warn('[ConfirmDialog] Listener error:', e);
      }
    });
  },
};

/**
 * Global imperative showConfirm matching Web modern dialog API:
 *
 * showConfirm({
 *   title: 'Delete Order',
 *   message: 'Are you sure you want to delete this order? This action cannot be undone.',
 *   confirmText: 'Delete',
 *   cancelText: 'Cancel',
 *   type: 'danger', // 'danger' | 'warning' | 'info' | 'primary'
 *   onConfirm: async () => {},
 *   onCancel: () => {},
 * });
 */
export const showConfirm = (options = {}) => {
  confirmEmitter.emit('show', {
    title: options.title || 'Confirmation',
    message: options.message || 'Are you sure you want to proceed?',
    confirmText: options.confirmText || 'Confirm',
    cancelText: options.cancelText || 'Cancel',
    type: options.type || 'primary',
    onConfirm: options.onConfirm || (() => { }),
    onCancel: options.onCancel || (() => { }),
  });
};

showConfirm.delete = (options = {}) => {
  showConfirm({
    title: options.title || 'Delete Confirmation',
    message: options.message || 'Are you sure you want to delete this item? This action cannot be undone.',
    confirmText: options.confirmText || 'Delete',
    cancelText: options.cancelText || 'Cancel',
    type: 'danger',
    onConfirm: options.onConfirm,
    onCancel: options.onCancel,
  });
};

showConfirm.warning = (options = {}) => {
  showConfirm({
    title: options.title || 'Warning',
    message: options.message || 'Please review before proceeding.',
    confirmText: options.confirmText || 'Proceed',
    cancelText: options.cancelText || 'Cancel',
    type: 'warning',
    onConfirm: options.onConfirm,
    onCancel: options.onCancel,
  });
};

showConfirm.info = (options = {}) => {
  showConfirm({
    title: options.title || 'Notice',
    message: options.message || '',
    confirmText: options.confirmText || 'OK',
    cancelText: options.cancelText || 'Dismiss',
    type: 'info',
    onConfirm: options.onConfirm,
    onCancel: options.onCancel,
  });
};

/**
 * Declarative component for inline or custom use: <AppConfirmModal ... />
 */
export function AppConfirmModal({
  visible = false,
  title = 'Confirmation',
  message = '',
  confirmText = 'Confirm',
  cancelText = 'Cancel',
  type = 'primary', // 'danger' | 'warning' | 'info' | 'primary'
  onConfirm,
  onCancel,
}) {
  const { colors, isDark } = useAppTheme();
  const [loading, setLoading] = useState(false);

  const isDanger = type === 'danger' || type === 'delete';
  const isWarning = type === 'warning';

  const iconName = isDanger
    ? 'alert-circle-outline'
    : isWarning
      ? 'alert-outline'
      : 'help-circle-outline';

  const iconColor = isDanger
    ? '#ef4444'
    : isWarning
      ? '#f59e0b'
      : (colors.primary || '#6366f1');

  const iconBg = isDanger
    ? 'rgba(239, 68, 68, 0.12)'
    : isWarning
      ? 'rgba(245, 158, 11, 0.12)'
      : isDark
        ? 'rgba(99, 102, 241, 0.2)'
        : 'rgba(99, 102, 241, 0.1)';

  const confirmBtnBg = isDanger
    ? '#ef4444'
    : isWarning
      ? '#f59e0b'
      : (colors.primary || '#6366f1');

  const handleConfirmPress = async () => {
    if (!onConfirm) {
      if (onCancel) onCancel();
      return;
    }
    try {
      setLoading(true);
      await Promise.resolve(onConfirm());
    } catch (e) {
      console.warn('[ConfirmDialog] onConfirm failed:', e);
    } finally {
      setLoading(false);
      if (onCancel) onCancel();
    }
  };

  if (!visible) return null;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onCancel}
    >
      <View style={styles.overlay}>
        <TouchableOpacity
          style={styles.backdrop}
          activeOpacity={1}
          onPress={onCancel}
          disabled={loading}
        />

        <View
          style={[
            styles.card,
            {
              backgroundColor: isDark ? '#1e293b' : '#ffffff',
              borderColor: colors.border,
            },
          ]}
        >
          {/* Top Icon Badge */}
          {/* <View style={[styles.iconContainer, { backgroundColor: iconBg }]}>
            <MaterialCommunityIcons name={iconName} size={32} color={iconColor} />
          </View> */}

          {/* Title & Message */}
          <Text style={[styles.title, { color: colors.text }]}>
            {title}
          </Text>

          {message ? (
            <Text style={[styles.message, { color: colors.textSecondary }]}>
              {message}
            </Text>
          ) : null}

          {/* Action Buttons Row */}
          <View style={styles.actionsRow}>
            {cancelText ? (
              <TouchableOpacity
                style={[
                  styles.btn,
                  styles.cancelBtn,
                  {
                    backgroundColor: isDark ? '#334155' : '#f1f5f9',
                    borderColor: colors.border,
                  },
                ]}
                onPress={onCancel}
                disabled={loading}
                activeOpacity={0.7}
              >
                <Text style={[styles.cancelBtnText, { color: colors.text }]}>
                  {cancelText}
                </Text>
              </TouchableOpacity>
            ) : null}

            <TouchableOpacity
              style={[
                styles.btn,
                styles.confirmBtn,
                { backgroundColor: confirmBtnBg },
              ]}
              onPress={handleConfirmPress}
              disabled={loading}
              activeOpacity={0.85}
            >
              {loading ? (
                <ActivityIndicator size="small" color="#ffffff" />
              ) : (
                <Text style={styles.confirmBtnText}>
                  {confirmText}
                </Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

/**
 * AppConfirmContainer
 * Mount this component once at root level in App.js.
 */
export function AppConfirmContainer() {
  const [config, setConfig] = useState(null);

  useEffect(() => {
    const unsub = confirmEmitter.subscribe((event, data) => {
      if (event === 'show') {
        setConfig(data);
      } else if (event === 'hide') {
        setConfig(null);
      }
    });
    return unsub;
  }, []);

  const handleClose = useCallback(() => {
    if (config?.onCancel) {
      config.onCancel();
    }
    setConfig(null);
  }, [config]);

  const handleConfirm = useCallback(async () => {
    if (config?.onConfirm) {
      await Promise.resolve(config.onConfirm());
    }
    setConfig(null);
  }, [config]);

  if (!config) return null;

  return (
    <AppConfirmModal
      visible={Boolean(config)}
      title={config.title}
      message={config.message}
      confirmText={config.confirmText}
      cancelText={config.cancelText}
      type={config.type}
      onConfirm={handleConfirm}
      onCancel={handleClose}
    />
  );
}

export default AppConfirmModal;

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.65)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  backdrop: {
    ...StyleSheet.absoluteFillObject,
  },
  card: {
    width: '100%',
    maxWidth: 360,
    borderRadius: 22,
    borderWidth: 1,
    padding: 22,
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.35,
    shadowRadius: 24,
    elevation: 16,
  },
  iconContainer: {
    width: 60,
    height: 60,
    borderRadius: 30,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  title: {
    fontSize: 18,
    fontWeight: '700',
    textAlign: 'center',
    marginBottom: 8,
  },
  message: {
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
    marginBottom: 20,
  },
  actionsRow: {
    flexDirection: 'row',
    gap: 12,
    width: '100%',
  },
  btn: {
    flex: 1,
    height: 46,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelBtn: {
    borderWidth: StyleSheet.hairlineWidth,
  },
  cancelBtnText: {
    fontSize: 14,
    fontWeight: '600',
  },
  confirmBtn: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 4,
    elevation: 3,
  },
  confirmBtnText: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '700',
  },
});
