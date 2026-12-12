// scannerAccess.ts
// ────────────────
// finEdge Scanner access for the logged-in user, from the scanner backend (scanner/credits.py):
// whether the scanner menu is on for them (investors need both the global switch and their own)
// and today's backtest credits (admins are unlimited; resets at 12:00 AM IST).
// One shared copy: the top menu, the route guard and the backtest page all read the same state,
// and a run that spends a credit updates every reader.
import { useEffect, useState } from "react";
import { authFetch, getAuthToken } from "./authGuard";

export const SCANNER_API_BASE = (
  (import.meta.env.VITE_SCANNER_API_BASE_URL as string) ||
  (import.meta.env.VITE_SIGMA_API_BASE_URL as string) ||
  "http://localhost:8002/scanner"
).replace(/\/+$/, "");

export type ScannerAccess = {
  unlimited: boolean;
  menu_enabled: boolean;
  daily_limit: number | null;
  used: number;
  remaining: number | null;
  day: string;
  resets_at: string | null;
  credit_mode?: "daily" | "one_time";
  eod_score_enabled?: boolean;
  portfolio_menu_enabled?: boolean;
  portfolio_limit?: number | null;
  portfolio_count?: number;
};

let current: ScannerAccess | null = null;
let currentToken: string | null = null; // whose access `current` is (a new login must refetch)
let inflight: Promise<ScannerAccess | null> | null = null;
const listeners = new Set<(a: ScannerAccess | null) => void>();

function publish(next: ScannerAccess | null) {
  current = next;
  currentToken = getAuthToken();
  listeners.forEach((fn) => fn(next));
}

export async function refreshScannerAccess(): Promise<ScannerAccess | null> {
  if (inflight) return inflight;
  inflight = (async () => {
    try {
      const res = await authFetch(`${SCANNER_API_BASE}/access/me`);
      const next = res.ok ? ((await res.json()) as ScannerAccess) : null;
      publish(next);
      return next;
    } catch {
      publish(null);
      return null;
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

/** Update from a backtest response's `credits` block without another request. */
export function applyCreditsFromRun(credits: Partial<ScannerAccess> | undefined | null) {
  if (!credits || !current) {
    void refreshScannerAccess();
    return;
  }
  publish({ ...current, ...credits } as ScannerAccess);
}

export function resetScannerAccess() {
  publish(null);
}

/** undefined while loading, null when unavailable, else the access record. */
export function useScannerAccess(enabled = true): ScannerAccess | null | undefined {
  const [state, setState] = useState<ScannerAccess | null | undefined>(
    current && currentToken === getAuthToken() ? current : undefined,
  );
  useEffect(() => {
    if (!enabled) return;
    const fn = (a: ScannerAccess | null) => setState(a);
    listeners.add(fn);
    if (current && currentToken === getAuthToken()) setState(current);
    else void refreshScannerAccess().then((a) => setState(a));
    return () => {
      listeners.delete(fn);
    };
  }, [enabled]);
  return enabled ? state : undefined;
}

export function formatResetTime(iso?: string) {
  if (!iso) return "12:00 AM IST";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "12:00 AM IST";
  return `12:00 AM IST, ${d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", timeZone: "Asia/Kolkata" })}`;
}
