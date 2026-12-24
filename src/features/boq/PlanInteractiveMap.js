import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  View,
  Text,
  Image,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
  Modal,
  ScrollView,
  Linking,
  Switch,
  Pressable,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming,
  withSpring,
  runOnJS,
} from 'react-native-reanimated';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { Image as ExpoImage } from 'expo-image';
import Svg, { Polygon, Ellipse, Rect, Text as SvgText, G } from 'react-native-svg';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAppTheme } from '../../theme/ThemeContext';
import { AppButton, AppTextInput, showToast } from '../../common/components';
import { resolveMediaUrl } from '../../api/apiClient';
import layoutPlanService, { decodeFileName } from '../../api/layoutPlanService';
import PdfToImageBridge from './PdfToImageBridge';
import {
  mapPoint,
  linesInPieces,
  linesNearPieces,
  fromPhotoResult,
  pieceKeyOf,
  describeCadPiece,
  sizeLabel,
} from './boqReviewUtils';

const MAX_ZOOM = 6;
const MIN_ZOOM = 1;
const RENDER_MULT = 3;

function ScaledMarkerDot({
  line,
  displayX,
  displayY,
  label,
  isSelected,
  canDrag,
  disabled,
  dimmed,
  frame,
  canvasScale,
  itemDragging,
  colors,
  onPress,
  onDrop,
}) {
  const dotSize = isSelected ? 24 : 18;
  const baseX = (typeof displayX === 'number' ? displayX : line.MarkerX) * frame.w;
  const baseY = (typeof displayY === 'number' ? displayY : line.MarkerY) * frame.h;

  const offsetX = useSharedValue(0);
  const offsetY = useSharedValue(0);
  const liftScale = useSharedValue(1);

  useEffect(() => {
    offsetX.value = 0;
    offsetY.value = 0;
  }, [line.LayoutLineId, displayX, displayY, line.MarkerX, line.MarkerY, offsetX, offsetY]);

  const dragGesture = Gesture.Pan()
    .enabled(Boolean(isSelected && canDrag && !disabled))
    .minDistance(2)
    .onBegin(() => {
      itemDragging.value = true;
      liftScale.value = withSpring(1.3, { damping: 14, stiffness: 220 });
    })
    .onUpdate((e) => {
      const effScale = Math.max(1, canvasScale.value || 1) / RENDER_MULT;
      const nextX = Math.min(frame.w, Math.max(0, baseX + e.translationX / effScale));
      const nextY = Math.min(frame.h, Math.max(0, baseY + e.translationY / effScale));
      offsetX.value = nextX - baseX;
      offsetY.value = nextY - baseY;
    })
    .onEnd(() => {
      liftScale.value = withSpring(1, { damping: 14, stiffness: 220 });
      const fx = Math.min(1, Math.max(0, (baseX + offsetX.value) / (frame.w || 1)));
      const fy = Math.min(1, Math.max(0, (baseY + offsetY.value) / (frame.h || 1)));
      runOnJS(onDrop)(line, fx, fy);
    })
    .onFinalize(() => {
      itemDragging.value = false;
      liftScale.value = withSpring(1, { damping: 14, stiffness: 220 });
    });

  const animatedStyle = useAnimatedStyle(() => {
    const inv = RENDER_MULT / Math.max(1, canvasScale.value || 1);
    return {
      transform: [
        { translateX: offsetX.value },
        { translateY: offsetY.value },
        { scale: liftScale.value * inv },
      ],
    };
  });

  const hitSize = isSelected && canDrag ? 36 : dotSize;

  return (
    <GestureDetector gesture={dragGesture}>
      <Animated.View
        style={[
          styles.dotWrapper,
          {
            width: hitSize,
            height: hitSize,
            left: baseX - hitSize / 2,
            top: baseY - hitSize / 2,
            zIndex: isSelected ? 28 : 10,
          },
          animatedStyle,
        ]}
      >
        <TouchableOpacity
          disabled={disabled}
          onPress={onPress}
          activeOpacity={0.85}
          hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
          style={[
            styles.dotInner,
            {
              width: dotSize,
              height: dotSize,
              borderRadius: dotSize / 2,
              backgroundColor: isSelected ? colors.error : colors.primary,
              borderColor: colors.surface,
              opacity: dimmed ? 0.45 : 1,
            },
          ]}
        >
          <Text
            style={[
              styles.dotText,
              { color: colors.activeNavText, fontSize: isSelected ? 10 : 9 },
            ]}
          >
            {label}
          </Text>
        </TouchableOpacity>
      </Animated.View>
    </GestureDetector>
  );
}

function PhotoFurnitureBox({
  furn,
  dotLabel = null,
  isSelected,
  editable,
  usingCadImage = false,
  frame,
  cadData,
  canvasScale,
  furnDragging,
  colors,
  onSelect,
  onDropMove,
  onRotate,
  onDelete,
}) {
  const isRound = Boolean(furn.diameterMm || furn.shape === 'Round');
  const rawL = Number(furn.diameterMm || furn.lengthMm || 1000);
  const rawW = Number(isRound ? rawL : furn.widthMm || 800);
  const turn = Number(furn.turn || 0) % 4;
  const dispMmW = turn % 2 ? rawW : rawL;
  const dispMmH = turn % 2 ? rawL : rawW;

  const pageWidthMm = Number(cadData?.pageWidthMm || 15000);
  const pxPerMm = frame.w > 0 && pageWidthMm > 0 ? frame.w / pageWidthMm : 0.02;
  const boxW = Math.max(22, dispMmW * pxPerMm);
  const boxH = Math.max(22, dispMmH * pxPerMm);

  const [dispX, dispY] =
    !usingCadImage &&
      cadData?.place &&
      cadData?.orig &&
      typeof furn.x === 'number' &&
      typeof furn.y === 'number'
      ? mapPoint([furn.x, furn.y], cadData.place, cadData.orig)
      : [furn.x ?? 0.45, furn.y ?? 0.45];

  const baseLeft = dispX * frame.w;
  const baseTop = dispY * frame.h;

  const dragX = useSharedValue(0);
  const dragY = useSharedValue(0);

  useEffect(() => {
    dragX.value = 0;
    dragY.value = 0;
  }, [furn.id, furn.x, furn.y, dragX, dragY]);

  const pan = Gesture.Pan()
    .enabled(Boolean(editable && isSelected))
    .minDistance(2)
    .onBegin(() => {
      furnDragging.value = true;
    })
    .onUpdate((e) => {
      const effScale = Math.max(1, canvasScale.value || 1) / RENDER_MULT;
      const nextLeft = Math.min(frame.w - boxW, Math.max(0, baseLeft + e.translationX / effScale));
      const nextTop = Math.min(frame.h - boxH, Math.max(0, baseTop + e.translationY / effScale));
      dragX.value = nextLeft - baseLeft;
      dragY.value = nextTop - baseTop;
    })
    .onEnd(() => {
      const newOrigX = Math.min(1, Math.max(0, (baseLeft + dragX.value) / (frame.w || 1)));
      const newOrigY = Math.min(1, Math.max(0, (baseTop + dragY.value) / (frame.h || 1)));
      const newCenterOrigX = Math.min(
        1,
        Math.max(0, (baseLeft + dragX.value + boxW / 2) / (frame.w || 1))
      );
      const newCenterOrigY = Math.min(
        1,
        Math.max(0, (baseTop + dragY.value + boxH / 2) / (frame.h || 1))
      );
      runOnJS(onDropMove)(furn, newOrigX, newOrigY, newCenterOrigX, newCenterOrigY);
    })
    .onFinalize(() => {
      furnDragging.value = false;
    });

  const animatedBox = useAnimatedStyle(() => ({
    transform: [{ translateX: dragX.value }, { translateY: dragY.value }],
  }));

  const animatedLabel = useAnimatedStyle(() => ({
    transform: [{ scale: RENDER_MULT / Math.max(1, canvasScale.value || 1) }],
  }));

  const photoUri = furn.photoUrl ? resolveMediaUrl(furn.photoUrl) : null;
  const dimLabel = isRound ? `Ø ${Math.round(rawL)}` : `${Math.round(rawL)} × ${Math.round(rawW)}`;

  return (
    <GestureDetector gesture={pan}>
      <Animated.View
        style={[
          styles.photoFurnWrap,
          {
            left: baseLeft,
            top: baseTop,
            width: boxW,
            height: boxH,
            zIndex: isSelected ? 30 : 16,
          },
          animatedBox,
        ]}
      >
        {/* Inline Floating Rotate + Delete Icon Toolbar (1:1 Web) */}
        {isSelected && editable && (
          <Animated.View
            style={[
              styles.inlineFurnToolbar,
              {
                bottom: boxH + 6,
                backgroundColor: colors.surface,
                borderColor: colors.border,
              },
              animatedLabel,
            ]}
          >
            <TouchableOpacity
              onPress={onRotate}
              hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
              style={styles.inlineToolBtn}
              activeOpacity={0.7}
            >
              <MaterialCommunityIcons name="rotate-right" size={16} color={colors.text} />
            </TouchableOpacity>
            <View style={[styles.inlineToolDivider, { backgroundColor: colors.border }]} />
            <TouchableOpacity
              onPress={onDelete}
              hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
              style={styles.inlineToolBtn}
              activeOpacity={0.7}
            >
              <MaterialCommunityIcons name="trash-can-outline" size={16} color={colors.error} />
            </TouchableOpacity>
          </Animated.View>
        )}

        <TouchableOpacity
          activeOpacity={0.85}
          onPress={onSelect}
          style={[
            styles.photoFurnBox,
            {
              width: boxW,
              height: boxH,
              borderRadius: isRound ? boxW / 2 : 4,
              borderColor: isSelected ? colors.primary : colors.textSecondary,
              backgroundColor: colors.surface,
            },
          ]}
        >
          {photoUri ? (
            <Image
              source={{ uri: photoUri }}
              style={{
                width: '100%',
                height: '100%',
                borderRadius: isRound ? boxW / 2 : 3,
                transform: [{ rotate: `${turn * 90}deg` }],
              }}
              resizeMode="cover"
            />
          ) : (
            <MaterialCommunityIcons
              name="sofa-outline"
              size={Math.min(18, boxW * 0.55)}
              color={colors.primary}
            />
          )}
          {dotLabel !== null && dotLabel !== undefined && (
            <Animated.View
              pointerEvents="none"
              style={[
                styles.photoCenteredDot,
                {
                  backgroundColor: isSelected ? colors.error : colors.primary,
                  borderColor: colors.surface,
                },
                animatedLabel,
              ]}
            >
              <Text style={[styles.dotText, { color: colors.activeNavText }]}>{dotLabel}</Text>
            </Animated.View>
          )}
        </TouchableOpacity>

        <Animated.View
          pointerEvents="none"
          style={[
            styles.photoDimAnchor,
            { top: boxH + 2 },
            animatedLabel,
          ]}
        >
          <View
            style={[
              styles.photoDimPill,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <Text style={[styles.photoDimText, { color: colors.text }]} numberOfLines={1}>
              {dimLabel}
            </Text>
          </View>
        </Animated.View>
      </Animated.View>
    </GestureDetector>
  );
}

export default function PlanInteractiveMap({
  plan,
  sheet,
  editable,
  lines = [],
  numberOf,
  roomNameMap,
  selectedId,
  onSelectLine,
  onViewInList,
  onEditLine,
  onMoveLine,
  picking = false,
  onTogglePick,
  onPickSpot,
  pendingSpot = null,
  onPlanChanged,
}) {
  const { colors } = useAppTheme();

  const sheetId = sheet?.LayoutSheetId || null;
  const hasCad = Boolean(plan?.CadFile) && Boolean(sheetId);
  const rawImageUrl = sheet ? sheet.ImageUrl : plan?.ImageUrl;
  const imageSrc = resolveMediaUrl(rawImageUrl);
  const originalFileUrl = resolveMediaUrl(plan?.FileUrl);

  const [viewport, setViewport] = useState({ width: 0, height: 0 });
  const [imgAspect, setImgAspect] = useState(1.33); // width / height

  // CAD board state (loaded lazily when CAD is attached)
  const [cadData, setCadData] = useState(null);
  const [cadRendered, setCadRendered] = useState(null); // { uri, width, height } from headless PDF.js
  const [cadPieces, setCadPieces] = useState(null);
  const [cadBusy, setCadBusy] = useState('');
  const [attachingCad, setAttachingCad] = useState(false);

  // Remove furniture mode
  const [removing, setRemoving] = useState(false);
  const [pickedKeys, setPickedKeys] = useState([]);
  const [confirmRemove, setConfirmRemove] = useState(null); // { pieces, found, near, ticked }

  // Add from photo mode
  const [photoSourceOpen, setPhotoSourceOpen] = useState(false);
  const [readingPhoto, setReadingPhoto] = useState(false);
  const [photoDraft, setPhotoDraft] = useState(null);
  const [savingPhoto, setSavingPhoto] = useState(false);
  const [selectedFurnId, setSelectedFurnId] = useState(null);

  // Reset modes when sheet changes
  useEffect(() => {
    setRemoving(false);
    setPickedKeys([]);
    setSelectedFurnId(null);
    setCadData(null);
    setCadRendered(null);
    setCadPieces(null);
  }, [sheetId]);

  const usingCadImage = Boolean(hasCad && cadRendered?.uri && cadData?.place && cadData?.orig);
  const displayImageSrc = usingCadImage ? cadRendered.uri : imageSrc;

  // Measure natural image ratio
  useEffect(() => {
    if (usingCadImage && cadRendered?.width > 0 && cadRendered?.height > 0) {
      setImgAspect(cadRendered.width / cadRendered.height);
      return;
    }
    if (!imageSrc) return;
    Image.getSize(
      imageSrc,
      (w, h) => {
        if (w > 0 && h > 0) setImgAspect(w / h);
      },
      () => { }
    );
  }, [imageSrc, usingCadImage, cadRendered]);

  // Legacy /layout-plans/edit/* endpoints were removed in PR #43; CAD removal lives in BOQWorkspaceScreen.
  const loadCadMeta = useCallback(async () => null, []);

  useEffect(() => {
    if (hasCad && sheetId) {
      loadCadMeta();
    }
  }, [hasCad, sheetId, loadCadMeta]);

  // ---- 60fps Reanimated Pinch + Pan + DoubleTap ----
  const scale = useSharedValue(1);
  const savedScale = useSharedValue(1);
  const tx = useSharedValue(0);
  const ty = useSharedValue(0);
  const savedTx = useSharedValue(0);
  const savedTy = useSharedValue(0);
  const furnDragging = useSharedValue(false);

  // Fit frame dimensions inside viewport
  const frame = useMemo(() => {
    if (!viewport.width || !viewport.height) return { w: 320, h: 240 };
    const vw = viewport.width;
    const vh = viewport.height;
    if (vw / vh > imgAspect) {
      return { w: vh * imgAspect, h: vh };
    }
    return { w: vw, h: vw / imgAspect };
  }, [viewport, imgAspect]);

  // Static 3x high-res layout dimensions (Android/iOS rasterize full native pixels, zero blur on zoom)
  const canvasFrame = useMemo(
    () => ({ w: frame.w * RENDER_MULT, h: frame.h * RENDER_MULT }),
    [frame.w, frame.h]
  );

  const resetZoom = useCallback(() => {
    scale.value = withTiming(1, { duration: 180 });
    savedScale.value = 1;
    tx.value = withTiming(0, { duration: 180 });
    ty.value = withTiming(0, { duration: 180 });
    savedTx.value = 0;
    savedTy.value = 0;
  }, [scale, savedScale, tx, ty, savedTx, savedTy]);

  const stepZoom = useCallback(
    (delta) => {
      const next = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Number((scale.value + delta).toFixed(2))));
      scale.value = withTiming(next, { duration: 160 });
      savedScale.value = next;
      if (next === 1) {
        tx.value = withTiming(0, { duration: 160 });
        ty.value = withTiming(0, { duration: 160 });
        savedTx.value = 0;
        savedTy.value = 0;
      }
    },
    [scale, savedScale, tx, ty, savedTx, savedTy]
  );

  // Convert a tap inside the frame to normalized [0..1] PDF coords (or hit-test CAD piece in Remove mode)
  const handleFrameTap = useCallback(
    (localX, localY) => {
      if (!frame.w || !frame.h) return;
      const fx = Math.min(1, Math.max(0, localX / frame.w));
      const fy = Math.min(1, Math.max(0, localY / frame.h));

      if (removing && cadPieces && cadPieces.length > 0) {
        const [px, py] =
          !usingCadImage && cadData?.orig && cadData?.place
            ? mapPoint([fx, fy], cadData.orig, cadData.place)
            : [fx, fy];
        const hit = cadPieces
          .filter((p) => px >= p.x0 && px <= p.x1 && py >= p.y0 && py <= p.y1)
          .sort((a, b) => (a.x1 - a.x0) * (a.y1 - a.y0) - (b.x1 - b.x0) * (b.y1 - b.y0))[0];
        if (hit) {
          const key = pieceKeyOf(hit);
          setPickedKeys((prev) =>
            prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
          );
        }
        return;
      }

      if (picking && onPickSpot) {
        const [origX, origY] =
          usingCadImage && cadData?.place && cadData?.orig
            ? mapPoint([fx, fy], cadData.place, cadData.orig)
            : [fx, fy];
        onPickSpot(
          Math.min(1, Math.max(0, origX)),
          Math.min(1, Math.max(0, origY))
        );
      }
    },
    [frame.w, frame.h, removing, cadPieces, usingCadImage, cadData, picking, onPickSpot]
  );

  const handleDotDrop = useCallback(
    (line, fx, fy) => {
      const [origX, origY] =
        usingCadImage && cadData?.place && cadData?.orig
          ? mapPoint([fx, fy], cadData.place, cadData.orig)
          : [fx, fy];
      onMoveLine?.(
        line,
        Math.min(1, Math.max(0, origX)),
        Math.min(1, Math.max(0, origY))
      );
    },
    [usingCadImage, cadData, onMoveLine]
  );

  const pinchGesture = Gesture.Pinch()
    .onUpdate((e) => {
      const next = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, savedScale.value * e.scale));
      scale.value = next;
    })
    .onEnd(() => {
      savedScale.value = scale.value;
      if (scale.value <= 1.02) {
        scale.value = withTiming(1, { duration: 150 });
        savedScale.value = 1;
        tx.value = withTiming(0, { duration: 150 });
        ty.value = withTiming(0, { duration: 150 });
        savedTx.value = 0;
        savedTy.value = 0;
      }
    });

  const panGesture = Gesture.Pan()
    .minDistance(4)
    .onUpdate((e) => {
      if (furnDragging.value || scale.value <= 1) return;
      const maxX = ((frame.w * scale.value) - frame.w) / 2 + 40;
      const maxY = ((frame.h * scale.value) - frame.h) / 2 + 40;
      tx.value = Math.min(maxX, Math.max(-maxX, savedTx.value + e.translationX));
      ty.value = Math.min(maxY, Math.max(-maxY, savedTy.value + e.translationY));
    })
    .onEnd(() => {
      if (furnDragging.value) return;
      savedTx.value = tx.value;
      savedTy.value = ty.value;
    });

  const doubleTapGesture = Gesture.Tap()
    .numberOfTaps(2)
    .onEnd(() => {
      if (scale.value > 1.2) {
        scale.value = withTiming(1, { duration: 180 });
        savedScale.value = 1;
        tx.value = withTiming(0, { duration: 180 });
        ty.value = withTiming(0, { duration: 180 });
        savedTx.value = 0;
        savedTy.value = 0;
      } else {
        scale.value = withTiming(2.4, { duration: 180 });
        savedScale.value = 2.4;
      }
    });

  const singleTapGesture = Gesture.Tap()
    .enabled(picking || removing)
    .numberOfTaps(1)
    .onEnd((e) => {
      if (!(picking || removing) || !viewport.width || !viewport.height || !frame.w || !frame.h) {
        return;
      }
      const s = scale.value > 0 ? scale.value : 1;
      const cx = (e.x - viewport.width / 2 - tx.value) / s;
      const cy = (e.y - viewport.height / 2 - ty.value) / s;
      const localX = cx + frame.w / 2;
      const localY = cy + frame.h / 2;
      if (localX >= 0 && localX <= frame.w && localY >= 0 && localY <= frame.h) {
        runOnJS(handleFrameTap)(localX, localY);
      }
    });

  const composedGesture = Gesture.Simultaneous(
    pinchGesture,
    panGesture,
    Gesture.Exclusive(doubleTapGesture, singleTapGesture)
  );

  const animatedCanvasStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: tx.value },
      { translateY: ty.value },
      { scale: scale.value / RENDER_MULT },
    ],
  }));

  // ---- Attach DXF ----
  const handleAttachCad = async () => {
    if (!editable || attachingCad) return;
    try {
      const res = await DocumentPicker.getDocumentAsync({
        type: '*/*',
        copyToCacheDirectory: true,
        multiple: false,
      });
      if (res.canceled || !res.assets?.[0]) return;
      const asset = res.assets[0];
      const cleanName = decodeFileName(asset.name || '');
      if (/\.dwg$/i.test(cleanName)) {
        showToast.error(
          'This is a DWG file. Save it as DXF first (in AutoCAD: Save As, then DXF).'
        );
        return;
      }
      if (!/\.dxf$/i.test(cleanName)) {
        showToast.error('The CAD file must be a DXF.');
        return;
      }
      setAttachingCad(true);
      await layoutPlanService.attachCad(plan.LayoutPlanId, { ...asset, name: cleanName });
      showToast.success('The CAD file is attached to the plan.');
      await onPlanChanged?.();
    } catch (err) {
      showToast.error(err?.response?.data?.message || err?.message || 'Could not attach DXF');
    } finally {
      setAttachingCad(false);
    }
  };

  // ---- Remove Furniture (CAD pieces) ----
  const startRemoving = async () => {
    if (!hasCad) return;
    if (picking) onTogglePick?.();
    setRemoving(true);
    setPickedKeys([]);
    if (!cadData) {
      setCadBusy('Loading CAD layout...');
      await loadCadMeta();
    }
    if (!cadPieces) {
      setCadBusy('Measuring furniture on the plan...');
      try {
        const res = await layoutPlanService.editPieces(sheetId);
        setCadPieces(res?.pieces || []);
      } catch (err) {
        showToast.error(err?.message || 'Could not measure CAD pieces');
        setRemoving(false);
      } finally {
        setCadBusy('');
      }
    }
  };

  const stopRemoving = () => {
    setRemoving(false);
    setPickedKeys([]);
  };

  const mappedCadPieces = useMemo(() => {
    if (!removing || !cadPieces || !cadData?.place || !cadData?.orig) return [];
    const toDisplay = (fx, fy) =>
      usingCadImage ? [fx, fy] : mapPoint([fx, fy], cadData.place, cadData.orig);
    return cadPieces
      .map((p) => {
        const [x0, y0] = toDisplay(p.x0, p.y0);
        const [x1, y1] = toDisplay(p.x1, p.y1);
        const left = Math.min(x0, x1);
        const top = Math.min(y0, y1);
        const width = Math.abs(x1 - x0);
        const height = Math.abs(y1 - y0);
        const outlinePts =
          Array.isArray(p.outline) && p.outline.length >= 3
            ? p.outline.map(([ox, oy]) => toDisplay(ox, oy))
            : null;
        const longMm = Math.round(Math.max(p.wMm || 0, p.hMm || 0));
        const shortMm = Math.round(Math.min(p.wMm || 0, p.hMm || 0));
        const unsure = p.confidence === 'low';
        const dashed = p.confidence === 'medium';
        return {
          raw: p,
          key: pieceKeyOf(p),
          left,
          top,
          width,
          height,
          cx: left + width / 2,
          cy: top + height / 2,
          outlinePts,
          round: Boolean(p.round),
          unsure,
          dashed,
          label: p.round ? `Ø ${longMm}` : `${longMm} x ${shortMm}`,
        };
      })
      .filter((b) => b.width > 0.004 && b.height > 0.004);
  }, [removing, cadPieces, cadData, usingCadImage]);

  const toggleCadPiece = (key) => {
    setPickedKeys((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const askDeleteCadPieces = () => {
    if (!pickedKeys.length || !cadPieces || !cadData) {
      showToast.warning('Tap a piece on the plan first.');
      return;
    }
    const chosenPieces = cadPieces.filter((p) => pickedKeys.includes(pieceKeyOf(p)));
    const found = linesInPieces(lines, chosenPieces, cadData.orig, cadData.place);
    const near = linesNearPieces(
      lines,
      chosenPieces,
      cadData.orig,
      cadData.place,
      0.03,
      found.map((f) => f.line.LayoutLineId)
    );
    setConfirmRemove({
      pieces: chosenPieces,
      found,
      near,
      ticked: found.map((f) => f.line.LayoutLineId),
    });
  };

  const executeDeleteCadPieces = async () => {
    if (!confirmRemove) return;
    const { pieces: gone, ticked } = confirmRemove;
    setConfirmRemove(null);
    setCadBusy('Removing selected furniture...');
    try {
      const origins = Array.from(new Set(gone.flatMap((p) => p.origins || [])));
      const label = gone.map(describeCadPiece).join('; ').slice(0, 200);
      await layoutPlanService.editRemove(sheetId, { origins, label, lineIds: ticked });
      setPickedKeys([]);
      setCadPieces(null);
      showToast.success(
        `${gone.length === 1 ? '1 piece' : `${gone.length} pieces`} removed${ticked.length ? ` (${ticked.length} list line${ticked.length === 1 ? '' : 's'} removed)` : ''}.`
      );
      await onPlanChanged?.();
      await loadCadMeta();
    } catch (err) {
      showToast.error(err?.response?.data?.message || err?.message || 'Could not remove pieces');
    } finally {
      setCadBusy('');
    }
  };

  const handleUndoRemove = async () => {
    setCadBusy('Undoing last removal...');
    try {
      await layoutPlanService.editUndo(sheetId);
      setCadPieces(null);
      showToast.success('Last removal undone.');
      await onPlanChanged?.();
      await loadCadMeta();
    } catch (err) {
      showToast.error(err?.response?.data?.message || err?.message || 'Nothing to undo');
    } finally {
      setCadBusy('');
    }
  };

  // ---- Add from Photo (Camera or Browse Gallery) ----
  const handlePickPhotoFrom = async (source) => {
    setPhotoSourceOpen(false);
    if (!editable || !hasCad || readingPhoto) return;
    try {
      let res;
      if (source === 'camera') {
        const perm = await ImagePicker.requestCameraPermissionsAsync();
        if (!perm.granted) {
          showToast.warning('Camera permission is required.');
          return;
        }
        res = await ImagePicker.launchCameraAsync({
          mediaTypes: ['images'],
          base64: true,
          quality: 0.75,
        });
      } else {
        const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!perm.granted) {
          showToast.warning('Photo library permission is required.');
          return;
        }
        res = await ImagePicker.launchImageLibraryAsync({
          mediaTypes: ['images'],
          base64: true,
          quality: 0.75,
        });
      }
      if (res.canceled || !res.assets?.[0]) return;
      const asset = res.assets[0];
      if (!asset.base64) {
        showToast.error('Could not read photo data.');
        return;
      }
      setReadingPhoto(true);
      let aiResult = null;
      try {
        aiResult = await layoutPlanService.editPhoto(asset.base64);
      } catch (err) {
        showToast.warning(
          err?.message || 'AI could not read this photo. Enter the size manually.'
        );
      }
      const parsed = fromPhotoResult(aiResult, asset.fileName || 'Furniture');
      setPhotoDraft({
        ...parsed,
        LText: parsed.L ? String(parsed.L) : '',
        WText: parsed.W ? String(parsed.W) : '',
        HText: parsed.H ? String(parsed.H) : '',
        photoDataUri: `data:${asset.mimeType || 'image/jpeg'};base64,${asset.base64}`,
        previewUri: asset.uri,
        sizeEdited: false,
      });
    } catch (err) {
      showToast.error(err?.message || 'Could not open photo');
    } finally {
      setReadingPhoto(false);
    }
  };

  const submitPhotoFurniture = async () => {
    if (!photoDraft) return;
    const L = Number(photoDraft.LText);
    const W = photoDraft.round ? L : Number(photoDraft.WText);
    const H = photoDraft.HText ? Number(photoDraft.HText) : null;
    if (!(L > 0) || (!photoDraft.round && !(W > 0))) {
      showToast.warning('Enter valid furniture dimensions first.');
      return;
    }
    setSavingPhoto(true);
    try {
      const body = {
        name: String(photoDraft.name || '').trim() || 'Furniture',
        kind: photoDraft.kind || String(photoDraft.name || '').trim() || 'Furniture',
        turn: 0,
        shape: photoDraft.round ? 'Round' : 'Rectangular',
        ...(photoDraft.round ? { diameterMm: L } : { lengthMm: L, widthMm: W }),
        ...(H > 0 ? { heightMm: H } : {}),
        x: 0.45,
        y: 0.45,
        markerX: 0.5,
        markerY: 0.5,
        photo: photoDraft.photoDataUri,
        sizeSource: photoDraft.sizeEdited ? 'manual' : photoDraft.sizeSource,
      };
      await layoutPlanService.editAddFurniture(sheetId, body);
      setPhotoDraft(null);
      showToast.success(`${body.name} added to the plan and furniture list.`);
      await onPlanChanged?.();
      await loadCadMeta();
    } catch (err) {
      showToast.error(err?.response?.data?.message || err?.message || 'Could not add furniture');
    } finally {
      setSavingPhoto(false);
    }
  };

  const handleRotateFurniture = async (f) => {
    try {
      await layoutPlanService.editUpdateFurniture(f.id, {
        name: f.name,
        kind: f.kind || f.name,
        turn: ((f.turn || 0) + 1) % 4,
        shape: f.shape || null,
        ...(f.diameterMm ? { diameterMm: f.diameterMm } : { lengthMm: f.lengthMm, widthMm: f.widthMm }),
        ...(f.heightMm ? { heightMm: f.heightMm } : {}),
        x: f.x,
        y: f.y,
        markerX: f.markerX ?? f.x,
        markerY: f.markerY ?? f.y,
      });
      await loadCadMeta();
      await onPlanChanged?.();
    } catch (err) {
      showToast.error(err?.message || 'Could not rotate furniture');
    }
  };

  const handleMoveFurniture = async (f, newDispX, newDispY, newCenterDispX, newCenterDispY) => {
    try {
      const [placeX, placeY] =
        !usingCadImage && cadData?.orig && cadData?.place
          ? mapPoint([newDispX, newDispY], cadData.orig, cadData.place)
          : [newDispX, newDispY];
      const [markerOrigX, markerOrigY] =
        usingCadImage && cadData?.place && cadData?.orig
          ? mapPoint([newCenterDispX, newCenterDispY], cadData.place, cadData.orig)
          : [newCenterDispX, newCenterDispY];
      await layoutPlanService.editUpdateFurniture(f.id, {
        name: f.name,
        kind: f.kind || f.name,
        turn: f.turn || 0,
        shape: f.shape || null,
        ...(f.diameterMm
          ? { diameterMm: f.diameterMm }
          : { lengthMm: f.lengthMm, widthMm: f.widthMm }),
        ...(f.heightMm ? { heightMm: f.heightMm } : {}),
        x: Math.min(1, Math.max(0, Number(placeX.toFixed(6)))),
        y: Math.min(1, Math.max(0, Number(placeY.toFixed(6)))),
        markerX: Math.min(1, Math.max(0, Number(markerOrigX.toFixed(6)))),
        markerY: Math.min(1, Math.max(0, Number(markerOrigY.toFixed(6)))),
      });
      await loadCadMeta();
      await onPlanChanged?.();
    } catch (err) {
      showToast.error(err?.message || 'Could not move furniture');
    }
  };

  const handleDeleteFurniture = async (f) => {
    try {
      await layoutPlanService.editDeleteFurniture(f.id);
      setSelectedFurnId(null);
      showToast.success(`${f.name} removed from the plan and list.`);
      await loadCadMeta();
      await onPlanChanged?.();
    } catch (err) {
      showToast.error(err?.message || 'Could not delete furniture');
    }
  };

  const placedLines = useMemo(
    () => lines.filter((l) => typeof l.MarkerX === 'number' && typeof l.MarkerY === 'number'),
    [lines]
  );
  const unplacedCount = lines.length - placedLines.length;
  const selectedLine = useMemo(
    () => lines.find((l) => l.LayoutLineId === selectedId) || null,
    [lines, selectedId]
  );
  const cadFurnitureList = cadData?.furniture || [];
  const photoOwnedLineIds = useMemo(
    () => new Set(cadFurnitureList.map((f) => f.lineId).filter(Boolean)),
    [cadFurnitureList]
  );
  const selectedFurn =
    cadFurnitureList.find(
      (f) => f.id === selectedFurnId || (f.lineId && f.lineId === selectedId)
    ) || null;
  const removalCount = cadData?.removals?.length || 0;

  const bannerMessage = picking
    ? 'Tap the missing furniture spot on the plan.'
    : removing
      ? 'Tap CAD boxes to mark them red, then tap Take out.'
      : selectedLine && editable
        ? `Drag #${numberOf?.get(selectedLine.LayoutLineId)} ${selectedLine.Label} to move it · Pinch to zoom.`
        : 'Pinch to zoom · Tap a numbered dot to select & drag.';

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      {/* Map Action Toolbar */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={[
          styles.toolbarScroll,
          { backgroundColor: colors.surface, borderBottomColor: colors.border },
        ]}
        contentContainerStyle={styles.toolbarContent}
      >
        {editable && imageSrc && (
          <TouchableOpacity
            onPress={() => {
              if (removing) stopRemoving();
              onTogglePick?.();
            }}
            style={[
              styles.toolChip,
              {
                backgroundColor: picking ? colors.primary : colors.surfaceSecondary,
                borderColor: picking ? colors.primary : colors.border,
              },
            ]}
            activeOpacity={0.75}
          >
            {/* <MaterialCommunityIcons
              name="plus"
              size={15}
              color={picking ? colors.activeNavText : colors.text}
            /> */}
            <Text
              style={[
                styles.toolChipText,
                { color: picking ? colors.activeNavText : colors.text },
              ]}
            >
              {picking ? 'Cancel' : 'Add New Item'}
            </Text>
          </TouchableOpacity>
        )}

        {editable && !hasCad && sheetId && (
          <TouchableOpacity
            onPress={handleAttachCad}
            disabled={attachingCad}
            style={[
              styles.toolChip,
              { backgroundColor: colors.primaryLight, borderColor: colors.primary },
            ]}
            activeOpacity={0.75}
          >
            <MaterialCommunityIcons name="file-upload-outline" size={15} color={colors.primary} />
            <Text style={[styles.toolChipText, { color: colors.primary }]}>
              {attachingCad ? 'Attaching DXF...' : 'Attach DXF file'}
            </Text>
          </TouchableOpacity>
        )}

        {originalFileUrl && (
          <TouchableOpacity
            onPress={() => Linking.openURL(originalFileUrl).catch(() => { })}
            style={[
              styles.toolChip,
              { backgroundColor: colors.surfaceSecondary, borderColor: colors.border },
            ]}
            activeOpacity={0.75}
          >
            {/* <MaterialCommunityIcons name="open-in-new" size={15} color={colors.text} /> */}
            <Text style={[styles.toolChipText, { color: colors.text }]}>View PDF</Text>
          </TouchableOpacity>
        )}
      </ScrollView>

      {/* Hint Strip */}
      <View
        style={[
          styles.hintStrip,
          {
            backgroundColor: picking
              ? colors.infoLight
              : removing
                ? colors.errorLight
                : colors.surfaceSecondary,
          },
        ]}
      >
        <Text
          style={[
            styles.hintText,
            {
              color: picking
                ? colors.info
                : removing
                  ? colors.error
                  : colors.textSecondary,
            },
          ]}
          numberOfLines={2}
        >
          {bannerMessage}
        </Text>
      </View>

      {/* 60fps Gesture Canvas */}
      <View
        style={[styles.canvasViewport, { backgroundColor: colors.surfaceSecondary }]}
        onLayout={(e) => {
          const { width, height } = e.nativeEvent.layout;
          if (width > 0 && height > 0) setViewport({ width, height });
        }}
      >
        {displayImageSrc ? (
          <GestureDetector gesture={composedGesture}>
            <View style={styles.canvasCenter}>
              <Animated.View
                style={[
                  {
                    width: canvasFrame.w,
                    height: canvasFrame.h,
                    position: 'relative',
                    backgroundColor: colors.surface,
                  },
                  animatedCanvasStyle,
                ]}
              >
                <ExpoImage
                  source={{ uri: displayImageSrc }}
                  contentFit="contain"
                  allowDownsampling={false}
                  cachePolicy="memory-disk"
                  transition={0}
                  style={{ width: canvasFrame.w, height: canvasFrame.h }}
                />

                {/* 1:1 Web CadLayer SVG Outlines (when Remove mode is active) */}
                {removing && mappedCadPieces.length > 0 && (
                  <Svg
                    pointerEvents="none"
                    width={canvasFrame.w}
                    height={canvasFrame.h}
                    style={StyleSheet.absoluteFill}
                  >
                    {mappedCadPieces.map((b) => {
                      const isPicked = pickedKeys.includes(b.key);
                      const strokeColor = isPicked
                        ? colors.error
                        : b.unsure
                          ? colors.warning
                          : colors.textSecondary;
                      const fillColor = isPicked
                        ? colors.errorLight
                        : b.unsure
                          ? colors.warningLight
                          : colors.surfaceSecondary;
                      const fillOpacity = isPicked ? 0.45 : b.unsure ? 0.22 : 0.16;
                      const strokeWidth = (isPicked ? 2 : 1.15) * RENDER_MULT;
                      const dashArray = !isPicked && (b.dashed || b.unsure)
                        ? `${5 * RENDER_MULT},${3 * RENDER_MULT}`
                        : undefined;
                      const bx = b.left * canvasFrame.w;
                      const by = b.top * canvasFrame.h;
                      const bw = b.width * canvasFrame.w;
                      const bh = b.height * canvasFrame.h;
                      const cx = b.cx * canvasFrame.w;
                      const cy = b.cy * canvasFrame.h;
                      const fontSize = Math.max(
                        6.5 * RENDER_MULT,
                        Math.min(10 * RENDER_MULT, Math.min(bw, bh) * 0.24)
                      );
                      const showLabel = bw > 22 * RENDER_MULT && bh > 12 * RENDER_MULT;
                      const labelText = b.unsure ? `${b.label} ?` : b.label;

                      return (
                        <G key={b.key}>
                          {b.outlinePts ? (
                            <Polygon
                              points={b.outlinePts
                                .map(([px, py]) => `${px * canvasFrame.w},${py * canvasFrame.h}`)
                                .join(' ')}
                              fill={fillColor}
                              fillOpacity={fillOpacity}
                              stroke={strokeColor}
                              strokeWidth={strokeWidth}
                              strokeDasharray={dashArray}
                              strokeLinejoin="round"
                            />
                          ) : b.round ? (
                            <Ellipse
                              cx={cx}
                              cy={cy}
                              rx={bw / 2}
                              ry={bh / 2}
                              fill={fillColor}
                              fillOpacity={fillOpacity}
                              stroke={strokeColor}
                              strokeWidth={strokeWidth}
                              strokeDasharray={dashArray}
                            />
                          ) : (
                            <Rect
                              x={bx}
                              y={by}
                              width={bw}
                              height={bh}
                              fill={fillColor}
                              fillOpacity={fillOpacity}
                              stroke={strokeColor}
                              strokeWidth={strokeWidth}
                              strokeDasharray={dashArray}
                            />
                          )}
                          {showLabel && (
                            <SvgText
                              x={cx}
                              y={cy + fontSize * 0.35}
                              fontSize={fontSize}
                              fontWeight={isPicked ? '700' : '600'}
                              fill={isPicked ? colors.error : colors.text}
                              textAnchor="middle"
                            >
                              {labelText}
                            </SvgText>
                          )}
                        </G>
                      );
                    })}
                  </Svg>
                )}

                {/* Placed Photo Furniture Boxes (Photo + Centered Numbered Dot Move Together) */}
                {cadFurnitureList.map((f) => {
                  const isSel =
                    selectedFurnId === f.id || (Boolean(f.lineId) && selectedId === f.lineId);
                  return (
                    <PhotoFurnitureBox
                      key={`furn_${f.id}`}
                      furn={f}
                      dotLabel={f.lineId ? numberOf?.get(f.lineId) : null}
                      isSelected={isSel}
                      editable={editable && !removing && !picking}
                      frame={canvasFrame}
                      cadData={cadData}
                      usingCadImage={usingCadImage}
                      canvasScale={scale}
                      furnDragging={furnDragging}
                      colors={colors}
                      onSelect={() => {
                        const nextFurnId = isSel ? null : f.id;
                        setSelectedFurnId(nextFurnId);
                        onSelectLine?.(nextFurnId ? (f.lineId || null) : null);
                      }}
                      onDropMove={handleMoveFurniture}
                      onRotate={() => handleRotateFurniture(f)}
                      onDelete={() => handleDeleteFurniture(f)}
                    />
                  );
                })}

                {/* Numbered Furniture Line Dots (Selected Dot is Directly Draggable) */}
                {placedLines
                  .filter((l) => !photoOwnedLineIds.has(l.LayoutLineId))
                  .map((l) => {
                    const [dx, dy] =
                      usingCadImage && cadData?.orig && cadData?.place
                        ? mapPoint([Number(l.MarkerX), Number(l.MarkerY)], cadData.orig, cadData.place)
                        : [Number(l.MarkerX), Number(l.MarkerY)];
                    return (
                      <ScaledMarkerDot
                        key={l.LayoutLineId}
                        line={l}
                        displayX={dx}
                        displayY={dy}
                        label={numberOf?.get(l.LayoutLineId)}
                        isSelected={l.LayoutLineId === selectedId}
                        canDrag={Boolean(editable && onMoveLine)}
                        disabled={picking || removing}
                        dimmed={picking || removing}
                        frame={canvasFrame}
                        canvasScale={scale}
                        itemDragging={furnDragging}
                        colors={colors}
                        onPress={() => {
                          setSelectedFurnId(null);
                          onSelectLine?.(l.LayoutLineId);
                        }}
                        onDrop={handleDotDrop}
                      />
                    );
                  })}

                {/* Pending Pick Spot Indicator */}
                {pendingSpot && (() => {
                  const [px, py] =
                    usingCadImage && cadData?.orig && cadData?.place
                      ? mapPoint([pendingSpot.x, pendingSpot.y], cadData.orig, cadData.place)
                      : [pendingSpot.x, pendingSpot.y];
                  return (
                    <View
                      pointerEvents="none"
                      style={[
                        styles.pendingDot,
                        {
                          width: 26 * RENDER_MULT,
                          height: 26 * RENDER_MULT,
                          borderRadius: 13 * RENDER_MULT,
                          borderWidth: 2 * RENDER_MULT,
                          left: px * canvasFrame.w - 13 * RENDER_MULT,
                          top: py * canvasFrame.h - 13 * RENDER_MULT,
                          borderColor: colors.warning,
                          backgroundColor: colors.warningLight,
                        },
                      ]}
                    />
                  );
                })()}
              </Animated.View>
            </View>
          </GestureDetector>
        ) : (
          <View style={styles.emptyCanvas}>
            <Text style={[styles.emptyCanvasText, { color: colors.textSecondary }]}>
              No rendered image for this sheet. Tap Open file above to view the original document.
            </Text>
          </View>
        )
        }

        {/* Busy Overlay */}
        {
          Boolean(cadBusy) && (
            <View style={[styles.busyOverlay, { backgroundColor: colors.surface }]}>
              <ActivityIndicator size="small" color={colors.primary} />
              <Text style={[styles.busyText, { color: colors.text }]}>{cadBusy}</Text>
            </View>
          )
        }

        {/* Floating Zoom Controls */}
        {
          imageSrc && (
            <View
              style={[
                styles.zoomDock,
                { backgroundColor: colors.surface, borderColor: colors.border },
              ]}
            >
              <TouchableOpacity onPress={() => stepZoom(0.75)} style={styles.zoomBtn}>
                <MaterialCommunityIcons name="plus" size={18} color={colors.text} />
              </TouchableOpacity>
              <View style={[styles.zoomDivider, { backgroundColor: colors.border }]} />
              <TouchableOpacity onPress={() => stepZoom(-0.75)} style={styles.zoomBtn}>
                <MaterialCommunityIcons name="minus" size={18} color={colors.text} />
              </TouchableOpacity>
              <View style={[styles.zoomDivider, { backgroundColor: colors.border }]} />
              <TouchableOpacity onPress={resetZoom} style={styles.zoomBtn}>
                <MaterialCommunityIcons name="fit-to-screen-outline" size={18} color={colors.text} />
              </TouchableOpacity>
            </View>
          )
        }

        {/* Remove Furniture Action Bar */}
        {
          removing && (
            <View
              style={[
                styles.floatingBar,
                { backgroundColor: colors.surface, borderColor: colors.border },
              ]}
            >
              <Text style={[styles.floatingTitle, { color: colors.text }]}>
                {pickedKeys.length} piece{pickedKeys.length === 1 ? '' : 's'} picked
              </Text>
              <AppButton
                title={`Take out (${pickedKeys.length})`}
                variant="danger"
                size="sm"
                disabled={pickedKeys.length === 0 || Boolean(cadBusy)}
                onPress={askDeleteCadPieces}
              />
            </View>
          )
        }

        {/* Floating Selected Line Mini-Card */}
        {
          !removing && selectedLine && (
            <View
              style={[
                styles.floatingCard,
                { backgroundColor: colors.surface, borderColor: colors.border },
              ]}
            >
              <View style={styles.floatingCardTop}>
                <View style={[styles.miniNum, { backgroundColor: colors.error }]}>
                  <Text style={[styles.miniNumText, { color: colors.activeNavText }]}>
                    {numberOf?.get(selectedLine.LayoutLineId)}
                  </Text>
                </View>
                <View style={styles.flex1}>
                  <Text style={[styles.floatingTitle, { color: colors.text }]} numberOfLines={1}>
                    {selectedLine.Label}
                  </Text>
                  <Text style={[styles.floatingSub, { color: colors.textSecondary }]} numberOfLines={1}>
                    {roomNameMap?.get(selectedLine.LayoutRoomId) || 'Other items'} · Qty{' '}
                    {selectedLine.Quantity}
                    {sizeLabel(selectedLine) ? ` · ${sizeLabel(selectedLine)}` : ''}
                  </Text>
                </View>
                <TouchableOpacity
                  onPress={() => {
                    onSelectLine?.(null);
                    setSelectedFurnId(null);
                  }}
                >
                  <MaterialCommunityIcons name="close" size={18} color={colors.textTertiary} />
                </TouchableOpacity>
              </View>

              <View style={styles.floatingActions}>
                {editable && (
                  <TouchableOpacity
                    onPress={() => onEditLine?.(selectedLine)}
                    style={[styles.miniBtn, { borderColor: colors.border }]}
                  >
                    <Text style={[styles.miniBtnText, { color: colors.text }]}>Edit</Text>
                  </TouchableOpacity>
                )}
                <TouchableOpacity
                  onPress={() => onViewInList?.(selectedLine.LayoutLineId)}
                  style={[styles.miniBtn, { borderColor: colors.border }]}
                >
                  <Text style={[styles.miniBtnText, { color: colors.text }]}>View in list</Text>
                </TouchableOpacity>
              </View>
            </View>
          )
        }
      </View >

      {unplacedCount > 0 && (
        <View style={[styles.unplacedBar, { backgroundColor: colors.surface, borderTopColor: colors.border }]}>
          <Text style={[styles.unplacedText, { color: colors.textSecondary }]}>
            {unplacedCount} item type{unplacedCount === 1 ? ' has' : 's have'} no position on this sheet.
          </Text>
        </View>
      )}

      {/* Headless PDF.js Rasterizer for Server-Redrawn CAD PDF (0 backend changes) */}
      {hasCad && cadData?.pdf ? (
        <PdfToImageBridge
          pdfBase64={cadData.pdf}
          cacheKey={`${sheetId}_${cadData.removals?.length || 0}_${cadData.pdf.length}`}
          onRendered={(res) => setCadRendered(res)}
          onError={() => { }}
        />
      ) : null}

      {/* Photo Source Picker Sheet (Camera or Browse) */}
      <Modal
        visible={photoSourceOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setPhotoSourceOpen(false)}
      >
        <View style={styles.sourceBackdrop}>
          <Pressable style={styles.flex1} onPress={() => setPhotoSourceOpen(false)} />
          <View
            style={[
              styles.sourceSheet,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <View style={[styles.sourceHandle, { backgroundColor: colors.borderSecondary }]} />
            <Text style={[styles.sourceTitle, { color: colors.text }]}>Add furniture photo</Text>
            <TouchableOpacity
              onPress={() => handlePickPhotoFrom('camera')}
              activeOpacity={0.75}
              style={[
                styles.sourceOption,
                { backgroundColor: colors.card, borderColor: colors.border },
              ]}
            >
              <View style={[styles.sourceIconBox, { backgroundColor: colors.primaryLight }]}>
                <MaterialCommunityIcons name="camera-outline" size={22} color={colors.primary} />
              </View>
              <View style={styles.flex1}>
                <Text style={[styles.sourceOptionTitle, { color: colors.text }]}>Take Photo</Text>
                <Text style={[styles.sourceOptionSub, { color: colors.textSecondary }]}>
                  Capture furniture photo with camera
                </Text>
              </View>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() => handlePickPhotoFrom('library')}
              activeOpacity={0.75}
              style={[
                styles.sourceOption,
                { backgroundColor: colors.card, borderColor: colors.border },
              ]}
            >
              <View style={[styles.sourceIconBox, { backgroundColor: colors.infoLight }]}>
                <MaterialCommunityIcons
                  name="image-multiple-outline"
                  size={22}
                  color={colors.info}
                />
              </View>
              <View style={styles.flex1}>
                <Text style={[styles.sourceOptionTitle, { color: colors.text }]}>
                  Browse Gallery
                </Text>
                <Text style={[styles.sourceOptionSub, { color: colors.textSecondary }]}>
                  Choose an existing photo from your device
                </Text>
              </View>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Confirm CAD Removal Modal */}
      <Modal
        visible={Boolean(confirmRemove)}
        animationType="slide"
        onRequestClose={() => setConfirmRemove(null)}
      >
        <SafeAreaView
          edges={['top', 'bottom']}
          style={[styles.modalRoot, { backgroundColor: colors.background }]}
        >
          <View
            style={[
              styles.modalHeader,
              { backgroundColor: colors.surface, borderBottomColor: colors.border },
            ]}
          >
            <Text style={[styles.modalTitle, { color: colors.text }]}>
              Take {confirmRemove?.pieces?.length || 0} piece
              {confirmRemove?.pieces?.length === 1 ? '' : 's'} out?
            </Text>
            <TouchableOpacity onPress={() => setConfirmRemove(null)}>
              <MaterialCommunityIcons name="close" size={22} color={colors.text} />
            </TouchableOpacity>
          </View>
          <ScrollView contentContainerStyle={styles.modalBody}>
            <Text style={[styles.modalSub, { color: colors.textSecondary }]}>
              Tick any furniture list lines that should also be removed:
            </Text>
            {[...(confirmRemove?.found || []), ...(confirmRemove?.near || [])].length === 0 ? (
              <Text style={[styles.modalSub, { color: colors.textTertiary, marginTop: 10 }]}>
                No furniture list lines matched these CAD boxes.
              </Text>
            ) : (
              [...(confirmRemove?.found || []), ...(confirmRemove?.near || [])].map(({ line }) => {
                const checked = (confirmRemove?.ticked || []).includes(line.LayoutLineId);
                return (
                  <TouchableOpacity
                    key={line.LayoutLineId}
                    onPress={() =>
                      setConfirmRemove((prev) => ({
                        ...prev,
                        ticked: checked
                          ? prev.ticked.filter((id) => id !== line.LayoutLineId)
                          : [...prev.ticked, line.LayoutLineId],
                      }))
                    }
                    style={[
                      styles.checkLineRow,
                      { backgroundColor: colors.surface, borderColor: colors.border },
                    ]}
                  >
                    <MaterialCommunityIcons
                      name={checked ? 'checkbox-marked' : 'checkbox-blank-outline'}
                      size={20}
                      color={checked ? colors.primary : colors.textTertiary}
                    />
                    <Text style={[styles.checkLineText, { color: colors.text }]}>
                      {line.Label}
                      {line.Quantity > 1 ? ` × ${line.Quantity}` : ''}
                    </Text>
                  </TouchableOpacity>
                );
              })
            )}
          </ScrollView>
          <View
            style={[
              styles.modalFooter,
              { backgroundColor: colors.surface, borderTopColor: colors.border },
            ]}
          >
            <AppButton
              title="Cancel"
              variant="outline"
              onPress={() => setConfirmRemove(null)}
              style={styles.flex1}
            />
            <AppButton
              title="Take out"
              variant="danger"
              onPress={executeDeleteCadPieces}
              style={styles.flex1}
            />
          </View>
        </SafeAreaView>
      </Modal>

      {/* Add from Photo Confirmation Modal */}
      <Modal
        visible={Boolean(photoDraft)}
        animationType="slide"
        onRequestClose={() => !savingPhoto && setPhotoDraft(null)}
      >
        <SafeAreaView
          edges={['top', 'bottom']}
          style={[styles.modalRoot, { backgroundColor: colors.background }]}
        >
          <View
            style={[
              styles.modalHeader,
              { backgroundColor: colors.surface, borderBottomColor: colors.border },
            ]}
          >
            <Text style={[styles.modalTitle, { color: colors.text }]}>Add furniture from photo</Text>
            <TouchableOpacity onPress={() => !savingPhoto && setPhotoDraft(null)}>
              <MaterialCommunityIcons name="close" size={22} color={colors.text} />
            </TouchableOpacity>
          </View>
          <ScrollView contentContainerStyle={styles.modalBody} keyboardShouldPersistTaps="handled">
            {photoDraft?.previewUri && (
              <Image
                source={{ uri: photoDraft.previewUri }}
                style={styles.photoPreview}
                resizeMode="contain"
              />
            )}
            {Boolean(photoDraft?.note) && (
              <Text style={[styles.modalSub, { color: colors.textSecondary, marginBottom: 10 }]}>
                {photoDraft.note}
              </Text>
            )}
            <AppTextInput
              label="Furniture name"
              value={photoDraft?.name || ''}
              onChangeText={(t) => setPhotoDraft((p) => ({ ...p, name: t }))}
              disabled={savingPhoto}
            />
            <View style={styles.roundRow}>
              <Text style={[styles.roundLabel, { color: colors.text }]}>Round piece</Text>
              <Switch
                value={Boolean(photoDraft?.round)}
                onValueChange={(v) => setPhotoDraft((p) => ({ ...p, round: v, sizeEdited: true }))}
                disabled={savingPhoto}
              />
            </View>
            <View style={styles.dimRow}>
              <View style={styles.flex1}>
                <AppTextInput
                  label={photoDraft?.round ? 'Diameter (mm)' : 'Length (mm)'}
                  value={photoDraft?.LText || ''}
                  onChangeText={(t) =>
                    setPhotoDraft((p) => ({ ...p, LText: t, sizeEdited: true }))
                  }
                  keyboardType="numeric"
                  disabled={savingPhoto}
                />
              </View>
              {!photoDraft?.round && (
                <View style={styles.flex1}>
                  <AppTextInput
                    label="Width (mm)"
                    value={photoDraft?.WText || ''}
                    onChangeText={(t) =>
                      setPhotoDraft((p) => ({ ...p, WText: t, sizeEdited: true }))
                    }
                    keyboardType="numeric"
                    disabled={savingPhoto}
                  />
                </View>
              )}
              <View style={styles.flex1}>
                <AppTextInput
                  label="Height (mm)"
                  value={photoDraft?.HText || ''}
                  onChangeText={(t) => setPhotoDraft((p) => ({ ...p, HText: t }))}
                  keyboardType="numeric"
                  disabled={savingPhoto}
                />
              </View>
            </View>
          </ScrollView>
          <View
            style={[
              styles.modalFooter,
              { backgroundColor: colors.surface, borderTopColor: colors.border },
            ]}
          >
            <AppButton
              title="Cancel"
              variant="outline"
              onPress={() => !savingPhoto && setPhotoDraft(null)}
              disabled={savingPhoto}
              style={styles.flex1}
            />
            <AppButton
              title="Add to plan"
              variant="primary"
              loading={savingPhoto}
              onPress={submitPhotoFurniture}
              style={styles.flex1}
            />
          </View>
        </SafeAreaView>
      </Modal>
    </View >
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  flex1: { flex: 1 },
  toolbarScroll: {
    flexGrow: 0,
    borderBottomWidth: 1,
  },
  toolbarContent: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    gap: 8,
    alignItems: 'center',
  },
  toolChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
  },
  toolChipText: {
    fontSize: 12,
    fontWeight: '600',
  },
  hintStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 6,
    gap: 8,
  },
  hintText: {
    flex: 1,
    fontSize: 11,
    fontWeight: '500',
  },
  cancelInline: {
    fontSize: 12,
    fontWeight: '700',
  },
  canvasViewport: {
    flex: 1,
    overflow: 'hidden',
    position: 'relative',
  },
  canvasCenter: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dotWrapper: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
  },
  dotInner: {
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 3,
  },
  dotText: {
    fontSize: 9,
    fontWeight: '800',
  },
  photoFurnWrap: {
    position: 'absolute',
    alignItems: 'center',
    overflow: 'visible',
  },
  inlineFurnToolbar: {
    position: 'absolute',
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 8,
    elevation: 6,
    shadowOpacity: 0.18,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    zIndex: 40,
  },
  inlineToolBtn: {
    width: 30,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  inlineToolDivider: {
    width: 1,
    height: 16,
  },
  photoFurnBox: {
    borderWidth: 1.5,
    borderStyle: 'dashed',
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 2,
  },
  photoDimAnchor: {
    position: 'absolute',
    width: 96,
    alignItems: 'center',
  },
  photoDimPill: {
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 4,
    borderWidth: 1,
  },
  photoDimText: {
    fontSize: 9,
    fontWeight: '700',
  },
  photoCenteredDot: {
    position: 'absolute',
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 4,
  },
  dragHalo: {
    position: 'absolute',
    borderWidth: 2,
    borderStyle: 'dashed',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 40,
    elevation: 8,
  },
  dragCoreDot: {
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sourceBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.4)',
    justifyContent: 'flex-end',
  },
  sourceSheet: {
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderWidth: 1,
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 28,
    gap: 10,
  },
  sourceHandle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    alignSelf: 'center',
    marginBottom: 4,
  },
  sourceTitle: {
    fontSize: 16,
    fontWeight: '700',
    marginBottom: 2,
  },
  sourceOption: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
  },
  sourceIconBox: {
    width: 42,
    height: 42,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sourceOptionTitle: {
    fontSize: 14,
    fontWeight: '700',
  },
  sourceOptionSub: {
    fontSize: 12,
    marginTop: 1,
  },
  pendingDot: {
    position: 'absolute',
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: 2,
    zIndex: 30,
  },
  cadBox: {
    position: 'absolute',
    borderWidth: 1.5,
    borderRadius: 3,
    opacity: 0.65,
    zIndex: 15,
  },
  furnPin: {
    position: 'absolute',
    width: 28,
    height: 28,
    borderRadius: 8,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 18,
  },
  zoomDock: {
    position: 'absolute',
    right: 12,
    top: 12,
    borderRadius: 10,
    borderWidth: 1,
    overflow: 'hidden',
    elevation: 4,
  },
  zoomBtn: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  zoomDivider: {
    height: 1,
  },
  busyOverlay: {
    position: 'absolute',
    top: 12,
    left: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    elevation: 4,
  },
  busyText: {
    fontSize: 12,
    fontWeight: '600',
  },
  floatingBar: {
    position: 'absolute',
    left: 12,
    right: 12,
    bottom: 12,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    elevation: 5,
  },
  floatingCard: {
    position: 'absolute',
    left: 12,
    right: 12,
    bottom: 12,
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    gap: 10,
    elevation: 5,
  },
  floatingCardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  miniNum: {
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  miniNumText: {
    fontSize: 11,
    fontWeight: '800',
  },
  floatingTitle: {
    fontSize: 13,
    fontWeight: '700',
  },
  floatingSub: {
    fontSize: 11,
    marginTop: 1,
  },
  floatingActions: {
    flexDirection: 'row',
    gap: 8,
    justifyContent: 'flex-end',
  },
  miniBtn: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  miniBtnText: {
    fontSize: 12,
    fontWeight: '600',
  },
  emptyCanvas: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  emptyCanvasText: {
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 19,
  },
  unplacedBar: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderTopWidth: 1,
  },
  unplacedText: {
    fontSize: 11,
  },
  modalRoot: { flex: 1 },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
  },
  modalTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  modalBody: {
    padding: 16,
  },
  modalSub: {
    fontSize: 13,
    lineHeight: 18,
  },
  checkLineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderRadius: 10,
    padding: 12,
    marginTop: 8,
  },
  checkLineText: {
    fontSize: 13,
    fontWeight: '600',
    flex: 1,
  },
  modalFooter: {
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderTopWidth: 1,
  },
  photoPreview: {
    width: '100%',
    height: 170,
    borderRadius: 10,
    marginBottom: 12,
  },
  roundRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  roundLabel: {
    fontSize: 13,
    fontWeight: '600',
  },
  dimRow: {
    flexDirection: 'row',
    gap: 8,
  },
});
