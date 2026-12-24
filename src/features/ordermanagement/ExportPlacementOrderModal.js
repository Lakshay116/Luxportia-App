import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  View,
  Text,
  Modal,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  ActivityIndicator,
  Animated,
  PanResponder,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme } from '../../theme/ThemeContext';

const ROW_HEIGHT = 56;

export default function ExportPlacementOrderModal({
  visible = false,
  onClose = () => { },
  onExport = () => { },
  piType = 'LUXPORTIA',
  orderItems = [],
  isExporting = false,
}) {
  const insets = useSafeAreaInsets();
  const { colors, isDark } = useAppTheme();

  // Extract distinct placements and their item counts from active line items
  const initialPlacements = useMemo(() => {
    const map = new Map();
    (orderItems || []).forEach((it) => {
      if (it.IsDeleted || it.Status === 'Deleted' || it.ContainerStatus === 'Deleted') return;
      const raw = (it.Placement || it.Item?.Placement || '').trim();
      if (!raw) return;

      const key = raw.toLowerCase();
      if (!map.has(key)) {
        map.set(key, { name: raw, count: 0 });
      }
      map.get(key).count += 1;
    });

    return Array.from(map.values());
  }, [orderItems]);

  const [placements, setPlacements] = useState([]);
  const [draggingIdx, setDraggingIdx] = useState(null);
  const [hoverIdx, setHoverIdx] = useState(null);

  const placementsRef = useRef(placements);
  placementsRef.current = placements;

  const panY = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (visible) {
      setPlacements([...initialPlacements]);
      setDraggingIdx(null);
      setHoverIdx(null);
      panY.setValue(0);
    }
  }, [visible, initialPlacements]);

  // Touch Drag PanResponder Factory with Live Dynamic Swapping
  const getPanResponder = (startIndex) => {
    let currentIdx = startIndex;

    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onStartShouldSetPanResponderCapture: () => true,
      onMoveShouldSetPanResponder: (_, gestureState) => Math.abs(gestureState.dy) > 2,
      onMoveShouldSetPanResponderCapture: (_, gestureState) => Math.abs(gestureState.dy) > 2,

      onPanResponderGrant: () => {
        currentIdx = startIndex;
        setDraggingIdx(startIndex);
        setHoverIdx(startIndex);
        panY.setValue(0);
      },

      onPanResponderMove: (_, gestureState) => {
        panY.setValue(gestureState.dy);

        const list = placementsRef.current;
        const SWAP_THRESHOLD = ROW_HEIGHT * 0.6;

        // Dragging downwards
        if (gestureState.dy > SWAP_THRESHOLD && currentIdx < list.length - 1) {
          const nextIdx = currentIdx + 1;
          const updated = [...list];
          const temp = updated[currentIdx];
          updated[currentIdx] = updated[nextIdx];
          updated[nextIdx] = temp;
          setPlacements(updated);
          currentIdx = nextIdx;
          setDraggingIdx(nextIdx);
          setHoverIdx(nextIdx);
          panY.setValue(0);
        }
        // Dragging upwards
        else if (gestureState.dy < -SWAP_THRESHOLD && currentIdx > 0) {
          const prevIdx = currentIdx - 1;
          const updated = [...list];
          const temp = updated[currentIdx];
          updated[currentIdx] = updated[prevIdx];
          updated[prevIdx] = temp;
          setPlacements(updated);
          currentIdx = prevIdx;
          setDraggingIdx(prevIdx);
          setHoverIdx(prevIdx);
          panY.setValue(0);
        }
      },

      onPanResponderRelease: () => {
        Animated.spring(panY, {
          toValue: 0,
          useNativeDriver: false,
          friction: 6,
        }).start(() => {
          setDraggingIdx(null);
          setHoverIdx(null);
          panY.setValue(0);
        });
      },

      onPanResponderTerminate: () => {
        setDraggingIdx(null);
        setHoverIdx(null);
        panY.setValue(0);
      },
    });
  };

  // Shift item up
  const moveUp = (index) => {
    if (index === 0) return;
    const updated = [...placements];
    const temp = updated[index - 1];
    updated[index - 1] = updated[index];
    updated[index] = temp;
    setPlacements(updated);
  };

  // Shift item down
  const moveDown = (index) => {
    if (index === placements.length - 1) return;
    const updated = [...placements];
    const temp = updated[index + 1];
    updated[index + 1] = updated[index];
    updated[index] = temp;
    setPlacements(updated);
  };

  // Reset to original sequence
  const resetOrder = () => {
    setPlacements([...initialPlacements]);
  };

  // Confirm and Export
  const handleConfirmExport = () => {
    const orderedNames = placements.map((p) => p.name);
    onExport(orderedNames);
  };

  const piDisplayName =
    piType === 'ARCHITECT'
      ? 'Architect PI'
      : piType === 'CLIENT'
        ? 'Customer PI'
        : 'Luxportia PI';

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      statusBarTranslucent
      onRequestClose={isExporting ? null : onClose}
    >
      <View style={styles.modalOverlay}>
        <View
          style={[
            styles.modalContainer,
            {
              backgroundColor: isDark ? colors.surface : '#ffffff',
              paddingBottom: Math.max(insets.bottom, 16),
            },
          ]}
        >
          {/* Header */}
          <View style={[styles.headerRow, { borderBottomColor: colors.border }]}>
            <View style={styles.headerTitleContainer}>
              <View style={[styles.iconWrap, { backgroundColor: isDark ? '#134e4a' : '#ccfbf1' }]}>
                <MaterialCommunityIcons name="file-excel-box" size={20} color="#0d9488" />
              </View>
              <View>
                <Text style={[styles.modalTitle, { color: colors.text }]}>
                  Prioritize Placements
                </Text>
              </View>
            </View>
            <TouchableOpacity
              onPress={onClose}
              disabled={isExporting}
              hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
              style={styles.closeBtn}
            >
              <MaterialCommunityIcons name="close" size={22} color={colors.textSecondary} />
            </TouchableOpacity>
          </View>



          {/* Placements List */}
          <ScrollView
            style={styles.listContainer}
            contentContainerStyle={styles.listContent}
            scrollEnabled={draggingIdx === null}
          >
            {placements.length === 0 ? (
              <View style={[styles.emptyContainer, { borderColor: colors.border }]}>
                <MaterialCommunityIcons
                  name="format-list-numbered"
                  size={36}
                  color={colors.textTertiary || '#94a3b8'}
                />
                <Text style={[styles.emptyTitle, { color: colors.text }]}>
                  No Placements Assigned
                </Text>
                <Text style={[styles.emptySubtitle, { color: colors.textSecondary }]}>
                  All items in this order will be grouped under "General / Other" in the exported sheet.
                </Text>
              </View>
            ) : (
              placements.map((item, index) => {
                const isDragging = draggingIdx === index;
                const isHoverTarget = hoverIdx === index && draggingIdx !== null && draggingIdx !== index;

                const panResponder = getPanResponder(index);

                return (
                  <Animated.View
                    key={item.name}
                    style={[
                      styles.placementCard,
                      {
                        backgroundColor: isDark ? colors.surfaceSecondary || '#1e293b' : '#ffffff',
                        borderColor: isDragging || isHoverTarget ? '#0d9488' : colors.border,
                        transform: isDragging ? [{ translateY: panY }, { scale: 1.03 }] : [{ scale: 1 }],
                        zIndex: isDragging ? 999 : 1,
                        elevation: isDragging ? 12 : 1,
                        shadowOpacity: isDragging ? 0.35 : 0.05,
                      },
                    ]}
                  >
                    {/* Left: Drag grip handle (Touch responder attached), Position badge & Name */}
                    <View style={styles.cardLeft}>
                      <View
                        {...panResponder.panHandlers}
                        hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
                        style={styles.dragIconWrap}
                      >
                        <MaterialCommunityIcons
                          name="drag-vertical"
                          size={22}
                          color={isDragging ? '#0d9488' : colors.textTertiary || '#94a3b8'}
                        />
                      </View>

                      <View
                        style={[
                          styles.rankBadge,
                          { backgroundColor: isDragging ? '#0f766e' : '#0d9488' },
                        ]}
                      >
                        <Text style={styles.rankBadgeText}>{index + 1}</Text>
                      </View>

                      <Text
                        style={[styles.placementName, { color: colors.text }]}
                        numberOfLines={1}
                        ellipsizeMode="tail"
                      >
                        {item.name}
                      </Text>
                    </View>

                    {/* Right: Item Count Tag & Up/Down shift buttons */}
                    <View style={styles.cardRight}>
                      <View
                        style={[
                          styles.countPill,
                          {
                            backgroundColor: isDark ? '#334155' : '#f1f5f9',
                            borderColor: colors.border,
                          },
                        ]}
                      >
                        <Text style={[styles.countText, { color: colors.textSecondary }]}>
                          {item.count} {item.count === 1 ? 'item' : 'items'}
                        </Text>
                      </View>

                      <View style={styles.actionsGroup}>
                        <TouchableOpacity
                          onPress={() => moveUp(index)}
                          disabled={index === 0 || isExporting}
                          style={[
                            styles.actionBtn,
                            {
                              borderColor: colors.border,
                              backgroundColor: isDark ? '#1e293b' : '#f8fafc',
                              opacity: index === 0 ? 0.3 : 1,
                            },
                          ]}
                        >
                          <MaterialCommunityIcons
                            name="chevron-up"
                            size={18}
                            color={colors.text}
                          />
                        </TouchableOpacity>

                        <TouchableOpacity
                          onPress={() => moveDown(index)}
                          disabled={index === placements.length - 1 || isExporting}
                          style={[
                            styles.actionBtn,
                            {
                              borderColor: colors.border,
                              backgroundColor: isDark ? '#1e293b' : '#f8fafc',
                              opacity: index === placements.length - 1 ? 0.3 : 1,
                            },
                          ]}
                        >
                          <MaterialCommunityIcons
                            name="chevron-down"
                            size={18}
                            color={colors.text}
                          />
                        </TouchableOpacity>
                      </View>
                    </View>
                  </Animated.View>
                );
              })
            )}
          </ScrollView>

          {/* Footer Actions */}
          <View style={[styles.footerRow, { borderTopColor: colors.border }]}>
            <TouchableOpacity
              onPress={resetOrder}
              disabled={isExporting}
              style={styles.resetBtn}
            >
              <MaterialCommunityIcons
                name="refresh"
                size={16}
                color={colors.textSecondary}
              />
              <Text style={[styles.resetText, { color: colors.textSecondary }]}>
                Reset Order
              </Text>
            </TouchableOpacity>

            <View style={styles.footerRightBtns}>
              <TouchableOpacity
                onPress={onClose}
                disabled={isExporting}
                style={[
                  styles.cancelBtn,
                  {
                    borderColor: colors.border,
                    backgroundColor: isDark ? colors.surface : '#ffffff',
                  },
                ]}
              >
                <Text style={[styles.cancelBtnText, { color: colors.text }]}>Cancel</Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={handleConfirmExport}
                disabled={isExporting}
                style={[
                  styles.exportBtn,
                  { backgroundColor: '#0d9488', opacity: isExporting ? 0.7 : 1 },
                ]}
              >
                {isExporting ? (
                  <ActivityIndicator size="small" color="#ffffff" style={{ marginRight: 6 }} />
                ) : (
                  <MaterialCommunityIcons
                    name="file-excel-box"
                    size={18}
                    color="#ffffff"
                    style={{ marginRight: 6 }}
                  />
                )}
                <Text style={styles.exportBtnText}>
                  {isExporting ? 'Exporting...' : 'Export Excel'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
    justifyContent: 'flex-end',
  },
  modalContainer: {
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    maxHeight: '85%',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -3 },
    shadowOpacity: 0.15,
    shadowRadius: 10,
    elevation: 8,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerTitleContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  iconWrap: {
    width: 36,
    height: 36,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  modalSubtitle: {
    fontSize: 12,
    marginTop: 2,
  },
  closeBtn: {
    padding: 4,
  },
  calloutCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginHorizontal: 16,
    marginTop: 12,
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
    gap: 8,
  },
  calloutIcon: {
    marginTop: 1,
  },
  calloutText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 17,
  },
  listContainer: {
    maxHeight: 360,
    paddingHorizontal: 16,
    marginTop: 10,
  },
  listContent: {
    paddingBottom: 12,
    gap: 8,
  },
  placementCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    paddingHorizontal: 10,
    borderRadius: 10,
    borderWidth: 1,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowRadius: 4,
  },
  cardLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    gap: 8,
    marginRight: 8,
  },
  dragIconWrap: {
    width: 26,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 2,
  },
  rankBadge: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rankBadgeText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '700',
  },
  placementName: {
    fontSize: 14,
    fontWeight: '600',
    flexShrink: 1,
  },
  cardRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  countPill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 12,
    borderWidth: 1,
  },
  countText: {
    fontSize: 11,
    fontWeight: '500',
  },
  actionsGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  actionBtn: {
    width: 28,
    height: 28,
    borderRadius: 6,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 32,
    paddingHorizontal: 20,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderRadius: 12,
    marginVertical: 12,
  },
  emptyTitle: {
    fontSize: 14,
    fontWeight: '600',
    marginTop: 8,
  },
  emptySubtitle: {
    fontSize: 12,
    textAlign: 'center',
    marginTop: 4,
  },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  resetBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 6,
    paddingHorizontal: 4,
  },
  resetText: {
    fontSize: 12,
    fontWeight: '500',
  },
  footerRightBtns: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  cancelBtn: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 8,
    borderWidth: 1,
  },
  cancelBtnText: {
    fontSize: 13,
    fontWeight: '600',
  },
  exportBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: 8,
  },
  exportBtnText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '600',
  },
});
