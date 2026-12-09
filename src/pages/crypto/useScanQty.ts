// useScanQty.ts
// Quantity (multiplier) of each entry time (jobId|time|day) in the Strategy scan combined results,
// kept in the DB. A missing entry means qty 1.
import { useCallback, useEffect, useState } from "react";
import { authFetch } from "../../utils/authGuard";

const ALGO2 = ((import.meta.env.VITE_ALGO2_API_BASE_URL as string) || "http://localhost:8010").replace(/\/+$/, "");
const QTY_URL = `${ALGO2}/crypto/strategy-scan/prefs/qty`;

export function useScanQty() {
  const [qty, setQty] = useState<Record<string, number> | null>(null);
  useEffect(() => {
    authFetch(QTY_URL)
      .then(async (r) => (r.ok ? ((await r.json()) as { qty: Record<string, number> }).qty : {}))
      .catch(() => ({}) as Record<string, number>)
      .then(setQty);
  }, []);
  const save = useCallback(async (changes: Record<string, number>) => {
    const r = await authFetch(QTY_URL, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ qty: changes }) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    setQty(((await r.json()) as { qty: Record<string, number> }).qty);
  }, []);
  return { qty, qtyOf: (id: string) => qty?.[id] ?? 1, saveQty: save };
}
