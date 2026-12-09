// PickConfigModal.tsx
// ───────────────────
// Eye icon next to a strategy's Qty in a combined result (Day-wise combine / Top performers): the
// strategy's configuration — its backtest's definition at that entry time — in the builder, view only.
import { useEffect, useState } from "react";
import { Modal } from "../../components/ui/modal";
import { authFetch } from "../../utils/authGuard";
import BacktestStrategy from "../Backtest/Strategy";
import type { StrategyRow } from "./CryptoBacktest";

const ALGO2 = ((import.meta.env.VITE_ALGO2_API_BASE_URL as string) || "http://localhost:8010").replace(/\/+$/, "");
const SCAN_URL = `${ALGO2}/crypto/strategy-scan/jobs`;

type Payload = { start_date: string; end_date: string; strategy: Record<string, unknown> };
type Job = { _id: string; name: string; payload: Payload };

/** the backtest's definition with its entry time set to this strategy's entry time */
function atEntryTime(strategy: Record<string, unknown>, hhmm: string) {
  const [hour, minute] = hhmm.split(":").map(Number);
  const copy = JSON.parse(JSON.stringify(strategy)) as Record<string, unknown>;
  const walk = (node: unknown) => {
    if (Array.isArray(node)) return node.forEach(walk);
    if (!node || typeof node !== "object") return;
    const o = node as Record<string, unknown>;
    if (o.IndicatorName === "IndicatorType.TimeIndicator") o.Parameters = { ...(o.Parameters as object), Hour: hour, Minute: minute };
    Object.values(o).forEach(walk);
  };
  walk(copy.EntryIndicators);
  return copy;
}

export default function PickConfigModal({ row, onClose }: { row: StrategyRow | null; onClose: () => void }) {
  const [job, setJob] = useState<Job | null>(null);
  const [error, setError] = useState("");
  const [jobId, time, day] = (row?.id ?? "").split("|");

  useEffect(() => {
    if (!jobId) return;
    setJob(null);
    setError("");
    authFetch(`${SCAN_URL}/${jobId}`)
      .then(async (r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        setJob((await r.json()) as Job);
      })
      .catch((e) => setError((e as Error).message));
  }, [jobId]);

  const payload = job && time ? { ...job.payload, strategy: atEntryTime(job.payload.strategy, time) } : null;

  return (
    <Modal isOpen={!!row} onClose={onClose} className="m-4 max-w-6xl p-6 sm:p-8" closeOnOverlayClick>
      {row && (
        <div>
          <h2 className="pr-12 text-xl font-semibold text-heading">{row.name} · configuration</h2>
          <p className="mt-1 text-[12px] text-muted">
            Entry <b className="text-amber-600 dark:text-amber-400">{time}</b> · runs on <span className="capitalize">{day}</span> only · qty {row.multiplier}
            {job && ` · backtest ${job.name} · ${job.payload.start_date} → ${job.payload.end_date}`}
          </p>
          {error && <p className="mt-3 text-sm font-medium text-red-500">Could not load the configuration: {error}</p>}
          {!error && !payload && <p className="mt-3 text-sm text-muted">Loading…</p>}
          {payload && (
            <div className="mt-4 max-h-[72vh] overflow-y-auto rounded-xl border border-border p-4">
              <div className="pointer-events-none select-none">
                <BacktestStrategy key={row.id} scan={{ initialPayload: payload, useSavedDates: true, renderPanel: () => null }} />
              </div>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
