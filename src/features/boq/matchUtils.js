import { formatIndian, percentText } from './boqReviewUtils';

const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;

export const moneyRound = (v) => formatIndian(Math.round(Number(v) || 0));

export const fmtPrice = (v, sym = '¥') => `${sym}${moneyRound(v)}`;

export function pickedOf(group) {
  const picks = (group?.Options || []).filter((o) => o.SelectedQuantity > 0);
  const total = picks.reduce((n, o) => n + o.SelectedQuantity, 0);
  return { total, split: picks.length > 1 ? picks.map((o) => o.SelectedQuantity) : [], picks };
}

export function stateOf(group) {
  const { total } = pickedOf(group);
  const diff = total - (group?.Quantity || 0);
  return {
    kind: total === 0 ? 'none' : diff === 0 ? 'match' : diff < 0 ? 'fewer' : 'more',
    diff: Math.abs(diff),
    total,
  };
}

export function finalStatus(group) {
  const qty = group?.Quantity || 0;
  const done = Math.min(group?.FinalizedQuantity || 0, qty);
  return {
    done,
    left: Math.max(0, qty - done),
    isDone: done >= qty && qty > 0,
  };
}

export const startQuantity = (group) => Math.max(1, (group?.Quantity || 1) - pickedOf(group).total);

export const moreOptions = (group) => (group?.Options || []).filter((o) => !(o.SelectedQuantity > 0));

export function rowsOf(groups = []) {
  return groups.flatMap((g, i) => {
    const { picks } = pickedOf(g);
    if (!picks.length) {
      return [{ key: `${g.GroupKey}|empty`, kind: 'empty', group: g, n: i + 1, k: 0, option: null }];
    }
    return picks.map((o, k) => ({
      key: `${g.GroupKey}|${o.ItemId}`,
      kind: k === 0 ? 'main' : 'added',
      group: g,
      n: i + 1,
      k,
      option: o,
    }));
  });
}

export function productNotes(group, option) {
  const anchor = pickedOf(group).picks[0] || (group?.Options || [])[0];
  const gid = option?.ProductGroupId;
  const family =
    gid === null || gid === undefined
      ? []
      : (group?.Options || []).filter((o) => o.ProductGroupId === gid);
  const sameProduct = Boolean(
    anchor && option !== anchor && gid !== null && gid !== undefined && anchor.ProductGroupId === gid
  );
  const lowest =
    family.length > 1 &&
    family.every((o) => o === option || Number(option.UnitCustomerPrice) < Number(o.UnitCustomerPrice));
  return { sameProduct, lowest };
}

export function lowestPrice(group, extra = []) {
  const prices = [...(group?.Options || []), ...extra]
    .map((o) => o.UnitCustomerPrice)
    .filter((p) => p !== null && p !== undefined && Number.isFinite(Number(p)))
    .map(Number);
  return prices.length > 1 ? Math.min(...prices) : null;
}

export function totalsOf(groups, plan, furnitureBudget, previous = {}) {
  const picked = (g) => (g.Options || []).filter((o) => o.SelectedQuantity > 0);
  const furnitureTotal = round2(
    groups.reduce(
      (n, g) =>
        n +
        picked(g).reduce(
          (m, o) => m + round2(Number(o.UnitCustomerPrice || 0) * o.SelectedQuantity),
          0
        ),
      0
    )
  );
  const hasBudget =
    plan?.BudgetAmount !== null && plan?.BudgetAmount !== undefined && plan?.BudgetAmount !== '';
  const base = hasBudget ? Number(plan.BudgetAmount) : furnitureTotal;
  const service = round2((base * Number(plan?.ServiceChargePercent || 0)) / 100);
  const logistics = round2((base * Number(plan?.LogisticsPercent || 0)) / 100);
  const cap =
    furnitureBudget === null || furnitureBudget === undefined ? null : Number(furnitureBudget);
  const within = cap === null || furnitureTotal <= cap;
  const priced = groups.filter((g) => picked(g).length).length;
  return {
    ...previous,
    FurnitureTotal: furnitureTotal,
    ServiceChargeAmount: service,
    LogisticsAmount: logistics,
    ClientPays: round2(furnitureTotal + service + logistics),
    WithinBudget: within,
    BudgetLeft: cap === null ? null : within ? round2(cap - furnitureTotal) : 0,
    OverBudgetBy: cap !== null && furnitureTotal > cap ? round2(furnitureTotal - cap) : 0,
    PricedGroups: priced,
    UnpricedGroups: groups.length - priced,
    LeftOutGroups: groups.filter((g) => g.Skipped).length,
  };
}

export function withPicks(data, plan, groupKey, picks, extra = null, finalized = false) {
  const quantity = new Map(picks.map((p) => [Number(p.ItemId), Number(p.Quantity)]));
  const Groups = (data?.Groups || []).map((g) => {
    if (g.GroupKey !== groupKey) return g;
    const options =
      extra && !g.Options.some((o) => o.ItemId === extra.ItemId)
        ? [...g.Options, extra]
        : g.Options;
    const Options = options.map((o) => {
      const q = quantity.get(o.ItemId) || 0;
      return (o.SelectedQuantity || 0) === q
        ? o
        : { ...o, SelectedQuantity: q, IsSelected: q > 0 };
    });
    const total = [...quantity.values()].reduce((n, q) => n + q, 0);
    return {
      ...g,
      Options,
      SelectedQuantity: total,
      FinalizedQuantity: finalized ? total : 0,
      Skipped: picks.length === 0,
      SelectedBy: picks.length ? 'You' : null,
      NeedsChoice: false,
    };
  });
  return { ...data, Groups, Totals: totalsOf(Groups, plan, data?.FurnitureBudget, data?.Totals) };
}

export const unpickedGroups = (groups = []) =>
  groups.filter((g) => !g.Skipped && !(g.SelectedQuantity > 0));

export const factoryNamesOf = (options = []) =>
  [...new Set(options.map((o) => o.FactoryName).filter(Boolean))].sort((a, b) =>
    a.localeCompare(b)
  );

export function filterByFactoryAndPrice(options = [], { factories = [], min = null, max = null } = {}) {
  const open = (v) => v === null || v === undefined || v === '';
  return options.filter((o) => {
    const price = Number(o.UnitCustomerPrice);
    return (
      (!factories.length || factories.includes(o.FactoryName)) &&
      (open(min) || price >= Number(min)) &&
      (open(max) || price <= Number(max))
    );
  });
}

export function priceLines(o) {
  return {
    mrp: o?.Mrp === undefined ? null : o.Mrp,
    customer: { percent: o?.CustomerDiscountPercent || 0, price: o?.UnitCustomerPrice },
    factory:
      o?.UnitFactoryCost === undefined
        ? null
        : { percent: o?.FactoryDiscountPercent || 0, price: o?.UnitFactoryCost },
  };
}

export const roomOf = (g) => ({
  id: String((g?.Room && g.Room.RoomId) ?? 'none'),
  name: (g?.Room && g.Room.Name) || 'Other',
});

export const passes = (g, { room, kind } = {}) =>
  (!room || roomOf(g).id === room) && (!kind || g.Kind === kind);

export function filterOptions(groups = []) {
  const tally = (key, label) => {
    const m = new Map();
    groups.forEach((g) => {
      const k = key(g);
      m.set(k, { value: k, label: label(g), count: (m.get(k) ? m.get(k).count : 0) + 1 });
    });
    return [...m.values()];
  };
  return {
    rooms: tally((g) => roomOf(g).id, (g) => roomOf(g).name),
    kinds: tally((g) => g.Kind, (g) => g.Kind),
  };
}

export function reqTotalsOf(items = []) {
  let Required = 0;
  let Done = 0;
  let Extra = 0;
  let GroupsDone = 0;
  items.forEach((g) => {
    const req = Number(g.Required || 0);
    const fin = Number(g.Finalized || 0);
    Required += req;
    Done += Math.min(fin, req);
    if (fin > req) Extra += fin - req;
    if (fin >= req && req > 0) GroupsDone += 1;
  });
  return {
    Required,
    Done,
    Remaining: Math.max(0, Required - Done),
    Extra,
    Groups: items.length,
    GroupsDone,
  };
}

export const totalsOfMatches = (groups = []) =>
  reqTotalsOf(
    groups.map((g) => ({
      Required: g.Quantity,
      Finalized: finalStatus(g).done,
    }))
  );

export function buildPlanKpis({ plan, totals, extraPieces = 0, furnitureTotal = null }) {
  return [
    // { label: 'Item Types', value: String(plan?.Summary?.Lines ?? 0) },
    { label: 'Total Pieces', value: String(plan?.Summary?.Pieces ?? 0) },
    { label: 'Finalized', value: String(totals?.Done ?? 0) },
    { label: 'Remaining', value: String(totals?.Remaining ?? 0) },
    { label: 'Extra Pieces', value: String(extraPieces || 0) },
    ...(plan?.BudgetAmount != null
      ? [{ label: 'Your Budget', value: `₹ ${formatIndian(plan.BudgetAmount)}` }]
      : []),
    { label: 'Service Charge', value: percentText(plan?.ServiceChargePercent) },
    { label: 'Logistics Charge', value: percentText(plan?.LogisticsPercent) },
    {
      label: 'Conversion Rate',
      value: plan?.ConversionRate ? `1 ¥ = ₹${Number(plan.ConversionRate)}` : 'Not decided',
    },
    {
      label: 'Furniture Total',
      value: furnitureTotal === null || furnitureTotal === undefined ? '...' : moneyRound(furnitureTotal),
    },
  ];
}
