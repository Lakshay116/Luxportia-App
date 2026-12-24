/**
 * CBM Calculation Utilities (100% Web ERP Parity)
 */

export const calculateCbmFromDims = (dimsStr, dl, dw, dh, qty = 1) => {
  const q = Number(qty || 1);
  if (dl && dw && dh) {
    const l = parseFloat(dl);
    const w = parseFloat(dw);
    const h = parseFloat(dh);
    if (!isNaN(l) && !isNaN(w) && !isNaN(h) && l > 0 && w > 0 && h > 0) {
      const isMM = [l, w, h].some((d) => d > 200);
      const factor = isMM ? 1000000000 : 1000000;
      return Math.round((((l * w * h * q) / factor) * 1.1) * 1000) / 1000;
    }
  }
  if (!dimsStr) return 0;
  const dims = String(dimsStr)
    .split(/[xX*×/]/)
    .map((d) => parseFloat(d.trim()))
    .filter((d) => !isNaN(d) && d > 0);
  if (dims.length >= 3) {
    const isMM = dims.slice(0, 3).some((d) => d > 200);
    const factor = isMM ? 1000000000 : 1000000;
    return Math.round((((dims[0] * dims[1] * dims[2] * q) / factor) * 1.1) * 1000) / 1000;
  }
  return 0;
};

/**
 * Authoritative Expected CBM & Actual CBM resolver (1:1 Web OrderItemList.js & OrderForm.js parity).
 * - Expected CBM: MASTER (Item.CBM) -> PI (orderItem.CBM) -> Dims (L*W*H), multiplied by qty.
 * - Actual CBM: Exact PackingListItem.CBM (zero recalculation).
 * - Effective CBM (for logistics): Actual CBM when matched on finalized orders, else Expected CBM.
 */
export const resolveOrderItemCbm = (orderItem, isDraft = true) => {
  const item = orderItem?.Item || {};
  const qty = Number(orderItem?.Quantity || 1);
  const dimStr = item.Dimension || orderItem?.Dimension || '';
  const dl = item.DimensionLength || orderItem?.DimensionLength;
  const dw = item.DimensionWidth || orderItem?.DimensionWidth;
  const dh = item.DimensionHeight || orderItem?.DimensionHeight;
  const dimUnitCbm = calculateCbmFromDims(dimStr, dl, dw, dh, 1);

  const masterCbm = Number(orderItem?.masterCBM || item.CBM || 0);
  const storedCbm = Number(orderItem?.CBM || 0);

  let unitCbm = 0;
  let rawSource = orderItem?.CbmSource ? String(orderItem.CbmSource).toUpperCase() : null;

  if (rawSource === 'MASTER' && masterCbm > 0) {
    unitCbm = masterCbm;
  } else if (rawSource === 'PACKING_LIST' && storedCbm > 0) {
    unitCbm = storedCbm;
  } else if (rawSource === 'MANUAL' && storedCbm > 0) {
    unitCbm = storedCbm;
  } else if ((rawSource === 'DIMENSION' || rawSource === 'DIM') && dimUnitCbm > 0) {
    unitCbm = dimUnitCbm;
  } else if (masterCbm > 0) {
    unitCbm = masterCbm;
    rawSource = 'MASTER';
  } else if (dimUnitCbm > 0) {
    unitCbm = dimUnitCbm;
    rawSource = 'DIMENSION';
  } else if (storedCbm > 0) {
    unitCbm = storedCbm;
    rawSource = 'DIMENSION';
  }

  if (!rawSource) {
    if (masterCbm > 0) rawSource = 'MASTER';
    else if (dimUnitCbm > 0) rawSource = 'DIMENSION';
    else rawSource = 'DIMENSION';
  }

  const sourceLabel =
    rawSource === 'MASTER'
      ? 'Master'
      : rawSource === 'PACKING_LIST'
        ? 'PL'
        : 'Dims';
  const expectedTotalCbm = Number((unitCbm * qty).toFixed(3));

  const pliDirectCbm = Number(orderItem?.PackingListItem?.CBM || 0);
  const pliListCbm = Array.isArray(orderItem?.OrderItemPackingListItems)
    ? orderItem.OrderItemPackingListItems.reduce((sum, p) => sum + Number(p?.CBM || 0), 0)
    : 0;
  const actualCbm = pliDirectCbm > 0 ? pliDirectCbm : pliListCbm;
  const hasActualCbm = actualCbm > 0;
  const effectiveCbm = !isDraft && hasActualCbm ? actualCbm : expectedTotalCbm;

  return {
    qty,
    unitCbm,
    dimUnitCbm,
    expectedTotalCbm,
    actualCbm,
    hasActualCbm,
    effectiveCbm,
    rawSource,
    sourceLabel,
    masterCbm,
    storedCbm,
  };
};
