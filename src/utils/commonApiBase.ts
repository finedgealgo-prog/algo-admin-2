// Base URL for backend endpoints shared across simulator, algo, and scanner
// (e.g. /live-greeks-chain, /signal/*) — these live outside any domain-specific
// server, so they need their own env var rather than being derived from
// VITE_API_BASE_URL (which now points at the algo-only server and would drag
// simulator/signal pages along with it if they shared the same base).
export const COMMON_API_BASE = (
  (import.meta.env.VITE_COMMON_API_BASE_URL as string) || ""
).replace(/\/+$/, "");

export const TERMINAL_API_BASE = (
  (import.meta.env.VITE_TERMINAL_API_BASE_URL as string) || COMMON_API_BASE || ""
).replace(/\/+$/, "");

// Base URL for the /signal/* domain — split out of the scanner service into
// its own independent algo.signals process (signal_main.py, port 8005),
// deliberately decoupled from algo.scanner/algo.simulator so it can run,
// restart, and scale on its own. COMMON_API_BASE still points at the
// scanner service for its other shared routes (/terminal/*, etc.) — this is
// a separate env var, not a repoint of that one.
export const SIGNAL_API_BASE = (
  (import.meta.env.VITE_SIGNAL_API_BASE_URL as string) || ""
).replace(/\/+$/, "");

// Base URL for the shared /ws/live-quotes hub (features/live_quote_socket.py,
// served by the dedicated algo.websocket service) — every domain's frontend
// connects here instead of each maintaining its own broker ticker connection
// just to serve live prices to the browser.
export const WS_API_BASE = (
  (import.meta.env.VITE_WS_BASE_URL as string) || ""
).replace(/\/+$/, "");

// HTTP base for the "price domain" — same algo.websocket service as
// WS_API_BASE (sockets + LTP + quote + historical data + option chain),
// just over http(s) instead of ws(s). mtm/spot/option-chain historical-data
// and paper-trade historical-chain are common/shared endpoints (see
// historical_data_router.py) served ONLY here — never duplicated into
// algo.trade/simulator/scanner's own APIs. Moving to a real
// price.finedgealgo.com subdomain later is just this one env var changing,
// nothing in app code.
// (fno-stocks/mcx-commodities used to live here too — moved to algo.scanner
// 2026-08-20, see instrumentListCache.ts, which now calls COMMON_API_BASE
// for those instead.)
export const PRICE_API_BASE = (
  (import.meta.env.VITE_PRICE_API_BASE_URL as string) || ""
).replace(/\/+$/, "");

export function buildCommonApiUrl(path: string) {
  const normalizedPath = `/${path.replace(/^\/+/, "")}`;
  const normalizedBase = COMMON_API_BASE.replace(/\/+$/, "");
  if (!normalizedBase) return normalizedPath;
  return `${normalizedBase}${normalizedPath}`;
}

export function buildTerminalApiUrl(path: string) {
  const normalizedPath = `/${path.replace(/^\/+/, "")}`;
  const normalizedBase = TERMINAL_API_BASE.replace(/\/+$/, "");
  if (!normalizedBase) return normalizedPath;
  return `${normalizedBase}${normalizedPath}`;
}

// "http://localhost:8002" -> "ws://localhost:8002/v1/ws/alert-events" — the
// live push the instant one of this page's chart alerts fires server-side
// (see features/alert_events_socket.py, mounted under chart_api.py's /v1
// prefix on the same process COMMON_API_BASE already points at).
export function deriveAlertEventsWsUrl(httpBaseUrl: string): string {
  try {
    const origin = new URL(httpBaseUrl).origin;
    return `${origin.replace(/^https:\/\//, "wss://").replace(/^http:\/\//, "ws://")}/v1/ws/alert-events`;
  } catch {
    return "";
  }
}
