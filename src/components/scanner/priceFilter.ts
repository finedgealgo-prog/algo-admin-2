// priceFilter.ts
// ──────────────
// A strategy's stock price filter. When the switch is on, only stocks priced between Min and Max
// can be bought: in Score, at every rebalance of the backtest, and at every rebalance of the saved
// portfolio. A stock already held is not sold for leaving the range, only by exit rank.
// 0 or empty means that side has no limit.

export type PriceFilterSettings = {
  price_filter_status?: unknown;
  stock_price_min?: unknown;
  stock_price_max?: unknown;
};

const positive = (value: unknown) => (Number(value) > 0 ? Number(value) : null);

/** The bounds to send to the API; both null when the filter is off. */
export function priceBounds(s: PriceFilterSettings) {
  const on = s.price_filter_status === true;
  return { min: on ? positive(s.stock_price_min) : null, max: on ? positive(s.stock_price_max) : null };
}

/** "" when usable, otherwise why Score / Backtest cannot run. */
export function priceFilterIssue(s: PriceFilterSettings) {
  if (s.price_filter_status !== true) return "";
  const values = [s.stock_price_min, s.stock_price_max].map((v) => Number(v || 0));
  if (values.some((v) => !Number.isFinite(v) || v < 0)) return "Min and Max price must be numbers, 0 or more.";
  const { min, max } = priceBounds(s);
  if (min === null && max === null) return "Enter a Min or Max price, or turn the price filter off.";
  if (min !== null && max !== null && min > max) return "Min price cannot be more than Max price.";
  return "";
}

export function priceFilterText(s: PriceFilterSettings) {
  const { min, max } = priceBounds(s);
  const rupee = (v: number) => `₹${v.toLocaleString("en-IN")}`;
  if (min === null && max === null) return "None (all prices)";
  return `${min === null ? "no minimum" : rupee(min)} to ${max === null ? "no maximum" : rupee(max)}`;
}
