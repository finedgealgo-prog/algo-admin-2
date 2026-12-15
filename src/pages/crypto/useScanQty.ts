// useScanQty.ts
// Quantity (multiplier) of each entry time (jobId|time|day) in the Strategy scan combined results,
// kept in the DB. A missing entry means qty 1.
import { useCallback, useEffect, useMemo, useState } from "react";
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

// Edits made in the combined results are a draft: kept only until the page is reloaded (it survives
// switching tabs) and written to the DB when the user presses Save / Update / Save as.
let draftQty: Record<string, number> = {};
export function useScanQtyDraft() {
  const base = useScanQty();
  const [d, setD] = useState(draftQty);
  const qty = useMemo(() => (base.qty === null ? null : { ...base.qty, ...d }), [base.qty, d]);
  const saveQty = useCallback(async (changes: Record<string, number>) => {
    draftQty = { ...draftQty, ...changes };
    setD(draftQty);
  }, []);
  const commit = useCallback(async () => {
    if (!Object.keys(draftQty).length) return;
    await base.saveQty(draftQty);
    draftQty = {};
    setD(draftQty);
  }, [base.saveQty]); // eslint-disable-line react-hooks/exhaustive-deps
  return { qty, qtyOf: (id: string) => qty?.[id] ?? 1, saveQty, commit, dirty: Object.keys(d).length > 0 };
}
