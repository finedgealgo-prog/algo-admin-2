// scannerDataRange.ts
// ───────────────────
// First and last date the scanner has saved data for (GET /scanner/data_range, read from the same
// parquet the EOD Score and backtests use). Calendars only allow dates inside it: nothing before
// the first saved day, nothing in the future, and today only after the 6 PM IST sync has saved it.
import { useEffect, useState } from "react";
import { authFetch } from "./authGuard";
import { SCANNER_API_BASE } from "./scannerAccess";

export type DataRange = { min?: string; max?: string };

export function clampDate(value: string, range: DataRange): string {
  if (!value) return value;
  if (range.max && value > range.max) return range.max;
  if (range.min && value < range.min) return range.min;
  return value;
}

export function useScannerDataRange(): DataRange {
  const [range, setRange] = useState<DataRange>({});
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await authFetch(`${SCANNER_API_BASE}/data_range`);
        if (!res.ok) return;
        const b = await res.json();
        if (alive) setRange({ min: b.min_date || undefined, max: b.max_date || undefined });
      } catch {
        /* no range: calendars stay open */
      }
    })();
    return () => { alive = false; };
  }, []);
  return range;
}
