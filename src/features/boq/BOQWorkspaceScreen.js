import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Modal,
  FlatList,
  Dimensions,
  Switch,
  Pressable,
  Image as RNImage,
  DeviceEventEmitter,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Image as ExpoImage } from 'expo-image';
import * as FileSystem from 'expo-file-system/legacy';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import Svg, { Polygon, Rect, Line, Circle, Path } from 'react-native-svg';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated, { useSharedValue, useAnimatedStyle, withTiming, runOnJS } from 'react-native-reanimated';
import { useAppTheme } from '../../theme/ThemeContext';
import {
  AppDropdownInput,
  AppTextInput,
  AppButton,
  showToast,
  showConfirm,
} from '../../common/components';
import { layoutPlanService } from '../../api/layoutPlanService';
import { authService } from '../../api/authService';
import { resolveMediaUrl } from '../../api/apiClient';
import PdfToImageBridge from './PdfToImageBridge';
import WorkspacePhotoModal from './WorkspacePhotoModal';
import ItemMasterPickerModal from './ItemMasterPickerModal';
import PlanDetailsModal from './PlanDetailsModal';
import PlanTermsModal from './PlanTermsModal';
import CreateOrderModal from './CreateOrderModal';
import BOQColorPickerModal from './BOQColorPickerModal';
import CanvasPaintOutBridge from './CanvasPaintOutBridge';
import { downloadLayoutReportForPlan } from './layoutReportHelper';
import { BOQ_PERMISSIONS, STATUS_META, hasBoqPermission } from './boqReviewUtils';
import {
  linesPath,
  coverWidth,
  newPieceId,
  colorOfGroup,
  placedCounts,
  pieceDims,
  pieceFromMaster,
  toLocalPiece,
  toSavePayload,
  cadCandidates,
  cadPieceKey,
  cadBlockedReason,
  cadPieceAt,
  describeCadPiece,
  autoOriginal,
  comparisonsOf,
  neighboursOf,
  originalOfPiece,
  architectSizesForGroups,
  narrateComparison,
  vsRequestedPct,
  cadObstaclesInRoom,
  pieceProblems,
  nearestWallGapMm,
  formatPieceSize,
  placeInRoom,
  buildLayoutReportPayload,
  parseLengthMm,
  proposeSheetScale,
} from './workspaceUtils';
import { fmtPrice, buildPlanKpis, reqTotalsOf, unpickedGroups } from './matchUtils';

const { width: SCREEN_W, height: SCREEN_H } = Dimensions.get('window');
const MAX_ZOOM = 18;
const RENDER_MULT = 3; // 3x crisp rasterization (1:1 with PlanInteractiveMap.js — zero blur on zoom)
const FADE_STEPS = [0, 25, 40, 60, 80];

/** 1:1 with Web requirements.js sizeOf(g) */
function reqSizeOf(g) {
  const s = g?.RequestedSize || {};
  if (s.DiameterMm) return `dia ${s.DiameterMm} mm`;
  if (s.LengthMm && s.WidthMm) return `${s.LengthMm} × ${s.WidthMm} mm`;
  return s.Text || '';
}

/** 1:1 with Web requirements.js floorsOf(groups, sheets) */
function buildFloors(groups = [], planSheets = []) {
  const titleMap = new Map(
    (planSheets || []).map((s) => [s.LayoutSheetId ?? s.SheetId, s.Title || `Page ${s.PageNo || ''}`.trim()])
  );
  const byFloor = new Map();
  groups.forEach((g) => {
    const sid = g?.Room?.SheetId ?? null;
    const key = sid === null ? 'other' : String(sid);
    if (!byFloor.has(key)) {
      byFloor.set(key, {
        key,
        sheetId: sid,
        title: sid === null ? 'Other' : titleMap.get(sid) || g?.Room?.SheetTitle || `Page ${sid}`,
        groups: [],
      });
    }
    byFloor.get(key).groups.push(g);
  });
  return [...byFloor.values()];
}

/** 1:1 with Web requirements.js roomsOf(groups) */
function buildRooms(groups = []) {
  const byRoom = new Map();
  groups.forEach((g) => {
    const rid = g?.Room?.RoomId ?? null;
    const key = rid === null ? 'none' : String(rid);
    if (!byRoom.has(key)) {
      byRoom.set(key, {
        key,
        RoomId: rid,
        SheetId: g?.Room?.SheetId ?? null,
        Name: g?.Room?.Name || 'Other',
        groups: [],
      });
    }
    byRoom.get(key).groups.push(g);
  });
  return [...byRoom.values()].map((r) => {
    let required = 0;
    let done = 0;
    r.groups.forEach((g) => {
      const req = Number(g.Required || 0);
      const fin = Number(g.Finalized || 0);
      required += req;
      done += Math.min(fin, req);
    });
    return { ...r, required, done };
  });
}

/**
 * Inverse-scaled requirement marker dot — supports tap to add furniture AND drag to reposition
 * (1:1 with Web PR #43 PUT /api/layout-lines/marker/:id).
 */
function WorkspaceDot({
  dot,
  geo,
  canvasScale,
  pieceDragging,
  draggable = false,
  isMoving = false,
  colors,
  onStartMove,
  onOpenPicker,
  onMoveEnd,
}) {
  const dotSize = isMoving ? 26 : dot.on ? 24 : 20;
  const hitSize = isMoving ? 46 : dot.on ? 42 : 34;
  const cx = dot.x * geo.w;
  const cy = dot.y * geo.h;
  const dragX = useSharedValue(0);
  const dragY = useSharedValue(0);
  const lastTapRef = useRef(0);
  const singleTapTimerRef = useRef(null);

  useEffect(() => {
    dragX.value = 0;
    dragY.value = 0;
  }, [dot.id, dot.x, dot.y, dragX, dragY]);

  useEffect(() => {
    return () => {
      if (singleTapTimerRef.current) clearTimeout(singleTapTimerRef.current);
    };
  }, []);

  const canDrag = Boolean(isMoving && draggable && dot.lineId);

  const handlePress = useCallback(() => {
    const now = Date.now();
    if (now - lastTapRef.current <= 280) {
      if (singleTapTimerRef.current) {
        clearTimeout(singleTapTimerRef.current);
        singleTapTimerRef.current = null;
      }
      lastTapRef.current = 0;
      if (draggable && dot.lineId) {
        onStartMove?.();
      }
    } else {
      lastTapRef.current = now;
      if (singleTapTimerRef.current) clearTimeout(singleTapTimerRef.current);
      singleTapTimerRef.current = setTimeout(() => {
        singleTapTimerRef.current = null;
        lastTapRef.current = 0;
        onOpenPicker?.();
      }, 280);
    }
  }, [draggable, dot.lineId, onStartMove, onOpenPicker]);

  // Exact same selected-only single-Pan + inner TouchableOpacity pattern as DraggablePiece & PlanInteractiveMap DraggableDot
  const dragGesture = Gesture.Pan()
    .enabled(canDrag)
    .minDistance(2)
    .onBegin(() => {
      if (pieceDragging) pieceDragging.value = true;
    })
    .onUpdate((e) => {
      const effScale = Math.max(1, canvasScale.value || 1) / RENDER_MULT;
      const nextCx = Math.max(0, Math.min(geo.w, cx + e.translationX / effScale));
      const nextCy = Math.max(0, Math.min(geo.h, cy + e.translationY / effScale));
      dragX.value = nextCx - cx;
      dragY.value = nextCy - cy;
    })
    .onEnd(() => {
      const nextX = Math.max(0.005, Math.min(0.995, (cx + dragX.value) / geo.w));
      const nextY = Math.max(0.005, Math.min(0.995, (cy + dragY.value) / geo.h));
      if (onMoveEnd) runOnJS(onMoveEnd)(dot, nextX, nextY);
    })
    .onFinalize(() => {
      if (pieceDragging) pieceDragging.value = false;
    });

  const animStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: dragX.value },
      { translateY: dragY.value },
      { scale: RENDER_MULT / Math.max(1, canvasScale.value || 1) },
    ],
  }));

  if (!cx && !cy) return null;

  return (
    <GestureDetector gesture={dragGesture}>
      <Animated.View
        style={[
          styles.dotWrap,
          {
            width: hitSize,
            height: hitSize,
            left: cx - hitSize / 2,
            top: cy - hitSize / 2,
            zIndex: dot.on ? 40 : 36,
          },
          animStyle,
        ]}
      >
        <TouchableOpacity
          activeOpacity={0.85}
          onPress={handlePress}
          hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
          style={[
            styles.dotCircle,
            {
              width: dotSize,
              height: dotSize,
              borderRadius: dotSize / 2,
              backgroundColor: isMoving || dot.on ? colors.error : colors.primary,
              borderColor: isMoving ? colors.warning : colors.surface,
              borderWidth: isMoving ? 3 : 2,
            },
          ]}
        >
          <Text style={[styles.dotTxt, { color: colors.activeNavText }]}>{dot.label}</Text>
        </TouchableOpacity>
      </Animated.View>
    </GestureDetector>
  );
}

/**
 * Directly draggable furniture piece on the 3x canvas (1:1 with PlanInteractiveMap.js PhotoFurnitureBox).
 * Tap to select -> drag directly with finger to move & check fit -> floating mini toolbar (Rotate, Finalize, Delete).
 */
function DraggablePiece({
  piece,
  isSelected,
  hasProblem,
  viewMode,
  disabled,
  geo,
  canvasScale,
  strokeK = 1,
  pieceDragging,
  colors,
  onSelect,
  onDragMoveMm,
  onDropMm,
  onRotate,
  onToggleFinalize,
  canPickColor = false,
  hasColor = false,
  onPickColor,
  onDelete,
}) {
  const { w: wMm, h: hMm } = pieceDims(piece);
  const baseLeft = piece.x / geo.mmPerPx;
  const baseTop = piece.y / geo.mmPerPx;
  const boxW = Math.max(2, wMm / geo.mmPerPx);
  const boxH = Math.max(2, hMm / geo.mmPerPx);

  const dragX = useSharedValue(0);
  const dragY = useSharedValue(0);
  const lastEmitMs = useSharedValue(0);

  useEffect(() => {
    dragX.value = 0;
    dragY.value = 0;
  }, [piece.id, piece.x, piece.y, dragX, dragY]);

  const pan = Gesture.Pan()
    .enabled(Boolean(isSelected && !disabled))
    .minDistance(2)
    .onBegin(() => {
      pieceDragging.value = true;
      lastEmitMs.value = 0;
    })
    .onUpdate((e) => {
      const effScale = Math.max(1, canvasScale.value || 1) / RENDER_MULT;
      const nextLeft = Math.min(geo.w - boxW, Math.max(0, baseLeft + e.translationX / effScale));
      const nextTop = Math.min(geo.h - boxH, Math.max(0, baseTop + e.translationY / effScale));
      dragX.value = nextLeft - baseLeft;
      dragY.value = nextTop - baseTop;
      const now = Date.now();
      if (onDragMoveMm && now - lastEmitMs.value >= 24) {
        lastEmitMs.value = now;
        runOnJS(onDragMoveMm)(
          piece.id,
          Math.round(nextLeft * geo.mmPerPx),
          Math.round(nextTop * geo.mmPerPx)
        );
      }
    })
    .onEnd(() => {
      const newXmm = Math.round((baseLeft + dragX.value) * geo.mmPerPx);
      const newYmm = Math.round((baseTop + dragY.value) * geo.mmPerPx);
      runOnJS(onDropMm)(piece.id, newXmm, newYmm);
    })
    .onFinalize(() => {
      pieceDragging.value = false;
      if (onDragMoveMm) runOnJS(onDragMoveMm)(null, 0, 0);
    });

  const animatedBox = useAnimatedStyle(() => ({
    transform: [{ translateX: dragX.value }, { translateY: dragY.value }],
  }));

  const animatedToolbar = useAnimatedStyle(() => {
    const inv = RENDER_MULT / Math.max(1, canvasScale.value || 1);
    return {
      top: -20 * (1 + inv) - 8 * inv,
      transform: [{ scale: inv }],
    };
  });

  const animatedWarnBadge = useAnimatedStyle(() => {
    const inv = RENDER_MULT / Math.max(1, canvasScale.value || 1);
    const offset = 13 * inv - 10;
    return {
      left: offset,
      top: offset,
      transform: [{ scale: inv }],
    };
  });

  const animatedDimPill = useAnimatedStyle(() => {
    const inv = RENDER_MULT / Math.max(1, canvasScale.value || 1);
    return {
      transform: [{ scale: inv }],
    };
  });

  const isSoft = Boolean(piece.missingSize || piece.source === 'estimate');
  const borderColor = hasProblem
    ? colors.error
    : isSoft
      ? colors.textSecondary
      : piece.color || colors.primary;
  const isDashed = Boolean(hasProblem || isSoft);

  const photoUri = piece.image ? resolveMediaUrl(piece.image) : null;
  const [imgError, setImgError] = useState(false);
  useEffect(() => {
    setImgError(false);
  }, [photoUri]);
  const showPhoto = Boolean(viewMode === 'photo' && photoUri && !imgError);
  const sw = (isSelected ? 2.5 : 1.75) * strokeK;
  const cornerR = Math.max(2, 3 * strokeK);
  const dimText = piece.missingSize
    ? 'enter size'
    : piece.round
      ? `Ø${Math.round(piece.L)}`
      : `${Math.round(piece.L)} × ${Math.round(piece.W)}`;

  return (
    <GestureDetector gesture={pan}>
      <Animated.View
        pointerEvents={disabled ? 'none' : 'auto'}
        style={[
          {
            position: 'absolute',
            left: baseLeft,
            top: baseTop,
            width: boxW,
            height: boxH,
            zIndex: isSelected ? 32 : 28,
          },
          animatedBox,
        ]}
      >
        {/* Floating Mini Toolbar above selected piece (1:1 with Web screenshot #2: Rotate, Finalize, Delete) */}
        {isSelected && !disabled ? (
          <Animated.View
            style={[
              styles.pieceToolbarAnchor,
              { left: boxW / 2 - (canPickColor ? 74 : 58) },
              animatedToolbar,
            ]}
          >
            <View
              style={[
                styles.pieceToolbar,
                { backgroundColor: colors.surface, borderColor: colors.border },
              ]}
            >
              <TouchableOpacity onPress={onRotate} style={styles.tbBtn} hitSlop={6}>
                <Ionicons name="refresh-outline" size={16} color={colors.text} />
              </TouchableOpacity>
              <TouchableOpacity onPress={onToggleFinalize} style={styles.tbBtn} hitSlop={6}>
                <Ionicons
                  name={piece.finalized ? 'arrow-undo-outline' : 'checkmark-outline'}
                  size={16}
                  color={piece.finalized ? colors.warning : colors.success}
                />
              </TouchableOpacity>
              {canPickColor ? (
                <TouchableOpacity onPress={onPickColor} style={styles.tbBtn} hitSlop={6}>
                  <MaterialCommunityIcons
                    name="palette-outline"
                    size={16}
                    color={hasColor ? colors.primary : colors.text}
                  />
                </TouchableOpacity>
              ) : null}
              <TouchableOpacity onPress={onDelete} style={styles.tbBtn} hitSlop={6}>
                <Ionicons name="trash-outline" size={16} color={colors.error} />
              </TouchableOpacity>
            </View>
          </Animated.View>
        ) : null}

        {/* Interactive Furniture Photo / Box Body */}
        <TouchableOpacity
          activeOpacity={0.9}
          disabled={disabled}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          onPress={() => onSelect(piece.id)}
          style={[
            styles.pieceBody,
            {
              width: boxW,
              height: boxH,
              borderRadius: piece.round ? Math.max(boxW, boxH) / 2 : cornerR,
              backgroundColor: showPhoto
                ? colors.pieceBackdrop || colors.surfaceSecondary
                : colors.primaryLight,
            },
          ]}
        >
          {showPhoto ? (
            <ExpoImage
              source={{ uri: photoUri }}
              style={{
                width: '100%',
                height: '100%',
                transform: [{ rotate: `${(Number(piece.r || 0) % 4) * 90}deg` }],
              }}
              contentFit="contain"
              cachePolicy="memory-disk"
              onError={() => setImgError(true)}
            />
          ) : (
            <View style={styles.boxFallback}>
              <Text style={[styles.boxFallbackTxt, { color: colors.text }]} numberOfLines={2}>
                {piece.name}
              </Text>
              <Text style={[styles.boxDimTxt, { color: colors.textSecondary }]} numberOfLines={1}>
                {dimText}
              </Text>
            </View>
          )}
          <Svg width={boxW} height={boxH} style={StyleSheet.absoluteFill} pointerEvents="none">
            {piece.round ? (
              <Circle
                cx={boxW / 2}
                cy={boxH / 2}
                r={Math.max(1, Math.min(boxW, boxH) / 2 - sw / 2)}
                fill="none"
                stroke={borderColor}
                strokeWidth={sw}
                strokeDasharray={isDashed ? `${5 * strokeK},${3.5 * strokeK}` : undefined}
              />
            ) : (
              <Rect
                x={sw / 2}
                y={sw / 2}
                width={Math.max(1, boxW - sw)}
                height={Math.max(1, boxH - sw)}
                rx={cornerR}
                fill="none"
                stroke={borderColor}
                strokeWidth={sw}
                strokeDasharray={isDashed ? `${5 * strokeK},${3.5 * strokeK}` : undefined}
              />
            )}
          </Svg>
        </TouchableOpacity>

        {/* Top-left red warning badge (!) when piece does not fit (1:1 with Web PieceShape) */}
        {hasProblem ? (
          <Animated.View
            pointerEvents="none"
            style={[
              styles.pieceWarnAnchor,
              animatedWarnBadge,
            ]}
          >
            <View style={[styles.pieceWarnBadge, { backgroundColor: colors.error, borderColor: colors.surface }]}>
              <Text style={[styles.pieceWarnTxt, { color: colors.activeNavText }]}>!</Text>
            </View>
          </Animated.View>
        ) : null}

        {/* Bottom dimension pill (e.g. 800 × 800) in Photo mode (1:1 with Web PieceShape) */}
        {showPhoto ? (
          <Animated.View
            pointerEvents="none"
            style={[
              styles.pieceDimAnchor,
              { left: boxW / 2 - 40, top: boxH - 9 },
              animatedDimPill,
            ]}
          >
            <View style={[styles.pieceDimPill, { backgroundColor: colors.surface, borderColor: colors.border }]}>
              <Text style={[styles.pieceDimPillTxt, { color: colors.text }]} numberOfLines={1}>
                {dimText}
              </Text>
            </View>
          </Animated.View>
        ) : null}
      </Animated.View>
    </GestureDetector>
  );
}

/**
 * Screen 3: View in Plan / Visualize in Room Workspace (Mobile 1:1 with Web FurnitureWorkspace + PlanBoard).
 * Clean 3-tab mobile layout: Plan Canvas (full-height, 3x crisp zoom, draggable pieces) | Requirements | On Plan
 */
export default function BOQWorkspaceScreen({
  route,
  navigation,
  switcherValue = null,
  onSwitchView = null,
  onBackOverride = null,
  onChangeList = null,
  onPlanChanged = null,
  onDeletePlan = null,
}) {
  const { colors } = useAppTheme();
  const planId = route?.params?.planId;
  const initialPlan = route?.params?.plan || null;
  const initialFocus = route?.params?.focus || null; // { GroupKey, ItemId }
  const isManualMode = Boolean(route?.params?.manual);
  const [currentUser, setCurrentUser] = useState(route?.params?.user || null);
  useEffect(() => {
    if (route?.params?.user) {
      setCurrentUser(route.params.user);
      return;
    }
    authService.getCurrentUser().then(setCurrentUser).catch(() => { });
  }, [route?.params?.user]);
  const canCreateMaster = hasBoqPermission(currentUser, BOQ_PERMISSIONS.CATALOG_ADMIN);
  const canConvert = currentUser ? hasBoqPermission(currentUser, BOQ_PERMISSIONS.BOQ_CONVERT) : true;
  const planStatus = initialPlan?.Status || 'Matching';
  const isLocked = planStatus !== 'Matching';
  const canDragDots = ['ReviewList', 'Matching', 'BoqReady'].includes(planStatus);
  const statusInfo = STATUS_META[planStatus] || { label: planStatus, tone: 'primary' };

  // Core server state (1:1 payload shapes from backend)
  const [loading, setLoading] = useState(true);
  const [reqData, setReqData] = useState(null);
  const [boardData, setBoardData] = useState(null);
  const [matchData, setMatchData] = useState(null);

  // Selection state
  const [activeTab, setActiveTab] = useState('canvas'); // 'canvas' | 'requirements' | 'onplan'
  const [activeFloorKey, setActiveFloorKey] = useState('');
  const [activeRoomKey, setActiveRoomKey] = useState('');
  const [selectedGroupKey, setSelectedGroupKey] = useState(initialFocus?.GroupKey || null);
  const [selectedPieceId, setSelectedPieceId] = useState(null);
  const selectedPieceIdRef = useRef(null);
  useEffect(() => {
    selectedPieceIdRef.current = selectedPieceId;
  }, [selectedPieceId]);

  // Canvas viewport size measured dynamically so Plan Canvas fills remaining height cleanly
  const [viewport, setViewport] = useState({
    w: SCREEN_W - 24,
    h: Math.max(360, Math.round(SCREEN_H * 0.62)),
  });

  // Canvas modes & view settings (1:1 with Web RoomVizToolbar)
  const [viewMode, setViewMode] = useState('photo');
  const [fade, setFade] = useState(40);
  const [showNumbers, setShowNumbers] = useState(true);
  const [showCadLayer, setShowCadLayer] = useState(false);
  const [showUnsureCad, setShowUnsureCad] = useState(false);
  const [obstaclesOn, setObstaclesOn] = useState(true);
  const [removeCadMode, setRemoveCadMode] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [downloadingReport, setDownloadingReport] = useState(false);

  // Local room pieces (in mm-space) & save state
  const [pieces, setPieces] = useState([]);
  const [liveDrag, setLiveDrag] = useState(null); // { id, x, y } for live overlap & fit updates while dragging
  const [saving, setSaving] = useState(false);
  const saveTimerRef = useRef(null);
  const dirtyRef = useRef(false);
  const latestPiecesRef = useRef([]);
  const latestRoomIdRef = useRef(null);
  const latestGeoRef = useRef(null);
  const focusHandledRef = useRef(false);
  const autoZoomKeyRef = useRef('');

  // CAD sheet state
  const [cadPiecesBySheet, setCadPiecesBySheet] = useState({});
  const [cadGoneBySheet, setCadGoneBySheet] = useState({}); // PR #44: whiteout cover lines per sheet
  const [cadLoadStateBySheet, setCadLoadStateBySheet] = useState({}); // sid -> { state: 'loading'|'done', ok, reason }
  const [cadReloadTick, setCadReloadTick] = useState(0);
  const [pickedCadKeys, setPickedCadKeys] = useState([]); // multi-selected CAD shapes in Remove CAD mode (1:1 with Web RemovePanel)
  const [cadBusy, setCadBusy] = useState(false);
  const [enteringRemoveCad, setEnteringRemoveCad] = useState(false);
  const [colorPickerTarget, setColorPickerTarget] = useState(null); // { groupKey, itemId, factoryId, itemName, colorId }

  useEffect(() => {
    if (removeCadMode && enteringRemoveCad) {
      const id = requestAnimationFrame(() => setEnteringRemoveCad(false));
      return () => cancelAnimationFrame(id);
    }
    return undefined;
  }, [removeCadMode, enteringRemoveCad]);

  // Modals (1:1 with Web PlanBoard)
  const insets = useSafeAreaInsets();
  const [dotModalGroup, setDotModalGroup] = useState(null);
  const [movingDotId, setMovingDotId] = useState(null);
  const [extraChooseOpen, setExtraChooseOpen] = useState(false);
  const [photoModal, setPhotoModal] = useState({ open: false, extra: false });
  const [searchModal, setSearchModal] = useState({
    open: false,
    extra: false,
    initialQuery: '',
    group: null,
  });
  const [suggestionsModal, setSuggestionsModal] = useState({ open: false, group: null });
  const [sizeModal, setSizeModal] = useState({ open: false, L: '', W: '', H: '', round: false });
  const [filterModalOpen, setFilterModalOpen] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [actionsMenuOpen, setActionsMenuOpen] = useState(false);
  const [termsModalOpen, setTermsModalOpen] = useState(false);
  const [orderModalOpen, setOrderModalOpen] = useState(false);
  const [exportingExcel, setExportingExcel] = useState(false);

  // Scale proposal & 2-point manual scale calibration (1:1 with Web PlanBoard.js)
  const [scaleProposals, setScaleProposals] = useState({}); // sheetId -> proposal | null
  const [calibratingScale, setCalibratingScale] = useState(false);
  const [scalePts, setScalePts] = useState([]);
  const [scaleLengthText, setScaleLengthText] = useState('');
  const [savingScale, setSavingScale] = useState(false);
  const askedScaleRef = useRef(new Set());

  // Add to Item Master via full ItemFormScreen (keeps selected photo & full catalog fields)
  const pendingMasterRef = useRef(null);
  const onMasterCreatedRef = useRef(null);
  const reconciledRef = useRef(new Set());

  // Natural image dimensions for the active sheet
  const [imgDims, setImgDims] = useState({ w: 1600, h: 1130 });
  const [imgLoadedSheetId, setImgLoadedSheetId] = useState(null);

  // Reanimated zoom/pan values + pieceDragging lock (exact same pattern as PlanInteractiveMap.js)
  const scale = useSharedValue(1);
  const savedScale = useSharedValue(1);
  const translateX = useSharedValue(0);
  const translateY = useSharedValue(0);
  const savedX = useSharedValue(0);
  const savedY = useSharedValue(0);
  const pieceDragging = useSharedValue(false);
  const [canvasZoom, setCanvasZoom] = useState(1);
  const strokeK = RENDER_MULT / Math.max(1, canvasZoom);

  // Load workspace data
  const loadWorkspace = useCallback(async () => {
    if (!planId) return;
    setLoading(true);
    try {
      const [reqRes, boardRes, matchRes] = await Promise.all([
        layoutPlanService.getRequirements(planId),
        layoutPlanService.getBoard(planId),
        layoutPlanService.getMatches(planId).catch(() => null),
      ]);
      setReqData(reqRes);
      setBoardData(boardRes);
      if (matchRes) setMatchData(matchRes);

      const groups = reqRes?.Groups || [];
      const fls = buildFloors(groups, initialPlan?.Sheets || boardRes?.Sheets || []);

      if (initialFocus?.GroupKey) {
        const focusGroup = groups.find((g) => g.GroupKey === initialFocus.GroupKey) || null;
        if (focusGroup) {
          const sid = focusGroup.Room?.SheetId ?? null;
          const rid = focusGroup.Room?.RoomId ?? null;
          setActiveFloorKey(sid === null ? 'other' : String(sid));
          setActiveRoomKey(rid === null ? 'none' : String(rid));
          setSelectedGroupKey(focusGroup.GroupKey);
        } else if (fls[0]) {
          setActiveFloorKey(fls[0].key);
          setActiveRoomKey('');
          if (fls[0].groups?.[0]) setSelectedGroupKey(fls[0].groups[0].GroupKey);
        }
      } else if (fls[0]) {
        setActiveFloorKey(fls[0].key);
        setActiveRoomKey('');
        if (fls[0].groups?.[0]) setSelectedGroupKey(fls[0].groups[0].GroupKey);
      }
    } catch (err) {
      showToast.error(err?.message || 'Could not load room workspace');
    } finally {
      setLoading(false);
    }
  }, [planId, initialFocus?.GroupKey, initialPlan?.Sheets]);

  useEffect(() => {
    loadWorkspace();
  }, [loadWorkspace]);

  // Derived floors, rooms, active sheet, active room
  const allGroups = useMemo(() => reqData?.Groups || [], [reqData]);
  const sheets = useMemo(() => boardData?.Sheets || [], [boardData]);

  const floors = useMemo(
    () => buildFloors(allGroups, initialPlan?.Sheets || sheets),
    [allGroups, initialPlan?.Sheets, sheets]
  );

  const floorOptions = useMemo(
    () => floors.map((f) => ({ label: f.title, value: f.key })),
    [floors]
  );

  const activeFloor = useMemo(
    () => floors.find((f) => f.key === activeFloorKey) || floors[0] || null,
    [floors, activeFloorKey]
  );

  const roomsOnFloor = useMemo(
    () => buildRooms(activeFloor?.groups || allGroups),
    [activeFloor, allGroups]
  );

  const selectedFilterRoom = useMemo(
    () => (activeRoomKey ? roomsOnFloor.find((r) => r.key === activeRoomKey) || null : null),
    [roomsOnFloor, activeRoomKey]
  );
  const isAllRooms = !selectedFilterRoom;

  useEffect(() => {
    if (activeRoomKey && !selectedFilterRoom && roomsOnFloor.length > 0) {
      setActiveRoomKey('');
    }
  }, [activeRoomKey, selectedFilterRoom, roomsOnFloor.length]);

  const roomOptions = useMemo(
    () => [
      { label: 'All rooms', value: '__all__' },
      ...roomsOnFloor.map((r) => ({
        label: `${r.Name} · ${r.done}/${r.required}`,
        value: r.key,
      })),
    ],
    [roomsOnFloor]
  );

  // Active room for canvas rendering/saving (explicit filter room, else the selected requirement's room, else first room)
  const activeRoom = useMemo(() => {
    if (selectedFilterRoom) return selectedFilterRoom;
    const pickedRoom = selectedGroupKey
      ? roomsOnFloor.find((r) => (r.groups || []).some((g) => g.GroupKey === selectedGroupKey))
      : null;
    return pickedRoom || roomsOnFloor[0] || null;
  }, [selectedFilterRoom, roomsOnFloor, selectedGroupKey]);

  const activeGroups = useMemo(
    () => (selectedFilterRoom ? selectedFilterRoom.groups : activeFloor?.groups || []),
    [selectedFilterRoom, activeFloor]
  );

  const activeSheet = useMemo(() => {
    if (!sheets.length) return null;
    if (activeRoom?.SheetId != null) {
      const byId = sheets.find((s) => String(s.SheetId) === String(activeRoom.SheetId));
      if (byId) return byId;
    }
    if (activeFloor?.sheetId != null) {
      const byFloor = sheets.find((s) => String(s.SheetId) === String(activeFloor.sheetId));
      if (byFloor) return byFloor;
    }
    return sheets[0];
  }, [sheets, activeRoom, activeFloor]);

  // Auto-read CAD scale first, then fall back to PDF written dimensions proposal (1:1 with Web PlanBoard.js)
  useEffect(() => {
    const sid = activeSheet?.SheetId;
    if (!sid) return;
    if (activeSheet.PageWidthMm && Number(activeSheet.PageWidthMm) > 0) return;
    if (askedScaleRef.current.has(sid)) return;
    askedScaleRef.current.add(sid);
    let cancelled = false;
    (async () => {
      if (boardData?.HasCad) {
        try {
          const res = await layoutPlanService.boardCadScale(sid);
          if (!cancelled && res?.saved && res?.PageWidthMm) {
            setBoardData((prev) =>
              prev
                ? {
                  ...prev,
                  Sheets: (prev.Sheets || []).map((s) =>
                    String(s.SheetId) === String(sid)
                      ? { ...s, PageWidthMm: res.PageWidthMm, ScaleSource: 'pdf' }
                      : s
                  ),
                }
                : prev
            );
            return;
          }
        } catch {
          // Fall through to PDF dimensions check
        }
      }
      try {
        const dims = await layoutPlanService.boardDimensions(sid);
        const prop = proposeSheetScale(dims, [], imgDims.w || 1600, imgDims.h || 1130);
        if (!cancelled && prop) {
          setScaleProposals((p) => ({ ...p, [sid]: prop }));
        }
      } catch {
        // User can set scale manually via 2-point calibration
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [activeSheet?.SheetId, activeSheet?.PageWidthMm, boardData?.HasCad, imgDims.w, imgDims.h]);

  // Load CAD pieces once per sheet (and whenever cadReloadTick increments after delete/undo/restore — 1:1 with Web PlanBoard.js)
  const askedCadTickRef = useRef({});
  useEffect(() => {
    const sid = activeSheet?.SheetId;
    if (!sid || !boardData?.HasCad || !activeSheet?.PageWidthMm) return;
    const reqKey = `${sid}:${cadReloadTick}`;
    if (askedCadTickRef.current[sid] === reqKey) return;
    askedCadTickRef.current[sid] = reqKey;
    let cancelled = false;
    setCadLoadStateBySheet((prev) => ({
      ...prev,
      [sid]: { state: 'loading', ok: false, reason: '' },
    }));
    (async () => {
      try {
        const res = await layoutPlanService.boardCadPieces(sid);
        if (!cancelled) {
          const list = res?.pieces || res?.Pieces || [];
          const gone = Array.isArray(res?.gone) ? res.gone : [];
          setCadPiecesBySheet((prev) => ({ ...prev, [sid]: list }));
          setCadGoneBySheet((prev) => ({ ...prev, [sid]: gone }));
          setCadLoadStateBySheet((prev) => ({
            ...prev,
            [sid]: { state: 'done', ok: res?.ok !== false, reason: res?.reason || '' },
          }));
        }
      } catch (err) {
        if (!cancelled) {
          delete askedCadTickRef.current[sid];
          setCadLoadStateBySheet((prev) => ({
            ...prev,
            [sid]: {
              state: 'done',
              ok: false,
              reason: err?.message || 'The CAD file could not be read.',
            },
          }));
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [activeSheet?.SheetId, activeSheet?.PageWidthMm, boardData?.HasCad, cadReloadTick]);

  // PR #44: Preload sibling floors in background once active floor CAD is ready (instant floor switching)
  const activeFloorCadReady = Boolean(
    activeSheet?.SheetId && cadLoadStateBySheet[activeSheet.SheetId]?.state === 'done'
  );
  useEffect(() => {
    if (!boardData?.HasCad || !activeFloorCadReady) return undefined;
    let stale = false;
    (async () => {
      for (const s of boardData.Sheets || []) {
        if (stale) return;
        await layoutPlanService.preloadFloor(s.SheetId).catch(() => {});
      }
    })();
    return () => {
      stale = true;
    };
  }, [boardData?.HasCad, activeFloorCadReady]);

  // 3x High-Res Geometry (exact same RENDER_MULT=3 strategy as PlanInteractiveMap.js for razor-sharp zoom!)
  const geo = useMemo(() => {
    const natW = Math.max(100, Number(imgDims.w) || 1600);
    const natH = Math.max(100, Number(imgDims.h) || 1130);
    const fitScale = Math.min(viewport.w / natW, viewport.h / natH);
    const baseW = natW * fitScale;
    const baseH = natH * fitScale;
    const w = baseW * RENDER_MULT;
    const h = baseH * RENDER_MULT;
    const pageWidthMm = Number(activeSheet?.PageWidthMm) || 20000;
    const mmPerPx = pageWidthMm / w;
    return {
      baseW,
      baseH,
      w,
      h,
      mmPerPx,
      pageW: pageWidthMm,
      pageH: h * mmPerPx,
    };
  }, [imgDims, viewport.w, viewport.h, activeSheet?.PageWidthMm]);

  // Room outline polygon in normalized 0..1 coordinates
  const roomPolyNormalized = useMemo(() => {
    if (!activeRoom || !boardData) return [];
    const boardRoom = (boardData.Rooms || []).find(
      (r) => String(r.RoomId) === String(activeRoom.RoomId)
    );
    const pts = boardRoom?.Outline || [];
    if (Array.isArray(pts) && pts.length >= 3) {
      return pts.map((p) => ({
        x: Number(Array.isArray(p) ? p[0] : p.x ?? p.X ?? 0),
        y: Number(Array.isArray(p) ? p[1] : p.y ?? p.Y ?? 0),
      }));
    }
    const markers = (activeRoom.groups || []).flatMap((g) =>
      (g.Markers || []).filter(
        (m) => activeSheet && String(m.SheetId) === String(activeSheet.SheetId)
      )
    );
    if (markers.length > 0) {
      let minX = 1;
      let minY = 1;
      let maxX = 0;
      let maxY = 0;
      markers.forEach((m) => {
        const mx = Number(m.x ?? m.X ?? 0.5);
        const my = Number(m.y ?? m.Y ?? 0.5);
        if (mx < minX) minX = mx;
        if (my < minY) minY = my;
        if (mx > maxX) maxX = mx;
        if (my > maxY) maxY = my;
      });
      const padX = Math.max(0.06, (maxX - minX) * 0.25);
      const padY = Math.max(0.06, (maxY - minY) * 0.25);
      const x0 = Math.max(0.02, minX - padX);
      const y0 = Math.max(0.02, minY - padY);
      const x1 = Math.min(0.98, maxX + padX);
      const y1 = Math.min(0.98, maxY + padY);
      return [
        { x: x0, y: y0 },
        { x: x1, y: y0 },
        { x: x1, y: y1 },
        { x: x0, y: y1 },
      ];
    }
    return [
      { x: 0.08, y: 0.08 },
      { x: 0.92, y: 0.08 },
      { x: 0.92, y: 0.92 },
      { x: 0.08, y: 0.92 },
    ];
  }, [activeRoom, boardData, activeSheet]);

  const roomMm = useMemo(
    () => roomPolyNormalized.map((p) => ({ x: p.x * geo.pageW, y: p.y * geo.pageH })),
    [roomPolyNormalized, geo.pageW, geo.pageH]
  );

  // Parsed CAD candidates in mm-space
  const rawCadPieces = (activeSheet?.SheetId && cadPiecesBySheet[activeSheet.SheetId]) || [];
  const cadBoxes = useMemo(() => cadCandidates(rawCadPieces, geo), [rawCadPieces, geo]);
  const unsureCadCount = useMemo(
    () => cadBoxes.filter((c) => c.confidence === 'low').length,
    [cadBoxes]
  );
  const livePieces = useMemo(
    () =>
      liveDrag
        ? pieces.map((p) => (p.id === liveDrag.id ? { ...p, x: liveDrag.x, y: liveDrag.y } : p))
        : pieces,
    [pieces, liveDrag]
  );
  const cadObstacles = useMemo(
    () => (obstaclesOn && cadBoxes.length ? cadObstaclesInRoom(cadBoxes, livePieces, roomMm) : []),
    [obstaclesOn, cadBoxes, livePieces, roomMm]
  );
  const neighbours = useMemo(
    () => (activeSheet ? neighboursOf(activeRoom?.groups || activeGroups, activeSheet.SheetId, geo) : []),
    [activeRoom?.groups, activeGroups, activeSheet, geo]
  );
  const comparisons = useMemo(
    () => (cadBoxes.length ? comparisonsOf(livePieces, cadBoxes, neighbours) : []),
    [livePieces, cadBoxes, neighbours]
  );

  // Zoom helpers (4 top-right map buttons + auto-zoom to room)
  const applyView = useCallback(
    (nextScale, nextX, nextY) => {
      scale.value = withTiming(nextScale, { duration: 220 });
      savedScale.value = nextScale;
      setCanvasZoom(nextScale);
      translateX.value = withTiming(nextX, { duration: 220 });
      translateY.value = withTiming(nextY, { duration: 220 });
      savedX.value = nextX;
      savedY.value = nextY;
    },
    [scale, savedScale, translateX, translateY, savedX, savedY]
  );

  const zoomWholePage = useCallback(() => {
    applyView(1, 0, 0);
  }, [applyView]);

  const zoomToRoom = useCallback(() => {
    if (!roomPolyNormalized.length || !geo.baseW || !geo.baseH) {
      zoomWholePage();
      return;
    }
    let minX = 1;
    let minY = 1;
    let maxX = 0;
    let maxY = 0;
    roomPolyNormalized.forEach((p) => {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    });
    const boxW = Math.max(0.08, maxX - minX) * geo.baseW;
    const boxH = Math.max(0.08, maxY - minY) * geo.baseH;
    const targetScale = Math.min(
      MAX_ZOOM,
      Math.max(1, Math.min((viewport.w * 0.84) / boxW, (viewport.h * 0.84) / boxH))
    );
    const cx = ((minX + maxX) / 2) * geo.baseW;
    const cy = ((minY + maxY) / 2) * geo.baseH;
    const tx = (geo.baseW / 2 - cx) * targetScale;
    const ty = (geo.baseH / 2 - cy) * targetScale;
    applyView(targetScale, tx, ty);
  }, [roomPolyNormalized, geo.baseW, geo.baseH, viewport.w, viewport.h, applyView, zoomWholePage]);

  const zoomStep = useCallback(
    (factor) => {
      const curS = savedScale.value || 1;
      const nextS = Math.min(MAX_ZOOM, Math.max(1, curS * factor));
      if (nextS <= 1.02) {
        applyView(1, 0, 0);
        return;
      }
      const ratio = nextS / curS;
      applyView(nextS, (savedX.value || 0) * ratio, (savedY.value || 0) * ratio);
    },
    [savedScale, savedX, savedY, applyView]
  );

  // Auto-zoom to active room once sheet image & room polygon are ready
  useEffect(() => {
    if (!activeRoom || !activeSheet || !roomPolyNormalized.length) return;
    const key = `${activeSheet.SheetId}:${activeRoom.RoomId}:${imgLoadedSheetId === activeSheet.SheetId ? 'img' : 'init'}`;
    if (autoZoomKeyRef.current === key) return;
    autoZoomKeyRef.current = key;
    zoomToRoom();
  }, [activeRoom, activeSheet, roomPolyNormalized, imgLoadedSheetId, zoomToRoom]);

  // Sync local pieces whenever activeRoom or boardData.Pieces changes
  useEffect(() => {
    if (!activeRoom || !boardData) {
      setPieces([]);
      return;
    }
    const serverPieces = (boardData.Pieces || []).filter(
      (p) => String(p.RoomId) === String(activeRoom.RoomId)
    );
    const mapped = serverPieces.map((p) =>
      toLocalPiece(p, geo, colorOfGroup(activeGroups, p.GroupKey))
    );
    setPieces(mapped);
    latestPiecesRef.current = mapped;
    latestRoomIdRef.current = activeRoom.RoomId;
    latestGeoRef.current = geo;
    dirtyRef.current = false;
    setSelectedPieceId((prev) =>
      prev && mapped.some((m) => m.id === prev) ? prev : null
    );
    if (!selectedGroupKey || !activeGroups.some((g) => g.GroupKey === selectedGroupKey)) {
      setSelectedGroupKey(activeGroups[0]?.GroupKey || null);
    }
  }, [activeRoom?.RoomId, activeSheet?.SheetId, boardData?.Pieces, geo.w, geo.h, geo.mmPerPx]);

  useEffect(() => {
    latestPiecesRef.current = pieces;
    latestGeoRef.current = geo;
  }, [pieces, geo]);

  // Flush save to server
  const flushSave = useCallback(
    async (overridePieces = null) => {
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      const rid = latestRoomIdRef.current;
      const g = latestGeoRef.current;
      const list = overridePieces || latestPiecesRef.current;
      if (!planId || rid == null || !g) return;
      if (!dirtyRef.current && !overridePieces) return;
      dirtyRef.current = false;
      setSaving(true);
      try {
        const payload = toSavePayload(list, g);
        const savedRes = await layoutPlanService.saveRoomPieces(planId, rid, payload);
        if (savedRes?.Pieces) {
          const curSelId = selectedPieceIdRef.current;
          if (curSelId && !savedRes.Pieces.some((sp) => String(sp.PieceId) === String(curSelId))) {
            const idx = list.findIndex((lp) => lp.id === curSelId);
            const matchedSaved =
              (idx >= 0 ? savedRes.Pieces[idx] : null) ||
              (idx >= 0
                ? savedRes.Pieces.find(
                  (sp) =>
                    sp.GroupKey === list[idx]?.groupKey &&
                    (sp.ItemId ?? null) === (list[idx]?.itemId ?? null)
                )
                : null);
            if (matchedSaved?.PieceId != null) {
              const nextId = String(matchedSaved.PieceId);
              selectedPieceIdRef.current = nextId;
              setSelectedPieceId(nextId);
            }
          }
          setBoardData((b) =>
            b
              ? {
                ...b,
                Pieces: [
                  ...(b.Pieces || []).filter((p) => String(p.RoomId) !== String(rid)),
                  ...savedRes.Pieces,
                ],
              }
              : b
          );
        }
        if (Array.isArray(savedRes?.Groups)) {
          const fresh = new Map(savedRes.Groups.map((gr) => [gr.GroupKey, gr]));
          setReqData((d) =>
            d
              ? { ...d, Groups: (d.Groups || []).map((gr) => fresh.get(gr.GroupKey) || gr) }
              : d
          );
        } else {
          const freshReq = await layoutPlanService.getRequirements(planId).catch(() => null);
          if (freshReq) setReqData(freshReq);
        }
      } catch (err) {
        showToast.error(err?.message || 'The furniture could not be saved. It will be tried again after the next change.');
      } finally {
        setSaving(false);
      }
    },
    [planId]
  );

  const scheduleSave = useCallback(
    (nextPieces) => {
      setPieces(nextPieces);
      latestPiecesRef.current = nextPieces;
      dirtyRef.current = true;
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      saveTimerRef.current = setTimeout(() => {
        flushSave();
      }, 650);
    },
    [flushSave]
  );

  // Flush on unmount
  useEffect(() => {
    return () => {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      if (dirtyRef.current && latestRoomIdRef.current != null && latestGeoRef.current) {
        const payload = toSavePayload(latestPiecesRef.current, latestGeoRef.current);
        layoutPlanService.saveRoomPieces(planId, latestRoomIdRef.current, payload).catch(() => { });
      }
    };
  }, [planId]);

  const handleBack = async () => {
    await flushSave();
    if (onBackOverride) {
      await onBackOverride();
    } else {
      navigation?.goBack?.();
    }
  };

  // Header Download Icon: Generate & Download 1:1 Web Layout Report PDF (PR #45: all sheets + red check-list balls)
  const handleDownloadLayoutReport = async () => {
    if (downloadingReport || !boardData || !reqData) return;
    await flushSave();
    setDownloadingReport(true);
    showToast.info('Generating PDF report…');
    try {
      const res = await downloadLayoutReportForPlan({
        planId,
        plan: initialPlan || {},
        reqData,
        boardData,
        matchData,
        cadPiecesBySheet,
        cadGoneBySheet,
      });
      showToast.success(
        res?.savedToDownloads
          ? `PDF saved to Downloads: ${res.filename}`
          : `PDF exported: ${res?.filename || 'Layout_Report.pdf'}`
      );
    } catch (err) {
      showToast.error(err?.message || 'The report could not be made.');
    } finally {
      setDownloadingReport(false);
    }
  };

  // PR #44: Save furniture color for a finalized piece on the plan
  const handleSavePieceColor = async (target, colorId, colorName) => {
    if (!target) return;
    setReqData((prev) => {
      if (!prev?.Groups) return prev;
      return {
        ...prev,
        Groups: prev.Groups.map((g) =>
          g.GroupKey === target.groupKey
            ? {
                ...g,
                Picks: (g.Picks || []).map((p) =>
                  Number(p.ItemId) === Number(target.itemId)
                    ? { ...p, ColorId: colorId ?? null, ColorName: colorName || null }
                    : p
                ),
              }
            : g
        ),
      };
    });
    try {
      await layoutPlanService.setColor(planId, {
        GroupKey: target.groupKey,
        ItemId: Number(target.itemId),
        ColorId: colorId ?? null,
      });
    } catch (err) {
      showToast.error(err?.response?.data?.message || err?.message || 'Could not save color');
      await loadWorkspace(true);
    }
  };

  const handleFloorChange = async (val) => {
    await flushSave();
    setActiveFloorKey(val);
    setActiveRoomKey('');
    const fl = floors.find((f) => f.key === val);
    setSelectedGroupKey(fl?.groups?.[0]?.GroupKey || null);
    setRemoveCadMode(false);
    setPickedCadKeys([]);
  };

  const handleRoomChange = async (val) => {
    await flushSave();
    const nextKey = !val || val === '__all__' ? '' : val;
    setActiveRoomKey(nextKey);
    if (nextKey) {
      const rm = roomsOnFloor.find((r) => r.key === nextKey);
      if (rm?.groups?.[0]) setSelectedGroupKey(rm.groups[0].GroupKey);
    } else if (activeFloor?.groups?.[0]) {
      setSelectedGroupKey(activeFloor.groups[0].GroupKey);
    }
    setRemoveCadMode(false);
    setPickedCadKeys([]);
  };

  const selectGroup = useCallback(
    async (g) => {
      if (!g) return;
      const targetRid = g.Room?.RoomId ?? null;
      if (activeRoom && targetRid != null && String(targetRid) !== String(activeRoom.RoomId)) {
        await flushSave();
      }
      setSelectedGroupKey(g.GroupKey);
    },
    [activeRoom, flushSave]
  );

  // Active requirement group & selected piece
  const selectedGroup = useMemo(
    () => activeGroups.find((g) => g.GroupKey === selectedGroupKey) || activeGroups[0] || null,
    [activeGroups, selectedGroupKey]
  );
  const placedByGroup = useMemo(() => {
    const otherPieces = (boardData?.Pieces || []).filter(
      (p) => !activeRoom || String(p.RoomId) !== String(activeRoom.RoomId)
    );
    return placedCounts([
      ...otherPieces.map((p) => ({ groupKey: p.GroupKey })),
      ...pieces,
    ]);
  }, [boardData?.Pieces, activeRoom, pieces]);
  const selectedPiece = useMemo(
    () => pieces.find((p) => p.id === selectedPieceId) || null,
    [pieces, selectedPieceId]
  );
  const selectedPieceGroup = useMemo(
    () => (selectedPiece ? activeGroups.find((g) => g.GroupKey === selectedPiece.groupKey) || null : null),
    [selectedPiece, activeGroups]
  );

  // AI suggestions lookup by GroupKey
  const suggestionsByGroup = useMemo(() => {
    const map = {};
    const groups = matchData?.Groups || [];
    groups.forEach((g) => {
      map[g.GroupKey] = (g.Options || []).slice(0, 8);
    });
    return map;
  }, [matchData]);

  const markerMmOf = useCallback(
    (g) => {
      if (!g || !activeSheet) return null;
      const m = (g.Markers || []).find((k) => String(k.SheetId) === String(activeSheet.SheetId));
      if (!m) return null;
      return {
        x: Number(m.x ?? m.X ?? 0.5) * geo.pageW,
        y: Number(m.y ?? m.Y ?? 0.5) * geo.pageH,
      };
    },
    [activeSheet, geo.pageW, geo.pageH]
  );

  // Place a master item onto the plan
  const placeMasterItem = useCallback(
    async (masterItem, { extra = false, groupKeyOverride = null } = {}) => {
      if (!activeRoom) return;
      let targetGroupKey = groupKeyOverride || selectedGroup?.GroupKey;
      try {
        if (extra) {
          await flushSave();
          const added = await layoutPlanService.addExtraFurniture(
            planId,
            activeRoom.RoomId,
            masterItem.ItemId
          );
          targetGroupKey = added?.Group?.GroupKey || added?.GroupKey || targetGroupKey;
          const freshReq = await layoutPlanService.getRequirements(planId).catch(() => null);
          if (freshReq) setReqData(freshReq);
        }
        const normalizedMaster = {
          ItemId: masterItem.ItemId,
          ItemCode: masterItem.ItemCode,
          ItemName: masterItem.ItemName || masterItem.Name,
          ImageUrl: masterItem.ImageUrl,
          Size: masterItem.Size || masterItem.ProductSize || {},
        };
        const base = pieceFromMaster(normalizedMaster);
        const targetGroup = activeGroups.find((g) => g.GroupKey === targetGroupKey);
        const nearPt = !extra ? markerMmOf(targetGroup) : null;
        const pos = placeInRoom(base, pieces, roomMm, nearPt);
        const created = {
          ...base,
          id: newPieceId(),
          groupKey: targetGroupKey,
          r: 0,
          x: pos.x,
          y: pos.y,
          finalized: Boolean(extra),
          color: colorOfGroup(activeGroups, targetGroupKey),
        };
        const next = [...pieces, created];
        scheduleSave(next);
        setSelectedPieceId(created.id);
        setActiveTab('canvas');
        if (created.missingSize) {
          showToast.info(`${created.name} has no size in the Item Master. Enter its real size.`);
        }
      } catch (err) {
        showToast.error(err?.message || 'The item could not be put on the plan.');
      }
    },
    [activeRoom, selectedGroup, planId, pieces, roomMm, activeGroups, scheduleSave, flushSave, markerMmOf]
  );

  // Auto-place when opened via "Visualize in Room" with focus: { GroupKey, ItemId }
  useEffect(() => {
    if (
      focusHandledRef.current ||
      loading ||
      !initialFocus?.GroupKey ||
      !activeRoom ||
      !activeSheet?.SheetId ||
      imgLoadedSheetId !== activeSheet.SheetId ||
      !boardData ||
      !(geo.w > 0) ||
      roomMm.length < 3
    ) {
      return;
    }
    const g = activeGroups.find((x) => x.GroupKey === initialFocus.GroupKey);
    if (!g) return;
    focusHandledRef.current = true;
    const existing = pieces.find(
      (p) =>
        p.groupKey === g.GroupKey &&
        (!initialFocus.ItemId || String(p.itemId) === String(initialFocus.ItemId))
    );
    if (existing) {
      setSelectedPieceId(existing.id);
      return;
    }
    if (!initialFocus.ItemId) return;
    if ((g.Picks || []).some((p) => String(p.ItemId) === String(initialFocus.ItemId))) return;
    layoutPlanService
      .getRoomVizItemsByIds([initialFocus.ItemId])
      .then((list) => {
        const m = list?.[0];
        if (m) placeMasterItem(m, { extra: false, groupKeyOverride: g.GroupKey });
      })
      .catch(() => {
        focusHandledRef.current = false;
      });
  }, [loading, initialFocus, activeRoom, activeSheet?.SheetId, imgLoadedSheetId, boardData, geo.w, roomMm.length, activeGroups, pieces, placeMasterItem]);

  // Auto-reconcile finalized table Picks onto the active room plan (1:1 with Web PlanBoard.js)
  useEffect(() => {
    if (
      loading ||
      !activeRoom?.RoomId ||
      !activeSheet?.SheetId ||
      imgLoadedSheetId !== activeSheet.SheetId ||
      !boardData ||
      !(geo.w > 0) ||
      roomMm.length < 3
    ) {
      return;
    }
    const wanted = (activeRoom.groups || []).flatMap((g) =>
      (g.Picks || []).map((p) => ({
        g,
        p,
        key: `${activeRoom.RoomId}|${g.GroupKey}|${p.ItemId}|${p.Quantity}`,
      }))
    );
    const pending = wanted.filter((w) => !reconciledRef.current.has(w.key));
    if (!pending.length) return;

    let cancelled = false;
    (async () => {
      const targetIds = [...new Set(pending.map((w) => w.p.ItemId).filter(Boolean))].slice(0, 20);
      if (!targetIds.length) return;
      let masters = [];
      try {
        masters = await layoutPlanService.getRoomVizItemsByIds(targetIds);
      } catch {
        return;
      }
      if (cancelled) return;
      pending.forEach((w) => reconciledRef.current.add(w.key));
      const byId = new Map(masters.map((m) => [String(m.ItemId), m]));
      let curPieces = [...(latestPiecesRef.current || [])];
      let changed = false;

      for (const { g, p } of pending) {
        const master = byId.get(String(p.ItemId));
        if (!master) continue;
        const mine = curPieces.filter(
          (i) => i.groupKey === g.GroupKey && String(i.itemId) === String(p.ItemId)
        );
        let need = Number(p.Quantity || 0) - mine.filter((i) => i.finalized).length;
        if (need <= 0) continue;

        mine
          .filter((i) => !i.finalized)
          .slice(0, need)
          .forEach((draft) => {
            curPieces = curPieces.map((it) =>
              it.id === draft.id ? { ...it, finalized: true } : it
            );
            need -= 1;
            changed = true;
          });

        const base = pieceFromMaster({
          ItemId: master.ItemId,
          ItemCode: master.ItemCode,
          ItemName: master.ItemName || master.Name,
          ImageUrl: master.ImageUrl,
          Size: master.Size || master.ProductSize || {},
        });
        const nearPt = markerMmOf(g);
        for (let i = 0; i < need; i += 1) {
          const pos = placeInRoom(base, curPieces, roomMm, nearPt);
          curPieces.push({
            ...base,
            id: newPieceId(),
            groupKey: g.GroupKey,
            r: 0,
            x: pos.x,
            y: pos.y,
            finalized: true,
            color: colorOfGroup(activeGroups, g.GroupKey),
          });
          changed = true;
        }
      }

      if (!cancelled && changed) {
        scheduleSave(curPieces);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [loading, activeRoom?.RoomId, activeRoom?.groups, activeSheet?.SheetId, boardData, geo.w, roomMm, activeGroups, markerMmOf, scheduleSave]);

  // Place reference photo piece
  const placeReferencePiece = useCallback(
    (refPiece) => {
      if (!selectedGroup) return;
      const nearPt = markerMmOf(selectedGroup);
      const pos = placeInRoom(refPiece, pieces, roomMm, nearPt);
      const created = {
        ...refPiece,
        id: newPieceId(),
        groupKey: selectedGroup.GroupKey,
        r: 0,
        x: pos.x,
        y: pos.y,
        finalized: false,
        color: colorOfGroup(activeGroups, selectedGroup.GroupKey),
      };
      const next = [...pieces, created];
      scheduleSave(next);
      setSelectedPieceId(created.id);
      setActiveTab('canvas');
      if (created.missingSize) {
        showToast.info(`The size of ${created.name} could not be worked out. Enter it.`);
      }
    },
    [selectedGroup, pieces, roomMm, activeGroups, scheduleSave, markerMmOf]
  );

  // Live drag callback (updates overlap lines & fit status in real time without saving yet)
  const handleDragMoveMm = useCallback((id, xMm, yMm) => {
    if (!id) {
      setLiveDrag(null);
      return;
    }
    setLiveDrag({ id, x: xMm, y: yMm });
  }, []);

  // Direct finger-drag drop handler for DraggablePiece
  const handleDropPieceMm = useCallback(
    (id, newXmm, newYmm) => {
      setLiveDrag(null);
      const next = pieces.map((p) => (p.id === id ? { ...p, x: newXmm, y: newYmm } : p));
      scheduleSave(next);
    },
    [pieces, scheduleSave]
  );

  // Piece manipulation actions
  const rotateSelected = () => {
    if (!selectedPiece) return;
    const next = pieces.map((p) =>
      p.id === selectedPiece.id ? { ...p, r: (Number(p.r || 0) + 1) % 4 } : p
    );
    scheduleSave(next);
  };

  const toggleFinalizeSelected = async () => {
    if (!selectedPiece) return;
    if (!selectedPiece.finalized && !selectedPiece.itemId) {
      showToast.warning('Reference photo is not in Item Master yet and cannot be finalized.');
      return;
    }
    const nextFinal = !selectedPiece.finalized;
    const next = pieces.map((p) =>
      p.id === selectedPiece.id ? { ...p, finalized: nextFinal } : p
    );
    setPieces(next);
    latestPiecesRef.current = next;
    dirtyRef.current = true;
    await flushSave(next);
    // Refresh requirements so Picks (FactoryId, ColorId, ColorName) update immediately on finalize
    try {
      const freshReq = await layoutPlanService.getRequirements(planId);
      if (freshReq) setReqData(freshReq);
    } catch {
      // Non-fatal
    }
  };

  const deleteSelected = () => {
    if (!selectedPiece) return;
    showConfirm({
      title: 'Remove from plan',
      message: `Remove "${selectedPiece.name}" from this room?`,
      confirmText: 'Remove',
      onConfirm: () => {
        const next = pieces.filter((p) => p.id !== selectedPiece.id);
        scheduleSave(next);
        setSelectedPieceId(next[0]?.id || null);
      },
    });
  };

  const applySheetScaleMm = async (pageWidthMm, source = 'manual') => {
    const sid = activeSheet?.SheetId;
    if (!sid || !pageWidthMm || savingScale) return;
    setSavingScale(true);
    try {
      await layoutPlanService.saveSheetScale(sid, pageWidthMm, source);
      setBoardData((prev) =>
        prev
          ? {
            ...prev,
            Sheets: (prev.Sheets || []).map((s) =>
              String(s.SheetId) === String(sid)
                ? { ...s, PageWidthMm: pageWidthMm, ScaleSource: source }
                : s
            ),
          }
          : prev
      );
      setScaleProposals((p) => {
        const copy = { ...p };
        delete copy[sid];
        return copy;
      });
      setCalibratingScale(false);
      setScalePts([]);
      setScaleLengthText('');
    } catch (err) {
      showToast.error(err?.message || 'The scale could not be saved.');
    } finally {
      setSavingScale(false);
    }
  };

  const handleSaveManualScale = () => {
    if (scalePts.length !== 2) return;
    const realMm = parseLengthMm(scaleLengthText);
    if (!realMm || realMm <= 0) {
      showToast.warning('Enter a valid length (e.g. 4200, 4.2 m, or 13 ft 9 in)');
      return;
    }
    const distPx = Math.hypot(scalePts[1].x - scalePts[0].x, scalePts[1].y - scalePts[0].y);
    if (distPx < 5) {
      showToast.warning('The two points are too close together.');
      return;
    }
    const pageWidthMm = Math.round((realMm / distPx) * geo.w);
    applySheetScaleMm(pageWidthMm, 'manual');
  };

  const openAddMasterForPiece = (piece) => {
    if (!piece || !canCreateMaster) return;
    const cbId = `boq_ws_piece_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    pendingMasterRef.current = { callbackId: cbId, pieceId: piece.id };
    navigation?.navigate?.('BOQItemForm', {
      initialDraft: {
        ItemName: piece.name || '',
        DimensionLength: piece.missingSize ? '' : String(Math.round(piece.L || 0) || ''),
        DimensionWidth: piece.missingSize ? '' : String(Math.round(piece.W || 0) || ''),
        DimensionHeight: piece.missingSize || !piece.H ? '' : String(Math.round(piece.H) || ''),
        ImageUrl: piece.image || '',
      },
      callbackId: cbId,
    });
  };

  const openAddMasterFromPhoto = (photoDraft) => {
    if (!canCreateMaster) return;
    const sz = photoDraft?.size || {};
    const round = Boolean(sz.DiameterMm && !sz.LengthMm);
    const L = sz.DiameterMm || sz.LengthMm || '';
    const W = round ? sz.DiameterMm : sz.WidthMm || '';
    const H = sz.HeightMm || '';
    const cbId = `boq_ws_photo_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    pendingMasterRef.current = { callbackId: cbId, pieceId: null };
    navigation?.navigate?.('BOQItemForm', {
      initialDraft: {
        ItemName: photoDraft?.name || '',
        DimensionLength: L ? String(Math.round(L)) : '',
        DimensionWidth: W ? String(Math.round(W)) : '',
        DimensionHeight: H ? String(Math.round(H)) : '',
        ImageUrl: photoDraft?.imageUrl || '',
      },
      callbackId: cbId,
    });
  };

  onMasterCreatedRef.current = async (created, targetPieceId) => {
    if (!created) return;
    if (targetPieceId) {
      const sz = created.Size || {};
      const dL = Number(sz.DiameterMm || sz.LengthMm || created.DimensionLength || 0) || null;
      const dW = Number(sz.DiameterMm || sz.WidthMm || created.DimensionWidth || 0) || null;
      const dH = Number(sz.HeightMm || created.DimensionHeight || 0) || null;
      const next = pieces.map((p) => {
        if (p.id !== targetPieceId) return p;
        const updatedL = dL || p.L;
        const updatedW = dW || p.W;
        const updatedH = dH || p.H;
        return {
          ...p,
          itemId: created.ItemId,
          code: created.ItemCode || p.code,
          name: created.ItemName || p.name,
          image: created.ImageUrl || p.image,
          L: updatedL,
          W: updatedW,
          H: updatedH,
          missingSize: !(updatedL > 0 && updatedW > 0),
          source: 'master',
        };
      });
      await flushSave(next);
      setPieces(next);
    } else {
      await placeMasterItem(created, { extra: false });
    }
  };

  useEffect(() => {
    const sub = DeviceEventEmitter.addListener('boq:itemCreated', ({ callbackId, item }) => {
      const pending = pendingMasterRef.current;
      if (!pending || callbackId !== pending.callbackId) return;
      pendingMasterRef.current = null;
      onMasterCreatedRef.current?.(item, pending.pieceId);
    });
    return () => sub.remove();
  }, []);

  const openSizeEditor = () => {
    if (!selectedPiece) return;
    setSizeModal({
      open: true,
      L: selectedPiece.missingSize ? '' : String(Math.round(selectedPiece.L || 800)),
      W: selectedPiece.missingSize ? '' : String(Math.round(selectedPiece.W || 800)),
      H: selectedPiece.missingSize || !selectedPiece.H ? '' : String(Math.round(selectedPiece.H)),
      round: Boolean(selectedPiece.round),
    });
  };

  const saveSizeEditor = () => {
    if (!selectedPiece) return;
    const L = Math.max(100, Number(sizeModal.L) || 800);
    const W = sizeModal.round ? L : Math.max(100, Number(sizeModal.W) || 800);
    const H = sizeModal.H ? Math.max(50, Number(sizeModal.H)) : null;
    const { w: oldW, h: oldH } = pieceDims(selectedPiece);
    const { w: newW, h: newH } = pieceDims({ ...selectedPiece, L, W, round: sizeModal.round });
    const next = pieces.map((p) =>
      p.id === selectedPiece.id
        ? {
          ...p,
          L,
          W,
          H,
          round: sizeModal.round,
          x: Math.round(p.x + oldW / 2 - newW / 2),
          y: Math.round(p.y + oldH / 2 - newH / 2),
          missingSize: false,
          source: 'typed',
        }
        : p
    );
    scheduleSave(next);
    setSizeModal((s) => ({ ...s, open: false }));
  };

  const resetSelectedSizeToMaster = async () => {
    if (!selectedPiece?.itemId) return;
    try {
      const list = await layoutPlanService.getRoomVizItemsByIds([selectedPiece.itemId]);
      const m = list?.[0];
      if (!m) {
        showToast.error('This item is no longer in the Item Master.');
        return;
      }
      const b = pieceFromMaster(m);
      const { w: oldW, h: oldH } = pieceDims(selectedPiece);
      const { w: newW, h: newH } = pieceDims({ ...selectedPiece, L: b.L, W: b.W, round: b.round });
      const next = pieces.map((p) =>
        p.id === selectedPiece.id
          ? {
            ...p,
            L: b.L,
            W: b.W,
            H: b.H,
            round: b.round,
            x: Math.round(p.x + oldW / 2 - newW / 2),
            y: Math.round(p.y + oldH / 2 - newH / 2),
            missingSize: b.missingSize,
            source: 'master',
          }
          : p
      );
      scheduleSave(next);
    } catch (err) {
      showToast.error(err?.message || 'The Item Master size could not be loaded.');
    }
  };

  // CAD removal actions (1:1 with Web pieceRemove.js: pieceAt -> blocked -> pieceKey -> originsOf)
  const togglePickCadPiece = useCallback((cadPiece) => {
    const why = cadBlockedReason(cadPiece);
    if (why) {
      showToast.warning(why);
      return;
    }
    const pk = cadPieceKey(cadPiece);
    setPickedCadKeys((prev) => (prev.includes(pk) ? prev.filter((k) => k !== pk) : [...prev, pk]));
  }, []);

  const handleCadCanvasTap = useCallback(
    (tapX, tapY) => {
      if (calibratingScale) {
        setScalePts((prev) => (prev.length >= 2 ? [{ x: tapX, y: tapY }] : [...prev, { x: tapX, y: tapY }]));
        return;
      }
      if (!removeCadMode || !cadBoxes.length) return;
      const ptMm = { x: tapX * geo.mmPerPx, y: tapY * geo.mmPerPx };
      const hit = cadPieceAt(ptMm, cadBoxes, true);
      if (!hit) {
        showToast.info('No CAD piece here. Tap directly on a highlighted shape.');
        return;
      }
      togglePickCadPiece(hit);
    },
    [calibratingScale, removeCadMode, cadBoxes, geo.mmPerPx, togglePickCadPiece]
  );

  const pickedCadPieces = useMemo(
    () => cadBoxes.filter((c) => pickedCadKeys.includes(cadPieceKey(c))),
    [cadBoxes, pickedCadKeys]
  );

  const handleDeletePickedCad = async () => {
    if (!activeSheet?.SheetId || cadBusy) return;
    if (!pickedCadPieces.length) {
      showToast.warning('Nothing is picked. Tap a piece of the CAD layer on the plan first.');
      return;
    }
    const origins = [];
    const seen = new Set();
    pickedCadPieces.forEach((c) => {
      (c.origins || []).forEach((o) => {
        const k = typeof o === 'string' ? o : JSON.stringify(o);
        if (!seen.has(k)) {
          seen.add(k);
          origins.push(o);
        }
      });
    });
    const label = pickedCadPieces.map(describeCadPiece).join(' | ');
    const sid = activeSheet.SheetId;
    setCadBusy(true);
    try {
      const nextRemoved = await layoutPlanService.boardRemove(sid, { origins, label });
      const removedArr = Array.isArray(nextRemoved) ? nextRemoved : [];
      setBoardData((prev) =>
        prev
          ? {
            ...prev,
            Sheets: (prev.Sheets || []).map((s) =>
              String(s.SheetId) === String(sid)
                ? { ...s, Removed: removedArr.length > 0 ? removedArr : s.Removed }
                : s
            ),
          }
          : prev
      );
      setPickedCadKeys([]);
      setCadReloadTick((n) => n + 1);
      showToast.success(
        pickedCadPieces.length === 1
          ? 'The piece was taken out of the plan.'
          : `${pickedCadPieces.length} pieces were taken out of the plan.`
      );
    } catch (err) {
      showToast.error(err?.message || 'The pieces could not be changed.');
    } finally {
      setCadBusy(false);
    }
  };

  const handleUndoCadRemove = async () => {
    if (!activeSheet?.SheetId || cadBusy) return;
    const sid = activeSheet.SheetId;
    setCadBusy(true);
    try {
      const nextRemoved = await layoutPlanService.boardUndoRemove(sid);
      const removedArr = Array.isArray(nextRemoved) ? nextRemoved : [];
      setBoardData((prev) =>
        prev
          ? {
            ...prev,
            Sheets: (prev.Sheets || []).map((s) =>
              String(s.SheetId) === String(sid)
                ? { ...s, Removed: removedArr }
                : s
            ),
          }
          : prev
      );
      setPickedCadKeys([]);
      setCadReloadTick((n) => n + 1);
      showToast.success('The last pieces are back on the plan.');
    } catch (err) {
      showToast.error(err?.message || 'The pieces could not be changed.');
    } finally {
      setCadBusy(false);
    }
  };

  const handleRestoreAllCad = async () => {
    if (!activeSheet?.SheetId || cadBusy) return;
    const sid = activeSheet.SheetId;
    setCadBusy(true);
    try {
      const nextRemoved = await layoutPlanService.boardRestoreRemoved(sid);
      const removedArr = Array.isArray(nextRemoved) ? nextRemoved : [];
      setBoardData((prev) =>
        prev
          ? {
            ...prev,
            Sheets: (prev.Sheets || []).map((s) =>
              String(s.SheetId) === String(sid)
                ? { ...s, Removed: removedArr }
                : s
            ),
          }
          : prev
      );
      setPickedCadKeys([]);
      setCadReloadTick((n) => n + 1);
      showToast.success('All the pieces are back on the plan.');
    } catch (err) {
      showToast.error(err?.message || 'The pieces could not be changed.');
    } finally {
      setCadBusy(false);
    }
  };

  // Live BOQ KPIs synced with FurnitureWorkspace.js (Web parity for Details ▲ drawer)
  const totals = useMemo(() => reqTotalsOf(allGroups), [allGroups]);
  const picksKey = reqData ? `${totals.Done}|${reqData.ExtraPieces || 0}|${totals.Extra}` : '';
  const fetchedMatchRef = useRef(false);
  useEffect(() => {
    if (!planId || !picksKey) return undefined;
    let stale = false;
    const timer = setTimeout(() => {
      layoutPlanService
        .getMatches(planId)
        .then((m) => {
          if (!stale && m) {
            fetchedMatchRef.current = true;
            setMatchData(m);
          }
        })
        .catch(() => { });
    }, fetchedMatchRef.current ? 1200 : 0);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [planId, picksKey]);

  const kpis = useMemo(
    () =>
      buildPlanKpis({
        plan: initialPlan,
        totals,
        extraPieces: reqData?.ExtraPieces || 0,
        furnitureTotal: matchData?.Totals?.FurnitureTotal ?? null,
      }),
    [initialPlan, totals, reqData?.ExtraPieces, matchData?.Totals?.FurnitureTotal]
  );

  // Canvas Gestures (pauses pan cleanly whenever a furniture piece is being dragged!)
  const pinchGesture = Gesture.Pinch()
    .onUpdate((e) => {
      if (pieceDragging.value) return;
      const next = Math.min(MAX_ZOOM, Math.max(1, savedScale.value * e.scale));
      scale.value = next;
    })
    .onEnd(() => {
      if (pieceDragging.value) return;
      savedScale.value = scale.value;
      if (scale.value <= 1.02) {
        scale.value = withTiming(1);
        savedScale.value = 1;
        translateX.value = withTiming(0);
        translateY.value = withTiming(0);
        savedX.value = 0;
        savedY.value = 0;
        runOnJS(setCanvasZoom)(1);
      } else {
        runOnJS(setCanvasZoom)(scale.value);
      }
    });

  const panGesture = Gesture.Pan()
    .minPointers(1)
    .minDistance(5)
    .onUpdate((e) => {
      if (pieceDragging.value || scale.value <= 1) return;
      translateX.value = savedX.value + e.translationX;
      translateY.value = savedY.value + e.translationY;
    })
    .onEnd(() => {
      if (pieceDragging.value) return;
      savedX.value = translateX.value;
      savedY.value = translateY.value;
    });

  // Invert viewport (e.x, e.y) -> exact 3x canvas pixel (0..geo.w, 0..geo.h) at any zoom/pan (matches PlanInteractiveMap.js)
  const cadTapGesture = Gesture.Tap()
    .enabled(removeCadMode || calibratingScale)
    .numberOfTaps(1)
    .onEnd((e) => {
      if (!viewport.w || !viewport.h || !geo.baseW || !geo.baseH) return;
      const s = scale.value > 0 ? scale.value : 1;
      const cx = (e.x - viewport.w / 2 - translateX.value) / s;
      const cy = (e.y - viewport.h / 2 - translateY.value) / s;
      const tapX = (cx + geo.baseW / 2) * RENDER_MULT;
      const tapY = (cy + geo.baseH / 2) * RENDER_MULT;
      if (tapX >= 0 && tapX <= geo.w && tapY >= 0 && tapY <= geo.h) {
        runOnJS(handleCadCanvasTap)(tapX, tapY);
      }
    });

  const composedGesture = Gesture.Simultaneous(pinchGesture, panGesture, cadTapGesture);

  // 3x crisp scaling: canvasInner is 3x size, scaled down by scale / RENDER_MULT (matches PlanInteractiveMap.js)
  const canvasAnimatedStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: translateX.value },
      { translateY: translateY.value },
      { scale: scale.value / RENDER_MULT },
    ],
  }));

  const activeImageUri = resolveMediaUrl(activeSheet?.ImageUrl) || null;

  const removedCount = (activeSheet?.Removed || []).length;

  // Selected piece diagnostics (for On Plan tab)
  const selectedProblems = useMemo(
    () => (selectedPiece ? pieceProblems(selectedPiece, pieces, roomMm, cadObstacles) : []),
    [selectedPiece, pieces, roomMm, cadObstacles]
  );
  const selectedGap = useMemo(
    () => (selectedPiece ? nearestWallGapMm(selectedPiece, roomMm) : 0),
    [selectedPiece, roomMm]
  );
  const selectedVsPct = useMemo(
    () => (selectedPiece && selectedPieceGroup ? vsRequestedPct(selectedPiece, selectedPieceGroup) : null),
    [selectedPiece, selectedPieceGroup]
  );
  const selectedOriginal = useMemo(() => {
    if (!selectedPiece) return null;
    return originalOfPiece(selectedPiece, cadBoxes, neighbours, null, {
      group: selectedPieceGroup,
      geo,
      sheetId: activeSheet?.SheetId,
    });
  }, [selectedPiece, cadBoxes, neighbours, selectedPieceGroup, geo, activeSheet?.SheetId]);
  const selectedJoinedText = useMemo(() => {
    const j = selectedOriginal?.joinedWith;
    if (!j?.length) return '';
    return j.length > 1 ? `${j.slice(0, -1).join(', ')} and ${j[j.length - 1]}` : j[0];
  }, [selectedOriginal]);
  const selectedArchitectSizeLabel = useMemo(() => {
    if (!selectedOriginal || !(selectedOriginal.L > 0)) return '';
    return selectedOriginal.round
      ? `Ø${Math.round(selectedOriginal.L)} mm`
      : `${Math.round(selectedOriginal.L)} × ${Math.round(selectedOriginal.W)} mm`;
  }, [selectedOriginal]);
  const selectedArchitectComp = useMemo(() => {
    if (!selectedPiece || !selectedOriginal || selectedOriginal.joinedWith?.length) return null;
    return narrateComparison(selectedOriginal, selectedPiece);
  }, [selectedPiece, selectedOriginal]);
  const architectByGroup = useMemo(
    () =>
      architectSizesForGroups(
        activeGroups,
        livePieces,
        cadBoxes,
        geo,
        activeSheet?.SheetId
      ),
    [activeGroups, livePieces, cadBoxes, geo, activeSheet?.SheetId]
  );

  const handleMoveNumberDot = useCallback(
    async (dot, nextX, nextY) => {
      if (!dot?.lineId) return;
      const prevReq = reqData;
      setReqData((prev) => {
        if (!prev || !Array.isArray(prev.Groups)) return prev;
        return {
          ...prev,
          Groups: prev.Groups.map((g) => ({
            ...g,
            Markers: (g.Markers || []).map((m) =>
              String(m.LineId) === String(dot.lineId) ? { ...m, x: nextX, y: nextY } : m
            ),
          })),
        };
      });
      try {
        await layoutPlanService.moveNumber(dot.lineId, nextX, nextY);
      } catch (err) {
        setReqData(prevReq);
        showToast.error(err?.response?.data?.message || err?.message || 'Could not move the number');
      }
    },
    [reqData]
  );

  const handleExportExcel = async () => {
    setActionsMenuOpen(false);
    if (exportingExcel) return;
    setExportingExcel(true);
    showToast.info('Exporting Excel…');
    try {
      await flushSave();
      const res = await layoutPlanService.downloadPlanExcel(planId, initialPlan?.ProjectName || 'BOQ');
      showToast.success(
        res?.savedToDownloads
          ? `Excel saved to Downloads: ${res.filename}`
          : `Excel exported: ${res?.filename || 'BOQ.xlsx'}`
      );
    } catch (err) {
      showToast.error(err?.message || 'Could not export Excel');
    } finally {
      setExportingExcel(false);
    }
  };

  const handleChangeListAction = async () => {
    setActionsMenuOpen(false);
    await flushSave();
    if (onChangeList) {
      onChangeList();
      return;
    }
    showConfirm({
      title: 'Change Furniture List?',
      message: 'This reopens the item list so you can add, edit, or remove furniture lines.',
      confirmText: 'Reopen list',
      onConfirm: async () => {
        try {
          await layoutPlanService.reopen(planId);
          showToast.success('The list is open for editing again');
          if (onPlanChanged) await onPlanChanged();
          else navigation?.goBack?.();
        } catch (err) {
          showToast.error(err?.response?.data?.message || err?.message || 'Could not reopen list');
        }
      },
    });
  };

  const handleChangeChoicesAction = async () => {
    setActionsMenuOpen(false);
    try {
      await layoutPlanService.reopen(planId);
      if (onPlanChanged) await onPlanChanged();
      else await loadWorkspace(true);
    } catch (err) {
      showToast.error(err?.response?.data?.message || err?.message || 'Could not go back');
    }
  };

  const handleDeletePlanAction = () => {
    setActionsMenuOpen(false);
    if (onDeletePlan) {
      onDeletePlan();
      return;
    }
    showConfirm({
      title: 'Delete BOQ',
      message: 'Delete this BOQ? It will leave the list.',
      confirmText: 'Delete',
      destructive: true,
      onConfirm: async () => {
        try {
          await layoutPlanService.deletePlan(planId);
          showToast.success('BOQ deleted');
          if (onBackOverride) onBackOverride();
          else if (navigation?.popToTop) navigation.popToTop();
          else navigation?.goBack?.();
        } catch (err) {
          showToast.error(err?.response?.data?.message || err?.message || 'Could not delete BOQ');
        }
      },
    });
  };

  // Requirement number dots on this sheet (1:1 with Web PR #43: exact Check List numbers + LineId)
  const numberDots = useMemo(() => {
    if (!activeSheet) return [];
    return activeGroups.flatMap((g, idx) =>
      (g.Markers || [])
        .filter((m) => String(m.SheetId) === String(activeSheet.SheetId))
        .map((m, j) => ({
          id: `${g.GroupKey}#${j}`,
          groupKey: g.GroupKey,
          group: g,
          lineId: m.LineId ?? m.LayoutLineId ?? null,
          x: Number(m.x ?? m.X ?? 0),
          y: Number(m.y ?? m.Y ?? 0),
          label: String(m.No || idx + 1),
          on: g.GroupKey === selectedGroup?.GroupKey,
        }))
    );
  }, [activeSheet, activeGroups, selectedGroup?.GroupKey]);

  const planImageOpacity = Math.max(0.25, 1 - fade / 130);

  // Inline Expanded Inspector Body (1:1 with Web PiecePanel.js)
  const renderPieceInspectorInline = () => {
    if (!selectedPiece) return null;
    const kind = selectedPieceGroup?.Kind || '';
    const subParts = [
      selectedPiece.code,
      kind ? `for ${kind}` : '',
      selectedPiece.itemId ? 'from Item Master' : 'reference photo',
    ].filter(Boolean);
    const askingSize = Boolean(selectedPiece.missingSize || selectedPiece.source === 'estimate');
    const diffToneColor =
      selectedArchitectComp?.tone === 'same'
        ? colors.success
        : selectedArchitectComp?.tone === 'larger'
          ? colors.error
          : colors.warning;

    return (
      <View style={[styles.inlineInspector, { borderTopColor: colors.border }]}>
        <View style={styles.selectedTop}>
          <Text style={[styles.selectedSub, { color: colors.textSecondary, flex: 1 }]} numberOfLines={1}>
            {subParts.join(' · ')}
          </Text>
          <View
            style={[
              styles.fitBadge,
              {
                backgroundColor: selectedPiece.finalized ? colors.successLight : colors.surfaceSecondary,
              },
            ]}
          >
            <Text
              style={[
                styles.fitBadgeTxt,
                { color: selectedPiece.finalized ? colors.success : colors.textSecondary },
              ]}
            >
              {selectedPiece.finalized ? 'Finalized' : 'Draft'}
            </Text>
          </View>
        </View>

        {!selectedPiece.itemId ? (
          <View
            style={[
              styles.warnBanner,
              { backgroundColor: colors.warningLight, borderColor: colors.warning },
            ]}
          >
            <Text style={[styles.warnBannerTxt, { color: colors.warning }]}>
              <Text style={styles.warnBannerLead}>Reference only. </Text>
              {canCreateMaster
                ? 'This photo is not in the Item Master, so it is not included in the BOQ or the Order.'
                : 'Ask someone who can add Item Master items to add it.'}
            </Text>
            {canCreateMaster ? (
              <TouchableOpacity
                onPress={() => openAddMasterForPiece(selectedPiece)}
                activeOpacity={0.75}
                style={[
                  styles.refAddMasterBtn,
                  { backgroundColor: colors.surface, borderColor: colors.border },
                ]}
              >
                <Ionicons name="add" size={15} color={colors.text} />
                <Text style={[styles.refAddMasterBtnTxt, { color: colors.text }]}>
                  Add to the Item Master
                </Text>
              </TouchableOpacity>
            ) : null}
          </View>
        ) : null}

        {askingSize ? (
          <Text style={[styles.problemTxt, { color: colors.error }]}>
            {selectedPiece.missingSize
              ? 'No size is known. Enter its real size (mm).'
              : 'The size is a guess by the AI. Check it and change it if you know the real size.'}
          </Text>
        ) : null}

        <View style={{ gap: 2 }}>
          <Text style={[styles.compLine, { color: colors.textSecondary }]}>Architect's piece</Text>
          {selectedOriginal?.joinedWith?.length ? (
            <>
              <Text style={[styles.sizeVal, { color: colors.textTertiary }]}>Not separate</Text>
              <Text style={[styles.compLine, { color: colors.textSecondary }]}>
                Drawn together with {selectedJoinedText} ({Math.round(selectedOriginal.L)} ×{' '}
                {Math.round(selectedOriginal.W)} mm in all), so it cannot be compared.
              </Text>
            </>
          ) : !selectedOriginal ? (
            <Text style={[styles.sizeVal, { color: colors.textTertiary }]}>None here</Text>
          ) : !selectedArchitectSizeLabel ? (
            <Text style={[styles.sizeVal, { color: colors.textTertiary }]}>Not measured</Text>
          ) : (
            <>
              <Text style={[styles.sizeVal, { color: colors.text }]}>
                {selectedArchitectSizeLabel}
              </Text>
              {selectedOriginal.noPlace ? (
                <Text style={[styles.compLine, { color: colors.textSecondary }]}>
                  {selectedOriginal.source === 'printed'
                    ? 'The size written on the plan for this furniture.'
                    : "The architect's piece at this furniture's number on the plan."}
                </Text>
              ) : null}
            </>
          )}
        </View>

        <View style={styles.sizeRow}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.compLine, { color: colors.textSecondary }]}>Your piece</Text>
            <Text style={[styles.sizeVal, { color: colors.text }]}>
              {formatPieceSize(selectedPiece)}
              {selectedPiece.itemId && selectedPiece.source === 'typed' ? (
                <Text style={{ color: colors.warning, fontWeight: '500' }}>
                  {' '}
                  changed from the Item Master size
                </Text>
              ) : null}
            </Text>
          </View>
          <View style={styles.sizeBtnGroup}>
            <TouchableOpacity
              style={[
                styles.smallBtn,
                selectedPiece.missingSize
                  ? { backgroundColor: colors.primaryLight, borderColor: colors.primary }
                  : { backgroundColor: colors.surfaceSecondary, borderColor: colors.border },
              ]}
              onPress={openSizeEditor}
            >
              <Ionicons
                name="create-outline"
                size={13}
                color={selectedPiece.missingSize ? colors.primary : colors.text}
              />
              <Text
                style={[
                  styles.smallBtnTxt,
                  { color: selectedPiece.missingSize ? colors.primary : colors.text },
                ]}
              >
                {selectedPiece.missingSize ? 'Enter size' : 'Change size'}
              </Text>
            </TouchableOpacity>
            {selectedPiece.itemId && selectedPiece.source === 'typed' ? (
              <TouchableOpacity
                style={[styles.smallBtn, { backgroundColor: colors.primaryLight, borderColor: colors.primary }]}
                onPress={resetSelectedSizeToMaster}
              >
                <Ionicons name="arrow-undo-outline" size={13} color={colors.primary} />
                <Text style={[styles.smallBtnTxt, { color: colors.primary }]}>Use the Item Master size</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        </View>

        {/* PR #44: Furniture Color on finalized pieces */}
        {(() => {
          if (!selectedPiece.finalized || !selectedPiece.itemId) return null;
          const grp = allGroups.find((g) => g.GroupKey === selectedPiece.groupKey);
          const pick = (grp?.Picks || []).find(
            (p) => Number(p.ItemId) === Number(selectedPiece.itemId)
          );
          if (!pick?.FactoryId && !pick?.ColorName) return null;
          return (
            <View style={styles.sizeRow}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.compLine, { color: colors.textSecondary }]}>Color</Text>
                <Text style={[styles.sizeVal, { color: pick?.ColorName ? colors.text : colors.textTertiary }]}>
                  {pick?.ColorName || 'Not selected'}
                </Text>
              </View>
              {pick?.FactoryId && !isLocked ? (
                <TouchableOpacity
                  style={[
                    styles.smallBtn,
                    pick?.ColorId
                      ? { backgroundColor: colors.primaryLight, borderColor: colors.primary }
                      : { backgroundColor: colors.surfaceSecondary, borderColor: colors.border },
                  ]}
                  onPress={() =>
                    setColorPickerTarget({
                      groupKey: selectedPiece.groupKey,
                      itemId: selectedPiece.itemId,
                      factoryId: pick.FactoryId,
                      itemName: selectedPiece.name || '',
                      colorId: pick.ColorId ?? null,
                    })
                  }
                >
                  <MaterialCommunityIcons
                    name="palette-outline"
                    size={13}
                    color={pick?.ColorId ? colors.primary : colors.text}
                  />
                  <Text
                    style={[
                      styles.smallBtnTxt,
                      { color: pick?.ColorId ? colors.primary : colors.text },
                    ]}
                  >
                    {pick?.ColorId ? 'Change color' : 'Pick color'}
                  </Text>
                </TouchableOpacity>
              ) : null}
            </View>
          );
        })()}

        {selectedArchitectComp?.headline ? (
          <View style={[styles.compCard, { backgroundColor: colors.surfaceSecondary, borderColor: colors.border }]}>
            <Text style={[styles.compLine, { color: colors.textSecondary }]}>Difference</Text>
            <Text style={[styles.sizeVal, { color: diffToneColor }]}>
              {selectedArchitectComp.tone === 'same' ? 'Same size' : selectedArchitectComp.headline}
            </Text>
            {selectedArchitectComp.angle ? (
              <Text style={[styles.compNote, { color: colors.textTertiary }]}>
                {selectedArchitectComp.angle}
              </Text>
            ) : null}
          </View>
        ) : null}

        <View style={styles.selectedActions}>
          <TouchableOpacity
            style={[styles.actPill, { backgroundColor: colors.primaryLight }]}
            onPress={() => setActiveTab('canvas')}
          >
            <Ionicons name="eye-outline" size={15} color={colors.primary} />
            <Text style={[styles.actPillTxt, { color: colors.primary }]}>Show on Plan</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[
              styles.actPill,
              {
                backgroundColor: selectedPiece.finalized
                  ? colors.warningLight
                  : colors.successLight,
              },
            ]}
            onPress={toggleFinalizeSelected}
          >
            <Ionicons
              name={selectedPiece.finalized ? 'arrow-undo-outline' : 'checkmark-outline'}
              size={15}
              color={selectedPiece.finalized ? colors.warning : colors.success}
            />
            <Text
              style={[
                styles.actPillTxt,
                { color: selectedPiece.finalized ? colors.warning : colors.success },
              ]}
            >
              {selectedPiece.finalized ? 'Take back' : 'Finalize'}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.actPill, { backgroundColor: colors.errorLight }]}
            onPress={deleteSelected}
          >
            <Ionicons name="trash-outline" size={15} color={colors.error} />
          </TouchableOpacity>
        </View>
      </View>
    );
  };

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]} edges={['top']}>
        {/* Top Header: Back | Title | Layout Report Download Icon | View Settings Icon */}
        <View
          style={[
            styles.header,
            { backgroundColor: colors.surface, borderBottomColor: colors.border },
          ]}
        >
          <TouchableOpacity onPress={handleBack} hitSlop={10} style={styles.iconBtn}>
            <Ionicons name="arrow-back" size={22} color={colors.text} />
          </TouchableOpacity>
          <View style={{ flex: 1 }}>
            <Text style={[styles.headerTitle, { color: colors.text }]} numberOfLines={1}>
              {initialPlan?.ProjectName || 'View in Plan'}
            </Text>
            <Text style={[styles.headerSub, { color: colors.textSecondary }]} numberOfLines={1}>
              {saving ? 'Saving layout…' : `${statusInfo.label} · ${isManualMode ? 'Manual Selection' : 'Plan'}`}
            </Text>
          </View>
          <TouchableOpacity
            onPress={() => setSettingsOpen(true)}
            hitSlop={8}
            accessibilityLabel="View Settings"
            style={[
              styles.iconBtn,
              { backgroundColor: colors.surfaceSecondary, borderRadius: 10 },
            ]}
          >
            <Ionicons name="options-outline" size={20} color={colors.text} />
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => setActionsMenuOpen(true)}
            hitSlop={8}
            accessibilityLabel="More actions"
            style={[
              styles.iconBtn,
              { backgroundColor: colors.surfaceSecondary, borderRadius: 10 },
            ]}
          >
            <MaterialCommunityIcons name="dots-vertical" size={20} color={colors.text} />
          </TouchableOpacity>
        </View>

        {loading ? (
          <View style={styles.center}>
            <ActivityIndicator size="large" color={colors.primary} />
            <Text style={[styles.loadingLbl, { color: colors.textSecondary }]}>
              Loading room workspace…
            </Text>
          </View>
        ) : (
          <>
            <View
              style={[
                styles.manualSwitcherBar,
                { backgroundColor: colors.surface, borderBottomColor: colors.border },
              ]}
            >
              {switcherValue && onSwitchView ? (
                <View style={[styles.manualSwitcherWrap, { backgroundColor: colors.surfaceSecondary }]}>
                  <TouchableOpacity
                    onPress={() => onSwitchView('layout')}
                    style={[
                      styles.manualSwitcherBtn,
                      switcherValue === 'layout' && {
                        backgroundColor: colors.surface,
                        borderColor: colors.border,
                        borderWidth: 1,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.manualSwitcherTxt,
                        { color: switcherValue === 'layout' ? colors.primary : colors.textSecondary },
                      ]}
                    >
                      Layout
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => onSwitchView('list')}
                    style={[
                      styles.manualSwitcherBtn,
                      switcherValue === 'list' && {
                        backgroundColor: colors.surface,
                        borderColor: colors.border,
                        borderWidth: 1,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.manualSwitcherTxt,
                        { color: switcherValue === 'list' ? colors.primary : colors.textSecondary },
                      ]}
                    >
                      List
                    </Text>
                  </TouchableOpacity>
                </View>
              ) : (
                <Text style={[styles.filterSummaryTxt, { color: colors.textSecondary }]} numberOfLines={1}>
                  {[activeFloor?.title, selectedFilterRoom?.name || 'All rooms']
                    .filter(Boolean)
                    .join(' · ')}
                </Text>
              )}

              <TouchableOpacity
                onPress={() => setFilterModalOpen(true)}
                activeOpacity={0.75}
                accessibilityLabel="Filter floor and room"
                style={[
                  styles.filterIconBtn,
                  {
                    backgroundColor: selectedFilterRoom
                      ? colors.primaryLight
                      : colors.surfaceSecondary,
                    borderColor: selectedFilterRoom ? colors.primary : colors.border,
                  },
                ]}
              >
                <MaterialCommunityIcons
                  name="tune-variant"
                  size={18}
                  color={selectedFilterRoom ? colors.primary : colors.text}
                />
                {selectedFilterRoom ? (
                  <View style={[styles.filterBadgeDot, { backgroundColor: colors.primary }]} />
                ) : null}
              </TouchableOpacity>
            </View>

            {/* 3-Tab Segmented Switcher */}
            <View
              style={[
                styles.segWrap,
                { backgroundColor: colors.surface, borderBottomColor: colors.border },
              ]}
            >
              {[
                { key: 'canvas', label: 'Plan Canvas' },
                { key: 'requirements', label: `Requirements (${activeGroups.length})` },
                { key: 'onplan', label: `On Plan (${pieces.length})` },
              ].map((t) => {
                const active = activeTab === t.key;
                return (
                  <TouchableOpacity
                    key={t.key}
                    style={[
                      styles.segBtn,
                      active && {
                        backgroundColor: colors.primaryLight,
                        borderColor: colors.primary,
                      },
                    ]}
                    onPress={() => setActiveTab(t.key)}
                  >
                    <Text
                      style={[
                        styles.segTxt,
                        { color: active ? colors.primary : colors.textSecondary },
                      ]}
                      numberOfLines={1}
                    >
                      {t.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {/* TAB 1: FULL-HEIGHT UNCLUTTERED PLAN CANVAS (No bottom fixed card!) */}
            {activeTab === 'canvas' ? (
              <View style={styles.canvasTabRoot}>
                {/* Action Chips (1:1 with Web RoomVizToolbar + PlanBoard — wraps cleanly so Remove architect furniture is always visible) */}
                <View style={[styles.chipBar, styles.chipRow, { flexWrap: 'wrap' }]}>
                  <TouchableOpacity
                    style={[
                      styles.chip,
                      { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1 },
                    ]}
                    onPress={() => setExtraChooseOpen(true)}
                  >
                    <Ionicons name="add" size={15} color={colors.text} />
                    <Text style={[styles.chipTxt, { color: colors.text }]}>Add extra</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[
                      styles.chip,
                      { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1 },
                    ]}
                    onPress={() => setPhotoModal({ open: true, extra: false })}
                  >
                    <Ionicons name="image-outline" size={15} color={colors.text} />
                    <Text style={[styles.chipTxt, { color: colors.text }]}>Upload a photo</Text>
                  </TouchableOpacity>

                  {!activeSheet?.PageWidthMm ? (
                    <TouchableOpacity
                      style={[
                        styles.chip,
                        {
                          backgroundColor: calibratingScale ? colors.primaryLight : colors.surface,
                          borderColor: calibratingScale ? colors.primary : colors.border,
                          borderWidth: 1,
                        },
                      ]}
                      onPress={() => {
                        setCalibratingScale((v) => !v);
                        setScalePts([]);
                        setScaleLengthText('');
                        setRemoveCadMode(false);
                      }}
                    >
                      <Ionicons
                        name="resize-outline"
                        size={15}
                        color={calibratingScale ? colors.primary : colors.text}
                      />
                      <Text
                        style={[
                          styles.chipTxt,
                          { color: calibratingScale ? colors.primary : colors.text },
                        ]}
                      >
                        {calibratingScale ? 'Cancel scale' : 'Set scale'}
                      </Text>
                    </TouchableOpacity>
                  ) : null}

                  {boardData?.HasCad && (cadBoxes.length > 0 || removeCadMode) ? (
                    <TouchableOpacity
                      disabled={enteringRemoveCad}
                      style={[
                        styles.chip,
                        {
                          backgroundColor: removeCadMode ? colors.errorLight : colors.surface,
                          borderColor: removeCadMode ? colors.error : colors.border,
                          borderWidth: 1,
                        },
                      ]}
                      onPress={() => {
                        if (removeCadMode) {
                          setRemoveCadMode(false);
                          setPickedCadKeys([]);
                          return;
                        }
                        setEnteringRemoveCad(true);
                        requestAnimationFrame(() => {
                          setSelectedPieceId(null);
                          setRemoveCadMode(true);
                        });
                      }}
                    >
                      {enteringRemoveCad ? (
                        <ActivityIndicator size="small" color={colors.primary} />
                      ) : (
                        <Ionicons
                          name="trash-outline"
                          size={15}
                          color={removeCadMode ? colors.error : colors.text}
                        />
                      )}
                      <Text
                        style={[
                          styles.chipTxt,
                          { color: removeCadMode ? colors.error : colors.text },
                        ]}
                      >
                        {enteringRemoveCad
                          ? 'Loading shapes…'
                          : removeCadMode
                            ? 'Done removing'
                            : 'Remove furniture'}
                      </Text>
                    </TouchableOpacity>
                  ) : null}
                </View>

                {/* Inline CAD loading / error status line (1:1 with Web PlanBoard.js) */}
                {boardData?.HasCad &&
                  cadLoadStateBySheet[activeSheet?.SheetId]?.state === 'loading' ? (
                  <View
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 6,
                      paddingHorizontal: 2,
                      paddingBottom: 2,
                    }}
                  >
                    <ActivityIndicator size="small" color={colors.primary} />
                    <Text style={{ fontSize: 11, color: colors.textSecondary, flex: 1 }}>
                      Reading the architect&apos;s furniture from the CAD file (about 10 seconds, once).
                    </Text>
                  </View>
                ) : boardData?.HasCad &&
                  cadLoadStateBySheet[activeSheet?.SheetId]?.state === 'done' &&
                  !cadLoadStateBySheet[activeSheet?.SheetId]?.ok ? (
                  <Text style={{ fontSize: 11, color: colors.warning, paddingHorizontal: 2, paddingBottom: 2 }}>
                    The CAD file could not be used on this page:{' '}
                    {cadLoadStateBySheet[activeSheet?.SheetId]?.reason || 'Unknown error.'} The fit
                    is judged against the room only.
                  </Text>
                ) : null}

                {calibratingScale ? (
                  <View
                    style={[
                      styles.modeBanner,
                      { backgroundColor: colors.primaryLight, borderColor: colors.primary },
                    ]}
                  >
                    <Ionicons name="resize-outline" size={16} color={colors.primary} />
                    <Text style={[styles.modeBannerTxt, { color: colors.primary }]}>
                      {scalePts.length === 0
                        ? 'Tap start point of a known wall or dimension on the plan'
                        : scalePts.length === 1
                          ? 'Tap the end point of that dimension on the plan'
                          : 'Enter real length below to save plan scale'}
                    </Text>
                  </View>
                ) : activeSheet?.SheetId && scaleProposals[activeSheet.SheetId] && !activeSheet?.PageWidthMm ? (
                  <View
                    style={[
                      styles.modeBanner,
                      { backgroundColor: colors.infoLight, borderColor: colors.info },
                    ]}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.modeBannerTxt, { color: colors.info }]}>
                        Scale found from {scaleProposals[activeSheet.SheetId].source} (width ~
                        {Math.round(scaleProposals[activeSheet.SheetId].pageWidthMm / 1000)} m).
                        Looks right?
                      </Text>
                    </View>
                    <TouchableOpacity
                      onPress={() =>
                        applySheetScaleMm(
                          scaleProposals[activeSheet.SheetId].pageWidthMm,
                          scaleProposals[activeSheet.SheetId].sourceKey
                        )
                      }
                      style={[styles.smallBtn, { backgroundColor: colors.primary, borderColor: colors.primary }]}
                    >
                      <Text style={[styles.smallBtnTxt, { color: colors.activeNavText }]}>
                        Looks right
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={() => {
                        setCalibratingScale(true);
                        setScalePts([]);
                      }}
                      style={[styles.smallBtn, { backgroundColor: colors.surface, borderColor: colors.border }]}
                    >
                      <Text style={[styles.smallBtnTxt, { color: colors.text }]}>Set scale</Text>
                    </TouchableOpacity>
                  </View>
                ) : null}

                {removeCadMode ? (
                  // <View
                  //   style={[
                  //     styles.modeBanner,
                  //     { backgroundColor: colors.errorLight, borderColor: colors.error },
                  //   ]}
                  // >
                  //   <Ionicons name="cut-outline" size={16} color={colors.error} />
                  //   <Text style={[styles.modeBannerTxt, { color: colors.error }]}>
                  //     Tap architect CAD shapes on the plan to select them, then press Delete below
                  //   </Text>
                  // </View>
                  null
                ) : null}

                {/* Full-Height Interactive 3x Crisp Plan Canvas */}
                <View
                  style={[
                    styles.canvasFrame,
                    { backgroundColor: colors.surface, borderColor: colors.border },
                  ]}
                  onLayout={(e) => {
                    const { width, height } = e.nativeEvent.layout;
                    if (width > 60 && height > 60) {
                      setViewport((prev) =>
                        Math.abs(prev.w - width) > 2 || Math.abs(prev.h - height) > 2
                          ? { w: width, h: height }
                          : prev
                      );
                    }
                  }}
                >
                  <GestureDetector gesture={composedGesture}>
                    <View
                      style={[
                        StyleSheet.absoluteFill,
                        { alignItems: 'center', justifyContent: 'center' },
                      ]}
                    >
                      <Animated.View
                        style={[
                          styles.canvasInner,
                          { width: geo.w, height: geo.h },
                          canvasAnimatedStyle,
                        ]}
                      >
                        {activeImageUri ? (
                          <ExpoImage
                            key={activeImageUri}
                            source={{ uri: activeImageUri }}
                            style={{ width: geo.w, height: geo.h, opacity: planImageOpacity }}
                            contentFit="contain"
                            onLoad={(e) => {
                              const s = e?.source;
                              if (s?.width && s?.height) {
                                setImgDims({ w: s.width, h: s.height });
                                setImgLoadedSheetId(activeSheet?.SheetId || null);
                              }
                            }}
                          />
                        ) : (
                          <View style={[styles.noImgBox, { width: geo.w, height: geo.h }]}>
                            <Ionicons name="map-outline" size={48} color={colors.textTertiary} />
                            <Text style={{ color: colors.textSecondary, fontSize: 28 }}>
                              No floor plan image available
                            </Text>
                          </View>
                        )}

                        {/* Vector Overlay (under pieces): Whiteout covers for removed pieces (PR #44), Room outline & CAD shapes */}
                        <Svg
                          width={geo.w}
                          height={geo.h}
                          style={StyleSheet.absoluteFill}
                          pointerEvents="none"
                        >
                          {(cadGoneBySheet[activeSheet?.SheetId] || []).map((c, idx) =>
                            Array.isArray(c) ? (
                              <Path
                                key={`gone-${idx}`}
                                d={linesPath(c, geo.w, geo.h)}
                                fill="none"
                                stroke="#FFFFFF"
                                strokeWidth={coverWidth(geo.w)}
                                strokeLinecap="round"
                              />
                            ) : (
                              <Rect
                                key={`gone-${idx}`}
                                x={c.x}
                                y={c.y}
                                width={c.w}
                                height={c.h}
                                fill="#FFFFFF"
                              />
                            )
                          )}

                          {roomPolyNormalized.length >= 3 ? (
                            <Polygon
                              points={roomPolyNormalized
                                .map((p) => `${p.x * geo.w},${p.y * geo.h}`)
                                .join(' ')}
                              fill={colors.primary}
                              fillOpacity={0.04}
                              stroke={colors.primary}
                              strokeWidth={1.75 * strokeK}
                              strokeDasharray={`${6 * strokeK},${4 * strokeK}`}
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                          ) : null}

                          {(showCadLayer || removeCadMode) &&
                            cadBoxes
                              .filter((c) => showUnsureCad || removeCadMode || c.confidence !== 'low')
                              .map((cp) => {
                                const isPicked = removeCadMode && pickedCadKeys.includes(cadPieceKey(cp));
                                const stroke = isPicked
                                  ? colors.error
                                  : removeCadMode
                                    ? colors.error
                                    : cp.confidence === 'low'
                                      ? colors.warning
                                      : colors.info;
                                const fill = isPicked
                                  ? colors.error
                                  : removeCadMode
                                    ? colors.errorLight
                                    : cp.confidence === 'low'
                                      ? colors.warningLight
                                      : colors.infoLight;
                                const fillOp = isPicked ? 0.32 : 0.16;
                                const sw = (isPicked ? 2.25 : 1.15) * strokeK;
                                if (cp.outlineNorm && cp.outlineNorm.length >= 3) {
                                  return (
                                    <Polygon
                                      key={cp.key}
                                      points={cp.outlineNorm
                                        .map(([fx, fy]) => `${fx * geo.w},${fy * geo.h}`)
                                        .join(' ')}
                                      fill={fill}
                                      fillOpacity={fillOp}
                                      stroke={stroke}
                                      strokeWidth={sw}
                                    />
                                  );
                                }
                                const rx = cp.x0 * geo.w;
                                const ry = cp.y0 * geo.h;
                                const rw = Math.max(10, (cp.x1 - cp.x0) * geo.w);
                                const rh = Math.max(10, (cp.y1 - cp.y0) * geo.h);
                                return (
                                  <Rect
                                    key={cp.key}
                                    x={rx}
                                    y={ry}
                                    width={rw}
                                    height={rh}
                                    fill={fill}
                                    fillOpacity={fillOp}
                                    stroke={stroke}
                                    strokeWidth={sw}
                                  />
                                );
                              })}
                        </Svg>

                        {/* Tap empty map area to unselect any selected piece */}
                        {!removeCadMode ? (
                          <Pressable
                            style={[StyleSheet.absoluteFill, { zIndex: 10 }]}
                            onPress={() => setSelectedPieceId(null)}
                          />
                        ) : null}

                        {/* Inverse-Scaled Movable Requirement Dots (PR #43) */}
                        {showNumbers &&
                          !removeCadMode &&
                          numberDots.map((dot) => (
                            <WorkspaceDot
                              key={dot.id}
                              dot={dot}
                              geo={geo}
                              canvasScale={scale}
                              pieceDragging={pieceDragging}
                              draggable={canDragDots && !calibratingScale}
                              isMoving={movingDotId === dot.id}
                              colors={colors}
                              onStartMove={() => {
                                setSelectedPieceId(null);
                                selectGroup(dot.group);
                                setMovingDotId(dot.id);
                              }}
                              onOpenPicker={() => {
                                setMovingDotId(null);
                                setSelectedPieceId(null);
                                selectGroup(dot.group);
                                setDotModalGroup(dot.group);
                              }}
                              onMoveEnd={(d, nextX, nextY) => {
                                setMovingDotId(null);
                                handleMoveNumberDot(d, nextX, nextY);
                              }}
                            />
                          ))}

                        {/* Directly Draggable Placed Furniture Pieces (select & drag photo directly!) */}
                        {pieces.map((p) => {
                          const liveP = liveDrag && liveDrag.id === p.id ? { ...p, x: liveDrag.x, y: liveDrag.y } : p;
                          const probs = pieceProblems(liveP, livePieces, roomMm, cadObstacles);
                          const grpForP = allGroups.find((g) => g.GroupKey === p.groupKey);
                          const pickForP = (grpForP?.Picks || []).find(
                            (pk) => Number(pk.ItemId) === Number(p.itemId)
                          );
                          const canPickColor = Boolean(
                            p.finalized && p.itemId && pickForP?.FactoryId && !isLocked
                          );
                          return (
                            <DraggablePiece
                              key={p.id}
                              piece={p}
                              isSelected={p.id === selectedPieceId}
                              hasProblem={probs.length > 0}
                              viewMode={viewMode}
                              disabled={removeCadMode}
                              geo={geo}
                              canvasScale={scale}
                              strokeK={strokeK}
                              pieceDragging={pieceDragging}
                              colors={colors}
                              onSelect={setSelectedPieceId}
                              onDragMoveMm={handleDragMoveMm}
                              onDropMm={handleDropPieceMm}
                              onRotate={rotateSelected}
                              onToggleFinalize={toggleFinalizeSelected}
                              canPickColor={canPickColor}
                              hasColor={Boolean(pickForP?.ColorId)}
                              onPickColor={() => {
                                if (!pickForP?.FactoryId) return;
                                setColorPickerTarget({
                                  groupKey: p.groupKey,
                                  itemId: p.itemId,
                                  factoryId: pickForP.FactoryId,
                                  itemName: p.name || '',
                                  colorId: pickForP.ColorId ?? null,
                                });
                              }}
                              onDelete={deleteSelected}
                            />
                          );
                        })}

                        {/* Top Overlap Comparison Layer + 2-Point Scale Calibration Line */}
                        {(comparisons.length > 0 || (calibratingScale && scalePts.length > 0)) ? (
                          <Svg
                            width={geo.w}
                            height={geo.h}
                            style={[StyleSheet.absoluteFill, { zIndex: 36 }]}
                            pointerEvents="none"
                          >
                            {calibratingScale && scalePts.map((pt, idx) => (
                              <Circle
                                key={`sp_${idx}`}
                                cx={pt.x}
                                cy={pt.y}
                                r={6 * strokeK}
                                fill={colors.primary}
                                stroke={colors.activeNavText}
                                strokeWidth={2 * strokeK}
                              />
                            ))}
                            {calibratingScale && scalePts.length === 2 ? (
                              <Line
                                x1={scalePts[0].x}
                                y1={scalePts[0].y}
                                x2={scalePts[1].x}
                                y2={scalePts[1].y}
                                stroke={colors.primary}
                                strokeWidth={2 * strokeK}
                                strokeDasharray={`${6 * strokeK},${4 * strokeK}`}
                              />
                            ) : null}
                            {comparisons.map((cmp) => (
                              <React.Fragment key={`cmp_${cmp.id}`}>
                                {cmp.unused.map((r, idx) =>
                                  r.pts ? (
                                    <Polygon
                                      key={`u_${cmp.id}_${idx}`}
                                      points={r.pts
                                        .map((pt) => `${pt.x / geo.mmPerPx},${pt.y / geo.mmPerPx}`)
                                        .join(' ')}
                                      fill={colors.textSecondary}
                                      fillOpacity={0.32}
                                    />
                                  ) : (
                                    <Rect
                                      key={`u_${cmp.id}_${idx}`}
                                      x={r.x / geo.mmPerPx}
                                      y={r.y / geo.mmPerPx}
                                      width={r.w / geo.mmPerPx}
                                      height={r.h / geo.mmPerPx}
                                      fill={colors.textSecondary}
                                      fillOpacity={0.32}
                                    />
                                  )
                                )}
                                {cmp.original.outline && cmp.original.outline.length >= 3 ? (
                                  <Polygon
                                    points={cmp.original.outline
                                      .map((pt) => `${pt.x / geo.mmPerPx},${pt.y / geo.mmPerPx}`)
                                      .join(' ')}
                                    fill="none"
                                    stroke={colors.text}
                                    strokeWidth={1.5 * strokeK}
                                    strokeDasharray={`${6 * strokeK},${4 * strokeK}`}
                                    strokeLinejoin="round"
                                  />
                                ) : (
                                  <Rect
                                    x={cmp.original.x / geo.mmPerPx}
                                    y={cmp.original.y / geo.mmPerPx}
                                    width={cmp.original.w / geo.mmPerPx}
                                    height={cmp.original.h / geo.mmPerPx}
                                    fill="none"
                                    stroke={colors.text}
                                    strokeWidth={1.5 * strokeK}
                                    strokeDasharray={`${6 * strokeK},${4 * strokeK}`}
                                  />
                                )}
                                {cmp.extra.map((r, idx) =>
                                  r.pts ? (
                                    <Polygon
                                      key={`e_${cmp.id}_${idx}`}
                                      points={r.pts
                                        .map((pt) => `${pt.x / geo.mmPerPx},${pt.y / geo.mmPerPx}`)
                                        .join(' ')}
                                      fill={colors.error}
                                      fillOpacity={0.18}
                                      stroke={colors.error}
                                      strokeWidth={2 * strokeK}
                                      strokeLinejoin="round"
                                    />
                                  ) : (
                                    <Rect
                                      key={`e_${cmp.id}_${idx}`}
                                      x={r.x / geo.mmPerPx}
                                      y={r.y / geo.mmPerPx}
                                      width={r.w / geo.mmPerPx}
                                      height={r.h / geo.mmPerPx}
                                      fill={colors.error}
                                      fillOpacity={0.18}
                                      stroke={colors.error}
                                      strokeWidth={2 * strokeK}
                                    />
                                  )
                                )}
                              </React.Fragment>
                            ))}
                          </Svg>
                        ) : null}
                      </Animated.View>
                    </View>
                  </GestureDetector>

                  {/* Redrawing / Loading CAD overlay while entering remove mode or redrawing plan */}
                  {enteringRemoveCad || cadBusy || (removeCadMode && cadLoadStateBySheet[activeSheet?.SheetId]?.state === 'loading') ? (
                    <View
                      style={[
                        StyleSheet.absoluteFill,
                        {
                          backgroundColor: colors.backdropLight,
                          alignItems: 'center',
                          justifyContent: 'center',
                          zIndex: 60,
                          paddingHorizontal: 24,
                        },
                      ]}
                    >
                      <View
                        style={{
                          backgroundColor: colors.surface,
                          borderColor: colors.border,
                          borderWidth: 1,
                          borderRadius: 14,
                          paddingHorizontal: 20,
                          paddingVertical: 16,
                          alignItems: 'center',
                          gap: 10,
                          elevation: 6,
                        }}
                      >
                        <ActivityIndicator size="large" color={colors.primary} />
                        <Text
                          style={{
                            fontSize: 13,
                            fontWeight: '600',
                            color: colors.text,
                            textAlign: 'center',
                          }}
                        >
                          {enteringRemoveCad
                            ? 'Loading architect furniture shapes…'
                            : 'Working on the plan without the removed pieces…'}
                        </Text>
                      </View>
                    </View>
                  ) : null}

                  {/* 4 Stacked Map Control Buttons on Top-Right (1:1 with Web PlanCanvas) */}
                  <View style={styles.mapControls}>
                    <TouchableOpacity
                      style={[
                        styles.mapCtrlBtn,
                        { backgroundColor: colors.surface, borderColor: colors.border },
                      ]}
                      onPress={() => zoomStep(1.35)}
                      accessibilityLabel="Zoom in"
                    >
                      <Ionicons name="add" size={18} color={colors.text} />
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[
                        styles.mapCtrlBtn,
                        { backgroundColor: colors.surface, borderColor: colors.border },
                      ]}
                      onPress={() => zoomStep(1 / 1.35)}
                      accessibilityLabel="Zoom out"
                    >
                      <Ionicons name="remove" size={18} color={colors.text} />
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[
                        styles.mapCtrlBtn,
                        { backgroundColor: colors.surface, borderColor: colors.border },
                      ]}
                      onPress={zoomWholePage}
                      accessibilityLabel="Show whole page"
                    >
                      <Ionicons name="scan-outline" size={16} color={colors.text} />
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[
                        styles.mapCtrlBtn,
                        { backgroundColor: colors.surface, borderColor: colors.border },
                      ]}
                      onPress={zoomToRoom}
                      accessibilityLabel="Show the room"
                    >
                      <Ionicons name="locate-outline" size={17} color={colors.primary} />
                    </TouchableOpacity>
                  </View>
                </View>

                {/* Bottom Remove CAD Action Popup Bar (1:1 with Web RemovePanel: Delete selected, Clear, Undo, Restore, Done CAD) */}
                {calibratingScale ? (
                  <View
                    style={[
                      styles.modeBanner,
                      { backgroundColor: colors.primaryLight, borderColor: colors.primary },
                    ]}
                  >
                    <Ionicons name="resize-outline" size={16} color={colors.primary} />
                    <Text style={[styles.modeBannerTxt, { color: colors.primary }]}>
                      {scalePts.length === 0
                        ? 'Tap start point of a known wall or dimension on the plan'
                        : scalePts.length === 1
                          ? 'Tap the end point of that dimension on the plan'
                          : 'Enter real length below to save plan scale'}
                    </Text>
                  </View>
                ) : activeSheet?.SheetId && scaleProposals[activeSheet.SheetId] && !activeSheet?.PageWidthMm ? (
                  <View
                    style={[
                      styles.modeBanner,
                      { backgroundColor: colors.infoLight, borderColor: colors.info },
                    ]}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.modeBannerTxt, { color: colors.info }]}>
                        Scale found from {scaleProposals[activeSheet.SheetId].source} (width ~
                        {Math.round(scaleProposals[activeSheet.SheetId].pageWidthMm / 1000)} m).
                        Looks right?
                      </Text>
                    </View>
                    <TouchableOpacity
                      onPress={() =>
                        applySheetScaleMm(
                          scaleProposals[activeSheet.SheetId].pageWidthMm,
                          scaleProposals[activeSheet.SheetId].sourceKey
                        )
                      }
                      style={[styles.smallBtn, { backgroundColor: colors.primary, borderColor: colors.primary }]}
                    >
                      <Text style={[styles.smallBtnTxt, { color: colors.activeNavText }]}>
                        Looks right
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={() => {
                        setCalibratingScale(true);
                        setScalePts([]);
                      }}
                      style={[styles.smallBtn, { backgroundColor: colors.surface, borderColor: colors.border }]}
                    >
                      <Text style={[styles.smallBtnTxt, { color: colors.text }]}>Set scale</Text>
                    </TouchableOpacity>
                  </View>
                ) : null}

                {removeCadMode ? (
                  <View
                    style={[
                      styles.cadBottomBar,
                      { backgroundColor: colors.surface, borderColor: colors.border },
                    ]}
                  >
                    <View style={styles.cadBottomTop}>
                      <Text style={[styles.cadBottomTitle, { color: colors.text }]} numberOfLines={1}>
                        {pickedCadPieces.length > 0
                          ? `${pickedCadPieces.length} selected: ${pickedCadPieces
                            .slice(0, 2)
                            .map(describeCadPiece)
                            .join(', ')}${pickedCadPieces.length > 2 ? '…' : ''}`
                          : removedCount > 0
                            ? `${removedCount} architect piece${removedCount === 1 ? '' : 's'} removed`
                            : 'Select CAD shapes on the plan to delete'}
                      </Text>
                      {pickedCadPieces.length > 0 ? (
                        <TouchableOpacity onPress={() => setPickedCadKeys([])} hitSlop={8}>
                          <Text style={[styles.cadClearTxt, { color: colors.textSecondary }]}>Clear</Text>
                        </TouchableOpacity>
                      ) : null}
                    </View>
                    {pickedCadPieces.some((c) => c.confidence === 'low' || c.layer) ? (
                      <Text style={{ fontSize: 11, color: colors.warning, marginBottom: 4 }}>
                        Includes uncertain or shared-layer CAD shape — check selection before deleting.
                      </Text>
                    ) : null}
                    <View style={styles.cadBottomBtns}>
                      <TouchableOpacity
                        style={[
                          styles.cadActionBtn,
                          {
                            backgroundColor:
                              pickedCadPieces.length > 0 ? colors.error : colors.surfaceSecondary,
                          },
                        ]}
                        onPress={handleDeletePickedCad}
                        disabled={cadBusy || pickedCadPieces.length === 0}
                      >
                        {cadBusy ? (
                          <ActivityIndicator size="small" color={colors.activeNavText} />
                        ) : (
                          <>
                            <Ionicons
                              name="trash-outline"
                              size={15}
                              color={
                                pickedCadPieces.length > 0
                                  ? colors.activeNavText
                                  : colors.textTertiary
                              }
                            />
                            <Text
                              style={[
                                styles.cadActionTxt,
                                {
                                  color:
                                    pickedCadPieces.length > 0
                                      ? colors.activeNavText
                                      : colors.textTertiary,
                                },
                              ]}
                            >
                              Delete{pickedCadPieces.length > 0 ? ` (${pickedCadPieces.length})` : ''}
                            </Text>
                          </>
                        )}
                      </TouchableOpacity>

                      {removedCount > 0 ? (
                        <>
                          <TouchableOpacity
                            style={[
                              styles.cadSecondaryBtn,
                              { backgroundColor: colors.surfaceSecondary, borderColor: colors.border },
                            ]}
                            onPress={handleUndoCadRemove}
                            disabled={cadBusy}
                          >
                            <Ionicons name="arrow-undo-outline" size={14} color={colors.text} />
                            <Text style={[styles.cadSecondaryTxt, { color: colors.text }]}>Undo</Text>
                          </TouchableOpacity>
                          <TouchableOpacity
                            style={[
                              styles.cadSecondaryBtn,
                              { backgroundColor: colors.surfaceSecondary, borderColor: colors.border },
                            ]}
                            onPress={handleRestoreAllCad}
                            disabled={cadBusy}
                          >
                            <Text style={[styles.cadSecondaryTxt, { color: colors.textSecondary }]}>
                              Restore
                            </Text>
                          </TouchableOpacity>
                        </>
                      ) : null}

                      <TouchableOpacity
                        style={[
                          styles.cadSecondaryBtn,
                          { backgroundColor: colors.primaryLight, borderColor: colors.primary },
                        ]}
                        onPress={() => {
                          setRemoveCadMode(false);
                          setPickedCadKeys([]);
                        }}
                      >
                        <Text style={[styles.cadSecondaryTxt, { color: colors.primary }]}>Done CAD</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                ) : removedCount > 0 ? (
                  <View
                    style={[
                      styles.cadBottomBar,
                      {
                        backgroundColor: colors.surface,
                        borderColor: colors.border,
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                      },
                    ]}
                  >
                    <Text
                      style={[styles.cadBottomTitle, { color: colors.text, flex: 1 }]}
                      numberOfLines={1}
                    >
                      {removedCount} architect piece{removedCount === 1 ? '' : 's'} removed
                    </Text>
                    <TouchableOpacity
                      style={[
                        styles.cadSecondaryBtn,
                        { backgroundColor: colors.surfaceSecondary, borderColor: colors.border },
                      ]}
                      onPress={handleUndoCadRemove}
                      disabled={cadBusy}
                    >
                      <Ionicons name="arrow-undo-outline" size={14} color={colors.text} />
                      <Text style={[styles.cadSecondaryTxt, { color: colors.text }]}>Undo</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[
                        styles.cadSecondaryBtn,
                        { backgroundColor: colors.surfaceSecondary, borderColor: colors.border },
                      ]}
                      onPress={handleRestoreAllCad}
                      disabled={cadBusy}
                    >
                      <Text style={[styles.cadSecondaryTxt, { color: colors.textSecondary }]}>
                        Restore
                      </Text>
                    </TouchableOpacity>
                  </View>
                ) : null}
              </View>
            ) : null}

            {/* TAB 2: REQUIREMENTS */}
            {activeTab === 'requirements' ? (
              <FlatList
                data={activeGroups}
                keyExtractor={(g) => String(g.GroupKey)}
                contentContainerStyle={styles.listContent}
                ListEmptyComponent={
                  <Text style={[styles.emptyCenter, { color: colors.textSecondary }]}>
                    {isAllRooms ? 'No requirements on this floor.' : 'No requirements in this room.'}
                  </Text>
                }
                renderItem={({ item: g, index }) => {
                  const reqQty = Number(g.Required || 0);
                  const doneQty = Number(g.Finalized || 0);
                  const leftQty = Math.max(0, reqQty - doneQty);
                  const onPlanQty = placedByGroup[g.GroupKey] || 0;
                  const cands = !isManualMode ? suggestionsByGroup[g.GroupKey] || [] : [];
                  const isSel = g.GroupKey === selectedGroup?.GroupKey;
                  const szLabel = reqSizeOf(g);
                  const archLabel = architectByGroup[g.GroupKey];
                  const picksSummary = Array.isArray(g.Picks) && g.Picks.length > 0
                    ? g.Picks.map((p) => `${p.Name} x ${p.Quantity}`).join(', ')
                    : '';
                  const pillBg =
                    doneQty >= reqQty
                      ? doneQty > reqQty
                        ? colors.warningLight
                        : colors.successLight
                      : doneQty > 0
                        ? colors.warningLight
                        : colors.surfaceSecondary;
                  const pillFg =
                    doneQty >= reqQty
                      ? doneQty > reqQty
                        ? colors.warning
                        : colors.success
                      : doneQty > 0
                        ? colors.warning
                        : colors.textSecondary;
                  const pillText =
                    doneQty > reqQty
                      ? 'More than needed'
                      : doneQty === reqQty
                        ? 'Done'
                        : `${leftQty} left`;

                  return (
                    <TouchableOpacity
                      activeOpacity={0.85}
                      onPress={async () => {
                        await selectGroup(g);
                        setDotModalGroup(g);
                      }}
                      style={[
                        styles.reqCard,
                        {
                          backgroundColor: colors.surface,
                          borderColor: isSel ? colors.primary : colors.border,
                        },
                      ]}
                    >
                      <View style={styles.reqTop}>
                        <View style={[styles.numBadge, { backgroundColor: colors.primary, minWidth: 24, paddingHorizontal: 5, width: undefined }]}>
                          <Text style={[styles.numBadgeTxt, { color: colors.activeNavText }]}>
                            {g.Numbers?.length ? g.Numbers.join(', ') : index + 1}
                          </Text>
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text style={[styles.reqName, { color: colors.text }]}>{g.Kind}</Text>
                          {isAllRooms && g.Room?.Name ? (
                            <Text style={[styles.reqSize, { color: colors.textSecondary }]}>
                              {g.Room.Name}
                            </Text>
                          ) : null}
                          {szLabel ? (
                            <Text style={[styles.reqSize, { color: colors.textSecondary }]}>
                              {szLabel}
                            </Text>
                          ) : null}
                        </View>
                        <View style={[styles.leftPill, { backgroundColor: pillBg }]}>
                          <Text style={[styles.leftPillTxt, { color: pillFg }]}>{pillText}</Text>
                        </View>
                      </View>

                      <Text style={[styles.reqStats, { color: colors.textSecondary }]}>
                        Required {reqQty} · Done {doneQty} · Left {leftQty}
                      </Text>
                      {picksSummary ? (
                        <Text style={[styles.reqSize, { color: colors.textSecondary }]} numberOfLines={2}>
                          {picksSummary}
                        </Text>
                      ) : null}

                      {!isManualMode ? (
                        <View style={styles.reqBtns}>
                          <TouchableOpacity
                            style={[
                              styles.reqBtn,
                              { backgroundColor: colors.primaryLight, borderColor: colors.primary },
                            ]}
                            onPress={async () => {
                              await selectGroup(g);
                              if (cands.length > 0) {
                                setSuggestionsModal({ open: true, group: g });
                              } else {
                                const firstQuery = [...(g?.CatalogNames || []), g?.Kind].find(Boolean) || '';
                                setSearchModal({
                                  open: true,
                                  extra: false,
                                  initialQuery: firstQuery,
                                  group: g,
                                });
                              }
                            }}
                          >
                            <Ionicons name="sparkles-outline" size={14} color={colors.primary} />
                            <Text style={[styles.reqBtnTxt, { color: colors.primary }]}>
                              AI suggestions
                            </Text>
                          </TouchableOpacity>
                        </View>
                      ) : null}
                    </TouchableOpacity>
                  );
                }}
              />
            ) : null}

            {/* TAB 3: ON PLAN (Tap item card to expand details inline inside the same card) */}
            {activeTab === 'onplan' ? (
              <ScrollView contentContainerStyle={styles.listContent} showsVerticalScrollIndicator={false}>
                {pieces.length === 0 ? (
                  <Text style={[styles.emptyCenter, { color: colors.textSecondary }]}>
                    Nothing yet. Pick a requirement on the left, then add furniture for it.
                  </Text>
                ) : (
                  pieces.map((p) => {
                    const probs = pieceProblems(p, pieces, roomMm, cadObstacles);
                    const isSel = p.id === selectedPieceId;
                    const rowKind = allGroups.find((g) => g.GroupKey === p.groupKey)?.Kind || '';
                    return (
                      <View
                        key={p.id}
                        style={[
                          styles.pieceCard,
                          {
                            backgroundColor: colors.surface,
                            borderColor: isSel ? colors.primary : colors.border,
                          },
                        ]}
                      >
                        <TouchableOpacity
                          activeOpacity={0.85}
                          onPress={() => setSelectedPieceId(isSel ? null : p.id)}
                          style={styles.pieceRow}
                        >
                          {p.image ? (
                            <ExpoImage
                              source={{ uri: resolveMediaUrl(p.image) }}
                              style={[styles.pieceThumb, { backgroundColor: colors.surfaceSecondary }]}
                              contentFit="cover"
                            />
                          ) : (
                            <View
                              style={[
                                styles.pieceThumb,
                                styles.pieceThumbEmpty,
                                { backgroundColor: colors.surfaceSecondary },
                              ]}
                            >
                              <Ionicons name="cube-outline" size={20} color={colors.textTertiary} />
                            </View>
                          )}
                          <View style={{ flex: 1, gap: 2 }}>
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                              <Text style={[styles.pieceName, { color: colors.text, flexShrink: 1 }]} numberOfLines={1}>
                                {p.name}
                              </Text>
                              {p.finalized ? (
                                <View style={[styles.fitBadge, { backgroundColor: colors.successLight }]}>
                                  <Text style={[styles.fitBadgeTxt, { color: colors.success }]}>Finalized</Text>
                                </View>
                              ) : null}
                            </View>
                            <Text style={[styles.pieceMeta, { color: colors.textSecondary }]} numberOfLines={1}>
                              {rowKind ? `${rowKind} · ` : ''}{formatPieceSize(p)}
                            </Text>
                          </View>
                          <Ionicons
                            name={probs.length > 0 ? 'warning-outline' : 'checkmark-circle-outline'}
                            size={20}
                            color={probs.length > 0 ? colors.error : colors.success}
                          />
                          <Ionicons
                            name={isSel ? 'chevron-up' : 'chevron-down'}
                            size={18}
                            color={colors.textTertiary}
                          />
                        </TouchableOpacity>
                        {isSel ? renderPieceInspectorInline() : null}
                      </View>
                    );
                  })
                )}
              </ScrollView>
            ) : null}
          </>
        )}

        {/* Dot Tap Popup: "Add furniture for [Kind]" */}
        <Modal
          visible={Boolean(dotModalGroup)}
          transparent
          animationType="fade"
          onRequestClose={() => setDotModalGroup(null)}
        >
          <View style={[styles.modalBackdropCenter, { backgroundColor: colors.backdrop }]}>
            <View
              style={[
                styles.dialogCard,
                { backgroundColor: colors.surface, borderColor: colors.border },
              ]}
            >
              <View style={styles.dialogHeaderRow}>
                <Text style={[styles.modalTitle, { color: colors.text }]}>
                  Add furniture for {dotModalGroup?.Kind || ''}
                </Text>
                <TouchableOpacity onPress={() => setDotModalGroup(null)} hitSlop={8}>
                  <Ionicons name="close" size={20} color={colors.textSecondary} />
                </TouchableOpacity>
              </View>
              <Text style={[styles.dialogSub, { color: colors.textSecondary }]}>
                {Number(dotModalGroup?.Required || 0)} needed,{' '}
                {dotModalGroup ? placedByGroup[dotModalGroup.GroupKey] || 0 : 0} on the plan. Where
                do you want to add it from?
              </Text>
              <View style={styles.chooserBtns}>
                <AppButton
                  title="From the Item Master"
                  onPress={() => {
                    const g = dotModalGroup;
                    setDotModalGroup(null);
                    const firstSuggestion = [...(g?.CatalogNames || []), g?.Kind].find(Boolean) || '';
                    setSearchModal({
                      open: true,
                      extra: false,
                      initialQuery: firstSuggestion,
                      group: g || null,
                    });
                  }}
                />
                <AppButton
                  title="Upload a photo (Camera / Gallery)"
                  variant="outline"
                  onPress={() => {
                    setDotModalGroup(null);
                    setPhotoModal({ open: true, extra: false });
                  }}
                />
              </View>
            </View>
          </View>
        </Modal>

        {/* Add Extra Furniture Chooser */}
        <Modal
          visible={extraChooseOpen}
          transparent
          animationType="fade"
          onRequestClose={() => setExtraChooseOpen(false)}
        >
          <View style={[styles.modalBackdropCenter, { backgroundColor: colors.backdrop }]}>
            <View
              style={[
                styles.dialogCard,
                { backgroundColor: colors.surface, borderColor: colors.border },
              ]}
            >
              <View style={styles.dialogHeaderRow}>
                <Text style={[styles.modalTitle, { color: colors.text }]}>
                  Add extra furniture{activeRoom ? ` to ${activeRoom.Name}` : ''}
                </Text>
                <TouchableOpacity onPress={() => setExtraChooseOpen(false)} hitSlop={8}>
                  <Ionicons name="close" size={20} color={colors.textSecondary} />
                </TouchableOpacity>
              </View>
              <Text style={[styles.dialogSub, { color: colors.textSecondary }]}>
                Furniture not on this room's list. It is added to the list, finalized, and placed on
                the plan. Where do you want to add it from?
              </Text>
              <View style={styles.chooserBtns}>
                <AppButton
                  title="From the Item Master"
                  onPress={() => {
                    setExtraChooseOpen(false);
                    setSearchModal({ open: true, extra: true, initialQuery: '', group: null });
                  }}
                />
                <AppButton
                  title="From a photo (Camera / Gallery)"
                  variant="outline"
                  onPress={() => {
                    setExtraChooseOpen(false);
                    setPhotoModal({ open: true, extra: true });
                  }}
                />
              </View>
            </View>
          </View>
        </Modal>

        {/* Photo Modal (Camera + Gallery) */}
        <WorkspacePhotoModal
          visible={photoModal.open}
          extra={photoModal.extra}
          requirementName={selectedGroup?.Kind || ''}
          onClose={() => setPhotoModal({ open: false, extra: false })}
          onPickMaster={(m) => placeMasterItem(m, { extra: photoModal.extra })}
          onReference={placeReferencePiece}
          onAddToMaster={canCreateMaster ? openAddMasterFromPhoto : null}
        />

        {/* Item Master Search Modal (shared 1:1 Web MasterPicker + ItemPicker parity) */}
        <ItemMasterPickerModal
          visible={searchModal.open}
          title="Add furniture from the Item Master"
          hint={
            searchModal.extra
              ? `Add extra furniture directly into ${activeRoom?.Name || 'this room'}.`
              : searchModal.group
                ? `For ${searchModal.group.Kind}: the list needs ${Number(searchModal.group.Required || 0)}, ${Math.max(0, Number(searchModal.group.Required || 0) - Number(searchModal.group.Finalized || 0))} still to choose.`
                : null
          }
          initialQuery={searchModal.initialQuery || ''}
          fallbackKind={searchModal.group?.Kind || ''}
          suggestions={
            searchModal.extra || !searchModal.group
              ? []
              : [...(searchModal.group.CatalogNames || []), searchModal.group.Kind].filter(Boolean)
          }
          canCreateMaster={canCreateMaster}
          addedCount={pieces.length}
          actionLabel="+ Add"
          onClose={() =>
            setSearchModal({ open: false, extra: false, initialQuery: '', group: null })
          }
          onPick={(m) => {
            const extra = searchModal.extra;
            const gk = searchModal.group?.GroupKey || null;
            setSearchModal({ open: false, extra: false, initialQuery: '', group: null });
            placeMasterItem(m, { extra, groupKeyOverride: gk });
          }}
        />

        {/* AI Suggestions Sheet */}
        <Modal
          visible={suggestionsModal.open}
          transparent
          animationType="slide"
          onRequestClose={() => setSuggestionsModal({ open: false, group: null })}
        >
          <View style={[styles.modalBackdrop, { backgroundColor: colors.backdrop }]}>
            <View
              style={[
                styles.modalSheet,
                { backgroundColor: colors.surface, borderColor: colors.border },
              ]}
            >
              <View style={[styles.modalHeader, { borderBottomColor: colors.border }]}>
                <Text style={[styles.modalTitle, { color: colors.text }]} numberOfLines={1}>
                  AI Suggestions · {suggestionsModal.group?.Kind || ''}
                </Text>
                <TouchableOpacity onPress={() => setSuggestionsModal({ open: false, group: null })}>
                  <Ionicons name="close" size={22} color={colors.textSecondary} />
                </TouchableOpacity>
              </View>
              <FlatList
                data={
                  (suggestionsModal.group && suggestionsByGroup[suggestionsModal.group.GroupKey]) || []
                }
                keyExtractor={(c) => String(c.ItemId)}
                contentContainerStyle={{ padding: 14, gap: 10 }}
                ListEmptyComponent={
                  <Text style={[styles.emptyCenter, { color: colors.textSecondary }]}>
                    No AI suggestions available for this item.
                  </Text>
                }
                renderItem={({ item: c }) => {
                  const fitReason = c.Fit?.Reasons?.[0]?.Text || c.Note || '';
                  const sym = c.Currency?.Symbol || '¥';
                  const priceVal = c.UnitCustomerPrice ?? c.MRP;
                  return (
                    <View
                      style={[
                        styles.searchRow,
                        { backgroundColor: colors.surfaceSecondary, borderColor: colors.border },
                      ]}
                    >
                      {c.ImageUrl ? (
                        <ExpoImage
                          source={{ uri: resolveMediaUrl(c.ImageUrl) }}
                          style={styles.pieceThumb}
                          contentFit="cover"
                        />
                      ) : (
                        <View style={[styles.pieceThumb, styles.pieceThumbEmpty]}>
                          <Ionicons name="cube-outline" size={18} color={colors.textTertiary} />
                        </View>
                      )}
                      <View style={{ flex: 1, gap: 2 }}>
                        <Text style={[styles.pieceName, { color: colors.text }]} numberOfLines={1}>
                          {c.Name || c.ItemName || c.ItemCode}
                        </Text>
                        <Text style={[styles.pieceMeta, { color: colors.textSecondary }]} numberOfLines={1}>
                          {[c.ItemCode, c.SizeText].filter(Boolean).join(' · ')}
                        </Text>
                        <Text style={[styles.pieceMeta, { color: colors.textTertiary }]} numberOfLines={1}>
                          {[priceVal ? fmtPrice(priceVal, sym) : null, fitReason].filter(Boolean).join(' · ')}
                        </Text>
                      </View>
                      <TouchableOpacity
                        style={[styles.placeBtn, { backgroundColor: colors.primary }]}
                        onPress={() => {
                          const gk = suggestionsModal.group?.GroupKey;
                          setSuggestionsModal({ open: false, group: null });
                          placeMasterItem(c, { extra: false, groupKeyOverride: gk });
                        }}
                      >
                        <Text style={[styles.placeBtnTxt, { color: colors.activeNavText }]}>Place</Text>
                      </TouchableOpacity>
                    </View>
                  );
                }}
              />
            </View>
          </View>
        </Modal>

        {/* Change Size Modal */}
        <Modal
          visible={sizeModal.open}
          transparent
          animationType="fade"
          onRequestClose={() => setSizeModal((s) => ({ ...s, open: false }))}
        >
          <View style={[styles.modalBackdropCenter, { backgroundColor: colors.backdrop }]}>
            <View
              style={[
                styles.dialogCard,
                { backgroundColor: colors.surface, borderColor: colors.border },
              ]}
            >
              <Text style={[styles.modalTitle, { color: colors.text, marginBottom: 6 }]}>
                Change Furniture Size (mm)
              </Text>
              <Text style={[styles.dialogSub, { color: colors.textSecondary }]}>
                Only changes how this piece is checked on the plan. BOQ and Order keep the Item
                Master size.
              </Text>
              <View style={styles.switchRow}>
                <Text style={[styles.switchLabel, { color: colors.text }]}>Round shape (Diameter)</Text>
                <Switch
                  value={sizeModal.round}
                  onValueChange={(v) => setSizeModal((s) => ({ ...s, round: v }))}
                  trackColor={{ false: colors.border, true: colors.primary }}
                />
              </View>
              <AppTextInput
                label={sizeModal.round ? 'Diameter (mm)' : 'Length (mm)'}
                value={sizeModal.L}
                onChangeText={(v) => setSizeModal((s) => ({ ...s, L: v }))}
                keyboardType="numeric"
              />
              {!sizeModal.round ? (
                <AppTextInput
                  label="Width (mm)"
                  value={sizeModal.W}
                  onChangeText={(v) => setSizeModal((s) => ({ ...s, W: v }))}
                  keyboardType="numeric"
                />
              ) : null}
              <AppTextInput
                label="Height (mm, optional)"
                value={sizeModal.H}
                onChangeText={(v) => setSizeModal((s) => ({ ...s, H: v }))}
                keyboardType="numeric"
              />
              <View style={styles.dialogFooter}>
                <View style={{ flex: 1 }}>
                  <AppButton
                    title="Cancel"
                    variant="outline"
                    onPress={() => setSizeModal((s) => ({ ...s, open: false }))}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <AppButton title="Apply" onPress={saveSizeEditor} />
                </View>
              </View>
            </View>
          </View>
        </Modal>

        {/* View Settings Modal */}
        <Modal
          visible={settingsOpen}
          transparent
          animationType="fade"
          onRequestClose={() => setSettingsOpen(false)}
        >
          <View style={[styles.modalBackdropCenter, { backgroundColor: colors.backdrop }]}>
            <View
              style={[
                styles.dialogCard,
                { backgroundColor: colors.surface, borderColor: colors.border },
              ]}
            >
              <Text style={[styles.modalTitle, { color: colors.text, marginBottom: 8 }]}>
                View Settings
              </Text>
              <View style={styles.switchRow}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.switchLabel, { color: colors.text }]}>Show furniture as photo</Text>
                  <Text style={[styles.switchHint, { color: colors.textSecondary }]}>
                    Off draws plain tinted boxes
                  </Text>
                </View>
                <Switch
                  value={viewMode === 'photo'}
                  onValueChange={(v) => setViewMode(v ? 'photo' : 'box')}
                  trackColor={{ false: colors.border, true: colors.primary }}
                />
              </View>

              {boardData?.HasCad ? (
                <>
                  <View style={styles.switchRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.switchLabel, { color: colors.text }]}>CAD layer</Text>
                      <Text style={[styles.switchHint, { color: colors.textSecondary }]}>
                        Show architect's CAD shapes ({cadBoxes.length})
                      </Text>
                    </View>
                    <Switch
                      value={showCadLayer}
                      onValueChange={setShowCadLayer}
                      trackColor={{ false: colors.border, true: colors.primary }}
                    />
                  </View>

                  {showCadLayer && unsureCadCount > 0 ? (
                    <View style={styles.switchRow}>
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.switchLabel, { color: colors.text }]}>
                          Unsure pieces ({unsureCadCount})
                        </Text>
                      </View>
                      <Switch
                        value={showUnsureCad}
                        onValueChange={setShowUnsureCad}
                        trackColor={{ false: colors.border, true: colors.primary }}
                      />
                    </View>
                  ) : null}

                  <View style={styles.switchRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.switchLabel, { color: colors.text }]}>
                        Architect's furniture blocks space
                      </Text>
                      <Text style={[styles.switchHint, { color: colors.textSecondary }]}>
                        Mark collisions with existing CAD shapes
                      </Text>
                    </View>
                    <Switch
                      value={obstaclesOn}
                      onValueChange={setObstaclesOn}
                      trackColor={{ false: colors.border, true: colors.primary }}
                    />
                  </View>
                </>
              ) : null}

              <View style={styles.switchRow}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.switchLabel, { color: colors.text }]}>Numbers on the plan</Text>
                  <Text style={[styles.switchHint, { color: colors.textSecondary }]}>
                    Tap a number to add furniture for it
                  </Text>
                </View>
                <Switch
                  value={showNumbers}
                  onValueChange={setShowNumbers}
                  trackColor={{ false: colors.border, true: colors.primary }}
                />
              </View>

              <View style={{ marginTop: 8, gap: 6 }}>
                <Text style={[styles.switchLabel, { color: colors.text }]}>Plan fade ({fade}%)</Text>
                <View style={styles.fadeRow}>
                  {FADE_STEPS.map((val) => {
                    const active = fade === val;
                    return (
                      <TouchableOpacity
                        key={val}
                        onPress={() => setFade(val)}
                        style={[
                          styles.fadePill,
                          {
                            backgroundColor: active ? colors.primary : colors.surfaceSecondary,
                            borderColor: active ? colors.primary : colors.border,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.fadePillTxt,
                            { color: active ? colors.activeNavText : colors.text },
                          ]}
                        >
                          {val}%
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>

              <View style={{ marginTop: 14, gap: 8 }}>
                <AppButton
                  title={calibratingScale ? 'Cancel scale calibration' : 'Set / Change page scale'}
                  variant="outline"
                  onPress={() => {
                    setSettingsOpen(false);
                    setActiveTab('canvas');
                    setCalibratingScale((v) => !v);
                    setScalePts([]);
                    setScaleLengthText('');
                    setRemoveCadMode(false);
                  }}
                />
                <AppButton title="Done" onPress={() => setSettingsOpen(false)} />
              </View>
            </View>
          </View>
        </Modal>

        {/* 2-Point Scale Length Prompt Modal */}
        <Modal
          visible={calibratingScale && scalePts.length === 2}
          transparent
          animationType="fade"
          onRequestClose={() => !savingScale && setScalePts([])}
        >
          <View style={[styles.modalBackdropCenter, { backgroundColor: colors.backdrop }]}>
            <View
              style={[
                styles.dialogCard,
                { backgroundColor: colors.surface, borderColor: colors.border },
              ]}
            >
              <Text style={[styles.modalTitle, { color: colors.text }]}>Set Real Length</Text>
              <Text style={[styles.dialogSub, { color: colors.textSecondary }]}>
                Enter the real distance between those two points (e.g. 4200, 4.2 m, or 13&apos;9&quot;).
              </Text>
              <AppTextInput
                label="Real length"
                value={scaleLengthText}
                onChangeText={setScaleLengthText}
                placeholder="e.g. 4200 or 4.2 m"
                editable={!savingScale}
              />
              <View style={styles.dialogFooter}>
                <AppButton
                  title="Pick again"
                  variant="outline"
                  disabled={savingScale}
                  onPress={() => setScalePts([])}
                  style={{ flex: 1 }}
                />
                <AppButton
                  title="Save scale"
                  variant="primary"
                  loading={savingScale}
                  disabled={savingScale || !scaleLengthText.trim()}
                  onPress={handleSaveManualScale}
                  style={{ flex: 1 }}
                />
              </View>
            </View>
          </View>
        </Modal>

        {/* Sticky Bottom Bar: Centered Borderless Details ▲ + Create Order (1:1 with List / AI Selection Screen) */}
        {!loading && reqData ? (
          <View
            style={[
              styles.stickyFooter,
              {
                backgroundColor: colors.surface,
                borderTopColor: colors.border,
                paddingBottom: Math.max(insets.bottom, 12) + 4,
                gap: 8,
              },
            ]}
          >
            <TouchableOpacity
              onPress={() => setDetailsOpen(true)}
              activeOpacity={0.7}
              style={styles.detailsTrigger}
            >
              <Text style={[styles.detailsLabel, { color: colors.primary }]}>Details</Text>
              <MaterialCommunityIcons name="chevron-up" size={18} color={colors.primary} />
            </TouchableOpacity>

            {canConvert && planStatus !== 'Converted' && (
              <AppButton
                title="Create Order"
                variant="primary"
                disabled={!(matchData?.Totals?.PricedGroups > 0 || totals.Done > 0)}
                onPress={async () => {
                  await flushSave();
                  setOrderModalOpen(true);
                }}
              />
            )}
          </View>
        ) : null}

        {/* Floor & Room Filter Bottom Sheet */}
        <Modal
          visible={filterModalOpen}
          transparent
          statusBarTranslucent
          animationType="slide"
          onRequestClose={() => setFilterModalOpen(false)}
        >
          <View style={[styles.modalBackdrop, { backgroundColor: colors.backdrop }]}>
            <Pressable style={{ flex: 1 }} onPress={() => setFilterModalOpen(false)} />
            <View
              style={[
                styles.modalSheet,
                {
                  backgroundColor: colors.surface,
                  borderColor: colors.border,
                  paddingBottom: Math.max(insets.bottom, 16) + 8,
                },
              ]}
            >
              <View style={[styles.modalHeader, { borderBottomColor: colors.border }]}>
                <Text style={[styles.modalTitle, { color: colors.text }]}>Floor &amp; Room</Text>
                <TouchableOpacity onPress={() => setFilterModalOpen(false)} hitSlop={8}>
                  <Ionicons name="close" size={22} color={colors.textSecondary} />
                </TouchableOpacity>
              </View>
              <View style={styles.filterSheetBody}>
                <AppDropdownInput
                  label="Floor"
                  value={activeFloor?.key || ''}
                  options={floorOptions}
                  onSelect={handleFloorChange}
                  placeholder="Select floor"
                />
                <AppDropdownInput
                  label="Room"
                  value={selectedFilterRoom?.key || ''}
                  options={roomOptions}
                  onSelect={handleRoomChange}
                  allowClear
                  placeholder="All rooms"
                />
                <View style={styles.filterSheetActions}>
                  {selectedFilterRoom ? (
                    <AppButton
                      title="All rooms"
                      variant="outline"
                      onPress={() => handleRoomChange('')}
                      style={{ flex: 1 }}
                    />
                  ) : null}
                  <AppButton
                    title="Done"
                    variant="primary"
                    onPress={() => setFilterModalOpen(false)}
                    style={{ flex: 1 }}
                  />
                </View>
              </View>
            </View>
          </View>
        </Modal>

        {/* Shared KPI & Plan Details Bottom Sheet */}
        <PlanDetailsModal
          visible={detailsOpen}
          onClose={() => setDetailsOpen(false)}
          kpis={kpis}
        />

        {/* Unified BOQ Actions Menu (1:1 with Web PR #43 PlanActions) */}
        <Modal
          visible={actionsMenuOpen}
          transparent
          statusBarTranslucent
          animationType="fade"
          onRequestClose={() => setActionsMenuOpen(false)}
        >
          <Pressable
            style={{ flex: 1, backgroundColor: colors.backdropLight }}
            onPress={() => setActionsMenuOpen(false)}
          >
            <View
              style={{
                position: 'absolute',
                top: Math.max(insets.top, 8) + 52,
                right: 12,
                width: 230,
                backgroundColor: colors.surface,
                borderColor: colors.border,
                borderWidth: 1,
                borderRadius: 12,
                overflow: 'hidden',
                elevation: 8,
              }}
            >
              {!isLocked && (
                <TouchableOpacity
                  onPress={handleChangeListAction}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 10,
                    paddingHorizontal: 14,
                    paddingVertical: 12,
                    borderBottomWidth: 1,
                    borderBottomColor: colors.border,
                  }}
                >
                  <MaterialCommunityIcons name="format-list-bulleted" size={18} color={colors.textSecondary} />
                  <Text style={{ fontSize: 14, fontWeight: '500', color: colors.text }}>
                    Change Furniture List
                  </Text>
                </TouchableOpacity>
              )}

              {!isLocked && (
                <TouchableOpacity
                  onPress={() => {
                    setActionsMenuOpen(false);
                    setTermsModalOpen(true);
                  }}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 10,
                    paddingHorizontal: 14,
                    paddingVertical: 12,
                    borderBottomWidth: 1,
                    borderBottomColor: colors.border,
                  }}
                >
                  <MaterialCommunityIcons name="currency-inr" size={18} color={colors.textSecondary} />
                  <Text style={{ fontSize: 14, fontWeight: '500', color: colors.text }}>
                    Budget &amp; charges
                  </Text>
                </TouchableOpacity>
              )}

              <TouchableOpacity
                onPress={handleExportExcel}
                disabled={exportingExcel || downloadingReport}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 10,
                  paddingHorizontal: 14,
                  paddingVertical: 12,
                  borderBottomWidth: 1,
                  borderBottomColor: colors.border,
                }}
              >
                <MaterialCommunityIcons name="microsoft-excel" size={18} color={colors.textSecondary} />
                <Text style={{ fontSize: 14, fontWeight: '500', color: colors.text }}>
                  {exportingExcel ? 'Exporting Excel…' : 'Export Excel'}
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => {
                  setActionsMenuOpen(false);
                  handleDownloadLayoutReport();
                }}
                disabled={exportingExcel || downloadingReport}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 10,
                  paddingHorizontal: 14,
                  paddingVertical: 12,
                  borderBottomWidth: 1,
                  borderBottomColor: colors.border,
                }}
              >
                <MaterialCommunityIcons name="file-pdf-box" size={18} color={colors.textSecondary} />
                <Text style={{ fontSize: 14, fontWeight: '500', color: colors.text }}>
                  {downloadingReport ? 'Exporting PDF…' : 'Export PDF'}
                </Text>
              </TouchableOpacity>

              {planStatus === 'BoqReady' && (
                <TouchableOpacity
                  onPress={handleChangeChoicesAction}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 10,
                    paddingHorizontal: 14,
                    paddingVertical: 12,
                    borderBottomWidth: 1,
                    borderBottomColor: colors.border,
                  }}
                >
                  <MaterialCommunityIcons name="undo" size={18} color={colors.textSecondary} />
                  <Text style={{ fontSize: 14, fontWeight: '500', color: colors.text }}>
                    Change choices
                  </Text>
                </TouchableOpacity>
              )}

              <TouchableOpacity
                onPress={handleDeletePlanAction}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 10,
                  paddingHorizontal: 14,
                  paddingVertical: 12,
                }}
              >
                <MaterialCommunityIcons name="trash-can-outline" size={18} color={colors.error} />
                <Text style={{ fontSize: 14, fontWeight: '500', color: colors.error }}>
                  Delete BOQ
                </Text>
              </TouchableOpacity>
            </View>
          </Pressable>
        </Modal>

        {/* Budget & Charges Modal */}
        <PlanTermsModal
          visible={termsModalOpen}
          plan={initialPlan}
          onClose={() => setTermsModalOpen(false)}
          onSaved={async () => {
            setTermsModalOpen(false);
            if (onPlanChanged) await onPlanChanged();
            else await loadWorkspace(true);
          }}
        />

        {/* Create Order Modal */}
        <CreateOrderModal
          visible={orderModalOpen}
          plan={initialPlan}
          missing={matchData?.Groups ? unpickedGroups(matchData.Groups) : []}
          onClose={() => setOrderModalOpen(false)}
          onCreated={async () => {
            setOrderModalOpen(false);
            if (onPlanChanged) await onPlanChanged();
            else await loadWorkspace(true);
          }}
        />

        {/* PR #44: Furniture Color Picker Modal */}
        <BOQColorPickerModal
          visible={Boolean(colorPickerTarget)}
          factoryId={colorPickerTarget?.factoryId || null}
          itemName={colorPickerTarget?.itemName || ''}
          colorId={colorPickerTarget?.colorId ?? null}
          onSelect={(cId, cName) => {
            if (colorPickerTarget) handleSavePieceColor(colorPickerTarget, cId, cName);
          }}
          onClose={() => setColorPickerTarget(null)}
        />

        <CanvasPaintOutBridge />
      </SafeAreaView>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
    gap: 8,
  },
  iconBtn: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: { fontSize: 16, fontWeight: '700' },
  headerSub: { fontSize: 12 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10 },
  loadingLbl: { fontSize: 13 },
  segWrap: {
    flexDirection: 'row',
    paddingHorizontal: 12,
    paddingVertical: 8,
    gap: 8,
    borderBottomWidth: 1,
  },
  segBtn: {
    flex: 1,
    paddingVertical: 8,
    paddingHorizontal: 6,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: 'transparent',
    alignItems: 'center',
  },
  segTxt: { fontSize: 12, fontWeight: '700' },
  canvasTabRoot: {
    flex: 1,
    padding: 12,
    gap: 10,
  },
  chipBar: {
    flexGrow: 0,
    flexShrink: 0,
  },
  chipRow: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 20,
  },
  chipTxt: { fontSize: 12, fontWeight: '700' },
  modeBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
  },
  modeBannerTxt: { flex: 1, fontSize: 12, fontWeight: '600' },
  canvasFrame: {
    flex: 1,
    borderRadius: 14,
    borderWidth: 1,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  canvasInner: {
    position: 'relative',
  },
  noImgBox: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  dotWrap: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
  },
  dotCircle: {
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dotTxt: {
    fontSize: 10,
    fontWeight: '800',
  },
  pieceToolbarAnchor: {
    position: 'absolute',
    zIndex: 60,
  },
  pieceToolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 6,
    paddingVertical: 4,
    borderRadius: 10,
    borderWidth: 1,
    gap: 6,
    elevation: 4,
  },
  tbBtn: {
    width: 28,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pieceBody: {
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  boxFallback: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 4,
  },
  boxFallbackTxt: {
    fontSize: 14,
    fontWeight: '700',
    textAlign: 'center',
  },
  boxDimTxt: {
    fontSize: 11,
    marginTop: 2,
  },
  pieceWarnAnchor: {
    position: 'absolute',
    zIndex: 55,
  },
  pieceWarnBadge: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pieceWarnTxt: {
    fontSize: 11,
    fontWeight: '800',
  },
  pieceDimAnchor: {
    position: 'absolute',
    width: 80,
    alignItems: 'center',
    zIndex: 52,
  },
  pieceDimPill: {
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 4,
    borderWidth: 1,
  },
  pieceDimPillTxt: {
    fontSize: 9,
    fontWeight: '700',
  },
  mapControls: {
    position: 'absolute',
    top: 10,
    right: 10,
    gap: 6,
    zIndex: 50,
  },
  mapCtrlBtn: {
    width: 34,
    height: 34,
    borderRadius: 9,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  selectedCard: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 12,
    gap: 8,
  },
  inlineInspector: {
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    gap: 8,
  },
  cadBottomBar: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 10,
    gap: 8,
  },
  cadBottomTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  cadBottomTitle: {
    fontSize: 12,
    fontWeight: '700',
    flex: 1,
  },
  cadClearTxt: {
    fontSize: 12,
    fontWeight: '700',
  },
  cadBottomBtns: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
  },
  cadActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 9,
  },
  cadActionTxt: {
    fontSize: 12,
    fontWeight: '700',
  },
  cadSecondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 9,
    borderWidth: 1,
  },
  cadSecondaryTxt: {
    fontSize: 12,
    fontWeight: '700',
  },
  selectedTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  selectedName: { fontSize: 14, fontWeight: '700' },
  selectedSub: { fontSize: 11, marginTop: 2 },
  fitBadge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8 },
  fitBadgeTxt: { fontSize: 11, fontWeight: '700' },
  warnBanner: {
    flexDirection: 'column',
    alignItems: 'flex-start',
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 8,
  },
  warnBannerTxt: { fontSize: 12, lineHeight: 17, fontWeight: '500' },
  warnBannerLead: { fontWeight: '800' },
  refAddMasterBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
    borderWidth: 1,
  },
  refAddMasterBtnTxt: { fontSize: 12.5, fontWeight: '600' },
  sizeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 8,
  },
  sizeVal: { fontSize: 12, fontWeight: '700' },
  sizeBtnGroup: { flexDirection: 'row', gap: 6 },
  smallBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 8,
    borderWidth: 1,
  },
  smallBtnTxt: { fontSize: 11, fontWeight: '700' },
  problemTxt: { fontSize: 12, fontWeight: '600' },
  okTxt: { fontSize: 12, fontWeight: '600' },
  gapTxt: { fontSize: 11 },
  compCard: {
    borderRadius: 10,
    borderWidth: 1,
    padding: 10,
    gap: 2,
  },
  compTitle: { fontSize: 12, fontWeight: '700' },
  compLine: { fontSize: 11 },
  compNote: { fontSize: 10, marginTop: 2 },
  selectedActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 2,
  },
  actPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 8,
  },
  actPillTxt: { fontSize: 12, fontWeight: '700' },
  listContent: { padding: 12, gap: 10, paddingBottom: 28 },
  emptyCenter: { textAlign: 'center', marginTop: 32, fontSize: 13 },
  reqCard: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 12,
    gap: 8,
  },
  reqTop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  numBadge: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  numBadgeTxt: { fontSize: 11, fontWeight: '800' },
  reqName: { fontSize: 14, fontWeight: '700' },
  reqSize: { fontSize: 12, marginTop: 1 },
  leftPill: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8 },
  leftPillTxt: { fontSize: 11, fontWeight: '700' },
  reqStats: { fontSize: 12 },
  reqBtns: { flexDirection: 'row', gap: 8 },
  reqBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
  },
  reqBtnTxt: { fontSize: 12, fontWeight: '700' },
  pieceCard: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 12,
  },
  pieceRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  pieceThumb: { width: 48, height: 48, borderRadius: 8 },
  pieceThumbEmpty: { alignItems: 'center', justifyContent: 'center' },
  pieceName: { fontSize: 13, fontWeight: '700' },
  pieceMeta: { fontSize: 11 },
  modalBackdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(15, 23, 42, 0.5)',
  },
  modalSheet: {
    maxHeight: '84%',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderTopWidth: 1,
    overflow: 'hidden',
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
  },
  modalTitle: { fontSize: 16, fontWeight: '700', flex: 1 },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 10,
    borderRadius: 12,
    borderWidth: 1,
    gap: 10,
  },
  placeBtn: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8 },
  placeBtnTxt: { fontSize: 12, fontWeight: '700' },
  modalBackdropCenter: {
    flex: 1,
    justifyContent: 'center',
    padding: 20,
    backgroundColor: 'rgba(15, 23, 42, 0.5)',
  },
  dialogCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 16,
    gap: 8,
  },
  dialogHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  dialogSub: { fontSize: 12, lineHeight: 18 },
  chooserBtns: { gap: 10, marginTop: 6 },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 6,
    gap: 10,
  },
  switchLabel: {
    fontSize: 13,
    fontWeight: '600',
  },
  switchHint: {
    fontSize: 11,
    marginTop: 1,
  },
  fadeRow: {
    flexDirection: 'row',
    gap: 6,
  },
  fadePill: {
    flex: 1,
    paddingVertical: 7,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
  },
  fadePillTxt: { fontSize: 11, fontWeight: '700' },
  dialogFooter: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 8,
  },
  manualSwitcherBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderBottomWidth: 1,
    gap: 10,
  },
  manualSwitcherWrap: {
    flex: 1,
    flexDirection: 'row',
    borderRadius: 10,
    padding: 3,
    gap: 4,
    maxWidth: 320,
  },
  manualSwitcherBtn: {
    flex: 1,
    paddingVertical: 6,
    borderRadius: 8,
    alignItems: 'center',
  },
  manualSwitcherTxt: {
    fontSize: 13,
    fontWeight: '700',
  },
  filterSummaryTxt: {
    flex: 1,
    fontSize: 12.5,
    fontWeight: '600',
  },
  filterIconBtn: {
    width: 36,
    height: 36,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
    position: 'relative',
  },
  filterBadgeDot: {
    position: 'absolute',
    top: -3,
    right: -3,
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  filterSheetBody: {
    padding: 16,
  },
  filterSheetActions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 4,
  },
  stickyFooter: {
    borderTopWidth: 1,
    paddingHorizontal: 14,
    paddingTop: 6,
  },
  detailsTrigger: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingVertical: 5,
  },
  detailsLabel: {
    fontSize: 13,
    fontWeight: '700',
  },
});
