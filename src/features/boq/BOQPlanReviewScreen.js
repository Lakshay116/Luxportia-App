import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  RefreshControl,
  Modal,
  Pressable,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useIsFocused } from '@react-navigation/native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import * as DocumentPicker from 'expo-document-picker';
import { useAppTheme } from '../../theme/ThemeContext';
import { AppButton, AppTextInput, showToast, showConfirm } from '../../common/components';
import layoutPlanService, { decodeFileName } from '../../api/layoutPlanService';
import { authService } from '../../api/authService';
import PlanTermsModal from './PlanTermsModal';
import PlanInteractiveMap from './PlanInteractiveMap';
import BOQPlanMatchScreen from './BOQPlanMatchScreen';
import BOQWorkspaceScreen from './BOQWorkspaceScreen';
import {
  STATUS_META,
  formatIndian,
  percentText,
  sizeLabel,
  cadSuggestion,
} from './boqReviewUtils';

export default function BOQPlanReviewScreen({ route, navigation }) {
  const { planId, projectName: initialProjectName } = route.params || {};
  const { colors, typography } = useAppTheme();
  const insets = useSafeAreaInsets();
  const isFocused = useIsFocused();
  const cancelledRef = useRef(false);

  const [plan, setPlan] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const [catalogNames, setCatalogNames] = useState([]);
  const [cadMap, setCadMap] = useState({});
  const [confirming, setConfirming] = useState(false);
  const [sheetId, setSheetId] = useState(null);
  const [activeTab, setActiveTab] = useState('list'); // 'list' | 'map'
  const [selectedId, setSelectedId] = useState(null);

  // Menus & Modals
  const menuBtnRef = useRef(null);
  const [menuTop, setMenuTop] = useState(56);
  const [menuOpen, setMenuOpen] = useState(false);
  const [detailsSheetOpen, setDetailsSheetOpen] = useState(false);
  const [termsOpen, setTermsOpen] = useState(false);
  const [linkingProgress, setLinkingProgress] = useState('');
  const [downloadingList, setDownloadingList] = useState(false);

  // Add-by-clicking state on the map
  const [picking, setPicking] = useState(false);
  const [pickedSpot, setPickedSpot] = useState(null);
  const [currentUser, setCurrentUser] = useState(null);
  const [chooseMethodOpen, setChooseMethodOpen] = useState(false);
  const [renamingRoom, setRenamingRoom] = useState(null); // { group, name }
  const [savingRoomName, setSavingRoomName] = useState(false);
  const [manualView, setManualView] = useState('layout'); // 'layout' | 'list'
  const [manualFocus, setManualFocus] = useState(null);
  const [askCadManual, setAskCadManual] = useState(null); // { focus } | null
  const [attachingCadManual, setAttachingCadManual] = useState(false);
  const askedCadRef = useRef(false);
  const reopeningRef = useRef(false);

  useEffect(() => {
    authService.getCurrentUser().then(setCurrentUser).catch(() => { });
  }, []);

  useEffect(() => {
    cancelledRef.current = false;
    return () => {
      cancelledRef.current = true;
    };
  }, []);

  const loadPlan = useCallback(
    async (silent = false) => {
      if (!planId) return;
      if (!silent) setLoading(true);
      setError('');
      try {
        const p = await layoutPlanService.getById(planId);
        if (!cancelledRef.current) setPlan(p);
      } catch (err) {
        const msg = err?.response?.data?.message || err?.message || 'Could not load this plan';
        if (!cancelledRef.current) setError(msg);
      } finally {
        if (!cancelledRef.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [planId]
  );

  // Reload whenever screen gains focus (e.g., returning from full-screen Add/Edit Item screen)
  useEffect(() => {
    if (isFocused) {
      setPickedSpot(null);
      loadPlan(Boolean(plan));
    }
  }, [isFocused]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    layoutPlanService
      .catalogNames()
      .then((list) => {
        if (!cancelledRef.current) setCatalogNames(list);
      })
      .catch(() => { });
  }, []);

  useEffect(() => {
    if (!planId || !plan) return;
    layoutPlanService
      .cadPieces(planId)
      .then((res) => {
        if (!cancelledRef.current) setCadMap(res || {});
      })
      .catch(() => { });
  }, [planId, plan?.Status]);

  useEffect(() => {
    if (!isFocused || plan?.Status !== 'Analyzing') return undefined;
    const timer = setInterval(() => loadPlan(true), 4000);
    return () => clearInterval(timer);
  }, [isFocused, plan?.Status, loadPlan]);

  useEffect(() => {
    if (!plan || askedCadRef.current) return;
    if (
      plan.Status === 'Matching' &&
      plan.SelectionMode === 'manual' &&
      plan.FileType === 'pdf' &&
      !plan.CadFile
    ) {
      askedCadRef.current = true;
      setAskCadManual({ focus: null });
    }
  }, [plan]);

  const editable = plan?.Status === 'ReviewList';
  const roomNameMap = useMemo(
    () => new Map((plan?.Rooms || []).map((r) => [r.LayoutRoomId, r.Name])),
    [plan?.Rooms]
  );
  const includedLines = useMemo(
    () => (plan?.Lines || []).filter((l) => l.IsIncluded),
    [plan?.Lines]
  );
  const sheets = useMemo(() => plan?.Sheets || [], [plan?.Sheets]);
  const activeSheet = useMemo(
    () => sheets.find((s) => s.LayoutSheetId === sheetId) || sheets[0] || null,
    [sheets, sheetId]
  );

  const onActiveSheet = useCallback(
    (l) => !activeSheet || l.LayoutSheetId === activeSheet.LayoutSheetId || l.LayoutSheetId === null,
    [activeSheet]
  );

  const excludedLines = useMemo(
    () => (plan?.Lines || []).filter((l) => !l.IsIncluded && onActiveSheet(l)),
    [plan?.Lines, onActiveSheet]
  );

  const numberOf = useMemo(() => {
    const count = {};
    return new Map(
      includedLines.map((l) => {
        const k = String(l.LayoutSheetId);
        count[k] = (count[k] || 0) + 1;
        return [l.LayoutLineId, count[k]];
      })
    );
  }, [includedLines]);

  const roomGroups = useMemo(() => {
    const byRoom = new Map();
    includedLines.forEach((l) => {
      const k = l.LayoutRoomId === null ? `none-${l.LayoutSheetId}` : String(l.LayoutRoomId);
      if (!byRoom.has(k)) {
        byRoom.set(k, {
          key: k,
          sheetId: l.LayoutSheetId,
          roomId: l.LayoutRoomId,
          name:
            l.LayoutRoomId === null
              ? 'Other items'
              : roomNameMap.get(l.LayoutRoomId) || 'Room',
          lines: [],
        });
      }
      byRoom.get(k).lines.push(l);
    });
    return [...byRoom.values()].map((g) => ({
      ...g,
      pieces: g.lines.reduce((sum, l) => sum + (Number(l.Quantity) || 0), 0),
    }));
  }, [includedLines, roomNameMap]);

  const shownGroups = useMemo(
    () =>
      roomGroups.filter(
        (g) => !activeSheet || g.sheetId === activeSheet.LayoutSheetId || g.sheetId === null
      ),
    [roomGroups, activeSheet]
  );
  const shownLines = useMemo(
    () => includedLines.filter(onActiveSheet),
    [includedLines, onActiveSheet]
  );

  const runAction = async (fn, okMessage) => {
    try {
      await fn();
      if (okMessage) showToast.success(okMessage);
      await loadPlan(true);
    } catch (err) {
      showToast.error(err?.response?.data?.message || err?.message || 'Action failed');
    }
  };

  const roomsOfSheet = useMemo(
    () =>
      (plan?.Rooms || []).filter(
        (r) => !activeSheet || r.LayoutSheetId === activeSheet.LayoutSheetId
      ),
    [plan?.Rooms, activeSheet]
  );

  const activeSheetLabel =
    sheets.length > 1 && activeSheet ? activeSheet.Title || `page ${activeSheet.PageNo}` : '';

  const openAddItem = () => {
    navigation?.navigate?.('BOQPlanLineForm', {
      planId: plan.LayoutPlanId,
      mode: 'add',
      initialDraft: {
        Label: '',
        CatalogNames: [],
        SizeText: '',
        Quantity: 1,
        Shape: null,
        LayoutRoomId: roomsOfSheet[0]?.LayoutRoomId ?? null,
      },
      roomChoices: roomsOfSheet,
      sheetLabel: activeSheetLabel,
      activeSheetId: activeSheet?.LayoutSheetId || null,
      catalogNames,
    });
  };

  const openEditItem = (line, mode = 'edit') => {
    const choices = (plan?.Rooms || []).filter(
      (r) => line.LayoutSheetId == null || r.LayoutSheetId === line.LayoutSheetId
    );
    navigation?.navigate?.('BOQPlanLineForm', {
      planId: plan.LayoutPlanId,
      mode,
      line,
      initialDraft: {
        Label: line.Label || '',
        CatalogNames: line.CatalogNames || [],
        SizeText: line.SizeText || '',
        Quantity: line.Quantity || 1,
        Shape: line.Shape || null,
        LayoutRoomId: line.LayoutRoomId ?? null,
      },
      roomChoices: choices,
      sheetLabel: '',
      activeSheetId: activeSheet?.LayoutSheetId || null,
      catalogNames,
    });
  };

  // Add by clicking on map -> opens full-screen Add Item screen pre-filled
  const handlePickSpot = async (x, y) => {
    setPickedSpot({ x, y });
    setPicking(false);
    showToast.info('Looking at what is there...');
    try {
      const found = await layoutPlanService.identifyAt({
        LayoutPlanId: plan.LayoutPlanId,
        ...(activeSheet ? { LayoutSheetId: activeSheet.LayoutSheetId } : {}),
        X: x,
        Y: y,
      });
      const sameName = catalogNames.find(
        (n) => String(n.Name || '').toLowerCase() === String(found?.Label || '').toLowerCase()
      );
      if (found && !found.IsFurniture) {
        showToast.warning(
          `This looks like "${found.Label}", which is not furniture. You can still add it.`
        );
      }
      navigation?.navigate?.('BOQPlanLineForm', {
        planId: plan.LayoutPlanId,
        mode: 'add',
        initialDraft: {
          Label: found?.Label || '',
          CatalogNames: sameName ? [sameName.Name] : [],
          SizeText: '',
          Quantity: found?.Quantity || 1,
          Shape: null,
          LayoutRoomId: roomsOfSheet.some((r) => r.LayoutRoomId === found?.LayoutRoomId)
            ? found.LayoutRoomId
            : roomsOfSheet[0]?.LayoutRoomId ?? null,
          MarkerX: x,
          MarkerY: y,
        },
        roomChoices: roomsOfSheet,
        sheetLabel: activeSheetLabel,
        activeSheetId: activeSheet?.LayoutSheetId || null,
        catalogNames,
      });
    } catch (err) {
      setPickedSpot(null);
      showToast.error(
        err?.response?.data?.message ||
        err?.message ||
        'Could not tell what is there. Try again, or use Add item.'
      );
    }
  };

  const handleMoveLine = async (line, x, y) => {
    try {
      const moved = await layoutPlanService.updateLine(line.LayoutLineId, {
        MarkerX: x,
        MarkerY: y,
      });
      if (moved?.LayoutRoomId !== line.LayoutRoomId) {
        showToast.success(
          `${line.Label} moved to ${roomNameMap.get(moved.LayoutRoomId) || 'another room'}`
        );
      }
      await loadPlan(true);
    } catch (err) {
      showToast.error(err?.response?.data?.message || err?.message || 'Could not move it');
    }
  };

  const handleRelink = async () => {
    setMenuOpen(false);
    if (linkingProgress) return;
    setLinkingProgress('Starting');
    try {
      await layoutPlanService.relink(plan.LayoutPlanId, {
        onProgress: (txt) => !cancelledRef.current && setLinkingProgress(txt || 'Working'),
        isCancelled: () => cancelledRef.current,
      });
      if (!cancelledRef.current) {
        showToast.success('Done. Check which Item Master items each piece can be bought as.');
        await loadPlan(true);
      }
    } catch (err) {
      if (!cancelledRef.current) {
        showToast.error(
          err?.response?.data?.message ||
            err?.message ||
            'Could not match the furniture to the Item Master again'
        );
      }
    } finally {
      if (!cancelledRef.current) setLinkingProgress('');
    }
  };

  const handleDownloadList = async () => {
    setMenuOpen(false);
    if (downloadingList || !includedLines.length) return;
    setDownloadingList(true);
    try {
      await layoutPlanService.downloadListExcel(plan.LayoutPlanId, plan.ProjectName);
    } catch (err) {
      showToast.error(err?.message || 'Could not download list');
    } finally {
      setDownloadingList(false);
    }
  };

  const handleConfirmList = () => {
    if (confirming || !includedLines.length) return;
    setChooseMethodOpen(true);
  };

  const handleConfirmWithMethod = async (mode) => {
    if (confirming || !includedLines.length) return;
    setConfirming(true);
    try {
      await layoutPlanService.confirmList(plan.LayoutPlanId, mode);
      setChooseMethodOpen(false);
      askedCadRef.current = false;
      setManualView(mode === 'manual' ? 'layout' : 'list');
      showToast.success(
        mode === 'manual'
          ? 'List confirmed. Choose a floor and a room on the plan, or switch to the List.'
          : 'List confirmed. Now choose items from the catalog.'
      );
      await loadPlan(true);
    } catch (err) {
      showToast.error(err?.response?.data?.message || err?.message || 'Could not confirm list');
    } finally {
      if (!cancelledRef.current) setConfirming(false);
    }
  };

  const handleSaveRoomName = async () => {
    const clean = String(renamingRoom?.name || '').replace(/\s+/g, ' ').trim();
    if (!clean || savingRoomName) return;
    setSavingRoomName(true);
    try {
      const grp = renamingRoom.group;
      if (grp.roomId === null) {
        await layoutPlanService.nameLooseRoom(plan.LayoutPlanId, grp.sheetId, clean);
      } else {
        await layoutPlanService.renameRoom(grp.roomId, clean);
      }
      showToast.success(`The room is now called ${clean}`);
      setRenamingRoom(null);
      await loadPlan(true);
    } catch (err) {
      showToast.error(err?.response?.data?.message || err?.message || 'Could not rename room');
    } finally {
      setSavingRoomName(false);
    }
  };

  const handleDeletePlan = () => {
    if (!plan?.LayoutPlanId) return;
    setMenuOpen(false);
    showConfirm({
      title: 'Delete BOQ',
      message: 'Delete this BOQ? It will leave the list.',
      confirmText: 'Delete',
      destructive: true,
      onConfirm: async () => {
        try {
          await layoutPlanService.deletePlan(plan.LayoutPlanId);
          showToast.success('BOQ deleted');
          navigation?.goBack?.();
        } catch (err) {
          showToast.error(err?.response?.data?.message || err?.message || 'Could not delete BOQ');
        }
      },
    });
  };

  const handleBackToCheckList = async () => {
    if (reopeningRef.current || !plan?.LayoutPlanId) return;
    reopeningRef.current = true;
    try {
      await layoutPlanService.reopen(plan.LayoutPlanId);
      showToast.success('The list is open for editing again');
      setManualView('layout');
      await loadPlan(true);
    } catch (err) {
      showToast.error(err?.response?.data?.message || err?.message || 'Could not reopen check list');
    } finally {
      reopeningRef.current = false;
    }
  };

  const handleAttachCadForManual = async () => {
    if (attachingCadManual || !plan?.LayoutPlanId) return;
    try {
      const pick = await DocumentPicker.getDocumentAsync({
        type: '*/*',
        copyToCacheDirectory: true,
        multiple: false,
      });
      if (pick.canceled || !pick.assets?.length) return;
      const asset = pick.assets[0];
      const fname = asset.name || '';
      if (!/\.dxf$/i.test(fname)) {
        showToast.error(
          /\.dwg$/i.test(fname)
            ? 'This is a DWG file. Save it as DXF first (in AutoCAD: Save As, then DXF).'
            : 'The CAD file must be a DXF.'
        );
        return;
      }
      setAttachingCadManual(true);
      await layoutPlanService.attachCad(plan.LayoutPlanId, asset);
      showToast.success('The DXF file is attached to the plan.');
      const focusTarget = askCadManual?.focus || null;
      setAskCadManual(null);
      await loadPlan(true);
      if (focusTarget) {
        navigation?.navigate?.('BOQWorkspace', {
          planId: plan.LayoutPlanId,
          plan,
          focus: focusTarget,
          manual: true,
        });
      } else {
        setManualView('layout');
      }
    } catch (err) {
      showToast.error(err?.response?.data?.message || err?.message || 'Could not attach DXF');
    } finally {
      setAttachingCadManual(false);
    }
  };

  const getToneColors = (tone) => {
    switch (tone) {
      case 'info':
        return { bg: colors.infoLight, fg: colors.info };
      case 'warning':
        return { bg: colors.warningLight, fg: colors.warning };
      case 'primary':
        return { bg: colors.primaryLight, fg: colors.primary };
      case 'success':
        return { bg: colors.successLight, fg: colors.success };
      case 'error':
        return { bg: colors.errorLight, fg: colors.error };
      default:
        return { bg: colors.surfaceSecondary, fg: colors.textSecondary };
    }
  };

  const statusInfo = STATUS_META[plan?.Status] || { label: plan?.Status || '—', tone: 'default' };
  const statusPalette = getToneColors(statusInfo.tone);

  const kpis = useMemo(
    () => [
      // { label: 'Item Types', value: String(plan?.Summary?.Lines ?? 0) },s
      { label: 'Total Pieces', value: String(plan?.Summary?.Pieces ?? 0) },
      { label: 'Total Rooms', value: String(roomGroups.length) },
      ...(plan?.BudgetAmount != null
        ? [{ label: 'Your Budget', value: `₹ ${formatIndian(plan.BudgetAmount)}` }]
        : []),
      { label: 'Service Charge', value: percentText(plan?.ServiceChargePercent) },
      { label: 'Logistics Charge', value: percentText(plan?.LogisticsPercent) },
      {
        label: 'Conversion Rate',
        value: plan?.ConversionRate ? `1 ¥ = ₹${Number(plan.ConversionRate)}` : 'Not decided',
      },
      ...(plan?.FurnitureBudget != null
        ? [{ label: 'Furniture Budget', value: `₹ ${formatIndian(plan.FurnitureBudget)}` }]
        : []),
    ],
    [plan, roomGroups.length]
  );

  // Unified Detail Header (matches other Mobile detail screens)
  const renderHeader = () => (
    <View
      style={[
        styles.detailHeader,
        {
          backgroundColor: colors.surface,
          borderBottomColor: colors.border,
          paddingTop: Math.max(insets.top, 12) + 4,
        },
      ]}
    >
      <TouchableOpacity
        onPress={() => navigation?.goBack?.()}
        style={styles.headerIconBtn}
        activeOpacity={0.7}
      >
        <MaterialCommunityIcons name="arrow-left" size={22} color={colors.text} />
      </TouchableOpacity>

      <View style={styles.headerCenter}>
        <View style={styles.headerTitleRow}>
          <Text
            style={[
              styles.headerTitle,
              { color: colors.text, fontFamily: typography?.bold },
            ]}
            numberOfLines={1}
          >
            {plan?.ProjectName || initialProjectName || 'Plan Review'}
          </Text>
          {plan?.Status && (
            <View style={[styles.statusBadge, { backgroundColor: statusPalette.bg }]}>
              <Text style={[styles.statusText, { color: statusPalette.fg }]}>
                {statusInfo.label}
              </Text>
            </View>
          )}
        </View>
        {plan?.FileName ? (
          <Text
            style={[styles.headerFileSub, { color: colors.textSecondary }]}
            numberOfLines={1}
          >
            {decodeFileName(plan.FileName)}
          </Text>
        ) : null}
      </View>

      {editable && (
        <View style={styles.headerRight}>
          <TouchableOpacity
            onPress={openAddItem}
            style={[
              styles.headerActionBtn,
              { backgroundColor: colors.primaryLight, borderColor: colors.primary },
            ]}
            activeOpacity={0.75}
          >
            <MaterialCommunityIcons name="plus" size={19} color={colors.primary} />
          </TouchableOpacity>

          <TouchableOpacity
            ref={menuBtnRef}
            onPress={() => {
              if (menuBtnRef.current?.measureInWindow) {
                menuBtnRef.current.measureInWindow((_x, y, _w, h) => {
                  if (typeof y === 'number' && !Number.isNaN(y)) {
                    setMenuTop(y + (h || 36) + 4);
                  }
                  setMenuOpen(true);
                });
              } else {
                setMenuTop(Math.max(insets.top, 12) + 46);
                setMenuOpen(true);
              }
            }}
            style={styles.headerIconBtn}
            activeOpacity={0.7}
          >
            <MaterialCommunityIcons name="dots-vertical" size={22} color={colors.text} />
          </TouchableOpacity>
        </View>
      )}
    </View>
  );

  if (loading && !plan) {
    return (
      <View style={[styles.root, { backgroundColor: colors.background }]}>
        {renderHeader()}
        <View style={styles.centerBox}>
          <ActivityIndicator size="large" color={colors.primary} />
          <Text style={[styles.emptyText, { color: colors.textSecondary }]}>Loading plan...</Text>
        </View>
      </View>
    );
  }

  if (error && !plan) {
    return (
      <View style={[styles.root, { backgroundColor: colors.background }]}>
        {renderHeader()}
        <View style={styles.centerBox}>
          <Text style={[styles.emptyText, { color: colors.error }]}>{error}</Text>
          <AppButton title="Retry" variant="primary" onPress={() => loadPlan(false)} />
        </View>
      </View>
    );
  }

  if (plan && ['Matching', 'BoqReady', 'Converted'].includes(plan.Status)) {
    const byHand = plan.SelectionMode === 'manual';
    const layoutShown =
      byHand && plan.Status === 'Matching' && manualView === 'layout' && Boolean(plan.CadFile);

    const openManualWorkspace = (focus = null, replace = true) => {
      if (plan.FileType !== 'pdf') {
        showToast.info(
          'Manual selection needs a PDF plan with its DXF file. This plan is a picture.'
        );
        return;
      }
      if (!plan.CadFile) {
        setAskCadManual({ focus });
        return;
      }
      if (replace) {
        setManualFocus(focus || null);
        setManualView('layout');
      } else {
        navigation?.navigate?.('BOQWorkspace', {
          planId: plan.LayoutPlanId,
          plan,
          focus,
          manual: byHand,
        });
      }
    };

    return (
      <View style={styles.flex1}>
        {layoutShown ? (
          <BOQWorkspaceScreen
            route={{
              params: {
                planId: plan.LayoutPlanId,
                plan,
                focus: manualFocus,
                manual: true,
              },
            }}
            navigation={navigation}
            switcherValue="layout"
            onSwitchView={(v) => {
              if (v === 'list') {
                setManualFocus(null);
                setManualView('list');
              } else {
                openManualWorkspace(null, true);
              }
            }}
            onBackOverride={() => navigation?.goBack?.()}
            onChangeList={plan.Status === 'Matching' ? handleBackToCheckList : null}
            onPlanChanged={() => loadPlan(true)}
            onDeletePlan={handleDeletePlan}
          />
        ) : (
          <BOQPlanMatchScreen
            plan={plan}
            user={currentUser}
            navigation={navigation}
            byHand={byHand}
            switcherValue={byHand && plan.Status === 'Matching' ? 'list' : null}
            onSwitchView={(v) => (v === 'layout' ? openManualWorkspace(null, true) : setManualView('list'))}
            onVisualizeInLayout={byHand && plan.Status === 'Matching' ? (focus) => openManualWorkspace(focus, true) : null}
            onBackToCheckList={plan.Status === 'Matching' ? handleBackToCheckList : null}
            onPlanChanged={() => loadPlan(true)}
            onBackToPlans={() => navigation?.goBack?.()}
            onDeletePlan={handleDeletePlan}
          />
        )}

        {/* Ask DXF Modal for Manual Selection when Plan PDF has no DXF */}
        <Modal
          visible={Boolean(askCadManual)}
          transparent
          statusBarTranslucent
          animationType="fade"
          onRequestClose={() => !attachingCadManual && setAskCadManual(null)}
        >
          <View style={[styles.centerModalBackdrop, { backgroundColor: colors.backdrop }]}>
            <View
              style={[
                styles.centerModalCard,
                { backgroundColor: colors.surface, borderColor: colors.border },
              ]}
            >
              <Text style={[styles.sheetTitle, { color: colors.text }]}>Add the DXF file</Text>
              <Text style={[styles.modalHintText, { color: colors.textSecondary }]}>
                Add the DXF file to visualize the plan. Without it the system cannot get the scale
                of the plan.
              </Text>
              <View style={styles.modalActionsRow}>
                <AppButton
                  title="Cancel"
                  variant="outline"
                  disabled={attachingCadManual}
                  onPress={() => {
                    setAskCadManual(null);
                    setManualView('list');
                  }}
                  style={styles.flex1}
                />
                <AppButton
                  title="Add the DXF file"
                  variant="primary"
                  loading={attachingCadManual}
                  disabled={attachingCadManual}
                  onPress={handleAttachCadForManual}
                  style={styles.flex1}
                />
              </View>
            </View>
          </View>
        </Modal>
      </View>
    );
  }

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      {/* 1. Single Unified Detail Header */}
      {renderHeader()}

      {/* 2. Ultra-Clean Top Strip: Floor Tabs + Furniture List | Floor Plan Map */}
      <View
        style={[
          styles.topControls,
          { backgroundColor: colors.surface, borderBottomColor: colors.border },
        ]}
      >
        {sheets.length > 1 && (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.sheetTabsRow}
          >
            {sheets.map((sh) => {
              const isAct = activeSheet?.LayoutSheetId === sh.LayoutSheetId;
              return (
                <TouchableOpacity
                  key={sh.LayoutSheetId}
                  onPress={() => {
                    setSheetId(sh.LayoutSheetId);
                    setSelectedId(null);
                  }}
                  activeOpacity={0.75}
                  style={[
                    styles.sheetTab,
                    {
                      backgroundColor: isAct ? colors.primary : colors.surfaceSecondary,
                      borderColor: isAct ? colors.primary : colors.border,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.sheetTabTitle,
                      { color: isAct ? colors.activeNavText : colors.text },
                    ]}
                  >
                    {sh.Title || `Page ${sh.PageNo}`}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        )}

        <View style={[styles.segmentedWrap, { backgroundColor: colors.surfaceSecondary }]}>
          <TouchableOpacity
            onPress={() => setActiveTab('list')}
            activeOpacity={0.8}
            style={[
              styles.segBtn,
              activeTab === 'list' && {
                backgroundColor: colors.surface,
                borderColor: colors.border,
                borderWidth: 1,
              },
            ]}
          >
            <Text
              style={[
                styles.segText,
                { color: activeTab === 'list' ? colors.primary : colors.textSecondary },
              ]}
            >
              Item List ({shownLines.length})
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => setActiveTab('map')}
            activeOpacity={0.8}
            style={[
              styles.segBtn,
              activeTab === 'map' && {
                backgroundColor: colors.surface,
                borderColor: colors.border,
                borderWidth: 1,
              },
            ]}
          >
            <Text
              style={[
                styles.segText,
                { color: activeTab === 'map' ? colors.primary : colors.textSecondary },
              ]}
            >
              Floor Plan Map
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Live Relink / Status Alerts */}
      {Boolean(linkingProgress) && (
        <View style={[styles.alertBar, { backgroundColor: colors.infoLight }]}>
          <ActivityIndicator size="small" color={colors.info} />
          <Text style={[styles.alertText, { color: colors.info }]}>
            Re-running catalog match: {linkingProgress}...
          </Text>
        </View>
      )}

      {plan?.Status === 'Analyzing' && (
        <View style={[styles.alertBar, { backgroundColor: colors.infoLight }]}>
          <ActivityIndicator size="small" color={colors.info} />
          <Text style={[styles.alertText, { color: colors.info }]}>
            Reading the plan{plan?.Job?.Progress ? `: ${plan.Job.Progress}` : ''}... Updating live.
          </Text>
        </View>
      )}

      {plan?.Status === 'Failed' && (
        <View style={[styles.alertBar, { backgroundColor: colors.errorLight }]}>
          <Text style={[styles.alertText, { color: colors.error }]}>
            {plan.ErrorMessage || 'The plan could not be read.'}
          </Text>
          <TouchableOpacity
            onPress={() =>
              runAction(
                () => layoutPlanService.reanalyze(plan.LayoutPlanId),
                'Reading the plan again'
              )
            }
          >
            <Text style={[styles.alertAction, { color: colors.error }]}>Try again</Text>
          </TouchableOpacity>
        </View>
      )}

      {editable && Boolean(plan?.ErrorMessage) && (
        <View style={[styles.alertBar, { backgroundColor: colors.warningLight }]}>
          <Text style={[styles.alertText, { color: colors.warning }]}>{plan.ErrorMessage}</Text>
          <TouchableOpacity
            onPress={() =>
              showConfirm({
                title: 'Read the plan again?',
                message:
                  'This reads every page again and replaces the list, including any changes you made.',
                confirmText: 'Read again',
                onConfirm: () =>
                  runAction(
                    () => layoutPlanService.reanalyze(plan.LayoutPlanId),
                    'Reading the plan again'
                  ),
              })
            }
          >
            <Text style={[styles.alertAction, { color: colors.warning }]}>Read again</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* 3. Main Content: Furniture List OR Interactive Floor Plan Map */}
      {activeTab === 'list' ? (
        <ScrollView
          style={styles.flex1}
          contentContainerStyle={styles.listBody}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                setRefreshing(true);
                loadPlan(true);
              }}
              tintColor={colors.primary}
            />
          }
          showsVerticalScrollIndicator={false}
        >
          {shownGroups.length === 0 ? (
            <View
              style={[
                styles.emptyCard,
                { backgroundColor: colors.card, borderColor: colors.border },
              ]}
            >
              <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
                No furniture on the list yet.
              </Text>
            </View>
          ) : (
            shownGroups.map((g) => (
              <View
                key={g.key}
                style={[
                  styles.roomCard,
                  { backgroundColor: colors.card, borderColor: colors.border },
                ]}
              >
                <View style={[styles.roomHeader, { borderBottomColor: colors.border }]}>
                  <View style={styles.flex1}>
                    <Text
                      style={[
                        styles.roomTitle,
                        { color: colors.text, fontFamily: typography?.bold },
                      ]}
                    >
                      {g.name}
                    </Text>
                    <Text style={[styles.roomSub, { color: colors.textSecondary }]}>
                      {g.pieces} piece{g.pieces === 1 ? '' : 's'} on {g.lines.length} item type
                      {g.lines.length === 1 ? '' : 's'}
                    </Text>
                  </View>

                  {editable && (
                    <TouchableOpacity
                      onPress={() =>
                        setRenamingRoom({
                          group: g,
                          name: g.roomId === null ? 'Room' : g.name,
                        })
                      }
                      style={[
                        styles.renameBtn,
                        { backgroundColor: colors.surfaceSecondary, borderColor: colors.border },
                      ]}
                      activeOpacity={0.75}
                    >
                      <MaterialCommunityIcons
                        name="pencil-outline"
                        size={14}
                        color={colors.textSecondary}
                      />
                      <Text style={[styles.renameBtnText, { color: colors.textSecondary }]}>
                        {g.roomId === null ? 'Name this room' : 'Rename'}
                      </Text>
                    </TouchableOpacity>
                  )}
                </View>

                {g.lines.map((l, idx) => {
                  const isSel = l.LayoutLineId === selectedId;
                  const hint = cadSuggestion(l, cadMap[l.LayoutSheetId]?.pieces);
                  const catalogCount = (l.CatalogNames || []).length;

                  return (
                    <TouchableOpacity
                      key={l.LayoutLineId}
                      disabled={!editable}
                      onPress={() => editable && openEditItem(l, 'edit')}
                      activeOpacity={0.75}
                      style={[
                        styles.lineRow,
                        idx > 0 && { borderTopWidth: 1, borderTopColor: colors.border },
                        isSel && { backgroundColor: colors.primaryLight },
                      ]}
                    >
                      <View style={styles.lineTop}>
                        <TouchableOpacity
                          onPress={(e) => {
                            e.stopPropagation?.();
                            setSelectedId(l.LayoutLineId);
                            setActiveTab('map');
                          }}
                          activeOpacity={0.75}
                          style={[
                            styles.numBadge,
                            { backgroundColor: isSel ? colors.error : colors.primary },
                          ]}
                        >
                          <Text style={[styles.numText, { color: colors.activeNavText }]}>
                            {numberOf.get(l.LayoutLineId)}
                          </Text>
                        </TouchableOpacity>

                        <View style={styles.flex1}>
                          <View style={styles.lineTitleRow}>
                            <View style={styles.flex1}>
                              <Text
                                style={[styles.lineLabel, { color: colors.text }]}
                                numberOfLines={2}
                              >
                                {l.Label}
                              </Text>
                              {(l.CheckStatus === 'Verify' || l.CheckStatus === 'Edited') && (
                                <View style={styles.statusBelowWrap}>
                                  {l.CheckStatus === 'Verify' ? (
                                    <View
                                      style={[
                                        styles.catPill,
                                        { backgroundColor: colors.warningLight },
                                      ]}
                                    >
                                      <Text style={[styles.catPillText, { color: colors.warning }]}>
                                        Please check
                                      </Text>
                                    </View>
                                  ) : (
                                    <View
                                      style={[styles.catPill, { backgroundColor: colors.infoLight }]}
                                    >
                                      <Text style={[styles.catPillText, { color: colors.info }]}>
                                        Edited
                                      </Text>
                                    </View>
                                  )}
                                </View>
                              )}
                            </View>

                            <Text style={[styles.qtyText, { color: colors.text }]}>
                              Qty {l.Quantity}
                            </Text>
                          </View>

                          <View style={styles.itemMetaRow}>
                            <Text
                              style={[styles.sizeText, styles.flex1, { color: colors.textSecondary }]}
                              numberOfLines={1}
                            >
                              Size: {sizeLabel(l) || 'not printed'}
                            </Text>
                            <Text style={[styles.catalogCountText, { color: colors.textSecondary }]}>
                              Catalog items:{' '}
                              <Text
                                style={[
                                  styles.catalogCountVal,
                                  { color: catalogCount > 0 ? colors.text : colors.textTertiary },
                                ]}
                              >
                                {catalogCount}
                              </Text>
                            </Text>
                          </View>

                          {hint && (
                            <View style={styles.cadHintRow}>
                              <Text
                                style={[
                                  styles.cadHintText,
                                  {
                                    color:
                                      hint.state === 'differs'
                                        ? colors.warning
                                        : colors.textTertiary,
                                  },
                                ]}
                              >
                                {hint.state === 'same'
                                  ? `CAD agrees: ${hint.text}`
                                  : `CAD: ${hint.text}`}
                              </Text>
                              {editable && hint.state !== 'same' && (
                                <TouchableOpacity
                                  onPress={(e) => {
                                    e.stopPropagation?.();
                                    runAction(
                                      () =>
                                        layoutPlanService.updateLine(l.LayoutLineId, {
                                          SizeText: hint.text,
                                        }),
                                      'Size taken from the CAD file'
                                    );
                                  }}
                                >
                                  <Text style={[styles.useLink, { color: colors.primary }]}>
                                    Use
                                  </Text>
                                </TouchableOpacity>
                              )}
                            </View>
                          )}
                        </View>
                      </View>
                    </TouchableOpacity>
                  );
                })}
              </View>
            ))
          )}
        </ScrollView >
      ) : (
        <PlanInteractiveMap
          plan={plan}
          sheet={activeSheet}
          editable={editable}
          lines={shownLines}
          numberOf={numberOf}
          roomNameMap={roomNameMap}
          selectedId={selectedId}
          onSelectLine={setSelectedId}
          onViewInList={(id) => {
            setSelectedId(id);
            setActiveTab('list');
          }}
          onEditLine={(line) => openEditItem(line, 'edit')}
          onMoveLine={editable ? handleMoveLine : null}
          picking={picking}
          onTogglePick={() => {
            setPicking((v) => !v);
            setPickedSpot(null);
          }}
          onPickSpot={handlePickSpot}
          pendingSpot={pickedSpot}
          onPlanChanged={() => loadPlan(true)}
        />
      )}

      {/* 4. Bottom Sticky Bar: Details ▲ Bar + Confirm List Button */}
      <View
        style={[
          styles.stickyFooter,
          {
            backgroundColor: colors.surface,
            borderTopColor: colors.border,
            paddingBottom: Math.max(insets.bottom, 14) + 6,
          },
        ]}
      >
        <TouchableOpacity
          onPress={() => setDetailsSheetOpen(true)}
          activeOpacity={0.7}
          style={styles.detailsTrigger}
        >
          <Text style={[styles.detailsLabel, { color: colors.primary }]}>Details</Text>
          <MaterialCommunityIcons name="chevron-up" size={18} color={colors.primary} />
        </TouchableOpacity>

        {editable && (
          <AppButton
            title="Confirm list"
            variant="primary"
            loading={confirming}
            disabled={!includedLines.length || confirming}
            onPress={handleConfirmList}
          />
        )}
      </View>

      {/* Top-Right Three-Dot Overflow Menu */}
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
            <TouchableOpacity
              onPress={() => {
                setMenuOpen(false);
                setTermsOpen(true);
              }}
              style={[styles.menuItem, { borderBottomColor: colors.border }]}
              activeOpacity={0.7}
            >
              <MaterialCommunityIcons
                name="currency-inr"
                size={18}
                color={colors.textSecondary}
              />
              <Text style={[styles.menuItemText, { color: colors.text }]}>
                Budget &amp; charges
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={handleRelink}
              disabled={Boolean(linkingProgress)}
              style={[styles.menuItem, { borderBottomColor: colors.border }]}
              activeOpacity={0.7}
            >
              <MaterialCommunityIcons
                name="refresh"
                size={18}
                color={colors.textSecondary}
              />
              <Text style={[styles.menuItemText, { color: colors.text }]}>
                {linkingProgress ? `Re-run (${linkingProgress})` : 'Re-run'}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={handleDownloadList}
              disabled={downloadingList || !includedLines.length}
              style={[
                styles.menuItem,
                {
                  borderBottomColor: colors.border,
                  opacity: downloadingList || !includedLines.length ? 0.45 : 1,
                },
              ]}
              activeOpacity={0.7}
            >
              <MaterialCommunityIcons
                name="download-outline"
                size={18}
                color={colors.textSecondary}
              />
              <Text style={[styles.menuItemText, { color: colors.text }]}>
                {downloadingList ? 'Downloading...' : 'Download list'}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={handleDeletePlan}
              style={[styles.menuItem, { borderBottomWidth: 0 }]}
              activeOpacity={0.7}
            >
              <MaterialCommunityIcons
                name="trash-can-outline"
                size={18}
                color={colors.error}
              />
              <Text style={[styles.menuItemText, { color: colors.error }]}>
                Delete BOQ
              </Text>
            </TouchableOpacity>
          </View>
        </Pressable>
      </Modal>

      {/* KPI & Plan Details Bottom Sheet */}
      <Modal
        visible={detailsSheetOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setDetailsSheetOpen(false)}
      >
        <View style={[styles.sheetBackdrop, { backgroundColor: colors.backdrop }]}>
          <Pressable style={styles.flex1} onPress={() => setDetailsSheetOpen(false)} />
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
              <Text style={[styles.sheetTitle, { color: colors.text }]}>Plan Details</Text>
              <TouchableOpacity
                onPress={() => setDetailsSheetOpen(false)}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <MaterialCommunityIcons name="close" size={22} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            <ScrollView
              showsVerticalScrollIndicator={false}
              contentContainerStyle={styles.sheetBody}
            >
              {/* Project Meta */}
              <View
                style={[
                  styles.sheetMetaCard,
                  { backgroundColor: colors.surfaceSecondary, borderColor: colors.border },
                ]}
              >
                <View style={styles.sheetMetaRow}>
                  <Text style={[styles.sheetMetaLabel, { color: colors.textTertiary }]}>
                    Architect
                  </Text>
                  <Text style={[styles.sheetMetaVal, { color: colors.text }]}>
                    {plan?.Architect?.Name || '—'}
                  </Text>
                </View>
                <View style={styles.sheetMetaRow}>
                  <Text style={[styles.sheetMetaLabel, { color: colors.textTertiary }]}>
                    Customer
                  </Text>
                  <Text style={[styles.sheetMetaVal, { color: colors.text }]}>
                    {plan?.Customer?.CustomerName || '—'}
                  </Text>
                </View>
                {plan?.FileName && (
                  <View style={styles.sheetMetaRow}>
                    <Text style={[styles.sheetMetaLabel, { color: colors.textTertiary }]}>File</Text>
                    <Text
                      style={[styles.sheetMetaVal, { color: colors.text, flex: 1, textAlign: 'right' }]}
                      numberOfLines={1}
                    >
                      {decodeFileName(plan.FileName)}
                    </Text>
                  </View>
                )}
              </View>

              {/* 2-Column KPI Grid */}
              <View style={styles.kpiGrid}>
                {kpis.map((k) => (
                  <View
                    key={k.label}
                    style={[
                      styles.kpiGridCell,
                      { backgroundColor: colors.card, borderColor: colors.border },
                    ]}
                  >
                    <Text style={[styles.kpiGridLabel, { color: colors.textTertiary }]}>
                      {k.label}
                    </Text>
                    <Text style={[styles.kpiGridVal, { color: colors.text }]}>{k.value}</Text>
                  </View>
                ))}
              </View>
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Budget & Charges Modal */}
      <PlanTermsModal
        visible={termsOpen}
        plan={plan}
        onClose={() => setTermsOpen(false)}
        onSaved={() => loadPlan(true)}
      />

      {/* Choose Method Modal (1:1 with Web ChooseMethodModal.js: AI vs Manual Selection) */}
      <Modal
        visible={chooseMethodOpen}
        transparent
        statusBarTranslucent
        animationType="fade"
        onRequestClose={() => !confirming && setChooseMethodOpen(false)}
      >
        <View style={[styles.centerModalBackdrop, { backgroundColor: colors.backdrop }]}>
          <View
            style={[
              styles.centerModalCard,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <View style={[styles.sheetHeader, { borderBottomColor: colors.border, paddingHorizontal: 0, paddingTop: 0 }]}>
              <Text style={[styles.sheetTitle, { color: colors.text, flex: 1 }]}>
                How do you want to select the furniture?
              </Text>
              <TouchableOpacity
                disabled={confirming}
                onPress={() => setChooseMethodOpen(false)}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <MaterialCommunityIcons name="close" size={20} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            <TouchableOpacity
              disabled={confirming}
              activeOpacity={0.8}
              onPress={() => handleConfirmWithMethod('ai')}
              style={[
                styles.methodOptionCard,
                { backgroundColor: colors.card, borderColor: colors.border, opacity: confirming ? 0.6 : 1 },
              ]}
            >
              <MaterialCommunityIcons name="robot-outline" size={24} color={colors.primary} />
              <View style={styles.flex1}>
                <Text style={[styles.methodTitle, { color: colors.text }]}>AI Selection</Text>
                <Text style={[styles.methodDesc, { color: colors.textSecondary }]}>
                  We suggest Item Master furniture for every item on the list. You look at the
                  suggestions, change them and finalize each piece.
                </Text>
              </View>
            </TouchableOpacity>

            <TouchableOpacity
              disabled={confirming}
              activeOpacity={0.8}
              onPress={() => handleConfirmWithMethod('manual')}
              style={[
                styles.methodOptionCard,
                { backgroundColor: colors.card, borderColor: colors.border, opacity: confirming ? 0.6 : 1 },
              ]}
            >
              <MaterialCommunityIcons name="pencil-box-outline" size={24} color={colors.primary} />
              <View style={styles.flex1}>
                <Text style={[styles.methodTitle, { color: colors.text }]}>Manual Selection</Text>
                <Text style={[styles.methodDesc, { color: colors.textSecondary }]}>
                  Nothing is chosen for you. You choose the furniture for every item yourself, from
                  the Item Master or from a photo, and can open the room on the plan to place it.
                </Text>
              </View>
            </TouchableOpacity>

            {confirming && (
              <View style={styles.modalConfirmingRow}>
                <ActivityIndicator size="small" color={colors.primary} />
                <Text style={[styles.methodDesc, { color: colors.textSecondary }]}>
                  Confirming furniture list...
                </Text>
              </View>
            )}
          </View>
        </View>
      </Modal>

      {/* Rename / Name Loose Room Modal (1:1 with Web PlanReview.js) */}
      <Modal
        visible={Boolean(renamingRoom)}
        transparent
        statusBarTranslucent
        animationType="fade"
        onRequestClose={() => !savingRoomName && setRenamingRoom(null)}
      >
        <View style={[styles.centerModalBackdrop, { backgroundColor: colors.backdrop }]}>
          <View
            style={[
              styles.centerModalCard,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <Text style={[styles.sheetTitle, { color: colors.text }]}>
              {renamingRoom?.group?.roomId === null ? 'Name this room' : 'Rename room'}
            </Text>
            <AppTextInput
              label="Room Name"
              value={renamingRoom?.name || ''}
              onChangeText={(txt) => setRenamingRoom((r) => (r ? { ...r, name: txt } : null))}
              placeholder="e.g. Living Room, Master Suite"
              maxLength={120}
              disabled={savingRoomName}
            />
            <View style={styles.modalActionsRow}>
              <AppButton
                title="Cancel"
                variant="outline"
                disabled={savingRoomName}
                onPress={() => setRenamingRoom(null)}
                style={styles.flex1}
              />
              <AppButton
                title="Save"
                variant="primary"
                loading={savingRoomName}
                disabled={savingRoomName || !String(renamingRoom?.name || '').trim()}
                onPress={handleSaveRoomName}
                style={styles.flex1}
              />
            </View>
          </View>
        </View>
      </Modal>
    </View >
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  flex1: { flex: 1 },
  centerBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    gap: 12,
  },
  emptyText: {
    fontSize: 13,
    textAlign: 'center',
  },
  detailHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingBottom: 10,
    borderBottomWidth: 1,
    gap: 6,
  },
  headerIconBtn: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerCenter: {
    flex: 1,
    minWidth: 0,
  },
  headerTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  headerTitle: {
    fontSize: 16,
    fontWeight: '700',
    flexShrink: 1,
  },
  headerFileSub: {
    fontSize: 11,
    marginTop: 2,
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  headerActionBtn: {
    width: 32,
    height: 32,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
  },
  statusText: {
    fontSize: 10,
    fontWeight: '700',
  },
  topControls: {
    borderBottomWidth: 1,
    paddingTop: 8,
    paddingBottom: 8,
    gap: 8,
  },
  sheetTabsRow: {
    paddingHorizontal: 14,
    gap: 8,
  },
  sheetTab: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 11,
    paddingVertical: 6,
  },
  sheetTabTitle: {
    fontSize: 12,
    fontWeight: '700',
  },
  sheetTabSub: {
    fontSize: 10,
    marginTop: 1,
  },
  segmentedWrap: {
    flexDirection: 'row',
    marginHorizontal: 14,
    borderRadius: 10,
    padding: 3,
  },
  segBtn: {
    flex: 1,
    paddingVertical: 7,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segText: {
    fontSize: 12,
    fontWeight: '700',
  },
  alertBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 8,
    gap: 10,
  },
  alertText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '500',
  },
  alertAction: {
    fontSize: 12,
    fontWeight: '700',
  },
  listBody: {
    padding: 14,
    paddingBottom: 20,
    gap: 12,
  },
  selectAllCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  selectAllText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 17,
  },
  emptyCard: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 24,
    alignItems: 'center',
  },
  roomCard: {
    borderWidth: 1,
    borderRadius: 12,
    overflow: 'hidden',
  },
  roomHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
    gap: 8,
  },
  roomTitle: {
    fontSize: 14,
    fontWeight: '700',
  },
  roomSub: {
    fontSize: 11,
    marginTop: 1,
  },
  roomCheckBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingVertical: 4,
    paddingLeft: 6,
  },
  roomCheckLabel: {
    fontSize: 12,
    fontWeight: '600',
  },
  lineRow: {
    paddingHorizontal: 12,
    paddingVertical: 11,
    gap: 8,
  },
  lineTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  numBadge: {
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  numText: {
    fontSize: 11,
    fontWeight: '800',
  },
  lineTitleRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 8,
  },
  statusBelowWrap: {
    flexDirection: 'row',
    marginTop: 4,
  },
  lineLabel: {
    fontSize: 14,
    fontWeight: '700',
  },
  qtyText: {
    fontSize: 12.5,
    fontWeight: '700',
    marginTop: 1,
  },
  catPill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
  },
  catPillText: {
    fontSize: 11,
    fontWeight: '600',
  },
  itemMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginTop: 6,
  },
  sizeText: {
    fontSize: 12,
  },
  catalogCountText: {
    fontSize: 12,
    flexShrink: 0,
  },
  catalogCountVal: {
    fontWeight: '700',
  },
  cadHintRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 2,
  },
  cadHintText: {
    fontSize: 11,
  },
  useLink: {
    fontSize: 11,
    fontWeight: '700',
  },
  lineActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 8,
  },
  rowBtn: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 11,
    paddingVertical: 5,
  },
  rowBtnText: {
    fontSize: 12,
    fontWeight: '600',
  },
  excludedCard: {
    borderWidth: 1,
    borderRadius: 12,
    overflow: 'hidden',
  },
  excludedHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 12,
    gap: 8,
  },
  excludedTitle: {
    flex: 1,
    fontSize: 13,
    fontWeight: '600',
  },
  excludedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderTopWidth: 1,
    gap: 10,
  },
  stickyFooter: {
    paddingHorizontal: 14,
    paddingTop: 8,
    borderTopWidth: 1,
    gap: 8,
  },
  detailsTrigger: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 4,
    gap: 3,
  },
  detailsLabel: {
    fontSize: 12,
    fontWeight: '700',
  },
  menuBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.2)',
  },
  menuCard: {
    position: 'absolute',
    right: 12,
    width: 200,
    borderWidth: 1,
    borderRadius: 12,
    elevation: 8,
    shadowOpacity: 0.18,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    overflow: 'hidden',
  },
  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 13,
    borderBottomWidth: 1,
  },
  menuItemText: {
    fontSize: 14,
    fontWeight: '600',
  },
  sheetBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.4)',
    justifyContent: 'flex-end',
  },
  sheetCard: {
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderWidth: 1,
    maxHeight: '75%',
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
    padding: 16,
    gap: 12,
  },
  sheetMetaCard: {
    borderWidth: 1,
    borderRadius: 10,
    padding: 12,
    gap: 6,
  },
  sheetMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  sheetMetaLabel: {
    fontSize: 12,
    fontWeight: '500',
  },
  sheetMetaVal: {
    fontSize: 13,
    fontWeight: '600',
  },
  kpiGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  kpiGridCell: {
    width: '48%',
    borderWidth: 1,
    borderRadius: 10,
    padding: 11,
  },
  kpiGridLabel: {
    fontSize: 11,
    fontWeight: '500',
  },
  kpiGridVal: {
    fontSize: 15,
    fontWeight: '700',
    marginTop: 3,
  },
  renameBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 8,
    borderWidth: 1,
  },
  renameBtnText: {
    fontSize: 11,
    fontWeight: '600',
  },
  centerModalBackdrop: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 18,
  },
  centerModalCard: {
    width: '100%',
    maxWidth: 420,
    borderWidth: 1,
    borderRadius: 16,
    padding: 16,
    gap: 12,
  },
  modalHintText: {
    fontSize: 13,
    lineHeight: 19,
  },
  modalActionsRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 4,
  },
  methodOptionCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
  },
  methodTitle: {
    fontSize: 15,
    fontWeight: '700',
  },
  methodDesc: {
    fontSize: 12,
    lineHeight: 17,
    marginTop: 3,
  },
  modalConfirmingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
});
