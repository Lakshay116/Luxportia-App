import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Animated,
  TouchableOpacity,
  Platform,
  ActivityIndicator,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAppTheme } from '../../theme/ThemeContext';

// Lightweight event emitter for global imperative toast triggers
// Maintains ordered list of mounted containers; top-most (e.g. inside an open Modal) takes priority
const listeners = [];
export const toastEmitter = {
  subscribe: (fn) => {
    listeners.push(fn);
    return () => {
      const idx = listeners.indexOf(fn);
      if (idx !== -1) listeners.splice(idx, 1);
    };
  },
  emit: (event, data) => {
    if (event === 'hide') {
      listeners.forEach((fn) => {
        try {
          fn(event, data);
        } catch (e) {
          console.warn('Toast listener error:', e);
        }
      });
      return;
    }
    // Deliver show event exclusively to the top-most mounted container
    if (listeners.length > 0) {
      const topListener = listeners[listeners.length - 1];
      try {
        topListener(event, data);
      } catch (e) {
        console.warn('Toast listener error:', e);
      }
    }
  },
};

/**
 * Global imperative showToast matching Web frontend API:
 * showToast.success(content, duration)
 * showToast.error(content, duration)
 * showToast.warning(content, duration)
 * showToast.info(content, duration)
 * showToast.loading(content, duration)
 */
export const showToast = {
  success: (content, duration = 3) => {
    toastEmitter.emit('show', {
      type: 'success',
      content: typeof content === 'object' && content?.message ? content.message : String(content || ''),
      duration,
    });
  },
  error: (content, duration = 4) => {
    toastEmitter.emit('show', {
      type: 'error',
      content: typeof content === 'object' && content?.message ? content.message : String(content || 'An error occurred'),
      duration,
    });
  },
  warning: (content, duration = 3) => {
    toastEmitter.emit('show', {
      type: 'warning',
      content: typeof content === 'object' && content?.message ? content.message : String(content || ''),
      duration,
    });
  },
  info: (content, duration = 3) => {
    toastEmitter.emit('show', {
      type: 'info',
      content: typeof content === 'object' && content?.message ? content.message : String(content || ''),
      duration,
    });
  },
  loading: (content, duration = 0) => {
    toastEmitter.emit('show', {
      type: 'loading',
      content: typeof content === 'object' && content?.message ? content.message : String(content || 'Loading...'),
      duration,
    });
  },
  hide: () => {
    toastEmitter.emit('hide');
  },
};

export const toast = showToast;

/**
 * AppToastContainer
 * Mount this component once at the root level of the app (App.js).
 */
export function AppToastContainer() {
  const { colors, isDark } = useAppTheme();
  const insets = useSafeAreaInsets();

  const [toastState, setToastState] = useState(null);
  const translateY = useRef(new Animated.Value(-100)).current;
  const opacity = useRef(new Animated.Value(0)).current;
  const timerRef = useRef(null);

  const hideToast = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }

    Animated.parallel([
      Animated.timing(translateY, {
        toValue: -100,
        duration: 220,
        useNativeDriver: true,
      }),
      Animated.timing(opacity, {
        toValue: 0,
        duration: 200,
        useNativeDriver: true,
      }),
    ]).start(() => {
      setToastState(null);
    });
  }, [translateY, opacity]);

  useEffect(() => {
    const unsubscribe = toastEmitter.subscribe((event, data) => {
      if (event === 'hide') {
        hideToast();
        return;
      }

      if (event === 'show' && data) {
        if (timerRef.current) {
          clearTimeout(timerRef.current);
          timerRef.current = null;
        }

        setToastState(data);

        // Entrance animation
        translateY.setValue(-80);
        opacity.setValue(0);

        Animated.parallel([
          Animated.spring(translateY, {
            toValue: 0,
            tension: 70,
            friction: 9,
            useNativeDriver: true,
          }),
          Animated.timing(opacity, {
            toValue: 1,
            duration: 200,
            useNativeDriver: true,
          }),
        ]).start();

        // Auto-dismiss if duration > 0
        if (data.duration && data.duration > 0) {
          timerRef.current = setTimeout(() => {
            hideToast();
          }, data.duration * 1000);
        }
      }
    });

    return () => {
      unsubscribe();
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [hideToast, translateY, opacity]);

  if (!toastState) return null;

  const getToastConfig = (type) => {
    switch (type) {
      case 'success':
        return {
          icon: 'check-circle',
          iconColor: '#10b981',
          borderLeftColor: '#10b981',
        };
      case 'error':
        return {
          icon: 'alert-circle',
          iconColor: '#ef4444',
          borderLeftColor: '#ef4444',
        };
      case 'warning':
        return {
          icon: 'alert',
          iconColor: '#f59e0b',
          borderLeftColor: '#f59e0b',
        };
      case 'loading':
        return {
          icon: null,
          iconColor: colors.primary,
          borderLeftColor: colors.primary,
        };
      case 'info':
      default:
        return {
          icon: 'information',
          iconColor: '#3b82f6',
          borderLeftColor: '#3b82f6',
        };
    }
  };

  const config = getToastConfig(toastState.type);
  const topOffset = insets.top + (Platform.OS === 'android' ? 12 : 8);

  return (
    <Animated.View
      pointerEvents="box-none"
      style={[
        styles.overlayContainer,
        {
          top: topOffset,
          transform: [{ translateY }],
          opacity,
        },
      ]}
    >
      <TouchableOpacity
        activeOpacity={0.9}
        onPress={hideToast}
        style={[
          styles.toastCard,
          {
            backgroundColor: isDark ? '#1e293b' : '#ffffff',
            borderColor: isDark ? 'rgba(255, 255, 255, 0.1)' : '#e2e8f0',
            borderLeftColor: config.borderLeftColor,
          },
        ]}
      >
        <View style={styles.iconContainer}>
          {toastState.type === 'loading' ? (
            <ActivityIndicator size="small" color={config.iconColor} />
          ) : (
            <MaterialCommunityIcons name={config.icon} size={22} color={config.iconColor} />
          )}
        </View>

        <Text
          style={[
            styles.messageText,
            { color: isDark ? '#f8fafc' : '#0f172a' },
          ]}
          numberOfLines={3}
        >
          {toastState.content}
        </Text>

        <TouchableOpacity onPress={hideToast} style={styles.closeBtn} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
          <MaterialCommunityIcons name="close" size={16} color={colors.textTertiary} />
        </TouchableOpacity>
      </TouchableOpacity>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  overlayContainer: {
    position: 'absolute',
    left: 16,
    right: 16,
    zIndex: 99999,
    elevation: 99999,
    alignItems: 'center',
  },
  toastCard: {
    flexDirection: 'row',
    alignItems: 'center',
    width: '100%',
    maxWidth: 440,
    minHeight: 48,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderLeftWidth: 4,
    ...Platform.select({
      ios: {
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.15,
        shadowRadius: 10,
      },
      android: {
        elevation: 8,
      },
    }),
  },
  iconContainer: {
    marginRight: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  messageText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '600',
    lineHeight: 18,
  },
  closeBtn: {
    padding: 2,
    marginLeft: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

export default showToast;
