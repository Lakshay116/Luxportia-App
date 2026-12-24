/**
 * Pure BOQ Plan Review Helpers (1:1 Web parity with cadSuggest.js, editPlan.js, pricing.js)
 */

export const SHAPES = ['Rectangular', 'Square', 'Round', 'Oval', 'L-shape', 'Other'];
export const NOT_DECIDED = 'Not decided';

export const BOQ_PERMISSIONS = Object.freeze({
  PLAN_UPLOAD: 'Plan.Upload',
  PLAN_VIEW_ALL: 'Plan.ViewAll',
  BOQ_VIEW_FACTORY_NAME: 'Boq.ViewFactoryName',
  BOQ_VIEW_MRP: 'Boq.ViewMrp',
  BOQ_VIEW_FACTORY_COST: 'Boq.ViewFactoryCost',
  BOQ_VIEW_MARGIN: 'Boq.ViewMargin',
  BOQ_CONVERT: 'Boq.Convert',
  CATALOG_ADMIN: 'Catalog.Admin',
});

export function hasBoqPermission(user, key) {
  if (!user) return false;
  if (String(user.role || '').toUpperCase() === 'ADMIN') return true;
  if (key === BOQ_PERMISSIONS.CATALOG_ADMIN && user.rights?.ItemMaster) {
    return Boolean(user.rights.ItemMaster.CreateAccess);
  }
  if (Array.isArray(user.permissions) && user.permissions.length > 0) {
    return user.permissions.includes(key);
  }
  // Fallback to role rights when flat permission keys are not hydrated on mobile user payload
  if (key === BOQ_PERMISSIONS.CATALOG_ADMIN) {
    return Boolean(user.rights?.ItemMaster?.CreateAccess);
  }
  const rights = user.rights?.CatalogBOQ;
  if (!rights) return false;
  if (key === BOQ_PERMISSIONS.PLAN_UPLOAD) return Boolean(rights.CreateAccess);
  if (key === BOQ_PERMISSIONS.BOQ_CONVERT) return Boolean(rights.CreateAccess || rights.UpdateAccess);
  return Boolean(rights.ReadAccess);
}

export const STATUS_META = {
  Analyzing: { label: 'CAD file reading', tone: 'info' },
  ReviewList: { label: 'BOQ process', tone: 'primary' },
  Matching: { label: 'BOQ process', tone: 'primary' },
  BoqReady: { label: 'BOQ process', tone: 'primary' },
  Converted: { label: 'Order', tone: 'success' },
  Failed: { label: 'Could not read', tone: 'error' },
};

export function formatIndian(val) {
  if (val === null || val === undefined || val === '') return '—';
  const num = Number(val);
  if (!Number.isFinite(num)) return '—';
  return num.toLocaleString('en-IN', { maximumFractionDigits: 2 });
}

export function percentText(v) {
  return v === null || v === undefined ? NOT_DECIDED : `${Number(v)}%`;
}

export function furnitureBudget(budget, serviceChargePercent = 5, logisticsPercent = 0) {
  const b = Number(budget);
  const s = Number(serviceChargePercent || 0);
  const l = Number(logisticsPercent || 0);
  if (!Number.isFinite(b) || b < 0 || s < 0 || l < 0 || s + l > 100) return null;
  return Math.floor((b * (100 - s - l)) / 100 + 1e-9);
}

export function sizeLabel(l) {
  return l?.SizeText || (l?.DiameterMm ? `dia ${l.DiameterMm} mm` : '') || '';
}

export function roomSignature(lines = []) {
  return lines
    .map((l) => `${l.LayoutLineId}:${l.Quantity}:${(l.CatalogNames || []).length}`)
    .join(',');
}

// ---- CAD Size Suggestion (1:1 with frontend/components/PlanBoq/cadSuggest.js) ----
const SIZE_TOL = 0.1;
const SEAT_RE = /chair|stool|pouf|ottoman/i;
const SEAT_MAX_MM = 1200;

const within = (a, b) => Math.abs(a - b) <= SIZE_TOL * Math.max(a, b);
const areaOf = (p) => (p.x1 - p.x0) * (p.y1 - p.y0);

export function cadPieceAt(line, pieces) {
  const { MarkerX: x, MarkerY: y } = line || {};
  if (typeof x !== 'number' || typeof y !== 'number') return null;
  const usable = (pieces || []).filter((p) => p.confidence !== 'low');
  const pool = usable.some((p) => p.furniture) ? usable.filter((p) => p.furniture) : usable;
  return (
    pool
      .filter((p) => x >= p.x0 && x <= p.x1 && y >= p.y0 && y <= p.y1)
      .sort((a, b) => areaOf(a) - areaOf(b))[0] || null
  );
}

export function cadSuggestion(line, pieces) {
  if ((line?.Quantity || 1) > 1) return null;
  const p = cadPieceAt(line, pieces);
  if (!p) return null;
  if (SEAT_RE.test(line.Label || '') && Math.max(p.wMm, p.hMm) > SEAT_MAX_MM) return null;
  const long = Math.round(Math.max(p.wMm, p.hMm));
  const short = Math.round(Math.min(p.wMm, p.hMm));
  const written = line.DiameterMm
    ? [Number(line.DiameterMm)]
    : [line.LengthMm, line.WidthMm].filter(Boolean).map(Number);
  const round = line.Shape === 'Round' || Boolean(line.DiameterMm);
  const sides = round ? [long] : [long, short];
  const state = !written.length
    ? 'new'
    : written.every((w) => sides.some((c) => within(c, w)))
      ? 'same'
      : 'differs';
  return {
    text: round ? `dia ${long} mm` : `${long} x ${short} mm`,
    state,
    confidence: p.confidence,
  };
}

// ---- CAD Edit Plan Coordinate & Piece Mapping (1:1 with editPlan.js) ----
export function mapPoint([fx, fy], from, to) {
  if (!from || !to) return [fx, fy];
  const x = (fx * from.pdfW - from.tx) / from.s;
  const y = (from.ty - fy * from.pdfH) / from.s;
  return [(to.s * x + to.tx) / to.pdfW, (-to.s * y + to.ty) / to.pdfH];
}

const inBox = ([x, y], p) => x >= p.x0 && x <= p.x1 && y >= p.y0 && y <= p.y1;

export function linesInPieces(lines, pieces, orig, place) {
  const out = [];
  for (const line of lines || []) {
    if (!line.IsIncluded || typeof line.MarkerX !== 'number' || typeof line.MarkerY !== 'number') {
      continue;
    }
    const at = mapPoint([line.MarkerX, line.MarkerY], orig, place);
    const piece = (pieces || [])
      .filter((p) => inBox(at, p))
      .sort((a, b) => areaOf(a) - areaOf(b))[0];
    if (piece) out.push({ line, piece });
  }
  return out;
}

export function linesNearPieces(lines, pieces, orig, place, margin = 0.03, exclude = []) {
  const skip = new Set(exclude);
  const out = [];
  for (const line of lines || []) {
    if (
      !line.IsIncluded ||
      skip.has(line.LayoutLineId) ||
      typeof line.MarkerX !== 'number' ||
      typeof line.MarkerY !== 'number'
    ) {
      continue;
    }
    const [x, y] = mapPoint([line.MarkerX, line.MarkerY], orig, place);
    let best = null;
    for (const p of pieces || []) {
      const dx = Math.max(p.x0 - x, 0, x - p.x1);
      const dy = Math.max(p.y0 - y, 0, y - p.y1);
      const d = Math.hypot(dx, dy);
      if (d <= margin && (!best || d < best.d)) best = { piece: p, d };
    }
    if (best) out.push({ line, piece: best.piece, d: best.d });
  }
  return out.sort((a, b) => a.d - b.d);
}

export function fromPhotoResult(r, fileName = '') {
  const s = (r && r.size) || {};
  const round = Boolean(s.DiameterMm);
  return {
    name: (r && r.name) || String(fileName).replace(/\.[^.]+$/, '') || 'Furniture',
    kind: (r && r.kind) || '',
    round,
    L: s.DiameterMm || s.LengthMm || null,
    W: round ? s.DiameterMm : s.WidthMm || null,
    H: s.HeightMm || null,
    sizeSource:
      r && r.source === 'photo' ? 'printed' : r && r.source === 'estimate' ? 'ai' : 'manual',
    note: (r && r.note) || '',
  };
}

export function pieceKeyOf(p) {
  return (p?.origins || []).join('|');
}

export function describeCadPiece(p) {
  const long = Math.round(Math.max(p?.wMm || 0, p?.hMm || 0));
  const short = Math.round(Math.min(p?.wMm || 0, p?.hMm || 0));
  return p?.round ? `Round Ø ${long} mm` : `${long} × ${short} mm`;
}
