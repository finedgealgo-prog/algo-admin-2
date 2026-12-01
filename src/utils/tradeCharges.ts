// Brokerage / taxes maths, copied unchanged from algo-admin's pages/AlgoTrade/LiveTrade.tsx
// (calcBtBrokerage, calcBtTaxes and the NSE rate constants) so every page shows the same numbers.

export const NSE_STT = 0.001, NSE_EXCHANGE = 0.00053, NSE_STAMP = 0.00003, NSE_SEBI = 0.0000010, NSE_GST = 0.18;

export interface TaxBucket { stt: number; exchange: number; stamp: number; sebi: number; gst: number; total: number }
export interface BtChargeLeg { lots: number; lot_size: number; position: string; entry_price: number; exit_price: number }
export interface BtChargeTrade { legs: BtChargeLeg[] }

export function calcBtBrokerage(trades: BtChargeTrade[], rate: number, rateType: string): number {
  if (rate <= 0) return 0;
  return trades.reduce((s, t) => { const lots = t.legs.reduce((ls, l) => ls + l.lots, 0) || 1; return s + (rateType === "per_lot" ? rate * lots : rate * (t.legs.length || 1)); }, 0);
}

export function calcBtTaxes(trades: BtChargeTrade[]): TaxBucket {
  let stt = 0, exchange = 0, stamp = 0, sebi = 0;
  for (const t of trades) {
    for (const leg of t.legs) {
      const isSell = !leg.position.toLowerCase().includes("buy");
      const qty = leg.lots * leg.lot_size;
      const entryT = leg.entry_price * qty; const exitT = leg.exit_price * qty;
      if (isSell) { stt += entryT * NSE_STT; stamp += exitT * NSE_STAMP; } else { stamp += entryT * NSE_STAMP; stt += exitT * NSE_STT; }
      exchange += (entryT + exitT) * NSE_EXCHANGE; sebi += (entryT + exitT) * NSE_SEBI;
    }
  }
  const gst = (exchange + sebi) * NSE_GST;
  return { stt, exchange, stamp, sebi, gst, total: stt + exchange + stamp + sebi + gst };
}

export const ZERO_TAX: TaxBucket = { stt: 0, exchange: 0, stamp: 0, sebi: 0, gst: 0, total: 0 };
