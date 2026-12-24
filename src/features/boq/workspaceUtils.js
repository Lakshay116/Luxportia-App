/**
 * Pure geometric & state utilities for Mobile BOQ Workspace (View in Plan / Visualize in Room).
 * 1:1 parity with Web's workspace/pieces.js, RoomBoard/original.js, RoomBoard/compare.js, and RoomBoard/fit.js.
 */

const PALETTE = [
  '#D85A30', '#7F77DD', '#1D9E75', '#D4537E', '#BA7517', '#378ADD', '#639922', '#993C1D',
];

let seq = 0;
export const newPieceId = () => {
  seq += 1;
  return `p_${Date.now().toString(36)}_${seq}`;
};

export function colorOfGroup(groups = [], groupKey) {
  const idx = groups.findIndex((g) => g.GroupKey === groupKey);
  return PALETTE[Math.max(0, idx) % PALETTE.length];
}

export function placedCounts(pieces = []) {
  const counts = {};
  pieces.forEach((p) => {
    const k = p.groupKey || p.GroupKey;
    if (!k) return;
    counts[k] = (counts[k] || 0) + 1;
  });
  return counts;
}

export function pieceDims(it) {
  const rot = ((Number(it?.r) || 0) % 2) !== 0;
  const L = Number(it?.L) || 600;
  const W = Number(it?.W) || (it?.round ? L : 600);
  return rot ? { w: W, h: L } : { w: L, h: W };
}

export function pieceBox(it) {
  const { w, h } = pieceDims(it);
  return { x: Number(it.x) || 0, y: Number(it.y) || 0, w, h };
}

export function polyBounds(pts = []) {
  if (!pts.length) return { x: 0, y: 0, w: 4000, h: 4000 };
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  pts.forEach((p) => {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  });
  return { x: minX, y: minY, w: Math.max(100, maxX - minX), h: Math.max(100, maxY - minY) };
}

export function pieceFromMaster(m) {
  const sz = m?.Size || m?.ProductSize || {};
  const round = Boolean(sz.DiameterMm && !sz.LengthMm);
  const L = Number(round ? sz.DiameterMm : sz.LengthMm) || 0;
  const W = Number(round ? sz.DiameterMm : sz.WidthMm) || (round ? L : 0);
  const H = Number(sz.HeightMm) || null;
  const missingSize = !(L > 0 && W > 0);
  return {
    itemId: m?.ItemId ? Number(m.ItemId) : null,
    code: m?.ItemCode || m?.Code || '',
    name: m?.ItemName || m?.Name || m?.ItemCode || 'Furniture',
    image: m?.ImageUrl || m?.PhotoUrl || null,
    L: missingSize ? 800 : L,
    W: missingSize ? 800 : W,
    H,
    round,
    missingSize,
    source: 'master',
    note: null,
  };
}

export function referenceFromReading(reading, fallbackName, { image = null } = {}) {
  const sz = reading?.size || {};
  const round = Boolean(sz.DiameterMm && !sz.LengthMm);
  const L = Number(round ? sz.DiameterMm : sz.LengthMm) || 0;
  const W = Number(round ? sz.DiameterMm : sz.WidthMm) || (round ? L : 0);
  const H = Number(sz.HeightMm) || null;
  const missingSize = !(L > 0 && W > 0);
  return {
    itemId: null,
    code: '',
    name: reading?.name || fallbackName || 'Photo piece',
    image,
    L: missingSize ? 1000 : L,
    W: missingSize ? 500 : W,
    H,
    round,
    missingSize,
    source: reading?.source || 'typed',
    note: reading?.note || null,
  };
}

/**
 * Convert server saved piece to local mm-space piece item (1:1 with Web workspace/pieces.js toItem).
 * Backend returns: { PieceId, GroupKey, ItemId, Name, Code, PhotoUrl, LengthMm, WidthMm, HeightMm, IsRound, X, Y, Rotation, Finalized, SizeSource, Note }
 */
export function toLocalPiece(p, geo, color) {
  const round = Boolean(p.IsRound);
  const L = Number(p.LengthMm) || 800;
  const W = round ? L : Number(p.WidthMm) || 800;
  const H = p.HeightMm ? Number(p.HeightMm) : null;
  const rot = Number(p.Rotation || 0) % 4;
  const { w, h } = pieceDims({ L, W, round, r: rot });
  const fx = typeof p.X === 'number' ? p.X : 0.5;
  const fy = typeof p.Y === 'number' ? p.Y : 0.5;
  const cxMm = fx * geo.w * geo.mmPerPx;
  const cyMm = fy * geo.h * geo.mmPerPx;
  const missingSize = p.SizeSource === 'missing';
  return {
    id: p.PieceId ? String(p.PieceId) : newPieceId(),
    groupKey: p.GroupKey,
    itemId: p.ItemId ? Number(p.ItemId) : null,
    code: p.Code || '',
    name: p.Name || p.Code || 'Furniture',
    image: p.PhotoUrl || null,
    L,
    W,
    H,
    round,
    r: rot,
    x: Math.round(cxMm - w / 2),
    y: Math.round(cyMm - h / 2),
    finalized: Boolean(p.Finalized),
    missingSize,
    source: missingSize ? 'master' : p.SizeSource || 'master',
    note: p.Note || null,
    color: color || PALETTE[0],
  };
}

/**
 * Convert local mm-space pieces to PUT /layout-plans/board/:id/rooms/:roomId/pieces payload
 * (1:1 with Web workspace/pieces.js toBody — camelCase keys).
 */
export function toSavePayload(items = [], geo) {
  const pageW = geo.w * geo.mmPerPx;
  const pageH = geo.h * geo.mmPerPx;
  const clamp01 = (v) => Math.round(Math.min(1, Math.max(0, v)) * 1e6) / 1e6;
  return items.map((it) => {
    const { w, h } = pieceDims(it);
    return {
      groupKey: it.groupKey,
      itemId: it.itemId ? Number(it.itemId) : null,
      name: it.name,
      code: it.code || null,
      lengthMm: Math.round(it.L),
      widthMm: Math.round(it.round ? it.L : it.W),
      heightMm: it.H ? Math.round(it.H) : null,
      isRound: Boolean(it.round),
      x: clamp01((it.x + w / 2) / pageW),
      y: clamp01((it.y + h / 2) / pageH),
      r: Number(it.r || 0) % 4,
      finalized: Boolean(it.finalized),
      photoUrl: it.image || null,
      sizeSource: it.missingSize ? 'missing' : it.source || 'master',
      note: it.note || null,
    };
  });
}

/** Convert backend boardCadPieces response into mm-space candidates (1:1 with Web original.js cadCandidates). */
export function cadCandidates(rawPieces = [], geo) {
  if (!geo || !geo.w || !geo.h || !geo.mmPerPx) return [];
  const pageW = geo.w * geo.mmPerPx;
  const pageH = geo.h * geo.mmPerPx;
  return (rawPieces || [])
    .filter((b) => typeof b.x0 === 'number' && typeof b.x1 === 'number')
    .map((b, idx) => ({
      key: `${Math.round(b.x0 * 1e4)}_${Math.round(b.y0 * 1e4)}_${idx}`,
      x0: b.x0,
      y0: b.y0,
      x1: b.x1,
      y1: b.y1,
      cx: Math.round(((b.x0 + b.x1) / 2) * pageW),
      cy: Math.round(((b.y0 + b.y1) / 2) * pageH),
      L: Math.round(Number(b.wMm) || (b.x1 - b.x0) * pageW),
      W: Math.round(Number(b.hMm) || (b.y1 - b.y0) * pageH),
      bw: Math.round((b.x1 - b.x0) * pageW),
      bh: Math.round((b.y1 - b.y0) * pageH),
      confidence: b.confidence || 'medium',
      tilted: Boolean(b.tilted),
      round: Boolean(b.round),
      tier: b.tier || 1,
      layer: b.tier === 2 ? b.layer || '' : '',
      origins: b.origins || [],
      source: b.source || '',
      how: b.how || '',
      strokes: b.strokes || 0,
      outlineNorm: Array.isArray(b.outline) ? b.outline : null,
      outline: Array.isArray(b.outline)
        ? b.outline.map(([fx, fy]) => ({ x: Math.round(fx * pageW), y: Math.round(fy * pageH) }))
        : null,
    }));
}

export const cadPieceKey = (c) => (c?.origins || []).join('|') || c?.key || '';

export function cadBlockedReason(c) {
  if (!c?.origins?.length) {
    return 'This piece cannot be matched to lines of the DXF, so it cannot be removed.';
  }
  if (c.source === 'near') {
    return 'These lines are only grouped because they are close to each other. Removing them could take a neighbouring piece with them, so this piece cannot be removed.';
  }
  return '';
}

export function describeCadPiece(c) {
  if (!c) return 'piece';
  const sz = c.round
    ? `Ø${Math.round(c.L)}`
    : `${Math.round(Math.max(c.L, c.W))} x ${Math.round(Math.min(c.L, c.W))}`;
  return `${sz} mm${c.how ? `, ${c.how}` : ''}${c.layer ? ` (layer ${c.layer})` : ''}`;
}

function pointInPoly(pt, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const yi = poly[i].y;
    const xj = poly[j].x;
    const yj = poly[j].y;
    const hit = yi > pt.y !== yj > pt.y && pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi + 1e-9) + xi;
    if (hit) inside = !inside;
  }
  return inside;
}

function polyAreaMm(poly) {
  let a = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    a += poly[j].x * poly[i].y - poly[i].x * poly[j].y;
  }
  return Math.abs(a) / 2;
}

function distToOutlineMm(pt, poly) {
  let best = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    const dx = q.x - p.x;
    const dy = q.y - p.y;
    const len2 = dx * dx + dy * dy;
    const s = len2 ? Math.max(0, Math.min(1, ((pt.x - p.x) * dx + (pt.y - p.y) * dy) / len2)) : 0;
    const d = Math.hypot(pt.x - (p.x + s * dx), pt.y - (p.y + s * dy));
    if (d < best) best = d;
  }
  return best;
}

/** Exact 1:1 port of Web pieceRemove.js pieceAt(pt, pieces, showUnsure) */
export function cadPieceAt(ptMm, pieces = [], showUnsure = true) {
  const drawn = (pieces || []).filter((c) => showUnsure || c.confidence !== 'low');
  const insidePiece = (c) => {
    if (c.outline && c.outline.length >= 3) return pointInPoly(ptMm, c.outline);
    const dx = ptMm.x - c.cx;
    const dy = ptMm.y - c.cy;
    if (c.round) return (dx / (c.bw / 2)) ** 2 + (dy / (c.bh / 2)) ** 2 <= 1;
    return Math.abs(dx) <= c.bw / 2 && Math.abs(dy) <= c.bh / 2;
  };
  const areaOf = (c) =>
    c.outline && c.outline.length >= 3
      ? polyAreaMm(c.outline)
      : c.round
        ? (Math.PI * c.bw * c.bh) / 4
        : c.bw * c.bh;
  const inside = drawn.filter(insidePiece);
  const hits = inside.length
    ? inside
    : drawn.filter(
      (c) =>
        c.outline &&
        c.outline.length >= 3 &&
        distToOutlineMm(ptMm, c.outline) <= Math.min(300, Math.min(c.bw, c.bh) / 4)
    );
  return hits.sort((a, b) => areaOf(a) - areaOf(b))[0] || null;
}

const WEIGHT = { high: 1, medium: 0.9, low: 0.7 };

/** Find the architect's CAD piece that `item` is standing on (1:1 with Web original.js autoOriginal). */
export function autoOriginal(item, cadBoxes = []) {
  if (!item || item.missingSize || !(item.L > 0) || !cadBoxes.length) return null;
  const d = pieceDims(item);
  const area = d.w * d.h;
  const score = (c) => {
    const w = c.bw || c.L;
    const h = c.bh || (c.round ? c.L : c.W);
    const iw = Math.min(item.x + d.w, c.cx + w / 2) - Math.max(item.x, c.cx - w / 2);
    const ih = Math.min(item.y + d.h, c.cy + h / 2) - Math.max(item.y, c.cy - h / 2);
    if (iw <= 0 || ih <= 0) return 0;
    const other = w * h;
    const ratio = other / area;
    if (ratio > 6 || ratio < 1 / 6 || (iw * ih) / Math.min(area, other) < 0.5) return 0;
    return ((iw * ih) / (area + other - iw * ih)) * (WEIGHT[c.confidence || 'high'] || 1);
  };
  const best = (list) =>
    list
      .map((c) => [score(c), c])
      .filter(([n]) => n > 0)
      .sort((a, b) => b[0] - a[0])[0];
  const hit = best(cadBoxes.filter((c) => c.tier !== 2)) || best(cadBoxes.filter((c) => c.tier === 2));
  if (!hit) return null;
  const c = hit[1];
  return {
    key: c.key,
    x: Math.round(c.cx - c.L / 2),
    y: Math.round(c.cy - (c.round ? c.L : c.W) / 2),
    L: c.L,
    W: c.round ? c.L : c.W,
    round: Boolean(c.round),
    tilted: Boolean(c.tilted),
    confidence: c.confidence || 'high',
    outline: c.outline || null,
  };
}

/** Exact 1:1 port of Web compare.js minus(a, b): strips of `a` left outside `b` (mm). */
function rectMinus(a, b) {
  const MIN_STRIP_MM = 5;
  const x0 = Math.max(a.x, b.x);
  const y0 = Math.max(a.y, b.y);
  const x1 = Math.min(a.x + a.w, b.x + b.w);
  const y1 = Math.min(a.y + a.h, b.y + b.h);
  if (x0 >= x1 || y0 >= y1) return [a];
  return [
    { x: a.x, y: a.y, w: a.w, h: y0 - a.y },
    { x: a.x, y: y1, w: a.w, h: a.y + a.h - y1 },
    { x: a.x, y: y0, w: x0 - a.x, h: y1 - y0 },
    { x: x1, y: y0, w: a.x + a.w - x1, h: y1 - y0 },
  ].filter((r) => r.w >= MIN_STRIP_MM && r.h >= MIN_STRIP_MM);
}

const rectPolyMm = (x, y, w, h) => [
  { x, y },
  { x: x + w, y },
  { x: x + w, y: y + h },
  { x, y: y + h },
];

function polyBoxMm(poly) {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  poly.forEach((p) => {
    if (p.x < x0) x0 = p.x;
    if (p.y < y0) y0 = p.y;
    if (p.x > x1) x1 = p.x;
    if (p.y > y1) y1 = p.y;
  });
  return { x0, y0, x1, y1 };
}

function ringsOfMaskMm(inMask, W, H) {
  const edges = new Map();
  const add = (x0, y0, x1, y1) => {
    const k = y0 * (W + 1) + x0;
    const list = edges.get(k);
    if (list) list.push([x1, y1]);
    else edges.set(k, [[x1, y1]]);
  };
  for (let y = 0; y < H; y += 1) {
    for (let x = 0; x < W; x += 1) {
      if (!inMask(x, y)) continue;
      if (!inMask(x, y - 1)) add(x, y, x + 1, y);
      if (!inMask(x + 1, y)) add(x + 1, y, x + 1, y + 1);
      if (!inMask(x, y + 1)) add(x + 1, y + 1, x, y + 1);
      if (!inMask(x - 1, y)) add(x, y + 1, x, y);
    }
  }
  const rings = [];
  while (edges.size) {
    const [startKey] = edges.keys();
    const ring = [];
    let key = startKey;
    for (; ;) {
      const list = edges.get(key);
      if (!list || !list.length) break;
      const [nx, ny] = list.pop();
      if (!list.length) edges.delete(key);
      ring.push({ x: key % (W + 1), y: Math.floor(key / (W + 1)) });
      key = ny * (W + 1) + nx;
      if (key === startKey) break;
    }
    const signed = ring.reduce((s, p, i) => {
      const q = ring[(i + 1) % ring.length];
      return s + p.x * q.y - q.x * p.y;
    }, 0);
    if (ring.length >= 4 && signed > 0) rings.push(ring);
  }
  return rings;
}

function simplifyRingMm(pts, tol) {
  if (pts.length <= 4) return pts;
  const dist = (p, a, b) => {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy);
    return len === 0
      ? Math.hypot(p.x - a.x, p.y - a.y)
      : Math.abs(dy * p.x - dx * p.y + b.x * a.y - b.y * a.x) / len;
  };
  const run = (list) => {
    let far = 0;
    let at = -1;
    for (let i = 1; i < list.length - 1; i += 1) {
      const d = dist(list[i], list[0], list[list.length - 1]);
      if (d > far) {
        far = d;
        at = i;
      }
    }
    if (far <= tol) return [list[0], list[list.length - 1]];
    return [...run(list.slice(0, at + 1)).slice(0, -1), ...run(list.slice(at))];
  };
  let split = 0;
  let best = 0;
  pts.forEach((p, i) => {
    const d = Math.hypot(p.x - pts[0].x, p.y - pts[0].y);
    if (d > best) {
      best = d;
      split = i;
    }
  });
  return [
    ...run(pts.slice(0, split + 1)).slice(0, -1),
    ...run([...pts.slice(split), pts[0]]).slice(0, -1),
  ];
}

/** Exact 1:1 port of Web polygon.js outsideOutlines(subject, clip, minSliverMm). */
function outsideOutlinesMm(subject, clip, minSliverMm = 5) {
  const b = polyBoxMm([...subject, ...clip]);
  const cell = Math.max(2, Math.max(b.x1 - b.x0, b.y1 - b.y0) / 200);
  const W = Math.ceil((b.x1 - b.x0) / cell) + 2;
  const H = Math.ceil((b.y1 - b.y0) / cell) + 2;
  const mask = new Uint8Array(W * H);
  for (let y = 0; y < H; y += 1) {
    for (let x = 0; x < W; x += 1) {
      const p = { x: b.x0 + (x - 0.5) * cell, y: b.y0 + (y - 0.5) * cell };
      mask[y * W + x] = pointInPoly(p, subject) && !pointInPoly(p, clip) ? 1 : 0;
    }
  }
  const inMask = (x, y) => x >= 0 && y >= 0 && x < W && y < H && mask[y * W + x] === 1;
  return ringsOfMaskMm(inMask, W, H)
    .map((ring) =>
      simplifyRingMm(ring, 0.8).map((p) => ({
        x: Math.round(b.x0 + (p.x - 0.5) * cell),
        y: Math.round(b.y0 + (p.y - 0.5) * cell),
      }))
    )
    .filter((ring) => polyAreaMm(ring) >= minSliverMm * minSliverMm * 4);
}

/** Exact 1:1 port of Web workspace/pieces.js neighboursOf(groups, sheetId, geo). */
export function neighboursOf(groups = [], sheetId, geo) {
  if (!geo || !geo.w || !geo.h || !geo.mmPerPx || sheetId == null) return [];
  const pageW = geo.w * geo.mmPerPx;
  const pageH = geo.h * geo.mmPerPx;
  return groups.flatMap((g) =>
    (g.Markers || [])
      .filter((m) => String(m.SheetId) === String(sheetId) && typeof m.x === 'number' && typeof m.y === 'number')
      .map((m) => ({ key: g.GroupKey, kind: g.Kind, x: m.x * pageW, y: m.y * pageH }))
  );
}

const JOINED_TOL_MM = 100;
function joinedKindsFor(o, groupKey, neighbours = []) {
  if (!neighbours.length || !o) return [];
  const h = o.round ? o.L : o.W;
  return [
    ...new Set(
      neighbours
        .filter(
          (n) =>
            n.key !== groupKey &&
            n.x >= o.x - JOINED_TOL_MM &&
            n.x <= o.x + o.L + JOINED_TOL_MM &&
            n.y >= o.y - JOINED_TOL_MM &&
            n.y <= o.y + h + JOINED_TOL_MM
        )
        .map((n) => n.kind)
        .filter(Boolean)
    ),
  ];
}

function isJoinedWithNeighbours(o, it, neighbours = []) {
  return joinedKindsFor(o, it?.groupKey, neighbours).length > 0;
}

/** The CAD piece right under the requirement's marker on the plan, with no place of its own (1:1 with Web pieces.js pieceAtMark). */
export function pieceAtMark(g, cadBoxes = [], { geo, sheetId } = {}, neighbours = []) {
  if (!g || !geo || !cadBoxes.length || sheetId == null) return null;
  const pageW = geo.w * geo.mmPerPx;
  const pageH = geo.h * geo.mmPerPx;
  const m = (g.Markers || []).find(
    (k) => String(k.SheetId) === String(sheetId) && typeof (k.x ?? k.X) === 'number' && typeof (k.y ?? k.Y) === 'number'
  );
  if (!m) return null;
  const mx = Number(m.x ?? m.X);
  const my = Number(m.y ?? m.Y);
  const c = cadPieceAt({ x: mx * pageW, y: my * pageH }, cadBoxes);
  if (!c || c.confidence === 'low') return null;
  let o = {
    key: c.key,
    x: Math.round(c.cx - c.L / 2),
    y: Math.round(c.cy - (c.round ? c.L : c.W) / 2),
    L: c.L,
    W: c.round ? c.L : c.W,
    round: Boolean(c.round),
    tilted: Boolean(c.tilted),
    confidence: c.confidence || 'high',
    outline: c.outline || null,
    source: 'cad',
    noPlace: true,
  };
  const joinedWith = joinedKindsFor(o, g.GroupKey, neighbours);
  if (joinedWith.length) o = { ...o, joinedWith };
  return o;
}

/** The printed size on the plan as a non-spatial original (1:1 with Web pieces.js printedOriginal). */
export function printedOriginal(g) {
  const s = g?.RequestedSize || {};
  const base = {
    x: null,
    y: null,
    r: 0,
    tilted: false,
    source: 'printed',
    label: g?.Kind || '',
    layer: '',
    confidence: 'high',
    outline: null,
    auto: true,
    noPlace: true,
  };
  if (s.DiameterMm > 0) {
    return { ...base, L: Math.round(s.DiameterMm), W: Math.round(s.DiameterMm), round: true };
  }
  return s.LengthMm > 0 && s.WidthMm > 0
    ? { ...base, L: Math.round(s.LengthMm), W: Math.round(s.WidthMm), round: false }
    : null;
}

/**
 * The largest sure CAD piece under the requirement's nearest number dot that holds no other furniture's number, or null.
 * 1:1 with Web PlanBoq/workspace/pieces.js ownPiece().
 */
function ownPiece(g, it, cadBoxes = [], { geo, sheetId } = {}, neighbours = []) {
  if (!g || !geo || !cadBoxes.length || sheetId == null) return null;
  const d = pieceDims(it);
  const pageW = geo.w * geo.mmPerPx;
  const pageH = geo.h * geo.mmPerPx;
  const cx = (Number(it.x) || 0) + d.w / 2;
  const cy = (Number(it.y) || 0) + d.h / 2;
  const mark = (g.Markers || [])
    .filter(
      (k) =>
        String(k.SheetId) === String(sheetId) &&
        typeof (k.x ?? k.X) === 'number' &&
        typeof (k.y ?? k.Y) === 'number'
    )
    .map((k) => ({ x: Number(k.x ?? k.X) * pageW, y: Number(k.y ?? k.Y) * pageH }))
    .sort((a, b) => Math.hypot(a.x - cx, a.y - cy) - Math.hypot(b.x - cx, b.y - cy))[0];
  if (!mark) return null;
  const best = cadBoxes
    .filter((c) => {
      if (c.confidence === 'low' || !cadPieceAt(mark, [c])) return false;
      const cand = {
        key: c.key,
        x: Math.round(c.cx - c.L / 2),
        y: Math.round(c.cy - (c.round ? c.L : c.W) / 2),
        L: c.L,
        W: c.round ? c.L : c.W,
        round: Boolean(c.round),
      };
      return !joinedKindsFor(cand, g.GroupKey, neighbours).length;
    })
    .sort((a, b) => (b.bw || b.L) * (b.bh || b.W) - (a.bw || a.L) * (a.bh || a.W))[0];
  if (!best) return null;
  return {
    key: best.key,
    x: Math.round(best.cx - best.L / 2),
    y: Math.round(best.cy - (best.round ? best.L : best.W) / 2),
    L: best.L,
    W: best.round ? best.L : best.W,
    round: Boolean(best.round),
    tilted: Boolean(best.tilted),
    confidence: best.confidence || 'high',
    outline: best.outline || null,
    source: 'cad',
    auto: true,
  };
}

/** Resolve architect original + joinedWith info for a placed piece (1:1 with Web withOriginals). */
export function originalOfPiece(it, cadBoxes = [], neighbours = [], _fallbackPtMm = null, ctx = {}) {
  if (!it) return null;
  let o = cadBoxes.length ? autoOriginal(it, cadBoxes) : null;
  if (o) {
    const joinedWith = joinedKindsFor(o, it?.groupKey, neighbours);
    if (!joinedWith.length) return { ...o, source: 'cad' };
    const own = ownPiece(ctx?.group, it, cadBoxes, ctx, neighbours);
    return own ? { ...own, set: o } : { ...o, source: 'cad', joinedWith };
  }
  if (!it.missingSize && ctx?.group) {
    return pieceAtMark(ctx.group, cadBoxes, ctx, neighbours) || printedOriginal(ctx.group);
  }
  return null;
}

/** Architect size lookup for every requirement group (1:1 with Web workspace/pieces.js architectSizes). */
export function architectSizesForGroups(groups = [], items = [], cadBoxes = [], geo, sheetId) {
  const out = {};
  if (!cadBoxes.length || !groups.length) return out;
  const neighbours = neighboursOf(groups, sheetId, geo);
  const pageW = geo ? geo.w * geo.mmPerPx : 0;
  const pageH = geo ? geo.h * geo.mmPerPx : 0;

  groups.forEach((g) => {
    const placed = items.find((i) => i.groupKey === g.GroupKey);
    let o = placed ? originalOfPiece(placed, cadBoxes, neighbours) : null;
    if (o && o.source === 'printed') o = null;
    if (!o && geo && sheetId != null) {
      const m = (g.Markers || []).find(
        (k) => String(k.SheetId) === String(sheetId) && typeof k.x === 'number' && typeof k.y === 'number'
      );
      const c = m ? cadPieceAt({ x: m.x * pageW, y: m.y * pageH }, cadBoxes) : null;
      if (c) {
        o = {
          key: c.key,
          x: Math.round(c.cx - c.L / 2),
          y: Math.round(c.cy - (c.round ? c.L : c.W) / 2),
          L: c.L,
          W: c.round ? c.L : c.W,
          round: Boolean(c.round),
          confidence: c.confidence || 'high',
        };
        const joinedWith = joinedKindsFor(o, g.GroupKey, neighbours);
        if (joinedWith.length) o.joinedWith = joinedWith;
      }
    }
    if (!o || o.confidence === 'low') return;
    out[g.GroupKey] =
      o.joinedWith && o.joinedWith.length
        ? 'Not separate'
        : o.round
          ? `Ø${Math.round(o.L)} mm`
          : `${Math.round(o.L)} × ${Math.round(o.W)} mm`;
  });
  return out;
}

function shapeCompareDiffsMm(o, nextBox) {
  const oLong = Math.max(o.L, o.W);
  const origPoly = o.outline || rectPolyMm(o.x, o.y, o.L, o.W);
  const nextPoly = rectPolyMm(nextBox.x, nextBox.y, nextBox.w, nextBox.h);
  const thin = Math.max(10, o.outline ? 0.045 * oLong : 0);
  const keep = (rings) =>
    rings
      .filter((r) => {
        const b = polyBoxMm(r);
        return polyAreaMm(r) / Math.max(1, b.x1 - b.x0, b.y1 - b.y0) >= thin;
      })
      .map((pts) => ({ pts }));
  return {
    extra: keep(outsideOutlinesMm(nextPoly, origPoly)),
    unused: keep(outsideOutlinesMm(origPoly, nextPoly)),
  };
}

/**
 * Exact 1:1 port of Web workspace/pieces.js comparisonsOf + compare.js:
 * Returns [{ id, original, extra, unused }] in mm-space for drawing overlapping plan vs selected item shapes.
 * Skips `noPlace` originals (size only — no box drawn on the canvas).
 */
export function comparisonsOf(items = [], cadBoxes = [], neighbours = []) {
  if (!items.length || !cadBoxes.length) return [];
  const out = [];
  items.forEach((it) => {
    if (!it || it.missingSize) return;
    const o = autoOriginal(it, cadBoxes);
    if (!o || o.noPlace) return;
    const origBox = { x: o.x, y: o.y, w: o.L, h: o.round ? o.L : o.W };
    const joined = isJoinedWithNeighbours(o, it, neighbours);
    const sure = o.confidence !== 'low' && !joined;
    const byRects = sure && !o.tilted && !o.round && !it.round;
    const nextBox = pieceBox(it);
    let extra = [];
    let unused = [];
    if (byRects) {
      if (o.outline && o.outline.length >= 3) {
        const shaped = shapeCompareDiffsMm(o, nextBox);
        extra = shaped.extra;
        unused = shaped.unused;
      } else {
        extra = rectMinus(nextBox, origBox);
        unused = rectMinus(origBox, nextBox);
      }
    }
    out.push({
      id: it.id,
      original: { ...origBox, outline: o.outline || null },
      extra,
      unused,
    });
  });
  return out;
}

/** Plain-language comparison card (1:1 with Web compare.js narrate). */
export function narrateComparison(orig, item) {
  if (!orig || !item || item.missingSize) return null;
  const oSides = (orig.round ? [orig.L, orig.L] : [orig.L, orig.W]).sort((a, b) => b - a);
  const nSides = (item.round ? [item.L, item.L] : [item.L, item.W]).sort((a, b) => b - a);
  const dLong = Math.round(nSides[0] - oSides[0]);
  const dShort = Math.round(nSides[1] - oSides[1]);
  const up = dLong > 10 || (!orig.round && !item.round && dShort > 10);
  const down = dLong < -10 || (!orig.round && !item.round && dShort < -10);
  const tone = up && down ? 'mixed' : up ? 'larger' : down ? 'smaller' : 'same';
  const parts = [];
  if (Math.abs(dLong) > 10) parts.push(`${Math.abs(dLong)} mm ${dLong > 0 ? 'longer' : 'shorter'}`);
  if (!orig.round && !item.round && Math.abs(dShort) > 10) {
    parts.push(`${Math.abs(dShort)} mm ${dShort > 0 ? 'wider' : 'narrower'}`);
  }
  const headline = parts.length ? parts.join(', ') : "Same size as the architect's piece";
  const architect = orig.round ? `Ø${orig.L} mm` : `${orig.L} × ${orig.W} mm`;
  const yours = item.round ? `Ø${Math.round(item.L)} mm` : `${Math.round(item.L)} × ${Math.round(item.W)} mm`;
  const angle = orig.tilted
    ? 'It is drawn at an angle on the plan, so only length and width are compared.'
    : null;
  return { headline, tone, architect, yours, angle };
}

/** Percent floor area difference vs plan's requested size (1:1 with Web pieces.js vsRequestedPct). */
export function vsRequestedPct(it, group) {
  if (!it || it.missingSize) return null;
  const s = group?.RequestedSize || {};
  const want = s.DiameterMm
    ? Math.PI * (s.DiameterMm / 2) ** 2
    : s.LengthMm && s.WidthMm
      ? s.LengthMm * s.WidthMm
      : null;
  if (!want) return null;
  const have = it.round ? Math.PI * (it.L / 2) ** 2 : it.L * it.W;
  return Math.round((have / want - 1) * 100);
}

const POLY_EPS_MM = 1;
const SAME_PIECE_SHARE = 0.5;

const rectPoly = (x, y, w, h) => [
  { x, y },
  { x: x + w, y },
  { x: x + w, y: y + h },
  { x, y: y + h },
];

const polyOrient = (a, b, c) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
const segsCrossProperly = (a, b, c, d) =>
  polyOrient(a, b, c) * polyOrient(a, b, d) < 0 &&
  polyOrient(c, d, a) * polyOrient(c, d, b) < 0;

function distToSeg(p, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2)) : 0;
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

const onPolyEdge = (p, poly) => {
  for (let i = 0; i < poly.length; i += 1) {
    if (distToSeg(p, poly[i], poly[(i + 1) % poly.length]) <= POLY_EPS_MM) return true;
  }
  return false;
};

const polyEdgesCross = (a, b) => {
  for (let i = 0; i < a.length; i += 1) {
    const a1 = a[i];
    const a2 = a[(i + 1) % a.length];
    for (let j = 0; j < b.length; j += 1) {
      if (segsCrossProperly(a1, a2, b[j], b[(j + 1) % b.length])) return true;
    }
  }
  return false;
};

const strictlyInPoly = (p, poly) => pointInPoly(p, poly) && !onPolyEdge(p, poly);

/** 1:1 with Web polygon.js polygonsOverlap: touching along an edge or corner is not overlapping. */
function polygonsOverlap(a, b) {
  if (!a || !b || a.length < 3 || b.length < 3) return false;
  if (polyEdgesCross(a, b)) return true;
  if (a.some((p) => strictlyInPoly(p, b)) || b.some((p) => strictlyInPoly(p, a))) return true;
  return (
    a.length === b.length &&
    a.every((p, i) => Math.hypot(p.x - b[i].x, p.y - b[i].y) <= POLY_EPS_MM)
  );
}

/** 1:1 with Web fit.js boxInRoom: all four corners inside (1mm inward tolerance) and no room wall cuts across. */
function boxInRoom(b, room) {
  if (!room || room.length < 3) return true;
  const inset = rectPoly(b.x + 1, b.y + 1, Math.max(0, b.w - 2), Math.max(0, b.h - 2));
  if (!inset.every((p) => pointInPoly(p, room) || onPolyEdge(p, room))) return false;
  if (polyEdgesCross(inset, room)) return false;
  return true;
}

const rectsOverlap = (a, b) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

function boxShare(a, b) {
  const iw = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const ih = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  if (iw <= 0 || ih <= 0) return 0;
  const minArea = Math.min(a.w * a.h, b.w * b.h);
  return minArea > 0 ? (iw * ih) / minArea : 0;
}

/**
 * Architect CAD pieces inside the room that are NOT being replaced by a placed piece.
 * 1:1 with Web pages/roomviz/pieceRemove.js obstaclesOf(pieces, items, room).
 */
export function cadObstaclesInRoom(cadBoxes = [], items = [], roomMm = []) {
  if (!cadBoxes.length || !roomMm || roomMm.length < 3) return [];
  const rb = polyBounds(roomMm);
  const originals = [];
  items.forEach((it) => {
    const orig = it?.original && !it.original.noPlace ? it.original : autoOriginal(it, cadBoxes);
    if (!orig) return;
    const w = orig.bw || orig.L;
    const h = orig.bh || (orig.round ? orig.L : orig.W);
    const x = Number.isFinite(orig.x) ? orig.x : orig.cx - w / 2;
    const y = Number.isFinite(orig.y) ? orig.y : orig.cy - h / 2;
    if (Number.isFinite(x) && Number.isFinite(y) && w > 0 && h > 0) {
      originals.push({ x, y, w, h });
    }
  });

  return cadBoxes
    .filter((c) => c.confidence !== 'low' && c.source !== 'near')
    .map((c) => ({
      c,
      box: {
        x: c.cx - (c.bw || c.L) / 2,
        y: c.cy - (c.bh || c.W) / 2,
        w: c.bw || c.L,
        h: c.bh || c.W,
      },
    }))
    .filter(
      ({ box }) =>
        box.x < rb.x + rb.w &&
        box.x + box.w > rb.x &&
        box.y < rb.y + rb.h &&
        box.y + box.h > rb.y
    )
    .filter(({ box }) => !originals.some((o) => boxShare(box, o) >= SAME_PIECE_SHARE))
    .map(({ c, box }) => ({
      id: `cad_${c.key}`,
      x: box.x,
      y: box.y,
      w: box.w,
      h: box.h,
      poly: c.outline && c.outline.length >= 3 ? c.outline : null,
      name: `the architect's ${describeCadPiece(c)}`,
    }));
}

/**
 * Check fit problems for a piece against room polygon, other placed pieces, and CAD obstacles.
 * 1:1 with Web RoomBoard/fit.js problems() + PlanBoq/workspace/pieces.js othersFor().
 */
export function pieceProblems(it, others = [], roomMm = [], obstacles = []) {
  if (!it || it.missingSize || !roomMm || roomMm.length < 3) return [];
  const box = pieceBox(it);
  const boxPoly = rectPoly(box.x, box.y, box.w, box.h);
  const issues = [];
  if (!boxInRoom(box, roomMm)) {
    issues.push('sticks out of the room');
  }
  others.forEach((o) => {
    if (o.id === it.id || o.missingSize) return;
    // Web othersFor: ignore draft alternatives of same requirement, but check two finalized pieces of same requirement
    if (o.groupKey === it.groupKey && !(o.finalized && it.finalized)) return;
    if (rectsOverlap(box, pieceBox(o))) {
      issues.push(`touches ${o.name || 'another piece'}`);
    }
  });
  obstacles.forEach((obs) => {
    const hit = obs.poly
      ? polygonsOverlap(boxPoly, obs.poly)
      : rectsOverlap(box, obs);
    if (hit) {
      issues.push(`touches ${obs.name}`);
    }
  });
  return [...new Set(issues)];
}

export function nearestWallGapMm(it, roomMm = []) {
  if (!it || !roomMm || roomMm.length < 3) return 0;
  const box = pieceBox(it);
  const rb = polyBounds(roomMm);
  return Math.max(
    0,
    Math.round(
      Math.min(
        box.x - rb.x,
        box.y - rb.y,
        rb.x + rb.w - (box.x + box.w),
        rb.y + rb.h - (box.y + box.h)
      )
    )
  );
}

export function formatPieceSize(it) {
  if (!it || it.missingSize) return 'no size';
  return it.round
    ? `dia ${Math.round(it.L)} mm`
    : `${Math.round(it.L)} × ${Math.round(it.W)}${it.H ? ` × ${Math.round(it.H)}` : ''} mm`;
}

export function placeInRoom(it, others = [], roomMm = [], nearPtMm = null) {
  const rb = polyBounds(roomMm);
  const { w, h } = pieceDims(it);
  if (nearPtMm && typeof nearPtMm.x === 'number' && typeof nearPtMm.y === 'number') {
    const nx = Math.min(rb.x + rb.w - w, Math.max(rb.x, nearPtMm.x - w / 2));
    const ny = Math.min(rb.y + rb.h - h, Math.max(rb.y, nearPtMm.y - h / 2));
    return { x: Math.round(nx), y: Math.round(ny) };
  }
  const cx = rb.x + Math.max(0, (rb.w - w) / 2);
  const cy = rb.y + Math.max(0, (rb.h - h) / 2);
  const candidate = { ...it, x: cx, y: cy };
  if (pieceProblems(candidate, others, roomMm).length === 0) return { x: Math.round(cx), y: Math.round(cy) };
  const step = Math.max(150, Math.min(w, h) / 2);
  for (let y = rb.y + 40; y + h <= rb.y + rb.h - 20; y += step) {
    for (let x = rb.x + 40; x + w <= rb.x + rb.w - 20; x += step) {
      if (pieceProblems({ ...it, x, y }, others, roomMm).length === 0) {
        return { x: Math.round(x), y: Math.round(y) };
      }
    }
  }
  return { x: Math.round(cx), y: Math.round(cy) };
}

/**
 * 1:1 port of Web RoomBoard/report.js + workspace/report.js:
 * Builds the exact payload for POST /room-viz/report-pdf so Mobile downloads
 * the identical PDF report as Web (KPIs cover, redrawn CAD pages, furniture boxes,
 * product photos, architect comparisons, grouped table rows, and removed CAD items).
 */
export const linesPath = (n, w, h) => {
  if (!Array.isArray(n) || n.length < 4) return '';
  let d = '';
  for (let i = 0; i + 3 < n.length; i += 4) {
    d += `M${(n[i] * w) / 1000} ${(n[i + 1] * h) / 1000}L${(n[i + 2] * w) / 1000} ${(n[i + 3] * h) / 1000}`;
  }
  return d;
};

export const coverWidth = (w) => (Number(w) || 1000) / 480;

export function buildLayoutReportPayload({
  plan,
  board,
  groups = [],
  pictures = {},
  cadPiecesBySheet = {},
  photoBase64ByUrl = {},
  kpis = [],
}) {
  const photos = {};
  const pages = [];
  const leftOut = [];
  const finalizedPieces = (board?.Pieces || []).filter((p) => p.Finalized);
  const draftsCount = (board?.Pieces || []).filter((p) => !p.Finalized).length;

  (board?.Sheets || []).forEach((sheet) => {
    const roomsHere = (board?.Rooms || []).filter(
      (r) =>
        r.SheetId === sheet.SheetId &&
        finalizedPieces.some((p) => p.RoomId === r.RoomId)
    );
    // PR #45: check-list numbers on the marks (solid red ball when Remaining > 0)
    const balls = groups
      .filter(
        (g) =>
          (g.Remaining || 0) > 0 ||
          !finalizedPieces.some((p) => p.GroupKey === g.GroupKey)
      )
      .flatMap((g) =>
        (g.Markers || [])
          .filter((m) => m.SheetId === sheet.SheetId)
          .map((m) => ({
            no: m.No,
            x: m.x,
            y: m.y,
            buy: (g.Remaining || 0) > 0,
          }))
      );
    if (!roomsHere.length && !balls.length) return;
    const pic = pictures[sheet.SheetId];
    if (!pic || !pic.image || (roomsHere.length && !sheet.PageWidthMm)) {
      leftOut.push(sheet.Title || `Page ${sheet.PageNo || ''}`.trim());
      return;
    }

    const geo = {
      w: pic.w,
      h: pic.h,
      mmPerPx: sheet.PageWidthMm ? Number(sheet.PageWidthMm) / pic.w : 1,
    };
    const cadBoxes = cadCandidates(cadPiecesBySheet[sheet.SheetId] || [], geo);
    let no = 0;
    const pagePieces = [];
    const pageRooms = [];

    roomsHere.forEach((r) => {
      const mineGroups = groups.filter((g) => g.Room?.RoomId === r.RoomId);
      const roomName = mineGroups[0]?.Room?.Name || r.Name || `Room ${r.RoomId}`;
      const outlineNorm =
        Array.isArray(r.Outline) && r.Outline.length >= 3
          ? r.Outline.map((pt) => ({ x: Number(pt.x), y: Number(pt.y) }))
          : [
            { x: 0.08, y: 0.08 },
            { x: 0.92, y: 0.08 },
            { x: 0.92, y: 0.92 },
            { x: 0.08, y: 0.92 },
          ];
      const roomMm = outlineNorm.map((pt) => ({
        x: pt.x * geo.w * geo.mmPerPx,
        y: pt.y * geo.h * geo.mmPerPx,
      }));
      const localItems = finalizedPieces
        .filter((p) => p.RoomId === r.RoomId)
        .map((p) => toLocalPiece(p, geo, colorOfGroup(mineGroups, p.GroupKey)));

      const obstacles = cadObstaclesInRoom(cadBoxes, localItems, roomMm);

      localItems.forEach((it) => {
        no += 1;
        const d = pieceDims(it);
        const photoKey = it.code || it.name;
        const b64 = it.image ? photoBase64ByUrl[it.image] : null;
        if (b64 && !photos[photoKey]) photos[photoKey] = b64;

        let status = 'fits';
        let note = it.source === 'estimate' ? 'size is an AI estimate' : '';
        if (it.missingSize) {
          status = 'nosize';
          note = 'add the size';
        } else if (!r.Outline) {
          status = 'unchecked';
          note = 'room outline not confirmed';
        } else {
          const why = pieceProblems(it, localItems, roomMm, obstacles);
          if (why.length) {
            status = 'check';
            note = why.join(', ');
          }
        }

        // Architect comparison (1:1 with Web compareOf + RoomBoard/report.js + PR #42 noPlace)
        let compare = null;
        const grp = mineGroups.find((g) => g.GroupKey === it.groupKey) || null;
        const orig = !it.missingSize
          ? autoOriginal(it, cadBoxes) ||
            pieceAtMark(
              grp,
              cadBoxes,
              { geo, sheetId: sheet.SheetId },
              neighboursOf(mineGroups, sheet.SheetId, geo)
            ) ||
            printedOriginal(grp)
          : null;
        if (orig && orig.confidence !== 'low' && !it.missingSize) {
          const placed = !orig.noPlace && Number.isFinite(orig.x) && Number.isFinite(orig.y);
          const origBox = placed ? { x: orig.x, y: orig.y, w: orig.L, h: orig.round ? orig.L : orig.W } : null;
          const byRects = placed && !orig.tilted && !orig.round && !it.round;
          const nextBox = pieceBox(it);
          const extra = byRects ? rectMinus(nextBox, origBox) : [];
          const unused = byRects ? rectMinus(origBox, nextBox) : [];
          const narr = narrateComparison(orig, it);
          const fp = (pt) => ({
            x: pt.x / geo.mmPerPx / geo.w,
            y: pt.y / geo.mmPerPx / geo.h,
          });
          const fr = (rect) => ({
            x: rect.x / geo.mmPerPx / geo.w,
            y: rect.y / geo.mmPerPx / geo.h,
            w: rect.w / geo.mmPerPx / geo.w,
            h: rect.h / geo.mmPerPx / geo.h,
          });
          compare = {
            status: narr?.tone || 'same',
            original: narr?.architect || '',
            next: narr?.yours || '',
            diff: narr?.headline || '',
            source:
              orig.source === 'printed'
                ? 'printed on the plan'
                : 'measured from the drawing',
            note: orig.tilted ? 'original drawn at an angle: sizes only' : '',
            box: origBox ? fr(origBox) : null,
            outline: placed && orig.outline ? orig.outline.map(fp) : null,
            extra: extra.map(fr),
            unused: unused.map(fr),
          };
        }

        const sizeText = it.missingSize
          ? 'no size'
          : it.round
            ? `diameter ${Math.round(it.L)} mm`
            : `${Math.round(it.L)} x ${Math.round(it.W)}${it.H ? ` x ${Math.round(it.H)}` : ''} mm`;

        const pieceNo = grp?.Numbers?.[0] || no;
        pagePieces.push({
          no: pieceNo,
          name: it.name,
          code: it.code || '',
          room: roomName,
          size: sizeText,
          x: it.x / geo.mmPerPx / geo.w,
          y: it.y / geo.mmPerPx / geo.h,
          w: d.w / geo.mmPerPx / geo.w,
          h: d.h / geo.mmPerPx / geo.h,
          round: Boolean(it.round),
          outline: [],
          color: it.color,
          photo: b64 ? photoKey : null,
          status,
          note,
          compare,
        });
      });

      pageRooms.push({ name: roomName, outline: outlineNorm });
    });

    // Group identical rows (1:1 with Web groupRows)
    const WORST = { fits: 0, unchecked: 1, nosize: 2, check: 3 };
    const rowMap = new Map();
    pagePieces.forEach((p) => {
      const key = `${p.code || p.name}|${p.size}|${p.compare ? `${p.compare.status}|${p.compare.original}` : ''}`;
      rowMap.set(key, [...(rowMap.get(key) || []), p]);
    });
    const rows = [...rowMap.values()].map((list) => {
      const first = list[0];
      return {
        name: first.name,
        code: first.code,
        rooms: [...new Set(list.map((p) => p.room))].join(', '),
        size: first.size,
        qty: list.length,
        nos: list.map((p) => p.no),
        status: list.reduce((w, p) => (WORST[p.status] > WORST[w] ? p.status : w), first.status),
        note: [...new Set(list.map((p) => p.note).filter(Boolean))].join('; '),
        photo: (list.find((p) => p.photo) || {}).photo || null,
        compare: first.compare
          ? {
            status: first.compare.status,
            original: first.compare.original,
            next: first.compare.next,
            diff: first.compare.diff,
            source: first.compare.source,
            note: first.compare.note,
          }
          : null,
      };
    });

    const removed = (sheet.Removed || []).flatMap((g) => g.Items || []);
    pages.push({
      title: sheet.Title || `Page ${sheet.PageNo || ''}`.trim(),
      image: pic.image,
      rooms: pageRooms,
      pieces: pagePieces,
      balls,
      rows,
      removed,
    });
  });

  const totalReq = groups.reduce((s, g) => s + Number(g.Required || 0), 0);
  const totalDone = groups.reduce(
    (s, g) => s + Math.min(Number(g.Finalized || 0), Number(g.Required || 0)),
    0
  );
  const subtitle = [
    `Manual furniture selection: ${totalDone} of ${totalReq} pieces finalized`,
    draftsCount > 0 ? `${draftsCount} draft${draftsCount === 1 ? '' : 's'} not included` : '',
  ]
    .filter(Boolean)
    .join(' · ');

  const summaryKpis = (kpis || []).map((k) => ({
    label: String(k.label),
    value: String(k.value).replace(/₹/g, 'Rs '),
  }));

  return {
    payload: {
      title: plan?.ProjectName || 'Furniture Layout Report',
      subtitle,
      pages,
      photos,
      kpis: summaryKpis,
    },
    leftOut,
  };
}

// ---- Scale parsing & proposal (1:1 port of Web fit.js + scaleProposal.js) ----
const SCALE_MM = { mm: 1, cm: 10, m: 1000, ft: 304.8, in: 25.4 };
const MIN_PAGE_MM = 3000;
const MAX_PAGE_MM = 500000;

export function parseLengthMm(text) {
  const s = String(text ?? '')
    .trim()
    .toLowerCase()
    .replace(/(\d)?\s*([½¼¾])/g, (_, d, f) => `${d || ''} ${{ '½': '1/2', '¼': '1/4', '¾': '3/4' }[f]}`);
  if (!s) return null;
  const inches = (a, b, c) => Number(a) + (b ? Number(b) / Number(c) : 0);
  const IN = '(\\d+(?:\\.\\d+)?)(?:\\s+(\\d+)\\/(\\d+))?';
  const fi = s.match(new RegExp(`^(\\d+(?:\\.\\d+)?)\\s*(?:'|ft|feet)\\s*-?\\s*(?:${IN}\\s*(?:"|in|inch|inches)?)?$`));
  if (fi) {
    return Math.round((Number(fi[1]) * 12 + (fi[2] ? inches(fi[2], fi[3], fi[4]) : 0)) * SCALE_MM.in);
  }
  const m = s.match(new RegExp(`^${IN}\\s*(mm|cm|m|in|"|inch|inches)?$`));
  if (!m) return null;
  const unit = m[4] === '"' || m[4] === 'inch' || m[4] === 'inches' ? 'in' : m[4] || 'mm';
  return Math.round(inches(m[1], m[2], m[3]) * SCALE_MM[unit]);
}

const medianNum = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
};

function scaleFromRefs(refs, w, h) {
  const pts = (refs || [])
    .map((ref) => ({
      ref,
      mm: parseLengthMm(ref.text),
      len: Math.hypot((ref.x2 - ref.x1) * w, (ref.y2 - ref.y1) * h),
    }))
    .filter((p) => p.mm > 0 && p.len > 0);
  if (!pts.length) return null;
  const fitLine = (set) => {
    const slopes = [];
    set.forEach((a, i) =>
      set.slice(i + 1).forEach((b) => {
        if (Math.abs(a.mm - b.mm) >= 0.5 * Math.max(a.mm, b.mm)) {
          slopes.push((b.len - a.len) / (b.mm - a.mm));
        }
      })
    );
    if (!slopes.length) return null;
    const slope = medianNum(slopes);
    return { slope, overshoot: medianNum(set.map((p) => p.len - slope * p.mm)) };
  };
  const near = (f) =>
    pts.filter((p) => Math.abs(p.len - (f.slope * p.mm + f.overshoot)) <= Math.max(3, 0.03 * p.len));
  let f = fitLine(pts);
  if (f && f.slope > 0) f = fitLine(near(f)) || f;
  if (f && f.slope > 0) {
    const agree = near(f);
    if (agree.length >= 2) {
      return {
        mmPerPx: 1 / f.slope,
        lines: agree.map((p) => p.ref),
        used: agree.length,
        total: pts.length,
        sure: agree.length >= 3 && agree.length * 2 >= pts.length,
      };
    }
  }
  return null;
}

export function proposeSheetScale(dimensions, scaleRefs, w, h) {
  const fromPdf = scaleFromRefs(dimensions || [], w, h);
  const fromAi = scaleFromRefs(scaleRefs || [], w, h);
  const believable = [fromPdf, fromAi].filter(
    (x) => x && x.mmPerPx * w >= MIN_PAGE_MM && x.mmPerPx * w <= MAX_PAGE_MM
  );
  const best = believable.find((x) => x.sure) || believable[0];
  if (!best) return null;
  const pdf = best === fromPdf;
  return {
    ...best,
    pageWidthMm: Math.round(best.mmPerPx * w),
    source: pdf ? 'the PDF' : 'AI',
    sourceKey: pdf ? 'pdf' : 'ai',
  };
}
