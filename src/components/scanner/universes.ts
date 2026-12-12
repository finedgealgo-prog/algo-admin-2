// universes.ts
// ────────────
// Stock Universe → Index list, shared by the Backtest and EOD Score pages.
// The backend's GET /universes is the source of truth; this is the fallback for an older backend:
// NSE broad-market indices with constituent history in scanner_universe_stock_list.
export const BACKTEST_INDEX_VALUES = new Set([
  "nifty_50", "nifty_next_50", "nifty_100", "nifty_200", "nifty_500",
  "nifty_midcap_50", "nifty_midcap_100", "nifty_midcap_150",
  "nifty_smallcap_50", "nifty_smallcap_100", "nifty_smallcap_250",
  "nifty_large_midcap_250", "nifty_total_market",
]);

const WORDS: Record<string, string> = { largemidcap: "LargeMidcap", bees: "BeES", vix: "VIX" };

/** Readable name of a universe id: "nifty_large_midcap_250" → "Nifty LargeMidcap 250".
 * A stock in several universes comes as "nifty_50,nifty_large_midcap_250": each is named. */
export function universeName(id: string): string {
  const text = String(id ?? "").trim();
  if (text.includes(",")) return text.split(",").map(universeName).filter(Boolean).join(", ");
  return text
    .toLowerCase()
    .replace("large_midcap", "largemidcap")
    .split(/[_\s]+/)
    .map((word) => WORDS[word] ?? word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}
