import { SplitSession, CalculationResult, PersonResult, ItemResult, SettlementTransaction, SplitMode, ReceiptItem } from '@/types';
import { minimizeDebts } from './debtMinimization';

// ─── Formatting helpers ──────────────────────────────────────────

export function formatCents(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

export function parseDollarsToCents(value: string): number {
  const cleaned = value.replace(/[^\d.]/g, '');
  if (!cleaned) return 0;
  return Math.round(parseFloat(cleaned) * 100);
}

// ─── Rounding helper ─────────────────────────────────────────────
// Distributes a total number of cents across N slots using round-robin.
// Returns an array of length N whose sum equals `totalCents`.

function distributeCents(totalCents: number, n: number): number[] {
  if (n === 0) return [];
  const base = Math.floor(totalCents / n);
  const remainder = totalCents % n;
  const shares = Array<number>(n).fill(base);
  for (let i = 0; i < remainder; i++) {
    shares[i] += 1;
  }
  return shares;
}

// ─── Item share calculation (base price only) ────────────────────
// Given an item's price and allocations, returns a Map<personId, baseShareCents>.

function computeBaseShares(item: ReceiptItem): Map<string, number> {
  const shares = new Map<string, number>();
  const allocs = item.allocations;
  if (allocs.length === 0) return shares;

  // Single person gets the whole amount.
  if (allocs.length === 1) {
    shares.set(allocs[0].personId, item.priceCents);
    return shares;
  }

  const mode = allocs[0].mode;
  const allSameMode = allocs.every(a => a.mode === mode);

  if (!allSameMode) {
    // Mixed modes: default to equal split.
    const distributed = distributeCents(item.priceCents, allocs.length);
    allocs.forEach((a, i) => shares.set(a.personId, distributed[i]));
    return shares;
  }

  switch (mode) {
    case 'equal': {
      const distributed = distributeCents(item.priceCents, allocs.length);
      allocs.forEach((a, i) => shares.set(a.personId, distributed[i]));
      return shares;
    }

    case 'exact': {
      let sum = 0;
      for (const a of allocs) {
        shares.set(a.personId, a.value);
        sum += a.value;
      }
      // If exact values don't sum to price, remainder goes to the first person.
      // (A future validation layer should warn the user before this happens.)
      if (sum !== item.priceCents && allocs.length > 0) {
        const diff = item.priceCents - sum;
        shares.set(allocs[0].personId, (shares.get(allocs[0].personId) ?? 0) + diff);
      }
      return shares;
    }

    case 'percentage': {
      const totalPct = allocs.reduce((s, a) => s + a.value, 0);
      if (totalPct === 0) {
        const distributed = distributeCents(item.priceCents, allocs.length);
        allocs.forEach((a, i) => shares.set(a.personId, distributed[i]));
        return shares;
      }
      // Largest-remainder rounding for percentage splits.
      const raw = allocs.map(a => ({
        personId: a.personId,
        fraction: (item.priceCents * a.value) / totalPct,
      }));
      const floored = raw.map(r => ({
        personId: r.personId,
        floor: Math.floor(r.fraction),
        remainder: r.fraction - Math.floor(r.fraction),
      }));
      let leftover = item.priceCents - floored.reduce((s, f) => s + f.floor, 0);
      // Sort by largest remainder (descending).
      floored.sort((a, b) => b.remainder - a.remainder);
      for (const f of floored) {
        let cents = f.floor;
        if (leftover > 0) { cents += 1; leftover--; }
        shares.set(f.personId, cents);
      }
      return shares;
    }

    default:
      return shares;
  }
}

// ─── Tax distribution ────────────────────────────────────────────
// For a taxed item, distribute itemTaxAmount proportionally to each
// person's share of the item's base price. Returns a Map<personId, taxCents>.

function distributeItemTax(
  item: ReceiptItem,
  baseShares: Map<string, number>,
  taxRatePercent: number,
): Map<string, number> {
  const taxMap = new Map<string, number>();
  if (!item.taxed) return taxMap;

  const taxAmount = Math.round(item.priceCents * taxRatePercent / 100);
  if (taxAmount === 0) return taxMap;

  // Distribute proportionally to base shares.
  let assigned = 0;
  const entries = Array.from(baseShares.entries());
  const raw = entries.map(([personId, share]) => ({
    personId,
    fraction: taxAmount * share / item.priceCents,
  }));

  const floored = raw.map(r => ({
    personId: r.personId,
    floor: Math.floor(r.fraction),
    remainder: r.fraction - Math.floor(r.fraction),
  }));

  assigned = floored.reduce((s, f) => s + f.floor, 0);
  floored.sort((a, b) => b.remainder - a.remainder);

  let leftover = taxAmount - assigned;
  for (const f of floored) {
    let cents = f.floor;
    if (leftover > 0) { cents += 1; leftover--; }
    taxMap.set(f.personId, cents);
  }

  return taxMap;
}

// ─── Discount distribution ───────────────────────────────────────
// For a discounted item, distribute the discount amount proportionally
// to each person's base share. Returns a Map<personId, discountCents>.
// Discount may be $ or %.

function distributeItemDiscount(
  item: ReceiptItem,
  baseShares: Map<string, number>,
): Map<string, number> {
  const discountMap = new Map<string, number>();
  if (!item.discountType || item.discountValue == null || item.discountValue === 0) {
    return discountMap;
  }

  let discountAmount: number;
  if (item.discountType === '%') {
    discountAmount = Math.round(item.priceCents * item.discountValue / 100);
  } else {
    // $ discount cannot exceed the item price.
    discountAmount = Math.min(item.discountValue, item.priceCents);
  }

  if (discountAmount === 0) return discountMap;

  let assigned = 0;
  const entries = Array.from(baseShares.entries());
  const raw = entries.map(([personId, share]) => ({
    personId,
    fraction: discountAmount * share / item.priceCents,
  }));

  const floored = raw.map(r => ({
    personId: r.personId,
    floor: Math.floor(r.fraction),
    remainder: r.fraction - Math.floor(r.fraction),
  }));

  assigned = floored.reduce((s, f) => s + f.floor, 0);
  floored.sort((a, b) => b.remainder - a.remainder);

  let leftover = discountAmount - assigned;
  for (const f of floored) {
    let cents = f.floor;
    if (leftover > 0) { cents += 1; leftover--; }
    discountMap.set(f.personId, cents);
  }

  return discountMap;
}

// ─── Tip distribution ────────────────────────────────────────────

function calculateTip(
  totalSubtotalCents: number,
  tipMode: 'percentage' | 'fixed',
  tipValue: number,
): number {
  if (tipMode === 'percentage') {
    return Math.round(totalSubtotalCents * tipValue / 100);
  }
  return tipValue; // already in cents
}

function distributeTip(
  totalTipCents: number,
  personIds: string[],
  mode: 'equal' | 'proportional',
  personSubtotals: Map<string, number>,
): Map<string, number> {
  const tipMap = new Map<string, number>();
  if (totalTipCents === 0) return tipMap;

  if (mode === 'equal') {
    const shares = distributeCents(totalTipCents, personIds.length);
    personIds.forEach((id, i) => tipMap.set(id, shares[i]));
    return tipMap;
  }

  // Proportional: based on each person's base subtotal.
  const subtotalSum = Array.from(personSubtotals.values()).reduce((s, v) => s + v, 0);
  if (subtotalSum === 0) {
    const shares = distributeCents(totalTipCents, personIds.length);
    personIds.forEach((id, i) => tipMap.set(id, shares[i]));
    return tipMap;
  }

  let assigned = 0;
  const raw = personIds.map(id => ({
    personId: id,
    fraction: totalTipCents * (personSubtotals.get(id) ?? 0) / subtotalSum,
  }));

  const floored = raw.map(r => ({
    personId: r.personId,
    floor: Math.floor(r.fraction),
    remainder: r.fraction - Math.floor(r.fraction),
  }));

  assigned = floored.reduce((s, f) => s + f.floor, 0);
  floored.sort((a, b) => b.remainder - a.remainder);

  let leftover = totalTipCents - assigned;
  for (const f of floored) {
    let cents = f.floor;
    if (leftover > 0) { cents += 1; leftover--; }
    tipMap.set(f.personId, cents);
  }

  return tipMap;
}

// ─── Payer-based settlements ─────────────────────────────────────

function generatePayerSettlements(
  personResults: PersonResult[],
  payerId: string,
): SettlementTransaction[] {
  const payer = personResults.find(p => p.personId === payerId);
  if (!payer) return [];

  return personResults
    .filter(p => p.personId !== payerId && p.totalCents > 0)
    .map(p => ({
      fromPersonId: p.personId,
      fromName: p.name,
      fromColor: p.color,
      toPersonId: payerId,
      toName: payer.name,
      toColor: payer.color,
      amountCents: p.totalCents,
    }));
}

// ─── Main calculation entry point ────────────────────────────────

export function calculateSplit(session: SplitSession, payerId?: string): CalculationResult {
  const { people, items, taxRatePercent, tipMode, tipValue, tipSplitMode } = session;

  // Accumulators keyed by personId.
  const personBaseSubtotals = new Map<string, number>();   // base price only
  const personTax = new Map<string, number>();
  const personDiscount = new Map<string, number>();
  const personItemBreakdown = new Map<string, { itemId: string; name: string; shareCents: number }[]>();

  for (const p of people) {
    personBaseSubtotals.set(p.id, 0);
    personTax.set(p.id, 0);
    personDiscount.set(p.id, 0);
    personItemBreakdown.set(p.id, []);
  }

  const itemResults: ItemResult[] = [];

  let totalSubtotal = 0;   // sum of original prices
  let totalDiscount = 0;
  let totalTax = 0;

  // ── Pass 1: all items ──────────────────────────────────────────
  for (const item of items) {
    // 1a. Split base price.
    const baseShares = computeBaseShares(item);

    // 1b. Distribute tax.
    const taxShares = distributeItemTax(item, baseShares, taxRatePercent);

    // 1c. Distribute discount.
    const discountShares = distributeItemDiscount(item, baseShares);

    // Compute per-item tax/discount totals.
    const itemTaxAmount = item.taxed ? Math.round(item.priceCents * taxRatePercent / 100) : 0;
    let itemDiscountAmount = 0;
    if (item.discountType && item.discountValue != null) {
      if (item.discountType === '%') {
        itemDiscountAmount = Math.round(item.priceCents * item.discountValue / 100);
      } else {
        itemDiscountAmount = Math.min(item.discountValue, item.priceCents);
      }
    }

    totalSubtotal += item.priceCents;
    totalTax += itemTaxAmount;
    totalDiscount += itemDiscountAmount;

    // Accumulate per-person totals.
    for (const p of people) {
      const base = baseShares.get(p.id) ?? 0;
      const tax = taxShares.get(p.id) ?? 0;
      const discount = discountShares.get(p.id) ?? 0;

      personBaseSubtotals.set(p.id, (personBaseSubtotals.get(p.id) ?? 0) + base);
      personTax.set(p.id, (personTax.get(p.id) ?? 0) + tax);
      personDiscount.set(p.id, (personDiscount.get(p.id) ?? 0) + discount);

      // Item breakdown (base price share only).
      const breakdown = personItemBreakdown.get(p.id)!;
      breakdown.push({ itemId: item.id, name: item.name, shareCents: base });
    }

    // Build ItemResult — displayPriceCents = price - discount, personShares include tax.
    const displayPrice = item.priceCents - itemDiscountAmount;
    const mode = item.allocations.length > 0 ? item.allocations[0].mode : 'equal';

    const personShares = people
      .filter(p => (baseShares.get(p.id) ?? 0) > 0)
      .map(p => {
        const base = baseShares.get(p.id) ?? 0;
        const tax = taxShares.get(p.id) ?? 0;
        const discount = discountShares.get(p.id) ?? 0;
        return {
          personId: p.id,
          name: p.name,
          color: p.color,
          shareCents: base + tax - discount,   // what the person actually pays for this item
        };
      });

    itemResults.push({
      itemId: item.id,
      name: item.name,
      priceCents: item.priceCents,
      displayPriceCents: Math.max(0, displayPrice),
      taxed: item.taxed,
      splitMode: mode,
      personShares,
    });
  }

  // ── Pass 2: tip ─────────────────────────────────────────────────
  const totalTip = calculateTip(totalSubtotal, tipMode, tipValue);
  const tipShares = distributeTip(totalTip, people.map(p => p.id), tipSplitMode, personBaseSubtotals);

  // ── Build PersonResult ──────────────────────────────────────────
  const personResults: PersonResult[] = people.map(p => {
    const subtotal = personBaseSubtotals.get(p.id) ?? 0;
    const discount = personDiscount.get(p.id) ?? 0;
    const tax = personTax.get(p.id) ?? 0;
    const tip = tipShares.get(p.id) ?? 0;
    // total = subtotal (base) - discount + tax + tip
    const total = Math.max(0, subtotal - discount + tax + tip);

    return {
      personId: p.id,
      name: p.name,
      color: p.color,
      subtotalCents: subtotal,
      discountCents: discount,
      taxCents: tax,
      tipCents: tip,
      totalCents: total,
      itemBreakdown: personItemBreakdown.get(p.id) ?? [],
    };
  });

  // Grand total = subtotal - discount + tax + tip
  const grandTotal = totalSubtotal - totalDiscount + totalTax + totalTip;

  // ── Settlements ─────────────────────────────────────────────────
  let settlements: SettlementTransaction[];
  if (payerId) {
    settlements = generatePayerSettlements(personResults, payerId);
  } else {
    settlements = minimizeDebts(personResults);
  }

  return {
    personResults,
    itemResults,
    settlements,
    totalSubtotalCents: totalSubtotal,
    totalDiscountCents: totalDiscount,
    totalTaxCents: totalTax,
    totalTipCents: totalTip,
    grandTotalCents: Math.max(0, grandTotal),
    payerId,
  };
}