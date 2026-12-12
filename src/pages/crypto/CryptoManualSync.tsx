// CryptoManualSync.tsx
// "Manual Sync" for sub-admins: runs the same sync as the nightly job for FinEdge, Old Strategies and CryptoX —
// the strategy list is read from the AlgoTest portfolio, then only the days that still need data are backtested.
// "Re-read from" is optional: with a date, that span is also re-backtested and the stored trades in it are replaced
// (use it after editing a strategy on AlgoTest).
import { useEffect, useRef, useState } from "react";
import { authFetch } from "../../utils/authGuard";

const ALGO2_API_BASE = (
  (import.meta.env.VITE_ALGO2_API_BASE_URL as string) || "http://localhost:8010"
).replace(/\/+$/, "");
const SYNC_URL = `${ALGO2_API_BASE}/crypto/backtest/sync/all`;
// in the order the backend runs them
const NAMES: Record<string, string> = { own: "FinEdge", old: "Old Strategies", cryptox: "CryptoX" };
const SOURCES = Object.keys(NAMES);

type SyncState = {
  running: boolean;
  current: string | null;
  results: Record<string, { ok: boolean; error: string }>;
};


export default function CryptoManualSync({ onSynced }: { onSynced: () => void }) {
  // null until the API answers; it refuses (403) everyone but sub-admins, who never see this
  const [state, setState] = useState<SyncState | null>(null);
  const [start, setStart] = useState(""); // empty = the same sync as the nightly job
  const [error, setError] = useState("");
  const wasRunning = useRef(false);

  useEffect(() => {
    authFetch(SYNC_URL)
      .then((r) => (r.ok ? r.json() : null))
      .then(setState)
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!state?.running) {
      if (wasRunning.current) {
        wasRunning.current = false;
        onSynced(); // reload the tabs with the new data
      }
      return;
    }
    wasRunning.current = true;
    const timer = setTimeout(async () => {
      try {
        const r = await authFetch(SYNC_URL);
        setState(r.ok ? await r.json() : { ...state });
      } catch {
        setState({ ...state }); // try again
      }
    }, 5000);
    return () => clearTimeout(timer);
  }, [state, onSynced]);

  if (!state) return null;

  const run = async () => {
    const message = start
      ? `Update the strategy lists and fill any missing days, and re-run the backtests from ${start} to today replacing the stored data for those dates?`
      : "Update the strategy lists and fill any missing days (the same sync as the nightly job)?";
    if (!window.confirm(message)) return;
    setError("");
    try {
      const r = await authFetch(SYNC_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(start ? { start_date: start } : {}),
      });
      const body = await r.json().catch(() => null);
      if (!r.ok) throw new Error(body?.detail || `HTTP ${r.status}`);
      setState(body);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const results = Object.entries(state.results);

  return (
    <div className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card px-4 py-3 font-body text-[13px] text-body">
      <label className="flex items-center gap-2 font-semibold text-heading">
        Re-read from <span className="font-normal text-muted">(optional)</span>
        <input
          type="date"
          value={start}
          max={new Date().toISOString().slice(0, 10)}
          onChange={(e) => setStart(e.target.value)}
          disabled={state.running}
          className="rounded-lg border border-border bg-card px-2 py-1 font-normal text-body"
        />
      </label>
      <button
        type="button"
        onClick={run}
        disabled={state.running}
        className="rounded-full bg-primary px-4 py-1.5 font-semibold text-white disabled:opacity-60"
      >
        {state.running ? "Syncing…" : "Manual Sync"}
      </button>
      <div role="status" className="flex flex-wrap items-center gap-3">
        {state.running && (
          <span className="text-muted">
            Backtesting {NAMES[state.current ?? "own"]} ({SOURCES.indexOf(state.current ?? "own") + 1} of {SOURCES.length}). This can take a few minutes.
          </span>
        )}
        {results.map(([source, r]) => (
          <span key={source} className={r.ok ? "text-emerald-600 dark:text-emerald-400" : "text-red-500"}>
            {NAMES[source]}: {r.ok ? "synced" : `failed (${r.error})`}
          </span>
        ))}
        {error && <span className="text-red-500">{error}</span>}
        {!state.running && !results.length && !error && (
          <span className="text-muted">Use after changing a strategy. Runs all backtests and saves the new data.</span>
        )}
      </div>
    </div>
  );
}
