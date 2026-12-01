// strategyLegPnl.ts
// ──────────────────
// Single source of truth for a strategy leg's live MTM — previously
// duplicated byte-for-byte across FastForward.tsx, ForwardTest.tsx, and
// LiveTrade.tsx (same three functions, same formula, three separate copies).
// Same reasoning as utils/cryptoLegPnl.ts's consolidation on the crypto side:
// one shared place means a future fix/change happens once instead of having
// to be remembered and repeated identically in three files.
//
// CRYPTO: despite the original name, these three pages also display Delta
// Exchange (crypto) legs under fast-forward/forward-test/live mode — a leg's
// entry_trade.price/ltp/sl/target there are raw Delta points (see delta_event.
// _get_delta_ltp's comment on the backend), never rupees, so price fields must
// never be scaled (see FastForward.tsx's fmtDetailPoints — this file only
// computes P&L, it doesn't format price). P&L, however, IS real money — routed
// through utils/deltaPnl.ts (Delta's own documented UPnL/notional formulas,
// fixed USD→INR rate) for a crypto leg, detected via its own ticker/underlying
// field, so every one of this file's many callers (per-leg cards, per-
// strategy/group/broker totals, the page title) gets a correct ₹ figure
// automatically instead of each call site having to remember to convert it.
//
// This layer only ever has a mark price (ltpMap/leg.last_saw_price), never a
// live best_bid/best_ask — deltaUnrealizedPnlUsd falls back to markPrice when
// bid/ask aren't supplied, per its own documented approximation (see
// deltaPnl.ts's file header for why that's a close-but-not-exact stand-in for
// Delta's real order-book-based UPnL).

import { deltaContractValue, deltaRealizedPnlUsd, deltaUnrealizedPnlUsd, isDeltaUnderlying, toInr } from "./deltaPnl";

// NSE: qty = quantity (number of lots) × lot_size (contracts per lot, e.g. 75 for
// NIFTY) — both real multipliers. CRYPTO: `quantity` alone IS the real lot count
// deltaPnl.ts's `lots` param expects (Delta's own "Size" column, before ×contract_
// value); `lot_size` on a crypto leg is spurious NSE-carryover data (confirmed off
// a real leg: quantity=2, lot_size=75 — CryptoTradeNew.tsx's own leg-building code
// documents the same thing: "lots already IS the contract count for Delta, lot_size
// should be 1"). Multiplying by it here inflated every crypto qty 75x.
export function legQty(leg: PnlLeg, isCrypto: boolean): number {
  const quantity = Number(leg.quantity) || 0;
  if (isCrypto) return quantity;
  return quantity * (Number(leg.lot_size) || 1);
}

export interface PnlLtpItem {
  token?: string; ltp?: number; underlying?: string;
  option_type?: string; strike?: string;
  expiry?: string; expiry_date?: string;
}

export interface PnlEntryTrade {
  price?: number; trigger_price?: number;
  instrument_token?: string;
}

/** Minimal shape buildLegContractKey/resolveLegLtp/computeStrategyPnl actually
 *  read (and, for last_saw_price/ltp, write back as a price cache) —
 *  structurally compatible with each page's own (larger) `Leg` type, so
 *  passing a full FastForward/ForwardTest/LiveTrade `Leg` in works as-is. */
export interface PnlLeg {
  token?: string;
  expiry_date?: string; expiry?: string;
  strike?: string; option?: string; option_type?: string;
  position?: string; quantity?: number; lot_size?: number;
  entry_trade?: PnlEntryTrade | null;  // null: live entry rejected, no position
  exit_trade?: PnlEntryTrade | null;
  last_saw_price?: number; mark_price?: number; ltp?: number;
  pnl?: number;
  // "BTCUSD"/"ETHUSD" for a Delta leg (confirmed off a real activated trade
  // doc), absent/NSE-ticker otherwise — drives deltaPnl.ts's conversion above.
  // underlying is the fallback some records use.
  ticker?: string; underlying?: string;
}

export interface PnlRecord {
  legs?: PnlLeg[];
  active_on_server?: boolean;
  status?: string;
}

export function buildLegContractKey(leg: PnlLeg): string {
  const strike = String(leg.strike ?? "").trim();
  const expiry = String(leg.expiry_date ?? leg.expiry ?? "").trim().slice(0, 10);
  const opt = String(leg.option ?? leg.option_type ?? "").trim().toUpperCase();
  if (!strike || !expiry || !opt || opt === "SPOT") return "";
  return "contract:" + strike + "_" + expiry + "_" + opt;
}

export function resolveLegLtp(leg: PnlLeg, ltpMap: Record<string, PnlLtpItem>): number | null {
  const tok = String(leg.token ?? "").trim();
  if (tok && ltpMap["token:" + tok]?.ltp != null) return Number(ltpMap["token:" + tok].ltp!);
  const eTok = String(leg.entry_trade?.instrument_token ?? "").trim();
  if (eTok && ltpMap["token:" + eTok]?.ltp != null) return Number(ltpMap["token:" + eTok].ltp!);
  const ck = buildLegContractKey(leg);
  if (ck && ltpMap[ck]?.ltp != null) return Number(ltpMap[ck].ltp!);
  // fallback to leg's own cached price
  const fb = leg.last_saw_price ?? leg.mark_price ?? leg.ltp;
  if (fb != null) return Number(fb);
  return null;
}

/** Per-leg live MTM for a single already-resolved LTP — the per-leg detail-card
 *  variant of computeStrategyPnl's inner per-leg branch (same entry/isSell/qty
 *  formula), falling back to the leg's last-known booked `pnl` when there's no
 *  live LTP or entry price to compute a fresh number from.
 *
 *  showUsd (default false = ₹): for a crypto leg only, shows the real $ P&L
 *  unconverted instead of the fixed-×85 ₹ figure — the INR/USD($) toggle on
 *  FastForward/ForwardTest/LiveTrade. Has no effect on an NSE leg (already ₹,
 *  no $ equivalent). */
export function computeLegLivePnl(leg: PnlLeg, ltp: number | null, showUsd: boolean = false): number {
  const ePrice = parseFloat(String(leg.entry_trade?.price ?? leg.entry_trade?.trigger_price ?? 0)) || 0;
  const ticker = leg.ticker ?? leg.underlying;
  const isCrypto = isDeltaUnderlying(ticker);
  const qty = legQty(leg, isCrypto);
  const isSell = String(leg.position ?? "").toLowerCase().includes("sell");
  if (ltp !== null && ePrice > 0 && qty > 0) {
    if (!isCrypto) return isSell ? (ePrice - ltp) * qty : (ltp - ePrice) * qty;
    const usd = deltaUnrealizedPnlUsd({
      side: isSell ? "sell" : "buy",
      entryPrice: ePrice,
      lots: qty,
      contractValue: deltaContractValue(ticker),
      markPrice: ltp,
    });
    if (usd == null) return leg.pnl ?? 0;
    return showUsd ? usd : toInr(usd);
  }
  return leg.pnl ?? 0;
}

/** Per-leg live P&L as a percentage of entry price — currency- and
 *  qty-independent (both cancel out of the ratio, crypto included), so unlike
 *  computeLegLivePnl this needs no showUsd/isCrypto branching. Direction-aware
 *  (sell profits on a price drop) so the sign always matches computeLegLivePnl's. */
export function computeLegPnlPercent(leg: PnlLeg, ltp: number | null): number | null {
  const ePrice = parseFloat(String(leg.entry_trade?.price ?? leg.entry_trade?.trigger_price ?? 0)) || 0;
  if (ltp === null || ePrice <= 0) return null;
  const isSell = String(leg.position ?? "").toLowerCase().includes("sell");
  const diff = isSell ? ePrice - ltp : ltp - ePrice;
  return (diff / ePrice) * 100;
}

export function computeStrategyPnl(rec: PnlRecord, ltpMap: Record<string, PnlLtpItem>): number {
  const legs = rec.legs ?? [];
  if (!legs.length) return 0;
  const isSqd = rec.active_on_server === false || (rec.status ?? "").includes("SquaredOff");
  let total = 0;
  for (const leg of legs) {
    if (!leg.entry_trade) continue;
    const ePrice = parseFloat(String(leg.entry_trade.price ?? leg.entry_trade.trigger_price ?? 0)) || 0;
    const ticker = leg.ticker ?? leg.underlying;
    const isCrypto = isDeltaUnderlying(ticker);
    const qty = legQty(leg, isCrypto);
    const isSell = String(leg.position ?? "").toLowerCase().includes("sell");
    const side = isSell ? "sell" : "buy";
    const cv = deltaContractValue(ticker);
    const realized = (exitPrice: number) =>
      isCrypto ? toInr(deltaRealizedPnlUsd({ side, entryPrice: ePrice, exitPrice, lots: qty, contractValue: cv }))
               : (isSell ? (ePrice - exitPrice) * qty : (exitPrice - ePrice) * qty);
    const unrealized = (markPrice: number) => {
      if (!isCrypto) return isSell ? (ePrice - markPrice) * qty : (markPrice - ePrice) * qty;
      const usd = deltaUnrealizedPnlUsd({ side, entryPrice: ePrice, lots: qty, contractValue: cv, markPrice });
      return usd == null ? 0 : toInr(usd);
    };
    if (leg.exit_trade) {
      const xPrice = parseFloat(String(leg.exit_trade.price ?? leg.exit_trade.trigger_price ?? 0)) || 0;
      if (xPrice > 0) { total += realized(xPrice); }
      else { const ltp = resolveLegLtp(leg, ltpMap); if (ltp !== null) total += unrealized(ltp); }
    } else {
      if (isSqd) continue;
      const ltp = resolveLegLtp(leg, ltpMap);
      if (ltp !== null) {
        leg.last_saw_price = ltp;
        leg.ltp = ltp;
        total += unrealized(ltp);
      }
    }
  }
  return total;
}
