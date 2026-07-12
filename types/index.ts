export type SplitMode = "equal" | "exact" | "percentage";

export interface Person {
  id: string;
  name: string;
  color: string;
}

export interface ItemAllocation {
  personId: string;
  mode: SplitMode;
  value: number; // cents for exact, integer 0-100 for percentage
}

export interface ReceiptItem {
  id: string;
  name: string;
  priceCents: number;
  taxed: boolean;
  allocations: ItemAllocation[];
  discountType?: '%' | '$';
  discountValue?: number; // percentage (0-100) or cents
}

export type TipMode = "percentage" | "fixed";

export interface SplitSession {
  people: Person[];
  items: ReceiptItem[];
  taxRatePercent: number; // default 8
  tipMode: TipMode;
  tipValue: number; // percentage 0-100 or cents
  tipSplitMode: "equal" | "proportional"; // default "equal"
}

export interface PersonResult {
  personId: string;
  name: string;
  color: string;
  subtotalCents: number;   // base price share (before tax, before discount)
  discountCents: number;   // their share of discounts applied
  taxCents: number;        // their share of tax
  tipCents: number;        // their share of tip
  totalCents: number;      // subtotal - discount + tax + tip
  itemBreakdown: {
    itemId: string;
    name: string;
    shareCents: number;    // base price share only
  }[];
}

export interface ItemResult {
  itemId: string;
  name: string;
  priceCents: number;          // original item price
  displayPriceCents: number;   // price - discount (what was actually split)
  taxed: boolean;
  splitMode: SplitMode;
  personShares: {
    personId: string;
    name: string;
    color: string;
    shareCents: number;        // final share including tax, excluding discount
  }[];
}

export interface SettlementTransaction {
  fromPersonId: string;
  fromName: string;
  fromColor: string;
  toPersonId: string;
  toName: string;
  toColor: string;
  amountCents: number;
}

export interface CalculationResult {
  personResults: PersonResult[];
  itemResults: ItemResult[];
  settlements: SettlementTransaction[];
  totalSubtotalCents: number;  // sum of original item prices
  totalDiscountCents: number;  // sum of discounts
  totalTaxCents: number;
  totalTipCents: number;
  grandTotalCents: number;
  payerId?: string;
}