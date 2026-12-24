import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Modal,
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
  Linking,
  Dimensions,
  Animated,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAppTheme } from '../../theme/ThemeContext';
import { resolveMediaUrl } from '../../api/apiClient';

const { width: SCREEN_WIDTH, height: SCREEN_HEIGHT } = Dimensions.get('window');
const IMAGE_WIDTH = SCREEN_WIDTH - 24;
const IMAGE_HEIGHT = SCREEN_HEIGHT * 0.65;
const MIN_SCALE = 1;
const MAX_SCALE = 5;

const getTouchMetrics = (touches) => {
  const t0 = touches[0];
  const t1 = touches[1];
  const dx = (t0.pageX ?? t0.locationX ?? 0) - (t1.pageX ?? t1.locationX ?? 0);
  const dy = (t0.pageY ?? t0.locationY ?? 0) - (t1.pageY ?? t1.locationY ?? 0);
  const distance = Math.hypot(dx, dy);
  const midX = ((t0.pageX ?? t0.locationX ?? 0) + (t1.pageX ?? t1.locationX ?? 0)) / 2;
  const midY = ((t0.pageY ?? t0.locationY ?? 0) + (t1.pageY ?? t1.locationY ?? 0)) / 2;
  return { distance, midX, midY };
};

const clampTranslation = (x, y, scale) => {
  if (scale <= 1) return { x: 0, y: 0 };
  const maxX = ((scale - 1) * IMAGE_WIDTH) / 2;
  const maxY = ((scale - 1) * IMAGE_HEIGHT) / 2;
  return {
    x: Math.max(-maxX, Math.min(maxX, x)),
    y: Math.max(-maxY, Math.min(maxY, y)),
  };
};

export default function ImagePreviewModal({
  visible = false,
  onClose = () => {},
  imageUrl = null,
  title = '',
  subtitle = '',
  onDelete = null,
}) {
  const { colors } = useAppTheme();
  const [loading, setLoading] = useState(true);
  const [hasError, setHasError] = useState(false);
  const [isZoomed, setIsZoomed] = useState(false);

  const scaleAnim = useRef(new Animated.Value(1)).current;
  const translateXAnim = useRef(new Animated.Value(0)).current;
  const translateYAnim = useRef(new Animated.Value(0)).current;

  const gestureRef = useRef({
    currentScale: 1,
    baseScale: 1,
    initialDistance: 0,
    initialMid: { x: 0, y: 0 },
    currentTranslate: { x: 0, y: 0 },
    baseTranslate: { x: 0, y: 0 },
    panStart: { x: 0, y: 0 },
    isPinching: false,
    wasPinching: false,
    lastTapTime: 0,
    touchStartPos: { x: 0, y: 0 },
  });

  const resetZoom = useCallback(
    (animated = true) => {
      gestureRef.current = {
        currentScale: 1,
        baseScale: 1,
        initialDistance: 0,
        initialMid: { x: 0, y: 0 },
        currentTranslate: { x: 0, y: 0 },
        baseTranslate: { x: 0, y: 0 },
        panStart: { x: 0, y: 0 },
        isPinching: false,
        wasPinching: false,
        lastTapTime: 0,
        touchStartPos: { x: 0, y: 0 },
      };
      setIsZoomed(false);

      if (animated) {
        Animated.parallel([
          Animated.spring(scaleAnim, {
            toValue: 1,
            useNativeDriver: true,
            friction: 7,
          }),
          Animated.spring(translateXAnim, {
            toValue: 0,
            useNativeDriver: true,
            friction: 7,
          }),
          Animated.spring(translateYAnim, {
            toValue: 0,
            useNativeDriver: true,
            friction: 7,
          }),
        ]).start();
      } else {
        scaleAnim.setValue(1);
        translateXAnim.setValue(0);
        translateYAnim.setValue(0);
      }
    },
    [scaleAnim, translateXAnim, translateYAnim]
  );

  const resolvedUrl = resolveMediaUrl(imageUrl);

  useEffect(() => {
    if (visible) {
      setLoading(true);
      setHasError(false);
      resetZoom(false);
    }
  }, [visible, imageUrl, resetZoom]);

  const handleTouchStart = (e) => {
    const touches = e.nativeEvent.touches || [];
    const g = gestureRef.current;

    if (touches.length >= 2) {
      const { distance, midX, midY } = getTouchMetrics(touches);
      g.isPinching = true;
      g.wasPinching = true;
      g.initialDistance = Math.max(distance, 1);
      g.baseScale = g.currentScale;
      g.initialMid = { x: midX, y: midY };
      g.baseTranslate = { ...g.currentTranslate };
    } else if (touches.length === 1) {
      const tx = touches[0].pageX ?? touches[0].locationX ?? 0;
      const ty = touches[0].pageY ?? touches[0].locationY ?? 0;
      g.isPinching = false;
      g.wasPinching = false;
      g.panStart = { x: tx, y: ty };
      g.touchStartPos = { x: tx, y: ty };
      g.baseTranslate = { ...g.currentTranslate };
    }
  };

  const handleTouchMove = (e) => {
    const touches = e.nativeEvent.touches || [];
    const g = gestureRef.current;

    if (touches.length >= 2) {
      const { distance, midX, midY } = getTouchMetrics(touches);

      if (!g.isPinching || g.initialDistance <= 0) {
        g.isPinching = true;
        g.wasPinching = true;
        g.initialDistance = Math.max(distance, 1);
        g.baseScale = g.currentScale;
        g.initialMid = { x: midX, y: midY };
        g.baseTranslate = { ...g.currentTranslate };
        return;
      }

      const rawScale = g.baseScale * (distance / g.initialDistance);
      const nextScale = Math.max(0.6, Math.min(MAX_SCALE, rawScale));
      g.currentScale = nextScale;
      scaleAnim.setValue(nextScale);
      setIsZoomed(nextScale > 1.05);

      if (nextScale > 1) {
        const rawX = g.baseTranslate.x + (midX - g.initialMid.x);
        const rawY = g.baseTranslate.y + (midY - g.initialMid.y);
        const clamped = clampTranslation(rawX, rawY, nextScale);
        g.currentTranslate = clamped;
        translateXAnim.setValue(clamped.x);
        translateYAnim.setValue(clamped.y);
      } else {
        g.currentTranslate = { x: 0, y: 0 };
        translateXAnim.setValue(0);
        translateYAnim.setValue(0);
      }
    } else if (touches.length === 1) {
      const tx = touches[0].pageX ?? touches[0].locationX ?? 0;
      const ty = touches[0].pageY ?? touches[0].locationY ?? 0;

      // If transitioning down from 2 fingers to 1 finger, re-anchor pan start smoothly
      if (g.isPinching) {
        g.isPinching = false;
        g.panStart = { x: tx, y: ty };
        g.baseTranslate = { ...g.currentTranslate };
        return;
      }

      if (g.currentScale > 1.02) {
        const rawX = g.baseTranslate.x + (tx - g.panStart.x);
        const rawY = g.baseTranslate.y + (ty - g.panStart.y);
        const clamped = clampTranslation(rawX, rawY, g.currentScale);
        g.currentTranslate = clamped;
        translateXAnim.setValue(clamped.x);
        translateYAnim.setValue(clamped.y);
      }
    }
  };

  const handleTouchEnd = (e) => {
    const touches = e.nativeEvent.touches || [];
    const g = gestureRef.current;

    if (touches.length === 1) {
      // One finger still remaining on screen after lifting second finger
      const tx = touches[0].pageX ?? touches[0].locationX ?? 0;
      const ty = touches[0].pageY ?? touches[0].locationY ?? 0;
      g.isPinching = false;
      g.baseScale = g.currentScale;
      g.panStart = { x: tx, y: ty };
      g.baseTranslate = { ...g.currentTranslate };
      return;
    }

    if (touches.length === 0) {
      g.isPinching = false;
      g.initialDistance = 0;

      if (g.currentScale < MIN_SCALE) {
        resetZoom(true);
        return;
      }

      g.baseScale = g.currentScale;
      const clamped = clampTranslation(g.currentTranslate.x, g.currentTranslate.y, g.currentScale);
      g.currentTranslate = clamped;
      g.baseTranslate = clamped;
      translateXAnim.setValue(clamped.x);
      translateYAnim.setValue(clamped.y);

      // Check for single-finger double-tap to toggle zoom
      if (!g.wasPinching) {
        const changed = e.nativeEvent.changedTouches?.[0];
        const endX = changed ? (changed.pageX ?? changed.locationX ?? 0) : g.touchStartPos.x;
        const endY = changed ? (changed.pageY ?? changed.locationY ?? 0) : g.touchStartPos.y;
        const moveDist = Math.hypot(endX - g.touchStartPos.x, endY - g.touchStartPos.y);

        if (moveDist < 14) {
          const now = Date.now();
          if (now - g.lastTapTime < 280) {
            g.lastTapTime = 0;
            if (g.currentScale > 1.05) {
              resetZoom(true);
            } else {
              const targetScale = 2.5;
              g.currentScale = targetScale;
              g.baseScale = targetScale;
              g.currentTranslate = { x: 0, y: 0 };
              g.baseTranslate = { x: 0, y: 0 };
              setIsZoomed(true);
              Animated.parallel([
                Animated.spring(scaleAnim, {
                  toValue: targetScale,
                  useNativeDriver: true,
                  friction: 7,
                }),
                Animated.spring(translateXAnim, {
                  toValue: 0,
                  useNativeDriver: true,
                  friction: 7,
                }),
                Animated.spring(translateYAnim, {
                  toValue: 0,
                  useNativeDriver: true,
                  friction: 7,
                }),
              ]).start();
            }
          } else {
            g.lastTapTime = now;
          }
        }
      }
      g.wasPinching = false;
    }
  };

  if (!visible || !resolvedUrl) return null;

  const handleDownload = async () => {
    try {
      await Linking.openURL(resolvedUrl);
    } catch (err) {
      console.warn('Error opening image URL:', err);
    }
  };

  return (
    <Modal
      visible={visible}
      transparent={true}
      animationType="fade"
      statusBarTranslucent={true}
      onRequestClose={onClose}
    >
      <View style={styles.overlay}>
        {/* 1. Header Bar */}
        <View style={styles.headerBar}>
          <View style={styles.headerTextContainer}>
            {title ? (
              <Text style={styles.headerTitle} numberOfLines={1}>
                {title}
              </Text>
            ) : null}
            {subtitle ? (
              <Text style={styles.headerSubtitle} numberOfLines={1}>
                {subtitle}
              </Text>
            ) : null}
          </View>

          <View style={styles.headerActions}>
            {isZoomed ? (
              <TouchableOpacity
                style={styles.closeButton}
                onPress={() => resetZoom(true)}
                activeOpacity={0.7}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              >
                <MaterialCommunityIcons name="magnify-minus-outline" size={22} color="#ffffff" />
              </TouchableOpacity>
            ) : null}

            {onDelete ? (
              <TouchableOpacity
                style={styles.deleteHeaderButton}
                onPress={onDelete}
                activeOpacity={0.7}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              >
                <MaterialCommunityIcons name="trash-can-outline" size={22} color="#ef4444" />
              </TouchableOpacity>
            ) : null}

            <TouchableOpacity
              style={styles.closeButton}
              onPress={onClose}
              activeOpacity={0.7}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            >
              <MaterialCommunityIcons name="close" size={24} color="#ffffff" />
            </TouchableOpacity>
          </View>
        </View>

        {/* 2. Centered Large Image with Any-Direction Two-Finger Pinch Zoom & Pan */}
        <View
          style={styles.imageWrapper}
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
          onTouchCancel={handleTouchEnd}
        >
          {loading ? (
            <View style={styles.loaderContainer}>
              <ActivityIndicator size="large" color="#ffffff" />
            </View>
          ) : null}

          {hasError ? (
            <View style={styles.errorContainer}>
              <MaterialCommunityIcons name="image-broken-variant" size={48} color="#ef4444" />
              <Text style={styles.errorText}>Unable to load image</Text>
              <Text style={styles.errorSubtext}>{resolvedUrl}</Text>
            </View>
          ) : (
            <Animated.Image
              source={{ uri: resolvedUrl }}
              style={[
                styles.largeImage,
                {
                  transform: [
                    { translateX: translateXAnim },
                    { translateY: translateYAnim },
                    { scale: scaleAnim },
                  ],
                },
              ]}
              resizeMode="contain"
              onLoadStart={() => {
                setLoading(true);
                setHasError(false);
              }}
              onLoad={() => {
                setLoading(false);
                setHasError(false);
              }}
              onError={() => {
                setLoading(false);
                setHasError(true);
              }}
            />
          )}
        </View>

        {/* 3. Bottom Action Bar */}
        <View style={styles.footerBar}>
          <TouchableOpacity
            style={[styles.downloadButton, { backgroundColor: colors.primary }]}
            onPress={handleDownload}
            activeOpacity={0.8}
          >
            <MaterialCommunityIcons name="download" size={20} color="#ffffff" style={{ marginRight: 8 }} />
            <Text style={styles.downloadButtonText}>Open / Download Original Image</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.92)',
    justifyContent: 'space-between',
  },
  headerBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingTop: 50,
    paddingBottom: 14,
    zIndex: 10,
  },
  headerTextContainer: {
    flex: 1,
    marginRight: 14,
  },
  headerTitle: {
    color: '#ffffff',
    fontSize: 16,
    fontWeight: '800',
    letterSpacing: -0.2,
  },
  headerSubtitle: {
    color: 'rgba(255, 255, 255, 0.7)',
    fontSize: 13,
    fontWeight: '500',
    marginTop: 2,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  deleteHeaderButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(239, 68, 68, 0.22)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(255, 255, 255, 0.15)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  imageWrapper: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  loaderContainer: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 2,
  },
  errorContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  errorText: {
    color: '#ffffff',
    fontSize: 16,
    fontWeight: '700',
    marginTop: 12,
  },
  errorSubtext: {
    color: 'rgba(255, 255, 255, 0.5)',
    fontSize: 11,
    marginTop: 6,
    textAlign: 'center',
  },
  largeImage: {
    width: SCREEN_WIDTH - 24,
    height: SCREEN_HEIGHT * 0.65,
  },
  footerBar: {
    paddingHorizontal: 20,
    paddingBottom: 36,
    paddingTop: 12,
    alignItems: 'center',
    zIndex: 10,
  },
  downloadButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 13,
    paddingHorizontal: 24,
    borderRadius: 12,
    width: '100%',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 8,
    elevation: 4,
  },
  downloadButtonText: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '700',
  },
});
