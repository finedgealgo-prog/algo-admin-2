// deltaPnl.ts
// ───────────
// Canonical Delta Exchange (crypto) PnL/notional/premium math — the ONE shared
// place every crypto-touching page (FastForward/ForwardTest/LiveTrade via
// strategyLegPnl.ts, CryptoTradeNew/CryptoTradeAnalyse via cryptoLegPnl.ts,
// CryptoLivePositions/CryptoNewPositions/CryptoPortfolioNew via StrategyCard.tsx)
// should compute a real $/₹ crypto figure from. Reproduced directly from Delta
// Exchange India's own documented methodology — see
// /home/ashok-innoppl/Documents/option-algo/delta-exchange-pnl-calculation.txt
// (sourced from Delta's own support articles, linked at the bottom of that file)
// — and verified there against a real position screenshot to the cent.
//
// Three things this file gets right that ad-hoc "× contractValue" math upstream
// of this file got wrong or never did at all:
//
// 1. FIXED USD→INR rate. Delta India documents a fixed ₹85/$1 conversion for
//    this purpose — it does NOT use a live market forex rate. Pulling a live
//    rate (e.g. from a forex API) will disagree with what Delta itself shows.
//
// 2. Notional is `underlying_price × quantity_btc` — the value of the exposure,
//    NOT `entry_price × quantity` (that's the *premium*, a completely different,
//    much smaller number — confusing the two was an easy mistake since both are
//    "price × quantity" shaped).
//
// 3. UPnL uses the order book, not the mark price:
//      LONG:  (best_bid − entry_price) × quantity
//      SHORT: (entry_price − best_ask) × quantity
//    Using mark price instead of best_bid/best_ask is a close approximation
//    (same sign, right order of magnitude) but is verified in the reference
//    doc to disagree with Delta's actual displayed UPnL by ~9% in a real
//    example. Every call site in this codebase passes bestBid/bestAsk when it
//    has them (from the chain's own bid/ask columns) and falls back to mark
//    price only where the live tick feed doesn't carry bid/ask yet — that
///   fallback is deliberate and documented at each such call site, not silent.

/** Delta's own fixed conversion, not a live market rate — see file header. */
export const DELTA_USD_INR_RATE = 85;

/** BTC/ETH per lot — Delta's own contract_value. */
export const DELTA_CONTRACT_VALUE: Record<string, number> = { BTC: 0.001, ETH: 0.01 };

/** "BTC"/"ETH", "BTCUSD"/"ETHUSD", "DELTA_BTCUSD"/"DELTA_ETHUSD", any case →
 *  the bare contract_value key, or "" if `ticker` doesn't name a Delta-listed
 *  underlying at all. The "DELTA_" prefix form is what strategies imported
 *  from the Algo Test desktop app (.algtst files) carry instead of the admin
 *  UI's own "BTCUSD"/"ETHUSD" — same two spellings the backend already
 *  resolves (see shared/features/backtest_engine.py's CRYPTO_TICKER_MAP);
 *  this used to only strip the "USD" suffix, so an Algo-Test-imported
 *  strategy's ticker silently failed isDeltaUnderlying and fell through to
 *  the plain NSE PnL formula instead of Delta's contract-value-aware one. */
export function deltaBareUnderlying(ticker: string | null | undefined): string {
  let text = String(ticker ?? "").trim().toUpperCase();
  if (!text) return "";
  if (text.startsWith("DELTA_")) text = text.slice(6);
  const bare = text.endsWith("USD") ? text.slice(0, -3) : text;
  return bare in DELTA_CONTRACT_VALUE ? bare : "";
}

export function isDeltaUnderlying(ticker: string | null | undefined): boolean {
  return deltaBareUnderlying(ticker) !== "";
}

/** 1 for a non-Delta (NSE) ticker — every formula below is then a no-op scale
 *  (× 1), so a caller can run the same code path for both markets. */
export function deltaContractValue(ticker: string | null | undefined): number {
  const bare = deltaBareUnderlying(ticker);
  return bare ? DELTA_CONTRACT_VALUE[bare] : 1;
}

/** abs(position_size) in the underlying's own unit (BTC/ETH) — Delta's own
 *  "Size" column. `lots` = number of lots (what a strategy's LotConfig.Value /
 *  a position's `quantity` field holds); contractValue = BTC(or ETH) per lot. */
export function deltaPositionSize(lots: number, contractValue: number): number {
  return Math.abs(lots) * contractValue;
}

/** Value of the underlying exposure — NOT the option premium. */
export function deltaNotionalUsd(underlyingPrice: number, lots: number, contractValue: number): number {
  return underlyingPrice * deltaPositionSize(lots, contractValue);
}

/** What was actually paid (long) or received (short) to open the position. */
export function deltaPremiumUsd(entryPrice: number, lots: number, contractValue: number): number {
  return entryPrice * deltaPositionSize(lots, contractValue);
}

export type DeltaSide = "B" | "S" | "buy" | "sell" | "long" | "short";
function isLongSide(side: DeltaSide): boolean {
  const s = String(side).toLowerCase();
  return s === "b" || s === "buy" || s === "long";
}

/**
 * Real $ UPnL, matching Delta's own order-book-based rule:
 *   LONG:  (best_bid − entry_price) × quantity
 *   SHORT: (entry_price − best_ask) × quantity
 * Falls back to markPrice (in place of best_bid/best_ask) only when the
 * caller doesn't have order-book data available — see file header. Returns
 * null when neither the right order-book side nor markPrice is available
 * (nothing to compute from yet), so callers can distinguish "$0 P&L" from
 * "no live price yet".
 */
export function deltaUnrealizedPnlUsd(params: {
  side: DeltaSide;
  entryPrice: number;
  lots: number;
  contractValue: number;
  bestBid?: number | null;
  bestAsk?: number | null;
  markPrice?: number | null;
}): number | null {
  const { side, entryPrice, lots, contractValue, bestBid, bestAsk, markPrice } = params;
  const long = isLongSide(side);
  const refPrice = long ? (bestBid ?? markPrice) : (bestAsk ?? markPrice);
  if (refPrice == null || !(refPrice >= 0)) return null;
  const perUnit = long ? refPrice - entryPrice : entryPrice - refPrice;
  return perUnit * deltaPositionSize(lots, contractValue);
}

/** Realized P&L for a leg that's already closed — same order-book preference,
 *  using the actual exit fill instead of a live bid/ask/mark. */
export function deltaRealizedPnlUsd(params: {
  side: DeltaSide;
  entryPrice: number;
  exitPrice: number;
  lots: number;
  contractValue: number;
}): number {
  const { side, entryPrice, exitPrice, lots, contractValue } = params;
  const long = isLongSide(side);
  const perUnit = long ? exitPrice - entryPrice : entryPrice - exitPrice;
  return perUnit * deltaPositionSize(lots, contractValue);
}

export function toInr(usd: number, rate: number = DELTA_USD_INR_RATE): number {
  return usd * rate;
}
