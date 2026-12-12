// stockRollover.ts
// ────────────────
// "Stock rollover": a top-N stock that costs more than its share of the capital (not even 1 share)
// gives its slot to the next ranked stock that is affordable: rank 11, 12, 13 … up to the exit
// rank. Same rule as the backend (scanner/rollover.py).

/** The stocks to invest in, in rank order. `stocks` must already be sorted by rank. */
export function rolloverPicks<T>(
  stocks: T[],
  topN: number,
  exitRank: number,
  capital: number,
  rankOf: (s: T) => number,
  priceOf: (s: T) => number,
): T[] {
  const top = stocks.slice(0, topN);
  if (topN <= 0 || capital <= 0) return top;
  const slot = capital / topN;
  const affordable = (s: T) => priceOf(s) > 0 && priceOf(s) <= slot;
  const inRange = (s: T, i: number) => i < topN || rankOf(s) <= exitRank;
  // the affordable stocks in rank order: first those up to the exit rank, and only if that does
  // not fill every slot, the next ones below it, so the portfolio still holds topN stocks
  const chosen = [
    ...stocks.filter((s, i) => inRange(s, i) && affordable(s)),
    ...stocks.filter((s, i) => !inRange(s, i) && affordable(s)),
  ].slice(0, topN);
  // not even that many affordable stocks exist: the remaining slots keep their original (unbuyable) stock
  chosen.push(...top.filter((s) => !chosen.includes(s)).slice(0, top.length - chosen.length));
  return chosen.sort((a, b) => rankOf(a) - rankOf(b));
}
