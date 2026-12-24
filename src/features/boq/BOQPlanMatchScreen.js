import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  FlatList,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
  RefreshControl,
  Modal,
  Pressable,
  useWindowDimensions,
  DeviceEventEmitter,
} from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import * as DocumentPicker from 'expo-document-picker';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useIsFocused } from '@react-navigation/native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAppTheme } from '../../theme/ThemeContext';
import {
  AppButton,
  AppDropdownInput,
  showToast,
  showConfirm,
} from '../../common/components';
import layoutPlanService, { decodeFileName } from '../../api/layoutPlanService';
import { authService } from '../../api/authService';
import { resolveMediaUrl } from '../../api/apiClient';
import PlanTermsModal from './PlanTermsModal';
import CreateOrderModal from './CreateOrderModal';
import WorkspacePhotoModal from './WorkspacePhotoModal';
import ItemMasterPickerModal from './ItemMasterPickerModal';
import PlanDetailsModal from './PlanDetailsModal';
import BOQColorPickerModal from './BOQColorPickerModal';
import CanvasPaintOutBridge from './CanvasPaintOutBridge';
import { BOQ_PERMISSIONS, hasBoqPermission } from './boqReviewUtils';
import { downloadLayoutReportForPlan } from './layoutReportHelper';
import {
  pickedOf,
  finalStatus,
  startQuantity,
  moreOptions,
  rowsOf,
  lowestPrice,
  priceLines,
  withPicks,
  unpickedGroups,
  filterOptions,
  passes,
  totalsOfMatches,
  buildPlanKpis,
  moneyRound,
} from './matchUtils';

const MATCH_STATUS_META = {
  Matching: { label: 'Match with Item Master', tone: 'primary' },
  BoqReady: { label: 'BOQ in process', tone: 'primary' },
  Converted: { label: 'Order created', tone: 'success' },
};

/**
 * Mobile Screen 2: Match with Item Master (1:1 with Web PlanMatch.js + MatchTable.js).
 * Handles Matching, BoqReady, and Converted plan states seamlessly.
 */
export default function BOQPlanMatchScreen({
  plan,
  user = null,
  navigation,
  byHand = false,
  switcherValue = null,
  onSwitchView = null,
  onVisualizeInLayout = null,
  onBackToCheckList = null,
  onPlanChanged,
  onBackToPlans,
  onDeletePlan = null,
}) {
  const { colors, typography } = useAppTheme();
  const insets = useSafeAreaInsets();
  const isFocused = useIsFocused();

  const planId = plan?.LayoutPlanId;
  const locked = plan?.Status !== 'Matching';
  const [authUser, setAuthUser] = useState(user);
  useEffect(() => {
    if (user) {
      setAuthUser(user);
      return;
    }
    authService.getCurrentUser().then(setAuthUser).catch(() => {});
  }, [user]);
  const effectiveUser = user || authUser;
  const canConvert = effectiveUser ? hasBoqPermission(effectiveUser, BOQ_PERMISSIONS.BOQ_CONVERT) : true;
  const canCreateMaster = hasBoqPermission(effectiveUser, BOQ_PERMISSIONS.CATALOG_ADMIN);

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [savingCount, setSavingCount] = useState(0);
  const [sheetKey, setSheetKey] = useState(null);
  const [filters, setFilters] = useState({ room: null, kind: null });
  const [orderResult, setOrderResult] = useState(null);

  // Menus & Modals
  const menuBtnRef = useRef(null);
  const [menuTop, setMenuTop] = useState(56);
  const [menuOpen, setMenuOpen] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [termsOpen, setTermsOpen] = useState(false);
  const [orderModalOpen, setOrderModalOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [zoomUri, setZoomUri] = useState(null);
  const [askCad, setAskCad] = useState(null); // { focus } when DXF is missing before Visualize / View in Plan
  const [attachingCad, setAttachingCad] = useState(false);

  // Add / Replace / Photo / Extra Furniture modals (1:1 with Web PlanMatch + MatchTable + ExtraFurniture)
  const [sourceChoiceTarget, setSourceChoiceTarget] = useState(null); // { mode: 'add'|'replace'|'extra', group?, oldOption?, roomId?, roomName? }
  const [photoModalTarget, setPhotoModalTarget] = useState(null); // { mode: 'add'|'replace'|'extra', group?, oldOption?, roomId? }
  const pendingMasterTargetRef = useRef(null);
  const [extraRoomPickerOpen, setExtraRoomPickerOpen] = useState(false);
  const [extraMasterSearch, setExtraMasterSearch] = useState({ open: false, roomId: null, roomName: '' });
  const [filterModalOpen, setFilterModalOpen] = useState(false);
  const [colorTarget, setColorTarget] = useState(null); // { group, option }

  const { width: winWidth } = useWindowDimensions();
  const [topStripWidth, setTopStripWidth] = useState(Math.max(0, winWidth - 24));
  const [tabsContentWidth, setTabsContentWidth] = useState(0);

  const dataRef = useRef(null);
  const queue = useRef({ chain: Promise.resolve(), pending: 0, failed: null });
  const loadSeq = useRef(0);
  const cancelledRef = useRef(false);
  const masterCreatedHandlerRef = useRef(null);
  useEffect(() => {
    const sub = DeviceEventEmitter.addListener('boq:itemCreated', ({ callbackId, item }) => {
      const pending = pendingMasterTargetRef.current;
      if (!pending || callbackId !== pending.callbackId || !item?.ItemId) return;
      pendingMasterTargetRef.current = null;
      masterCreatedHandlerRef.current?.(item, pending.target);
    });
    return () => sub.remove();
  }, []);

  useEffect(() => {
    cancelledRef.current = false;
    return () => {
      cancelledRef.current = true;
    };
  }, []);

  const loadMatches = useCallback(
    async (silent = false) => {
      if (!planId) return;
      if (!silent) setLoading(true);
      try {
        const seq = (loadSeq.current += 1);
        const fresh = await layoutPlanService.getMatches(planId);
        if (cancelledRef.current || seq !== loadSeq.current) return;
        if (queue.current.pending > 0) return;
        dataRef.current = fresh;
        setData(fresh);
        setError('');
      } catch (err) {
        if (!cancelledRef.current) {
          setError(err?.response?.data?.message || err?.message || 'Could not load matches');
        }
      } finally {
        if (!cancelledRef.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [planId]
  );

  // Refresh whenever screen gains focus (e.g. returning from More Options or Workspace)
  useEffect(() => {
    if (isFocused) {
      loadMatches(Boolean(dataRef.current));
    }
  }, [isFocused, loadMatches]);

  // Silent polling while photo comparison runs in background
  const comparing = Boolean(data?.Looks?.Running);
  useEffect(() => {
    if (!isFocused || !comparing) return undefined;
    const timer = setTimeout(() => loadMatches(true), 8000);
    return () => clearTimeout(timer);
  }, [isFocused, comparing, data, loadMatches]);

  // Optimistic serialized save queue (1:1 with Web PlanMatch.js)
  const enqueueSave = (saveFn) => {
    const q = queue.current;
    q.pending += 1;
    setSavingCount(q.pending);
    q.chain = q.chain
      .then(saveFn)
      .catch((err) => {
        q.failed = err;
      })
      .then(async () => {
        q.pending -= 1;
        if (!cancelledRef.current) setSavingCount(q.pending);
        if (q.pending > 0) return;
        if (q.failed) {
          showToast.error(q.failed?.response?.data?.message || q.failed?.message || 'Save failed');
          q.failed = null;
        }
        await loadMatches(true);
      });
  };

  const runAct = async (fn) => {
    try {
      await queue.current.chain;
      await fn();
      await loadMatches(true);
    } catch (err) {
      showToast.error(err?.response?.data?.message || err?.message || 'Action failed');
    }
  };

  const setQuantity = (group, option, quantity, replaceAll = false, finalized = false) => {
    if (locked) return;
    const latest =
      (dataRef.current?.Groups || []).find((g) => g.GroupKey === group.GroupKey) || group;
    const others = replaceAll
      ? []
      : (latest.Options || [])
          .filter((o) => o.SelectedQuantity > 0 && o.ItemId !== option.ItemId)
          .map((o) => ({ ItemId: o.ItemId, Quantity: o.SelectedQuantity }));
    const picks = quantity > 0 ? [...others, { ItemId: option.ItemId, Quantity: quantity }] : others;
    saveChoice(group, picks, option, finalized);
  };

  const saveChoice = (group, picks, option, finalized = false) => {
    if (dataRef.current) {
      dataRef.current = withPicks(dataRef.current, plan, group.GroupKey, picks, option, finalized);
      setData(dataRef.current);
    }
    enqueueSave(() =>
      layoutPlanService.setSelection(planId, {
        GroupKey: group.GroupKey,
        Picks: picks,
        ...(finalized ? { Finalize: true } : {}),
      })
    );
  };

  const handleFinalize = (group, option) => {
    const latest =
      (dataRef.current?.Groups || []).find((g) => g.GroupKey === group.GroupKey) || group;
    const chosen = (latest.Options || []).filter((o) => o.SelectedQuantity > 0);
    if (
      chosen.length > 0 &&
      chosen.reduce((sum, o) => sum + Number(o.SelectedQuantity || 0), 0) >= Number(group.Quantity || 0)
    ) {
      return saveChoice(
        group,
        chosen.map((o) => ({ ItemId: o.ItemId, Quantity: o.SelectedQuantity })),
        null,
        true
      );
    }
    return setQuantity(group, option, group.Quantity, true, true);
  };

  const handleAddFromPhoto = (group, item) =>
    runAct(async () => {
      const latest =
        (dataRef.current?.Groups || []).find((g) => g.GroupKey === group.GroupKey) || group;
      const others = (latest.Options || [])
        .filter((o) => o.SelectedQuantity > 0 && Number(o.ItemId) !== Number(item.ItemId))
        .map((o) => ({ ItemId: o.ItemId, Quantity: o.SelectedQuantity }));
      await layoutPlanService.setSelection(planId, {
        GroupKey: group.GroupKey,
        Picks: [...others, { ItemId: item.ItemId, Quantity: startQuantity(latest) }],
      });
      showToast.success(`${item.ItemName || item.ItemCode || 'Item'} added for ${group.Kind}.`);
    });

  const handleReplaceWithItem = (group, oldOption, item) =>
    runAct(async () => {
      const latest =
        (dataRef.current?.Groups || []).find((g) => g.GroupKey === group.GroupKey) || group;
      const same = (a, b) => Number(a) === Number(b);
      const had = (latest.Options || []).find((o) => same(o.ItemId, item.ItemId));
      const keep = (latest.Options || [])
        .filter((o) => o.SelectedQuantity > 0 && !same(o.ItemId, oldOption.ItemId) && !same(o.ItemId, item.ItemId))
        .map((o) => ({ ItemId: o.ItemId, Quantity: o.SelectedQuantity }));
      const picks = [
        ...keep,
        { ItemId: item.ItemId, Quantity: (oldOption.SelectedQuantity || 1) + ((had && had.SelectedQuantity) || 0) },
      ];
      await layoutPlanService.setSelection(planId, { GroupKey: group.GroupKey, Picks: picks });
      showToast.success(`${oldOption.Name} replaced by ${item.ItemName || item.Name || item.ItemCode || 'new item'}.`);
    });

  const handleAddExtraMaster = async (roomId, item) => {
    await runAct(async () => {
      await layoutPlanService.addExtraFurniture(planId, roomId, item.ItemId);
      showToast.success(`${item.ItemName || item.ItemCode || 'Furniture'} added to the room.`);
    });
  };

  const handleRevert = (group) =>
    runAct(() =>
      layoutPlanService.setSelection(planId, { GroupKey: group.GroupKey, Clear: true })
    );

  // PR #44: Furniture color selection (persists system-suggested picks before saving color)
  const handleSetColor = (group, option, ColorId, ColorName) => {
    const latest = (dataRef.current?.Groups || []).find((g) => g.GroupKey === group.GroupKey) || group;
    if (dataRef.current) {
      const colored = (o) => (o.ItemId === option.ItemId ? { ...o, ColorId, ColorName } : o);
      dataRef.current = {
        ...dataRef.current,
        Groups: (dataRef.current.Groups || []).map((g) =>
          g.GroupKey === group.GroupKey ? { ...g, SelectedBy: 'You', Options: (g.Options || []).map(colored) } : g
        ),
      };
      setData(dataRef.current);
    }
    enqueueSave(async () => {
      if (latest.SelectedBy !== 'You') {
        const picks = (latest.Options || [])
          .filter((o) => (o.SelectedQuantity || 0) > 0)
          .map((o) => ({ ItemId: o.ItemId, Quantity: o.SelectedQuantity }));
        await layoutPlanService.setSelection(planId, { GroupKey: group.GroupKey, Picks: picks });
      }
      await layoutPlanService.setColor(planId, {
        GroupKey: group.GroupKey,
        ItemId: option.ItemId,
        ColorId: ColorId ?? null,
      });
    });
  };

  const handleReopenList = () => {
    setMenuOpen(false);
    showConfirm({
      title: 'Back to Furniture List?',
      message: 'This reopens the item list so you can add, edit, or remove furniture lines.',
      confirmText: 'Reopen list',
      onConfirm: async () => {
        try {
          await queue.current.chain;
          await layoutPlanService.reopen(planId);
          showToast.success('The list is open for editing again');
          await onPlanChanged?.();
        } catch (err) {
          showToast.error(err?.response?.data?.message || err?.message || 'Could not reopen list');
        }
      },
    });
  };

  const handleChangeChoices = async () => {
    setMenuOpen(false);
    try {
      await layoutPlanService.reopen(planId);
      await onPlanChanged?.();
    } catch (err) {
      showToast.error(err?.response?.data?.message || err?.message || 'Could not go back');
    }
  };

  const handleExportExcel = async () => {
    setMenuOpen(false);
    if (exporting) return;
    setExporting(true);
    showToast.info('Exporting Excel…');
    try {
      await queue.current.chain;
      const res = await layoutPlanService.downloadPlanExcel(planId, plan?.ProjectName || 'BOQ');
      showToast.success(
        res?.savedToDownloads
          ? `Excel saved to Downloads: ${res.filename}`
          : `Excel exported: ${res?.filename || 'BOQ.xlsx'}`
      );
    } catch (err) {
      showToast.error(err?.message || 'Could not export Excel');
    } finally {
      if (!cancelledRef.current) setExporting(false);
    }
  };

  const handleExportPdf = async () => {
    setMenuOpen(false);
    if (exportingPdf) return;
    setExportingPdf(true);
    showToast.info('Generating PDF report…');
    try {
      await queue.current.chain;
      const res = await downloadLayoutReportForPlan({
        planId,
        plan,
        kpis,
        matchData: data,
      });
      showToast.success(
        res?.savedToDownloads
          ? `PDF saved to Downloads: ${res.filename}`
          : `PDF exported: ${res?.filename || 'Layout_Report.pdf'}`
      );
    } catch (err) {
      showToast.error(err?.message || 'The report could not be made.');
    } finally {
      if (!cancelledRef.current) setExportingPdf(false);
    }
  };

  const openWorkspace = async (focus = null) => {
    if (plan?.FileType !== 'pdf') {
      showToast.info('Manual selection needs a PDF plan with its DXF file. This plan is a picture.');
      return;
    }
    if (!plan?.CadFile) {
      setAskCad({ focus });
      return;
    }
    await queue.current.chain;
    if (onVisualizeInLayout) {
      onVisualizeInLayout(focus);
      return;
    }
    navigation?.navigate?.('BOQWorkspace', {
      planId,
      plan,
      focus,
      manual: byHand,
      user: effectiveUser,
    });
  };

  const handleAttachDxf = async () => {
    if (attachingCad) return;
    try {
      const picked = await DocumentPicker.getDocumentAsync({
        type: '*/*',
        copyToCacheDirectory: true,
        multiple: false,
      });
      if (picked.canceled || !picked.assets?.[0]) return;
      const file = picked.assets[0];
      const name = String(file.name || '');
      if (!/\.dxf$/i.test(name)) {
        showToast.error(
          /\.dwg$/i.test(name)
            ? 'This is a DWG file. Save it as DXF first (in AutoCAD: Save As, then DXF).'
            : 'The CAD file must be a DXF.'
        );
        return;
      }
      setAttachingCad(true);
      await layoutPlanService.attachCad(planId, file);
      showToast.success('The DXF file is attached to the plan.');
      const pendingFocus = askCad?.focus ?? null;
      setAskCad(null);
      await onPlanChanged?.();
      await queue.current.chain;
      if (onVisualizeInLayout) {
        onVisualizeInLayout(pendingFocus);
        return;
      }
      navigation?.navigate?.('BOQWorkspace', {
        planId,
        plan: { ...plan, CadFile: name },
        focus: pendingFocus,
        user: effectiveUser,
      });
    } catch (err) {
      showToast.error(err?.response?.data?.message || err?.message || 'The DXF file could not be attached.');
    } finally {
      if (!cancelledRef.current) setAttachingCad(false);
    }
  };

  const openMoreOptions = async (group) => {
    await queue.current.chain;
    navigation?.navigate?.('BOQMoreOptions', {
      planId,
      group,
      disabled: locked,
    });
  };

  // Sheets, room groups & filtered rows
  const sheets = useMemo(
    () =>
      (plan?.Sheets || []).filter((sh) =>
        (data?.Groups || []).some((g) => g.Room?.SheetId === sh.LayoutSheetId)
      ),
    [plan?.Sheets, data?.Groups]
  );

  const activeSheet = useMemo(
    () => sheets.find((sh) => String(sh.LayoutSheetId) === sheetKey) || sheets[0] || null,
    [sheets, sheetKey]
  );

  const activeGroups = useMemo(() => {
    const all = data?.Groups || [];
    if (!activeSheet) return all;
    return all.filter(
      (g) => g.Room?.SheetId === activeSheet.LayoutSheetId || g.Room?.SheetId == null
    );
  }, [data?.Groups, activeSheet]);

  const filterOpts = useMemo(() => filterOptions(activeGroups), [activeGroups]);

  const rows = useMemo(
    () =>
      rowsOf(activeGroups).filter((r) =>
        passes(r.group, { room: filters.room || undefined, kind: filters.kind || undefined })
      ),
    [activeGroups, filters]
  );

  const t = data?.Totals;
  const inBoq = t ? t.PricedGroups : 0;
  const missing = useMemo(
    () => (data ? unpickedGroups((dataRef.current || data).Groups) : []),
    [data]
  );

  const kpis = useMemo(
    () =>
      buildPlanKpis({
        plan,
        totals: data
          ? totalsOfMatches(data.Groups)
          : { Required: 0, Done: 0, Remaining: 0, Extra: 0, Groups: 0, GroupsDone: 0 },
        extraPieces: data?.ExtraPieces || 0,
        furnitureTotal: t ? t.FurnitureTotal : null,
      }),
    [plan, data, t]
  );

  const statusInfo = MATCH_STATUS_META[plan?.Status] || {
    label: plan?.Status || 'BOQ in process',
    tone: 'primary',
  };
  const statusPalette =
    statusInfo.tone === 'success'
      ? { bg: colors.successLight, fg: colors.success }
      : { bg: colors.primaryLight, fg: colors.primary };

  const activeFilterCount = (filters.room ? 1 : 0) + (filters.kind ? 1 : 0);
  const canPlaceFiltersRightOfTabs =
    sheets.length <= 1 ||
    (topStripWidth > 0 && tabsContentWidth > 0 && topStripWidth - tabsContentWidth >= 148);

  const openAddExtraFlow = () => {
    if (filters.room) {
      const foundR = filterOpts.rooms.find((r) => r.value === filters.room);
      setSourceChoiceTarget({
        mode: 'extra',
        roomId: filters.room,
        roomName: foundR?.label || 'Room',
      });
    } else if (filterOpts.rooms.length === 1) {
      setSourceChoiceTarget({
        mode: 'extra',
        roomId: filterOpts.rooms[0].value,
        roomName: filterOpts.rooms[0].label,
      });
    } else {
      setExtraRoomPickerOpen(true);
    }
  };

  const renderFilterIconAndExtra = () => (
    <View style={styles.rightControlsCluster}>
      <TouchableOpacity
        onPress={() => setFilterModalOpen(true)}
        activeOpacity={0.75}
        accessibilityLabel="Filter room and furniture"
        style={[
          styles.filterIconBtn,
          {
            backgroundColor: activeFilterCount > 0 ? colors.primaryLight : colors.surfaceSecondary,
            borderColor: activeFilterCount > 0 ? colors.primary : colors.border,
          },
        ]}
      >
        <MaterialCommunityIcons
          name="tune-variant"
          size={18}
          color={activeFilterCount > 0 ? colors.primary : colors.text}
        />
        {activeFilterCount > 0 ? (
          <View style={[styles.filterBadge, { backgroundColor: colors.primary }]}>
            <Text style={[styles.filterBadgeText, { color: colors.activeNavText }]}>
              {activeFilterCount}
            </Text>
          </View>
        ) : null}
      </TouchableOpacity>
      {!locked && filterOpts.rooms.length > 0 && (
        <TouchableOpacity
          onPress={openAddExtraFlow}
          activeOpacity={0.75}
          style={[
            styles.extraFilterBtn,
            { backgroundColor: colors.primaryLight, borderColor: colors.primary },
          ]}
        >
          <MaterialCommunityIcons name="plus" size={15} color={colors.primary} />
          <Text style={[styles.extraFilterBtnText, { color: colors.primary }]}>Add extra</Text>
        </TouchableOpacity>
      )}
    </View>
  );

  const renderMatchCard = ({ item: row }) => {
    const g = row.group;
    const opt = row.option;
    const { total, split } = pickedOf(g);
    const fin = finalStatus(g);
    const free = moreOptions(g).length;
    const lowest = lowestPrice(g);
    const isBest = Boolean(opt && lowest !== null && Number(opt.UnitCustomerPrice) <= lowest);
    const p = opt ? priceLines(opt) : null;
    const symbol = opt?.Currency?.Symbol || '';
    const imgUrl = opt?.ImageUrl ? resolveMediaUrl(opt.ImageUrl) : '';
    const firstReason = opt?.Fit?.Reasons?.[0];
    const isDone = Boolean(opt && fin.isDone && opt.SelectedQuantity > 0);
    const q = opt?.SelectedQuantity || 0;
    const cardBg = isDone
      ? colors.successLight
      : row.kind === 'added'
        ? colors.primaryLight
        : row.kind === 'empty'
          ? colors.surfaceSecondary
          : colors.card;

    return (
      <View
        style={[
          styles.card,
          {
            backgroundColor: cardBg,
            borderColor: isDone ? colors.success : colors.border,
          },
        ]}
      >
        {/* Row 1: # Badge · Room · Furniture Name & Size · Status */}
        <View style={styles.cardHeader}>
          <View
            style={[
              styles.numBadge,
              row.kind === 'added'
                ? {
                    backgroundColor: colors.surface,
                    borderWidth: 1,
                    borderColor: colors.border,
                  }
                : { backgroundColor: colors.primary },
            ]}
          >
            <Text
              style={[
                styles.numText,
                { color: row.kind === 'added' ? colors.textSecondary : colors.activeNavText },
              ]}
            >
              {row.kind === 'added' ? `${row.n}.${row.k}` : row.n}
            </Text>
          </View>

          <View style={styles.flex1}>
            <View style={styles.cardHeaderTitleRow}>
              <Text style={[styles.furnTitle, { color: colors.text }]} numberOfLines={1}>
                {row.kind === 'added' ? 'Added from more options' : g.Kind}
              </Text>
              <Text style={[styles.roomChipText, { color: colors.textTertiary }]} numberOfLines={1}>
                · {g.Room?.Name || 'Position not known'}
              </Text>
            </View>
            <Text style={[styles.reqSub, { color: colors.textTertiary }]} numberOfLines={1}>
              {row.kind === 'added'
                ? `For ${row.n}. ${g.Kind}`
                : `${g.RequestedSize?.Text || 'No size on the plan'} · Needed ${g.Quantity}`}
            </Text>
          </View>

          <View style={styles.statusSlot}>
            {isDone ? (
              <View style={[styles.pill, { backgroundColor: colors.surface }]}>
                <Text style={[styles.pillText, { color: colors.success }]}>Finalized</Text>
              </View>
            ) : (
              <View style={[styles.pill, { backgroundColor: colors.surfaceSecondary }]}>
                <Text style={[styles.pillText, { color: colors.textSecondary }]}>Not finalized</Text>
              </View>
            )}
          </View>
        </View>

        {/* Row 2: Item Photo (Replace only on picked rows; Add only on empty rows — 1:1 with Web MatchTable.js) */}
        {row.kind === 'empty' ? (
          <View style={[styles.emptyItemBox, { borderTopColor: colors.border }]}>
            <Text style={[styles.emptyItemText, { color: colors.textSecondary }]}>
              {free > 0
                ? 'No item chosen. The items that can be bought as this are in the options.'
                : `Nothing in the catalog can be bought as this. ${g.Narration || ''}`}
            </Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <AppButton
                title="+ Add"
                variant="secondary"
                size="sm"
                disabled={locked}
                onPress={() => setSourceChoiceTarget({ mode: 'add', group: g })}
              />
              {Boolean(g.Room?.RoomId) && !locked && (
                <TouchableOpacity
                  onPress={() => openWorkspace({ GroupKey: g.GroupKey, ItemId: null })}
                  activeOpacity={0.75}
                  style={[
                    styles.iconActionBtn,
                    { backgroundColor: colors.surfaceSecondary, borderColor: colors.border },
                  ]}
                >
                  <MaterialCommunityIcons name="eye-outline" size={15} color={colors.text} />
                  <Text style={[styles.actionBtnText, { color: colors.text }]}>Visualize</Text>
                </TouchableOpacity>
              )}
            </View>
          </View>
        ) : (
          <>
            <View style={[styles.itemBody, { borderTopColor: colors.border }]}>
              <View style={styles.thumbCol}>
                <TouchableOpacity
                  activeOpacity={0.8}
                  disabled={!imgUrl}
                  onPress={() => imgUrl && setZoomUri(imgUrl)}
                  style={[
                    styles.thumbWrap,
                    { backgroundColor: colors.surfaceSecondary, borderColor: colors.border },
                  ]}
                >
                  {imgUrl ? (
                    <ExpoImage source={{ uri: imgUrl }} contentFit="cover" style={styles.thumbImg} />
                  ) : (
                    <MaterialCommunityIcons
                      name="image-outline"
                      size={22}
                      color={colors.textTertiary}
                    />
                  )}
                </TouchableOpacity>
                {!locked && (
                  <TouchableOpacity
                    onPress={() => setSourceChoiceTarget({ mode: 'replace', group: g, oldOption: opt })}
                    activeOpacity={0.75}
                    style={[
                      styles.addMoreBtn,
                      {
                        backgroundColor: colors.surface,
                        borderColor: colors.border,
                        marginTop: 4,
                      },
                    ]}
                  >
                    <MaterialCommunityIcons name="swap-horizontal" size={12} color={colors.text} />
                    <Text style={[styles.addMoreText, { color: colors.text }]} numberOfLines={1}>
                      Replace
                    </Text>
                  </TouchableOpacity>
                )}
              </View>

              <View style={styles.flex1}>
                <View style={styles.itemNameRow}>
                  <Text
                    style={[styles.itemName, { color: colors.text, fontFamily: typography?.bold }]}
                    numberOfLines={1}
                  >
                    {opt.Name}
                  </Text>
                  {isBest && (
                    <View style={[styles.pill, { backgroundColor: colors.successLight }]}>
                      <Text style={[styles.pillText, { color: colors.success }]}>Best price</Text>
                    </View>
                  )}
                  {opt.History?.TimesBought > 0 && (
                    <View style={[styles.pill, { backgroundColor: colors.primaryLight }]}>
                      <Text style={[styles.pillText, { color: colors.primary }]}>
                        Bought ×{opt.History.TimesBought}
                      </Text>
                    </View>
                  )}
                </View>

                <Text style={[styles.itemMeta, { color: colors.textTertiary }]} numberOfLines={1}>
                  {[opt.ItemCode, opt.FactoryName].filter(Boolean).join(' · ')}
                </Text>
                <Text style={[styles.itemMeta, { color: colors.textTertiary }]} numberOfLines={1}>
                  {opt.SizeText ? `${opt.SizeText} mm` : 'size not in catalog'}
                </Text>
                {opt.FactoryId ? (
                  <TouchableOpacity
                    disabled={locked}
                    activeOpacity={0.7}
                    onPress={() => setColorTarget({ group: g, option: opt })}
                    style={[
                      styles.colorChip,
                      {
                        borderColor: opt.ColorId ? colors.primary : colors.border,
                        backgroundColor: opt.ColorId ? colors.primaryLight : colors.surfaceSecondary,
                        opacity: locked ? 0.6 : 1,
                      },
                    ]}
                  >
                    <MaterialCommunityIcons
                      name="palette-outline"
                      size={12}
                      color={opt.ColorId ? colors.primary : colors.textSecondary}
                    />
                    <Text
                      style={[
                        styles.colorChipText,
                        { color: opt.ColorId ? colors.primary : colors.textSecondary },
                      ]}
                      numberOfLines={1}
                    >
                      {opt.ColorName || 'Color'}
                    </Text>
                  </TouchableOpacity>
                ) : null}
                {firstReason ? (
                  <Text
                    style={[
                      styles.fitLine,
                      {
                        color:
                          firstReason.Level === 'good'
                            ? colors.success
                            : firstReason.Level === 'partial'
                              ? colors.warning
                              : colors.error,
                      },
                    ]}
                    numberOfLines={1}
                  >
                    {firstReason.Level === 'good' ? '✓' : firstReason.Level === 'partial' ? '~' : '✗'}{' '}
                    {firstReason.Text}
                  </Text>
                ) : null}
              </View>
            </View>

            {/* Row 3: 3-Column Pricing Strip (MRP | Customer Price | Factory Price) */}
            <View style={[styles.priceStrip, { borderTopColor: colors.border }]}>
              <View style={styles.priceCol}>
                <Text style={[styles.priceLabel, { color: colors.textTertiary }]}>MRP</Text>
                <Text style={[styles.priceVal, { color: colors.textSecondary }]}>
                  {p.mrp !== null ? `${symbol}${moneyRound(p.mrp)}` : '—'}
                </Text>
              </View>
              <View style={styles.priceCol}>
                <Text style={[styles.priceLabel, { color: colors.textTertiary }]}>CUSTOMER</Text>
                <Text style={[styles.priceValBold, { color: colors.text }]}>
                  {symbol}
                  {moneyRound(p.customer.price)}
                  {p.customer.percent ? (
                    <Text style={{ color: colors.textTertiary, fontWeight: '500' }}>
                      {' '}
                      {p.customer.percent}%
                    </Text>
                  ) : null}
                </Text>
              </View>
              <View style={[styles.priceCol, { alignItems: 'flex-end' }]}>
                <Text style={[styles.priceLabel, { color: colors.textTertiary }]}>FACTORY</Text>
                <Text style={[styles.priceVal, { color: colors.textSecondary }]}>
                  {p.factory ? `${symbol}${moneyRound(p.factory.price)}` : '—'}
                  {p.factory?.percent ? ` ${p.factory.percent}%` : ''}
                </Text>
              </View>
            </View>

            {/* Row 4: Qty Stepper + Total Price + Visualize + Finalize/Revert + Delete */}
            <View style={[styles.actionBar, { borderTopColor: colors.border }]}>
              <View style={styles.qtyGroup}>
                <TouchableOpacity
                  disabled={locked || q <= 1}
                  onPress={() => setQuantity(g, opt, q - 1, false)}
                  style={[
                    styles.stepBtn,
                    {
                      borderColor: colors.border,
                      backgroundColor: colors.surface,
                      opacity: locked || q <= 1 ? 0.4 : 1,
                    },
                  ]}
                >
                  <MaterialCommunityIcons name="minus" size={14} color={colors.text} />
                </TouchableOpacity>
                <Text style={[styles.qtyVal, { color: colors.text }]}>{q}</Text>
                <TouchableOpacity
                  disabled={locked || q >= 999}
                  onPress={() => setQuantity(g, opt, q + 1, false)}
                  style={[
                    styles.stepBtn,
                    {
                      borderColor: colors.border,
                      backgroundColor: colors.surface,
                      opacity: locked || q >= 999 ? 0.4 : 1,
                    },
                  ]}
                >
                  <MaterialCommunityIcons name="plus" size={14} color={colors.text} />
                </TouchableOpacity>

                <Text style={[styles.totalPriceText, { color: colors.text }]}>
                  {symbol}
                  {moneyRound((opt.UnitCustomerPrice || 0) * q)}
                </Text>
              </View>

              <View style={styles.rowActions}>
                {!locked && row.kind === 'main' && (total !== g.Quantity || split.length > 1) && (
                  <TouchableOpacity
                    onPress={() => setQuantity(g, opt, g.Quantity, true)}
                    activeOpacity={0.75}
                    style={[
                      styles.useAllBtn,
                      { backgroundColor: colors.surfaceSecondary, borderColor: colors.border },
                    ]}
                  >
                    <Text style={[styles.useAllBtnText, { color: colors.primary }]}>
                      Use for all {g.Quantity}
                    </Text>
                  </TouchableOpacity>
                )}

                {row.kind !== 'added' && Boolean(g.Room?.RoomId) && !locked && (
                  <TouchableOpacity
                    onPress={() =>
                      openWorkspace({ GroupKey: g.GroupKey, ItemId: opt.ItemId })
                    }
                    activeOpacity={0.75}
                    style={[
                      styles.iconActionBtn,
                      { backgroundColor: colors.surfaceSecondary, borderColor: colors.border },
                    ]}
                  >
                    <MaterialCommunityIcons name="eye-outline" size={15} color={colors.text} />
                    <Text style={[styles.actionBtnText, { color: colors.text }]}>Visualize</Text>
                  </TouchableOpacity>
                )}

                {!locked && (
                  isDone ? (
                    <TouchableOpacity
                      onPress={() => handleRevert(g)}
                      activeOpacity={0.75}
                      style={[
                        styles.iconActionBtn,
                        { backgroundColor: colors.surfaceSecondary, borderColor: colors.border },
                      ]}
                    >
                      <MaterialCommunityIcons name="undo" size={14} color={colors.text} />
                      <Text style={[styles.actionBtnText, { color: colors.text }]}>Revert</Text>
                    </TouchableOpacity>
                  ) : (
                    <TouchableOpacity
                      onPress={() => handleFinalize(g, opt)}
                      activeOpacity={0.75}
                      style={[
                        styles.iconActionBtn,
                        { backgroundColor: colors.primaryLight, borderColor: colors.primary },
                      ]}
                    >
                      <MaterialCommunityIcons name="check" size={14} color={colors.primary} />
                      <Text style={[styles.actionBtnText, { color: colors.primary }]}>
                        Finalize
                      </Text>
                    </TouchableOpacity>
                  )
                )}

                {!locked && (
                  <TouchableOpacity
                    onPress={() => setQuantity(g, opt, 0, false)}
                    activeOpacity={0.75}
                    hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                    style={styles.delIconBtn}
                  >
                    <MaterialCommunityIcons
                      name="trash-can-outline"
                      size={18}
                      color={colors.error}
                    />
                  </TouchableOpacity>
                )}
              </View>
            </View>
          </>
        )}
      </View>
    );
  };

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      {/* 1. Unified Detail Header */}
      <View
        style={[
          styles.header,
          {
            backgroundColor: colors.surface,
            borderBottomColor: colors.border,
            paddingTop: Math.max(insets.top, 8) + 4,
          },
        ]}
      >
        <TouchableOpacity
          onPress={() => onBackToPlans?.()}
          activeOpacity={0.7}
          style={styles.headerIconBtn}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        >
          <MaterialCommunityIcons name="arrow-left" size={22} color={colors.text} />
        </TouchableOpacity>

        <View style={styles.headerTitleCol}>
          <View style={styles.headerTitleRow}>
            <Text
              style={[styles.headerTitle, { color: colors.text, fontFamily: typography?.bold }]}
              numberOfLines={1}
            >
              {plan?.ProjectName || 'Plan'}
            </Text>
            <View style={[styles.statusBadge, { backgroundColor: statusPalette.bg }]}>
              <Text style={[styles.statusBadgeText, { color: statusPalette.fg }]} numberOfLines={1}>
                {statusInfo.label}
              </Text>
            </View>
          </View>
          {plan?.FileName ? (
            <Text style={[styles.headerSub, { color: colors.textTertiary }]} numberOfLines={1}>
              {decodeFileName(plan.FileName)}
              {savingCount > 0 ? ' · Saving...' : ''}
            </Text>
          ) : null}
        </View>

        {!locked && !byHand && (
          <TouchableOpacity
            onPress={() => openWorkspace(null)}
            activeOpacity={0.75}
            style={[
              styles.planHeaderBtn,
              { backgroundColor: colors.primaryLight, borderColor: colors.primary },
            ]}
          >
            <MaterialCommunityIcons name="floor-plan" size={16} color={colors.primary} />
            <Text style={[styles.planHeaderBtnText, { color: colors.primary }]}>View in Plan</Text>
          </TouchableOpacity>
        )}

        <TouchableOpacity
          ref={menuBtnRef}
          onPress={() => {
            if (menuBtnRef.current?.measureInWindow) {
              menuBtnRef.current.measureInWindow((_x, y, _w, h) => {
                setMenuTop(Math.round(y + h + 6));
                setMenuOpen(true);
              });
            } else {
              setMenuTop(Math.max(insets.top, 8) + 48);
              setMenuOpen(true);
            }
          }}
          activeOpacity={0.7}
          style={styles.headerIconBtn}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        >
          <MaterialCommunityIcons name="dots-vertical" size={22} color={colors.text} />
        </TouchableOpacity>
      </View>

      {/* 2. Floor Tabs + Compact Room/Furniture Filters */}
      <View
        onLayout={(e) => {
          const w = Math.round(e.nativeEvent.layout.width - 24);
          if (w > 0 && w !== topStripWidth) setTopStripWidth(w);
        }}
        style={[
          styles.topStrip,
          { backgroundColor: colors.surface, borderBottomColor: colors.border },
        ]}
      >
        {switcherValue && onSwitchView && (
          <View style={styles.switcherTopRow}>
            <View
              style={[
                styles.switcherWrap,
                sheets.length <= 1 ? styles.switcherWrapCompact : styles.flex1,
                { backgroundColor: colors.surfaceSecondary },
              ]}
            >
              <TouchableOpacity
                onPress={() => onSwitchView('layout')}
                activeOpacity={0.8}
                style={[
                  styles.switcherBtn,
                  switcherValue === 'layout' && {
                    backgroundColor: colors.surface,
                    borderColor: colors.border,
                    borderWidth: 1,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.switcherText,
                    { color: switcherValue === 'layout' ? colors.primary : colors.textSecondary },
                  ]}
                >
                  Layout
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => onSwitchView('list')}
                activeOpacity={0.8}
                style={[
                  styles.switcherBtn,
                  switcherValue === 'list' && {
                    backgroundColor: colors.surface,
                    borderColor: colors.border,
                    borderWidth: 1,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.switcherText,
                    { color: switcherValue === 'list' ? colors.primary : colors.textSecondary },
                  ]}
                >
                  List
                </Text>
              </TouchableOpacity>
            </View>
            {sheets.length <= 1 ? renderFilterIconAndExtra() : null}
          </View>
        )}

        {sheets.length > 1 ? (
          <View style={styles.tabsHeaderRow}>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              style={styles.flex1}
              contentContainerStyle={styles.floorTabsRow}
              onContentSizeChange={(w) => {
                const rounded = Math.ceil(w);
                if (rounded !== tabsContentWidth) setTabsContentWidth(rounded);
              }}
            >
              {sheets.map((sh) => {
                const isAct = activeSheet?.LayoutSheetId === sh.LayoutSheetId;
                return (
                  <TouchableOpacity
                    key={sh.LayoutSheetId}
                    onPress={() => {
                      setSheetKey(String(sh.LayoutSheetId));
                      setFilters({ room: null, kind: null });
                    }}
                    activeOpacity={0.75}
                    style={[
                      styles.floorTab,
                      {
                        backgroundColor: isAct ? colors.primary : colors.surfaceSecondary,
                        borderColor: isAct ? colors.primary : colors.border,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.floorTabText,
                        { color: isAct ? colors.activeNavText : colors.text },
                      ]}
                    >
                      {sh.Title || `Page ${sh.PageNo}`}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
            {canPlaceFiltersRightOfTabs ? renderFilterIconAndExtra() : null}
          </View>
        ) : !switcherValue ? (
          <View style={styles.tabsHeaderRow}>
            <View style={styles.flex1} />
            {renderFilterIconAndExtra()}
          </View>
        ) : null}

        {sheets.length > 1 && !canPlaceFiltersRightOfTabs && (
          <View style={styles.filtersRow}>
            <View style={styles.filterDropdownCol}>
              <AppDropdownInput
                compact
                placeholder="Room"
                allowClear
                value={filters.room || ''}
                onSelect={(v) => setFilters((f) => ({ ...f, room: !v || v === '__all__' ? null : v }))}
                options={[
                  { value: '__all__', label: 'All rooms' },
                  ...filterOpts.rooms.map((r) => ({
                    value: r.value,
                    label: `${r.label} (${r.count})`,
                  })),
                ]}
              />
            </View>
            <View style={styles.filterDropdownCol}>
              <AppDropdownInput
                compact
                placeholder="Furniture"
                allowClear
                value={filters.kind || ''}
                onSelect={(v) => setFilters((f) => ({ ...f, kind: !v || v === '__all__' ? null : v }))}
                options={[
                  { value: '__all__', label: 'All furniture' },
                  ...filterOpts.kinds.map((k) => ({
                    value: k.value,
                    label: `${k.label} (${k.count})`,
                  })),
                ]}
              />
            </View>
            {!locked && filterOpts.rooms.length > 0 && (
              <TouchableOpacity
                onPress={openAddExtraFlow}
                activeOpacity={0.75}
                style={[
                  styles.extraFilterBtn,
                  { backgroundColor: colors.primaryLight, borderColor: colors.primary },
                ]}
              >
                <MaterialCommunityIcons name="plus" size={15} color={colors.primary} />
                <Text style={[styles.extraFilterBtnText, { color: colors.primary }]}>Add extra</Text>
              </TouchableOpacity>
            )}
          </View>
        )}
      </View>

      {/* Status & Budget Alerts */}
      {plan?.Status === 'BoqReady' && (
        <View style={[styles.banner, { backgroundColor: colors.infoLight }]}>
          <Text style={[styles.bannerText, { color: colors.info }]}>
            BOQ built. Create an order below, or tap ⋮ → Change choices to edit again.
          </Text>
        </View>
      )}
      {plan?.Status === 'Converted' && (
        <View style={[styles.banner, { backgroundColor: colors.successLight }]}>
          <Text style={[styles.bannerText, { color: colors.success }]}>
            {orderResult
              ? `Order ${orderResult.OrderCode} created (${orderResult.LinesCreated} lines).`
              : 'This plan has been converted into an order. Choices are locked; Excel can still be exported.'}
          </Text>
        </View>
      )}
      {data?.Looks?.Error && (
        <View style={[styles.banner, { backgroundColor: colors.warningLight }]}>
          <Text style={[styles.bannerText, { color: colors.warning }]}>
            The photo comparison could not finish, so these are ranked by size and shape only.{' '}
            {data.Looks.Error}
          </Text>
        </View>
      )}
      {plan?.FurnitureBudget != null && t && !t.WithinBudget && (
        <View style={[styles.banner, { backgroundColor: colors.errorLight }]}>
          <Text style={[styles.bannerText, { color: colors.error }]}>
            Over furniture budget by ₹ {moneyRound(t.OverBudgetBy)}. Pick cheaper options or raise
            the budget.
          </Text>
        </View>
      )}

      {/* 3. Match Cards List */}
      {loading && !data ? (
        <View style={styles.centerBox}>
          <ActivityIndicator size="large" color={colors.primary} />
          <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
            Loading catalog matches...
          </Text>
        </View>
      ) : error && !data ? (
        <View style={styles.centerBox}>
          <Text style={[styles.emptyText, { color: colors.error }]}>{error}</Text>
          <AppButton title="Retry" variant="primary" onPress={() => loadMatches(false)} />
        </View>
      ) : (
        <FlatList
          data={rows}
          keyExtractor={(item) => item.key}
          renderItem={renderMatchCard}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                setRefreshing(true);
                loadMatches(true);
              }}
              tintColor={colors.primary}
            />
          }
          ListEmptyComponent={
            <View style={styles.centerBox}>
              <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
                Nothing matches these filters.
              </Text>
            </View>
          }
        />
      )}

      {/* 4. Bottom Sticky Bar: Centered Borderless Details ▲ + Create Order */}
      <View
        style={[
          styles.stickyFooter,
          {
            backgroundColor: colors.surface,
            borderTopColor: colors.border,
            paddingBottom: Math.max(insets.bottom, 12) + 4,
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

        {canConvert && plan?.Status !== 'Converted' && (
          <AppButton
            title="Create Order"
            variant="primary"
            disabled={!inBoq}
            onPress={() => setOrderModalOpen(true)}
          />
        )}
      </View>

      {/* Overflow ⋮ Menu */}
      <Modal
        visible={menuOpen}
        transparent
        statusBarTranslucent
        animationType="fade"
        onRequestClose={() => setMenuOpen(false)}
      >
        <Pressable
          style={[styles.menuBackdrop, { backgroundColor: colors.backdropLight }]}
          onPress={() => setMenuOpen(false)}
        >
          <View
            style={[
              styles.menuCard,
              {
                backgroundColor: colors.surface,
                borderColor: colors.border,
                top: menuTop,
              },
            ]}
          >
            {!locked && (
              <TouchableOpacity
                onPress={() => {
                  setMenuOpen(false);
                  setTermsOpen(true);
                }}
                style={[styles.menuItem, { borderBottomColor: colors.border }]}
              >
                <MaterialCommunityIcons name="currency-inr" size={18} color={colors.textSecondary} />
                <Text style={[styles.menuItemText, { color: colors.text }]}>
                  Budget &amp; charges
                </Text>
              </TouchableOpacity>
            )}

            <TouchableOpacity
              onPress={handleExportExcel}
              disabled={exporting || exportingPdf}
              style={[styles.menuItem, { borderBottomColor: colors.border }]}
            >
              <MaterialCommunityIcons
                name="microsoft-excel"
                size={18}
                color={colors.textSecondary}
              />
              <Text style={[styles.menuItemText, { color: colors.text }]}>
                {exporting ? 'Exporting Excel…' : 'Export Excel'}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={handleExportPdf}
              disabled={exporting || exportingPdf}
              style={[styles.menuItem, { borderBottomColor: colors.border }]}
            >
              <MaterialCommunityIcons
                name="file-pdf-box"
                size={18}
                color={colors.textSecondary}
              />
              <Text style={[styles.menuItemText, { color: colors.text }]}>
                {exportingPdf ? 'Exporting PDF…' : 'Export PDF'}
              </Text>
            </TouchableOpacity>

            {plan?.Status === 'BoqReady' && (
              <TouchableOpacity
                onPress={handleChangeChoices}
                style={[styles.menuItem, { borderBottomColor: colors.border }]}
              >
                <MaterialCommunityIcons name="undo" size={18} color={colors.textSecondary} />
                <Text style={[styles.menuItemText, { color: colors.text }]}>Change choices</Text>
              </TouchableOpacity>
            )}

            {plan?.Status === 'Matching' && (
              <TouchableOpacity
                onPress={handleReopenList}
                style={[styles.menuItem, { borderBottomColor: colors.border }]}
              >
                <MaterialCommunityIcons
                  name="format-list-bulleted"
                  size={18}
                  color={colors.textSecondary}
                />
                <Text style={[styles.menuItemText, { color: colors.text }]}>
                  Change Furniture List
                </Text>
              </TouchableOpacity>
            )}

            <TouchableOpacity
              onPress={() => {
                setMenuOpen(false);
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
                      onBackToPlans?.();
                    } catch (err) {
                      showToast.error(
                        err?.response?.data?.message || err?.message || 'Could not delete BOQ'
                      );
                    }
                  },
                });
              }}
              style={[styles.menuItem, { borderBottomWidth: 0 }]}
            >
              <MaterialCommunityIcons
                name="trash-can-outline"
                size={18}
                color={colors.error}
              />
              <Text style={[styles.menuItemText, { color: colors.error }]}>Delete BOQ</Text>
            </TouchableOpacity>
          </View>
        </Pressable>
      </Modal>

      {/* KPI & Plan Details Bottom Sheet */}
      <PlanDetailsModal
        visible={detailsOpen}
        onClose={() => setDetailsOpen(false)}
        kpis={kpis}
      />

      {/* Compact Room & Furniture Filter Modal (when collapsed into Filter icon) */}
      <Modal
        visible={filterModalOpen}
        transparent
        statusBarTranslucent
        animationType="slide"
        onRequestClose={() => setFilterModalOpen(false)}
      >
        <View style={[styles.sheetBackdrop, { backgroundColor: colors.backdrop }]}>
          <Pressable style={styles.flex1} onPress={() => setFilterModalOpen(false)} />
          <View
            style={[
              styles.sheetCard,
              {
                backgroundColor: colors.surface,
                borderColor: colors.border,
                paddingBottom: Math.max(insets.bottom, 16) + 8,
              },
            ]}
          >
            <View style={[styles.sheetHandle, { backgroundColor: colors.borderSecondary }]} />
            <View style={[styles.sheetHeader, { borderBottomColor: colors.border }]}>
              <Text style={[styles.sheetTitle, { color: colors.text }]}>Filters</Text>
              <TouchableOpacity onPress={() => setFilterModalOpen(false)} hitSlop={8}>
                <MaterialCommunityIcons name="close" size={22} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>
            <View style={styles.filterSheetBody}>
              <AppDropdownInput
                label="Room"
                placeholder="All rooms"
                allowClear
                value={filters.room || ''}
                onSelect={(v) => setFilters((f) => ({ ...f, room: !v || v === '__all__' ? null : v }))}
                options={[
                  { value: '__all__', label: 'All rooms' },
                  ...filterOpts.rooms.map((r) => ({
                    value: r.value,
                    label: `${r.label} (${r.count})`,
                  })),
                ]}
              />
              <AppDropdownInput
                label="Furniture"
                placeholder="All furniture"
                allowClear
                value={filters.kind || ''}
                onSelect={(v) => setFilters((f) => ({ ...f, kind: !v || v === '__all__' ? null : v }))}
                options={[
                  { value: '__all__', label: 'All furniture' },
                  ...filterOpts.kinds.map((k) => ({
                    value: k.value,
                    label: `${k.label} (${k.count})`,
                  })),
                ]}
              />
              <View style={styles.filterSheetActions}>
                {activeFilterCount > 0 ? (
                  <AppButton
                    title="Clear filters"
                    variant="outline"
                    onPress={() => setFilters({ room: null, kind: null })}
                    style={styles.flex1}
                  />
                ) : null}
                <AppButton
                  title="Done"
                  variant="primary"
                  onPress={() => setFilterModalOpen(false)}
                  style={styles.flex1}
                />
              </View>
            </View>
          </View>
        </View>
      </Modal>

      {/* Budget & Charges Bottom Sheet */}
      <PlanTermsModal
        visible={termsOpen}
        plan={plan}
        onClose={() => setTermsOpen(false)}
        onSaved={async () => {
          await onPlanChanged?.();
          await loadMatches(true);
        }}
      />

      {/* Create Order Bottom Sheet */}
      <CreateOrderModal
        visible={orderModalOpen}
        plan={plan}
        missing={missing}
        onClose={() => setOrderModalOpen(false)}
        onCreated={async (result) => {
          setOrderModalOpen(false);
          setOrderResult(result);
          await onPlanChanged?.();
        }}
      />

      {/* Tap-to-Zoom Photo Modal */}
      <Modal
        visible={Boolean(zoomUri)}
        transparent
        animationType="fade"
        onRequestClose={() => setZoomUri(null)}
      >
        <Pressable
          style={[styles.zoomBackdrop, { backgroundColor: colors.backdropDark }]}
          onPress={() => setZoomUri(null)}
        >
          {zoomUri ? (
            <ExpoImage source={{ uri: zoomUri }} contentFit="contain" style={styles.zoomImg} />
          ) : null}
        </Pressable>
      </Modal>

      {/* Ask for DXF Modal before Visualize / View in Plan (1:1 with Web AskCadModal.js) */}
      <Modal
        visible={Boolean(askCad)}
        transparent
        animationType="fade"
        onRequestClose={() => !attachingCad && setAskCad(null)}
      >
        <View style={[styles.askCadBackdrop, { backgroundColor: colors.backdrop }]}>
          <View
            style={[
              styles.askCadCard,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <View style={styles.askCadHeader}>
              <Text style={[styles.askCadTitle, { color: colors.text }]}>Add the DXF file</Text>
              <TouchableOpacity
                disabled={attachingCad}
                onPress={() => setAskCad(null)}
                hitSlop={8}
              >
                <MaterialCommunityIcons name="close" size={20} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>
            <Text style={[styles.askCadBody, { color: colors.textSecondary }]}>
              Add the DXF file to visualize the plan. Without it the system cannot get the scale of
              the plan.
            </Text>
            <View style={styles.askCadActions}>
              <View style={styles.flex1}>
                <AppButton
                  title="Add the DXF file"
                  variant="primary"
                  loading={attachingCad}
                  disabled={attachingCad}
                  onPress={handleAttachDxf}
                />
              </View>
              <AppButton
                title="Cancel"
                variant="outline"
                disabled={attachingCad}
                onPress={() => setAskCad(null)}
              />
            </View>
          </View>
        </View>
      </Modal>

      {/* Pick Source Modal: From Item Master vs From a Photo (1:1 with Web MatchTable.js) */}
      <Modal
        visible={Boolean(sourceChoiceTarget)}
        transparent
        statusBarTranslucent
        animationType="fade"
        onRequestClose={() => setSourceChoiceTarget(null)}
      >
        <View style={[styles.askCadBackdrop, { backgroundColor: colors.backdrop }]}>
          <View
            style={[
              styles.askCadCard,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <View style={styles.askCadHeader}>
              <Text style={[styles.askCadTitle, { color: colors.text, flex: 1 }]} numberOfLines={1}>
                {sourceChoiceTarget?.mode === 'replace'
                  ? `Replace "${sourceChoiceTarget?.oldOption?.Name || ''}"`
                  : sourceChoiceTarget?.mode === 'extra'
                    ? `Add extra furniture · ${sourceChoiceTarget?.roomName || 'Room'}`
                    : `Pick item for ${sourceChoiceTarget?.group?.Kind || 'furniture'}`}
              </Text>
              <TouchableOpacity onPress={() => setSourceChoiceTarget(null)} hitSlop={8}>
                <MaterialCommunityIcons name="close" size={20} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            <TouchableOpacity
              activeOpacity={0.8}
              onPress={async () => {
                const tTarget = sourceChoiceTarget;
                setSourceChoiceTarget(null);
                if (!tTarget) return;
                if (tTarget.mode === 'extra') {
                  setExtraMasterSearch({
                    open: true,
                    roomId: tTarget.roomId,
                    roomName: tTarget.roomName,
                  });
                } else {
                  await queue.current.chain;
                  navigation?.navigate?.('BOQMoreOptions', {
                    planId,
                    group: tTarget.group,
                    disabled: locked,
                    replaceOption: tTarget.mode === 'replace' ? tTarget.oldOption : null,
                  });
                }
              }}
              style={[
                styles.choiceOptionCard,
                { backgroundColor: colors.card, borderColor: colors.border },
              ]}
            >
              <MaterialCommunityIcons name="view-grid-outline" size={22} color={colors.primary} />
              <View style={styles.flex1}>
                <Text style={[styles.choiceTitle, { color: colors.text }]}>From the Item Master</Text>
                <Text style={[styles.choiceSub, { color: colors.textSecondary }]}>
                  Search catalog items by name, code, brand or price.
                </Text>
              </View>
            </TouchableOpacity>

            <TouchableOpacity
              activeOpacity={0.8}
              onPress={() => {
                const tTarget = sourceChoiceTarget;
                setSourceChoiceTarget(null);
                if (tTarget) setPhotoModalTarget(tTarget);
              }}
              style={[
                styles.choiceOptionCard,
                { backgroundColor: colors.card, borderColor: colors.border },
              ]}
            >
              <MaterialCommunityIcons name="camera-outline" size={22} color={colors.primary} />
              <View style={styles.flex1}>
                <Text style={[styles.choiceTitle, { color: colors.text }]}>From a photo</Text>
                <Text style={[styles.choiceSub, { color: colors.textSecondary }]}>
                  Upload or capture a photo to find matching Item Master items.
                </Text>
              </View>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Room Picker Modal for Extra Furniture when All Rooms is selected */}
      <Modal
        visible={extraRoomPickerOpen}
        transparent
        statusBarTranslucent
        animationType="slide"
        onRequestClose={() => setExtraRoomPickerOpen(false)}
      >
        <View style={[styles.sheetBackdrop, { backgroundColor: colors.backdrop }]}>
          <Pressable style={styles.flex1} onPress={() => setExtraRoomPickerOpen(false)} />
          <View
            style={[
              styles.sheetCard,
              {
                backgroundColor: colors.surface,
                borderColor: colors.border,
                paddingBottom: Math.max(insets.bottom, 16) + 8,
              },
            ]}
          >
            <View style={[styles.sheetHandle, { backgroundColor: colors.borderSecondary }]} />
            <View style={[styles.sheetHeader, { borderBottomColor: colors.border }]}>
              <Text style={[styles.sheetTitle, { color: colors.text }]}>Choose Room for Extra Furniture</Text>
              <TouchableOpacity onPress={() => setExtraRoomPickerOpen(false)} hitSlop={8}>
                <MaterialCommunityIcons name="close" size={22} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>
            <ScrollView contentContainerStyle={styles.sheetBody}>
              {filterOpts.rooms.map((r) => (
                <TouchableOpacity
                  key={String(r.value)}
                  onPress={() => {
                    setExtraRoomPickerOpen(false);
                    setSourceChoiceTarget({
                      mode: 'extra',
                      roomId: r.value,
                      roomName: r.label,
                    });
                  }}
                  style={[
                    styles.roomPickRow,
                    { backgroundColor: colors.card, borderColor: colors.border },
                  ]}
                  activeOpacity={0.75}
                >
                  <Text style={[styles.choiceTitle, { color: colors.text }]}>{r.label}</Text>
                  <MaterialCommunityIcons name="chevron-right" size={20} color={colors.textTertiary} />
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Extra Furniture Item Master Search Modal (shared Web-parity MasterPicker) */}
      <ItemMasterPickerModal
        visible={extraMasterSearch.open}
        title={`Add Extra · ${extraMasterSearch.roomName || 'Room'}`}
        canCreateMaster={canCreateMaster}
        onClose={() => setExtraMasterSearch((s) => ({ ...s, open: false }))}
        onPick={(m) => {
          const targetRoomId = extraMasterSearch.roomId;
          setExtraMasterSearch((s) => ({ ...s, open: false }));
          if (targetRoomId && m) handleAddExtraMaster(targetRoomId, m);
        }}
      />

      {/* Photo Match Modal for Add / Replace / Extra in Match Screen */}
      <WorkspacePhotoModal
        visible={Boolean(photoModalTarget)}
        onClose={() => setPhotoModalTarget(null)}
        requirementName={photoModalTarget?.group?.Kind || ''}
        extra={photoModalTarget?.mode === 'extra'}
        itemOnly={true}
        onPickMaster={(item) => {
          const tTarget = photoModalTarget;
          setPhotoModalTarget(null);
          if (!tTarget || !item?.ItemId) return;
          if (tTarget.mode === 'extra' && tTarget.roomId) {
            handleAddExtraMaster(tTarget.roomId, item);
          } else if (tTarget.mode === 'replace' && tTarget.group && tTarget.oldOption) {
            handleReplaceWithItem(tTarget.group, tTarget.oldOption, item);
          } else if (tTarget.group) {
            handleAddFromPhoto(tTarget.group, item);
          }
        }}
        onAddToMaster={
          canCreateMaster
            ? (photoDraft) => {
                const tTarget = photoModalTarget;
                const sz = photoDraft?.size || {};
                const round = Boolean(sz.DiameterMm && !sz.LengthMm);
                const L = sz.DiameterMm || sz.LengthMm || '';
                const W = round ? sz.DiameterMm : sz.WidthMm || '';
                const H = sz.HeightMm || '';
                const cbId = `boq_match_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
                setPhotoModalTarget(null);
                masterCreatedHandlerRef.current = async (created, savedTarget) => {
                  if (!savedTarget || !created?.ItemId) return;
                  if (savedTarget.mode === 'extra' && savedTarget.roomId) {
                    await handleAddExtraMaster(savedTarget.roomId, created);
                  } else if (savedTarget.mode === 'replace' && savedTarget.group && savedTarget.oldOption) {
                    await handleReplaceWithItem(savedTarget.group, savedTarget.oldOption, created);
                  } else if (savedTarget.group) {
                    await handleAddFromPhoto(savedTarget.group, created);
                  }
                };
                pendingMasterTargetRef.current = { callbackId: cbId, target: tTarget };
                navigation?.navigate?.('BOQItemForm', {
                  initialDraft: {
                    ItemName: photoDraft?.name || tTarget?.group?.Kind || '',
                    DimensionLength: L ? String(Math.round(L)) : '',
                    DimensionWidth: W ? String(Math.round(W)) : '',
                    DimensionHeight: H ? String(Math.round(H)) : '',
                    ImageUrl: photoDraft?.imageUrl || '',
                  },
                  callbackId: cbId,
                });
              }
            : null
        }
      />

      <BOQColorPickerModal
        visible={Boolean(colorTarget)}
        factoryId={colorTarget?.option?.FactoryId || null}
        itemName={colorTarget?.option?.Name || ''}
        colorId={colorTarget?.option?.ColorId ?? null}
        onSelect={(cId, cName) => {
          if (colorTarget) handleSetColor(colorTarget.group, colorTarget.option, cId, cName);
        }}
        onClose={() => setColorTarget(null)}
      />

      <CanvasPaintOutBridge />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  flex1: { flex: 1 },
  colorChip: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    borderWidth: 1,
    maxWidth: '100%',
  },
  colorChipText: {
    fontSize: 11.5,
    fontWeight: '600',
    flexShrink: 1,
  },
  askCadBackdrop: {
    flex: 1,
    justifyContent: 'center',
    padding: 20,
    backgroundColor: 'rgba(15, 23, 42, 0.5)',
  },
  askCadCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 16,
    gap: 12,
  },
  askCadHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  askCadTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  askCadBody: {
    fontSize: 13,
    lineHeight: 19,
  },
  askCadActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 4,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingBottom: 10,
    borderBottomWidth: 1,
    gap: 6,
  },
  headerIconBtn: {
    width: 34,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitleCol: {
    flex: 1,
    minWidth: 0,
  },
  headerTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  headerTitle: {
    fontSize: 15,
    fontWeight: '700',
    flexShrink: 1,
  },
  headerSub: {
    fontSize: 11,
    marginTop: 1,
  },
  statusBadge: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
    flexShrink: 0,
  },
  statusBadgeText: {
    fontSize: 10,
    fontWeight: '700',
  },
  planHeaderBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
  },
  planHeaderBtnText: {
    fontSize: 12,
    fontWeight: '700',
  },
  topStrip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderBottomWidth: 1,
    gap: 8,
  },
  floorTabsRow: {
    gap: 6,
  },
  floorTab: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
  },
  floorTabText: {
    fontSize: 12.5,
    fontWeight: '600',
  },
  filtersRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  filterDropdownCol: {
    flex: 1,
    maxWidth: 220,
    minWidth: 0,
  },
  switcherTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  switcherWrapCompact: {
    flex: 1,
    maxWidth: 240,
  },
  tabsHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  rightControlsCluster: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 0,
  },
  filterIconBtn: {
    width: 36,
    height: 36,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  filterBadge: {
    position: 'absolute',
    top: -4,
    right: -4,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    paddingHorizontal: 3,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterBadgeText: {
    fontSize: 9.5,
    fontWeight: '800',
  },
  filterSheetBody: {
    padding: 16,
  },
  filterSheetActions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 4,
  },
  banner: {
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  bannerText: {
    fontSize: 12,
    fontWeight: '600',
    lineHeight: 17,
  },
  listContent: {
    padding: 12,
    gap: 10,
    paddingBottom: 20,
  },
  card: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 11,
    gap: 9,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  numBadge: {
    minWidth: 24,
    height: 24,
    paddingHorizontal: 5,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  numText: {
    fontSize: 11,
    fontWeight: '700',
  },
  cardHeaderTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  furnTitle: {
    fontSize: 13.5,
    fontWeight: '700',
    flexShrink: 1,
  },
  roomChipText: {
    fontSize: 12,
    flexShrink: 1,
  },
  reqSub: {
    fontSize: 11.5,
    marginTop: 1,
  },
  statusSlot: {
    flexShrink: 0,
  },
  pill: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  pillText: {
    fontSize: 10.5,
    fontWeight: '700',
  },
  emptyItemBox: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 9,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  emptyItemText: {
    flex: 1,
    fontSize: 12,
  },
  itemBody: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 9,
  },
  thumbCol: {
    width: 72,
    gap: 5,
  },
  thumbWrap: {
    width: 72,
    height: 58,
    borderRadius: 8,
    borderWidth: 1,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  thumbImg: {
    width: 72,
    height: 58,
  },
  addMoreBtn: {
    borderWidth: 1,
    borderRadius: 6,
    paddingVertical: 3,
    paddingHorizontal: 4,
    alignItems: 'center',
  },
  addMoreText: {
    fontSize: 10.5,
    fontWeight: '600',
  },
  itemNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 5,
  },
  itemName: {
    fontSize: 13.5,
    fontWeight: '700',
  },
  itemMeta: {
    fontSize: 11.5,
    marginTop: 1,
  },
  fitLine: {
    fontSize: 11.5,
    marginTop: 2,
    fontWeight: '500',
  },
  priceStrip: {
    flexDirection: 'row',
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 8,
    gap: 6,
  },
  priceCol: {
    flex: 1,
  },
  priceLabel: {
    fontSize: 9.5,
    fontWeight: '600',
    letterSpacing: 0.3,
  },
  priceVal: {
    fontSize: 12,
    marginTop: 1,
  },
  priceValBold: {
    fontSize: 12.5,
    fontWeight: '700',
    marginTop: 1,
  },
  actionBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 8,
    gap: 6,
    rowGap: 8,
  },
  qtyGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    flexShrink: 1,
    gap: 5,
  },
  stepBtn: {
    width: 26,
    height: 26,
    borderRadius: 6,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  qtyVal: {
    minWidth: 20,
    textAlign: 'center',
    fontSize: 13,
    fontWeight: '700',
  },
  totalPriceText: {
    fontSize: 13,
    fontWeight: '700',
    marginLeft: 3,
  },
  rowActions: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    flexWrap: 'wrap',
    flexShrink: 1,
    marginLeft: 'auto',
    gap: 6,
  },
  iconActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 7,
    paddingVertical: 5,
    borderRadius: 7,
    borderWidth: 1,
  },
  actionBtnText: {
    fontSize: 11.5,
    fontWeight: '700',
  },
  delIconBtn: {
    padding: 4,
  },
  stickyFooter: {
    borderTopWidth: 1,
    paddingHorizontal: 14,
    paddingTop: 8,
    gap: 8,
  },
  detailsTrigger: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingVertical: 4,
  },
  detailsLabel: {
    fontSize: 13,
    fontWeight: '700',
  },
  centerBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 28,
    gap: 10,
  },
  emptyText: {
    fontSize: 13,
    textAlign: 'center',
  },
  menuBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.2)',
  },
  menuCard: {
    position: 'absolute',
    right: 12,
    width: 205,
    borderRadius: 12,
    borderWidth: 1,
    elevation: 8,
    shadowOpacity: 0.16,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    overflow: 'hidden',
  },
  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  menuItemText: {
    fontSize: 13.5,
    fontWeight: '600',
  },
  sheetBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'flex-end',
  },
  sheetCard: {
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderTopWidth: 1,
    maxHeight: '78%',
  },
  sheetHandle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    alignSelf: 'center',
    marginTop: 10,
    marginBottom: 4,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
  },
  sheetTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  sheetBody: {
    padding: 14,
  },
  kpiGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  kpiCell: {
    width: '48%',
    borderWidth: 1,
    borderRadius: 10,
    padding: 10,
  },
  kpiLabel: {
    fontSize: 10.5,
    fontWeight: '600',
    marginBottom: 3,
  },
  kpiVal: {
    fontSize: 15,
    fontWeight: '700',
  },
  zoomBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.85)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  zoomImg: {
    width: '100%',
    height: '75%',
    borderRadius: 12,
  },
  switcherWrap: {
    flexDirection: 'row',
    borderRadius: 10,
    padding: 3,
    gap: 4,
  },
  switcherBtn: {
    flex: 1,
    paddingVertical: 7,
    borderRadius: 8,
    alignItems: 'center',
  },
  switcherText: {
    fontSize: 13,
    fontWeight: '700',
  },
  useAllBtn: {
    paddingHorizontal: 7,
    paddingVertical: 4,
    borderRadius: 6,
    borderWidth: 1,
  },
  useAllBtnText: {
    fontSize: 11,
    fontWeight: '700',
  },
  extraFilterBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    height: 36,
    paddingHorizontal: 10,
    borderRadius: 8,
    borderWidth: 1,
    flexShrink: 0,
  },
  extraFilterBtnText: {
    fontSize: 12,
    fontWeight: '700',
  },
  choiceOptionCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
  },
  choiceTitle: {
    fontSize: 14,
    fontWeight: '700',
  },
  choiceSub: {
    fontSize: 12,
    marginTop: 2,
  },
  roomPickRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    borderWidth: 1,
    borderRadius: 10,
    padding: 12,
    marginBottom: 8,
  },
});
