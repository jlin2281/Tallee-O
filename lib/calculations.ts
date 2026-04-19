import { SplitSession, CalculationResult, PersonResult, ItemResult, SettlementTransaction, SplitMode } from '@/types';
import { minimizeDebts } from './debtMinimization';

// Helper functions for formatting and parsing
export function formatCents(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

export function parseDollarsToCents(value: string): number {
  // Remove any non-digit characters except decimal point
  const cleaned = value.replace(/[^\d.]/g, '');
  if (!cleaned) return 0;
  
  // Parse as float and convert to cents
  const dollars = parseFloat(cleaned);
  return Math.round(dollars * 100);
}

// Helper to calculate item total with tax and discount
export function calculateItemTotal(itemPriceCents: number, taxed: boolean, taxRatePercent: number, discountType?: '%' | '$', discountValue?: number): number {
  // Calculate tax on original price
  const taxAmount = taxed ? Math.round(itemPriceCents * taxRatePercent / 100) : 0;
  
  // Calculate discount amount
  let discountAmount = 0;
  if (discountType && discountValue !== undefined) {
    if (discountType === '%') {
      discountAmount = Math.round(itemPriceCents * discountValue / 100);
    } else { // '$'
      discountAmount = Math.min(discountValue, itemPriceCents + taxAmount); // Don't let discount exceed price + tax
    }
  }
  
  // Final total = base price + tax - discount
  const total = itemPriceCents + taxAmount - discountAmount;
  return Math.max(0, total); // Ensure total doesn't go below 0
}

// Helper to calculate item tax amount
export function calculateItemTax(itemPriceCents: number, taxed: boolean, taxRatePercent: number): number {
  return taxed ? Math.round(itemPriceCents * taxRatePercent / 100) : 0;
}

// Helper to calculate item discount amount
export function calculateItemDiscount(itemPriceCents: number, discountType?: '%' | '$', discountValue?: number, taxAmount?: number): number {
  if (!discountType || discountValue === undefined) return 0;
  
  if (discountType === '%') {
    return Math.round(itemPriceCents * discountValue / 100);
  } else { // '$'
    const maxDiscount = itemPriceCents + (taxAmount || 0);
    return Math.min(discountValue, maxDiscount);
  }
}

// Helper for round-robin remainder distribution with offset
function distributeWithRoundRobin(
  totalCents: number,
  n: number,
  startIndex: number
): { shares: number[], nextStartIndex: number } {
  if (n === 0) {
    return { shares: [], nextStartIndex: startIndex };
  }
  
  const base = Math.floor(totalCents / n);
  const remainder = totalCents % n;
  
  const shares = Array(n).fill(base);
  
  // Distribute remainder cents round-robin starting at startIndex
  for (let i = 0; i < remainder; i++) {
    const index = (startIndex + i) % n;
    shares[index] += 1;
  }
  
  const nextStartIndex = (startIndex + remainder) % n;
  return { shares, nextStartIndex };
}

// Helper for round-robin remainder distribution (backward compatibility)
function distributeRemainderRoundRobin(values: number[], total: number): number[] {
  const { shares } = distributeWithRoundRobin(total, values.length, 0);
  return shares;
}

// Helper for largest remainder rounding (kept for backward compatibility)
function largestRemainderRounding(values: number[], total: number): number[] {
  const rounded = values.map(Math.floor);
  let remainder = total - rounded.reduce((sum, val) => sum + val, 0);
  
  // Sort indices by fractional part (largest remainder first)
  const indices = values
    .map((value, index) => ({ index, fraction: value - Math.floor(value) }))
    .sort((a, b) => b.fraction - a.fraction)
    .map(item => item.index);
  
  // Distribute remainder
  for (let i = 0; i < remainder; i++) {
    rounded[indices[i]]++;
  }
  
  return rounded;
}

// Calculate item shares based on split mode with round-robin offset
function calculateItemShares(
  priceCents: number,
  allocations: { personId: string; mode: SplitMode; value: number }[],
  roundRobinOffset: number
): { personId: string; shareCents: number; nextOffset: number }[] {
  if (allocations.length === 0) return [];
  
  // If only one person, they get the full amount
  if (allocations.length === 1) {
    return [{ personId: allocations[0].personId, shareCents: priceCents, nextOffset: roundRobinOffset }];
  }
  
  const shares: { personId: string; shareCents: number; nextOffset: number }[] = [];
  
  // Check if all allocations have the same mode
  const firstMode = allocations[0].mode;
  const allSameMode = allocations.every(a => a.mode === firstMode);
  
  if (!allSameMode) {
    // Mixed modes not supported in this version
    // Default to equal split with round-robin
    const { shares: shareAmounts, nextStartIndex } = distributeWithRoundRobin(
      priceCents,
      allocations.length,
      roundRobinOffset
    );
    
    for (let i = 0; i < allocations.length; i++) {
      shares.push({ 
        personId: allocations[i].personId, 
        shareCents: shareAmounts[i],
        nextOffset: nextStartIndex
      });
    }
    return shares;
  }
  
  switch (firstMode) {
    case 'equal': {
      const { shares: shareAmounts, nextStartIndex } = distributeWithRoundRobin(
        priceCents,
        allocations.length,
        roundRobinOffset
      );
      
      for (let i = 0; i < allocations.length; i++) {
        shares.push({ 
          personId: allocations[i].personId, 
          shareCents: shareAmounts[i],
          nextOffset: nextStartIndex
        });
      }
      break;
    }
    
    case 'exact': {
      // Use exact values provided
      let total = 0;
      for (const alloc of allocations) {
        shares.push({ 
          personId: alloc.personId, 
          shareCents: alloc.value,
          nextOffset: roundRobinOffset // Offset doesn't change for exact splits
        });
        total += alloc.value;
      }
      
      // Adjust if total doesn't match price
      if (total !== priceCents) {
        const diff = priceCents - total;
        if (diff !== 0 && shares.length > 0) {
          shares[0].shareCents += diff;
        }
      }
      break;
    }
    
    case 'percentage': {
      // Calculate shares based on percentages
      const percentages = allocations.map(a => a.value);
      const totalPercent = percentages.reduce((sum, p) => sum + p, 0);
      
      if (totalPercent === 0) {
        // If no percentages, split equally with round-robin
        const { shares: shareAmounts, nextStartIndex } = distributeWithRoundRobin(
          priceCents,
          allocations.length,
          roundRobinOffset
        );
        
        for (let i = 0; i < allocations.length; i++) {
          shares.push({ 
            personId: allocations[i].personId, 
            shareCents: shareAmounts[i],
            nextOffset: nextStartIndex
          });
        }
      } else {
        // Calculate exact shares using largest remainder
        const exactShares = percentages.map(p => (priceCents * p) / totalPercent);
        const roundedShares = largestRemainderRounding(exactShares, priceCents);
        
        for (let i = 0; i < allocations.length; i++) {
          shares.push({ 
            personId: allocations[i].personId, 
            shareCents: roundedShares[i],
            nextOffset: roundRobinOffset // Offset doesn't change for percentage splits
          });
        }
      }
      break;
    }
  }
  
  // Return the last nextOffset (all shares should have same nextOffset)
  const finalNextOffset = shares.length > 0 ? shares[shares.length - 1].nextOffset : roundRobinOffset;
  
  // Return shares directly with the nextOffset included
  return shares;
}

// Generate settlements based on payer
function generatePayerSettlements(
  personResults: PersonResult[],
  payerId: string
): SettlementTransaction[] {
  const payer = personResults.find(p => p.personId === payerId);
  if (!payer) return [];
  
  const settlements: SettlementTransaction[] = [];
  
  for (const person of personResults) {
    if (person.personId === payerId) continue; // Skip payer
    
    if (person.totalCents > 0) {
      settlements.push({
        fromPersonId: person.personId,
        fromName: person.name,
        fromColor: person.color,
        toPersonId: payerId,
        toName: payer.name,
        toColor: payer.color,
        amountCents: person.totalCents,
      });
    }
  }
  
  return settlements;
}

export function calculateSplit(session: SplitSession, payerId?: string): CalculationResult {
  const { people, items, taxRatePercent, tipMode, tipValue, tipSplitMode } = session;
  
  // Step 1: Calculate item totals with tax and discount, then split among people
  const personSubtotals = new Map<string, number>();
  const personTaxShares = new Map<string, number>(); // Track each person's share of tax
  const itemResults: ItemResult[] = [];
  const personItemBreakdown = new Map<string, { itemId: string; name: string; shareCents: number }[]>();
  
  // Track totals for display
  let totalOriginalSubtotalCents = 0; // Sum of original item prices (before tax and discount)
  let totalTaxCents = 0; // Sum of all item taxes
  let totalDiscountCents = 0; // Sum of all item discounts
  
  // Initialize maps
  for (const person of people) {
    personSubtotals.set(person.id, 0);
    personTaxShares.set(person.id, 0);
    personItemBreakdown.set(person.id, []);
  }
  
  // Process each item with running round-robin offset
  let roundRobinOffset = 0;
  
  for (const item of items) {
    // Calculate tax on original price
    const itemTaxAmount = item.taxed ? Math.round(item.priceCents * taxRatePercent / 100) : 0;
    
    // Calculate discount amount
    let itemDiscountAmount = 0;
    if (item.discountType && item.discountValue !== undefined) {
      if (item.discountType === '%') {
        itemDiscountAmount = Math.round(item.priceCents * item.discountValue / 100);
      } else { // '$'
        itemDiscountAmount = Math.min(item.discountValue, item.priceCents + itemTaxAmount);
      }
    }
    
    // Update display totals
    totalOriginalSubtotalCents += item.priceCents;
    totalTaxCents += itemTaxAmount;
    totalDiscountCents += itemDiscountAmount;
    
    // Calculate total item cost after tax and discount
    const itemTotalCents = Math.max(0, item.priceCents + itemTaxAmount - itemDiscountAmount);
    
    // Split the total item cost among assigned people
    const sharesWithOffset = calculateItemShares(itemTotalCents, item.allocations, roundRobinOffset);
    
    // Update offset for next item directly from the calculated shares
    if (sharesWithOffset.length > 0) {
      roundRobinOffset = sharesWithOffset[sharesWithOffset.length - 1].nextOffset;
    }
    
    // Map to the shape expected by the rest of the function
    const shares = sharesWithOffset.map(({ personId, shareCents }) => ({ personId, shareCents }));
    
    // Determine the dominant split mode for this item
    const splitMode = item.allocations.length > 0 ? item.allocations[0].mode : 'equal';
    
    // Build person shares for item result
    const personShares = shares.map(share => {
      const person = people.find(p => p.id === share.personId);
      return {
        personId: share.personId,
        name: person?.name || 'Unknown',
        color: person?.color || '#000000',
        shareCents: share.shareCents,
      };
    });
    
    itemResults.push({
      itemId: item.id,
      name: item.name,
      priceCents: item.priceCents,
      taxed: item.taxed,
      splitMode,
      personShares,
    });
    
    // Update person subtotals (these are actually person totals including tax and discount)
    // Also calculate each person's share of tax for this item
    for (const share of shares) {
      const currentSubtotal = personSubtotals.get(share.personId) || 0;
      personSubtotals.set(share.personId, currentSubtotal + share.shareCents);
      
      // Calculate this person's share of tax for this item
      // Tax is split in proportion to the share of the item total
      if (itemTaxAmount > 0 && itemTotalCents > 0) {
        const taxShare = Math.round((itemTaxAmount * share.shareCents) / itemTotalCents);
        const currentTaxShare = personTaxShares.get(share.personId) || 0;
        personTaxShares.set(share.personId, currentTaxShare + taxShare);
      }
      
      // Add to item breakdown
      const breakdown = personItemBreakdown.get(share.personId) || [];
      breakdown.push({
        itemId: item.id,
        name: item.name,
        shareCents: share.shareCents,
      });
      personItemBreakdown.set(share.personId, breakdown);
    }
  }
  
  // Step 2: No additional tax calculation needed at summary level
  // Tax is already included in item totals (personSubtotals)
  // We've already calculated each person's share of tax in personTaxShares
  
  // Calculate total after tax and discount for proportional tip calculation
  const totalAfterTaxAndDiscountCents = Array.from(personSubtotals.values()).reduce((sum, subtotal) => sum + subtotal, 0);
  
  // Step 4: Calculate total tip
  // Tip is calculated on the original subtotal (before tax and discount)
  // This matches the UI calculation in TipSection component
  let totalTipCents = 0;
  
  if (tipMode === 'percentage') {
    totalTipCents = Math.round(totalOriginalSubtotalCents * tipValue / 100);
  } else {
    totalTipCents = tipValue; // Already in cents
  }
  
  // Step 5: Calculate tip per person
  const personTips = new Map<string, number>();
  
  if (tipSplitMode === 'equal') {
    // Divide tip equally among all people with round-robin remainder using current offset
    const { shares: tipShares, nextStartIndex } = distributeWithRoundRobin(
      totalTipCents,
      people.length,
      roundRobinOffset
    );
    
    for (let i = 0; i < people.length; i++) {
      personTips.set(people[i].id, tipShares[i]);
    }
    
    // Update offset (though not used further)
    roundRobinOffset = nextStartIndex;
  } else {
    // Proportional tip based on each person's share of the total bill (including tax and discount)
    const subtotals = people.map(person => personSubtotals.get(person.id) || 0);
    const exactTips = subtotals.map(subtotal => (totalTipCents * subtotal) / totalAfterTaxAndDiscountCents);
    const roundedTips = distributeRemainderRoundRobin(exactTips, totalTipCents);
    
    for (let i = 0; i < people.length; i++) {
      personTips.set(people[i].id, roundedTips[i]);
    }
  }
  
  // Step 6: Build person results
const personResults: PersonResult[] = people.map(person => {
  const totalWithTaxAndDiscountCents = personSubtotals.get(person.id) || 0; // already includes tax and discount
  const taxCents = personTaxShares.get(person.id) || 0; // for display only
  const tipCents = personTips.get(person.id) || 0;
  
  // subtotalCents for display = person's share MINUS their tax share
  // (so the receipt shows base price separately from tax)
  const subtotalCents = totalWithTaxAndDiscountCents - taxCents;
  
  // totalCents = what they owe: item totals (already includes tax/discount) + tip
  const totalCents = totalWithTaxAndDiscountCents + tipCents;

  return {
    personId: person.id,
    name: person.name,
    color: person.color,
    subtotalCents,
    taxCents,
    tipCents,
    totalCents,
    itemBreakdown: personItemBreakdown.get(person.id) || [],
  };
});
  
  // Step 7: Calculate grand total
  // Grand total = original subtotal + tax - discount + tip
  const grandTotalCents = totalOriginalSubtotalCents + totalTaxCents - totalDiscountCents + totalTipCents;
  
  // Step 8: Generate settlements
  let settlements: SettlementTransaction[] = [];
  if (payerId) {
    settlements = generatePayerSettlements(personResults, payerId);
  } else {
    settlements = minimizeDebts(personResults);
  }
  
  return {
    personResults,
    itemResults,
    settlements,
    totalSubtotalCents: totalOriginalSubtotalCents, // Return original subtotal (before tax and discount)
    totalTaxCents,
    totalTipCents,
    grandTotalCents,
    payerId,
  };
}
