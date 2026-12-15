// CryptoStrategyScan.tsx
// ──────────────────────
// Crypto → Strategy. The AlgoTest-style builder (Backtest/Strategy.tsx) plus an
// entry-time scan: the same strategy is backtested on AlgoTest once per entry time
// (default 21:00 → 08:00 next day, every 5 min). The backend runs them one by one
// with safety pauses (algo-2_0 services/strategy_time_scan.py); this page shows
// progress and ranks the times (StrategyScanReport.tsx).
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router";
import PageMeta from "../../components/common/PageMeta";
import { authFetch } from "../../utils/authGuard";
import BacktestStrategy, { lastOneYear } from "../Backtest/Strategy";
import { Modal } from "../../components/ui/modal";
import StrategyDayCombine from "./StrategyDayCombine";
import StrategyTopPicks from "./StrategyTopPicks";
import StrategyScanReport from "./StrategyScanReport";
import DateInput from "../../components/ui/DateInput";

const ALGO2 = ((import.meta.env.VITE_ALGO2_API_BASE_URL as string) || "http://localhost:8010").replace(/\/+$/, "");
const SCAN_URL = `${ALGO2}/crypto/strategy-scan/jobs`;

type Slot = {
  time: string;
  status: "pending" | "running" | "completed" | "failed";
  error?: string;
  finished_at?: string;
  seconds?: number;
  cached?: boolean;
};
type Payload = { start_date: string; end_date: string; strategy: object };
type Job = {
  _id: string;
  name: string;
  status: "running" | "paused" | "completed";
  message: string;
  window_start: string;
  window_end: string;
  step_minutes: number;
  gap_seconds: number;
  batch_size?: number;
  per_minute?: number;
  started_at: string | null;
  finished_at: string | null;
  slots: Slot[];
  payload: Payload;
  raw?: boolean;
  selected?: { time: string; day: string }[];
  account?: string;
};
type Account = {
  id: string;
  label: string;
  phone: string;
  configured: boolean;
  has_credentials: boolean;
  expires_in_seconds: number | null;
  logged_in: boolean;
  last_error: string;
  busy_job_id: string;
  busy_job_name: string;
};
type JobSummary = {
  _id: string;
  name: string;
  created_at: string;
  status: string;
  account?: string;
  mark?: string;
  selected?: { time: string; day: string }[];
  rerun_of?: string;
  ticker: string;
  legs: string[];
  exit_time: string;
  start_date: string;
  end_date: string;
  window: string;
  total: number;
  completed: number;
  failed: number;
  first_done: string;
  last_done: string;
};
type JobList = { jobs: JobSummary[]; used_today: number };

// BTC and ETH scans are kept apart: each asset tab lists, combines and ranks only its own scans
type Asset = "BTCUSD" | "ETHUSD";
const ASSETS: [Asset, string][] = [["BTCUSD", "BTC"], ["ETHUSD", "ETH"]];
const ASSET_KEY = "strategyScan.asset";
/** "DELTA_ETHUSD" / "ETHUSD" → ETHUSD; anything else (older scans) is BTC */
const assetOf = (ticker?: string): Asset => (String(ticker ?? "").toUpperCase().replace(/^DELTA_/, "") === "ETHUSD" ? "ETHUSD" : "BTCUSD");

async function api<T>(url: string, body?: unknown, method = body ? "POST" : "GET"): Promise<T> {
  const r = await authFetch(url, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(typeof data?.detail === "string" ? data.detail : `HTTP ${r.status}`);
  return data as T;
}

function slotCount(start: string, end: string, step: number) {
  const mins = (v: string) => Number(v.slice(0, 2)) * 60 + Number(v.slice(3, 5));
  if (!start || !end || step < 1) return 0;
  return Math.floor(((mins(end) - mins(start) + 1440) % 1440) / step) + 1;
}

function duration(seconds: number) {
  const s = Math.max(0, Math.round(seconds));
  return s >= 3600 ? `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m` : `${Math.floor(s / 60)}m ${s % 60}s`;
}

const clock = (iso?: string | null) => (iso ? new Date(iso).toLocaleTimeString("en-GB") : "—");

/** Pasted AlgoTest `POST /backtest` request body. */
function parseRequest(text: string): { payload: Payload | null; error: string } {
  try {
    const p = JSON.parse(text);
    if (!p?.strategy?.ListOfLegConfigs?.length) return { payload: null, error: "No strategy.ListOfLegConfigs in this JSON." };
    if (!p.strategy.EntryIndicators) return { payload: null, error: "No strategy.EntryIndicators in this JSON." };
    return { payload: p as Payload, error: "" };
  } catch {
    return { payload: null, error: "This is not valid JSON." };
  }
}

const cardCls = "rounded-xl border border-border bg-card p-5";
const inputCls = "w-full rounded-md border border-border bg-card px-3 py-2 text-sm text-heading focus:outline-none";
const primaryBtn = "rounded-md bg-primary px-5 py-2.5 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50";
const ghostBtn = "rounded-md border border-border px-4 py-2 text-sm font-semibold text-body disabled:opacity-50";

const SLOT_CLS: Record<Slot["status"], string> = {
  pending: "border-border text-muted",
  running: "animate-pulse border-primary bg-primary/10 text-primary",
  completed: "border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
  failed: "border-red-500/40 bg-red-500/10 text-red-500",
};

function ScanPanel({
  getPayload,
  legCount,
  list,
  job,
  setJob,
  reload,
  onLoadConfig,
  asset,
  onAsset,
}: {
  getPayload: () => object | null;
  legCount: number;
  list: JobList;
  job: Job | null;
  setJob: (j: Job) => void;
  reload: () => Promise<void>;
  onLoadConfig: (job: Job) => void;
  asset: Asset;
  onAsset: (a: Asset) => void;
}) {
  // previous backtests of this asset only (the running-now card still shows every account's scan)
  const assetJobs = list.jobs.filter((j) => assetOf(j.ticker) === asset);
  const [name, setName] = useState(job?.name ?? "");
  const [windowStart, setWindowStart] = useState(job?.window_start ?? "21:00");
  const [windowEnd, setWindowEnd] = useState(job?.window_end ?? "08:00");
  const [step, setStep] = useState(job?.step_minutes ?? 5);
  const [gap, setGap] = useState(job?.gap_seconds ?? 20);
  const [batch, setBatch] = useState(job?.batch_size ?? 3);
  const [perMinute, setPerMinute] = useState(job?.per_minute ?? 2);
  const [json, setJson] = useState(job?.raw ? JSON.stringify(job.payload, null, 2) : "");
  const [fromDate, setFromDate] = useState(() => lastOneYear().start);
  const [toDate, setToDate] = useState(() => lastOneYear().end);
  const [preview, setPreview] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // which AlgoTest login runs this scan; an account already running a scan is disabled
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [account, setAccount] = useState(job?.account ?? "primary");
  const [loggingIn, setLoggingIn] = useState("");
  // the configuration of a past backtest, shown read-only in a popup (eye icon)
  const [viewing, setViewing] = useState<Job | null>(null);
  // "Run again": a copy of a previous backtest with another entry window / exit, on a chosen account
  const [rerun, setRerun] = useState<{ src: JobSummary; account: string; name: string; from: string; to: string; exit: string } | null>(null);
  const [rerunError, setRerunError] = useState("");
  const openRerun = (j: JobSummary) => {
    setRerunError("");
    const free = accounts.find((a) => !a.busy_job_id && (a.logged_in || a.has_credentials));
    setRerun({ src: j, account: free?.id ?? "", name: `${j.name} 21-23:50 X17:29`, from: "21:00", to: "23:50", exit: "17:29" });
  };
  const runRerun = async () => {
    if (!rerun) return;
    setBusy(true);
    setRerunError("");
    try {
      const next = await api<Job>(`${SCAN_URL}/${rerun.src._id}/rerun`, {
        account: rerun.account,
        name: rerun.name,
        window_start: rerun.from,
        window_end: rerun.to,
        exit_time: rerun.exit,
      });
      setRerun(null);
      setJob(next);
      await reload();
      void loadAccounts();
    } catch (e) {
      setRerunError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  // the configuration opened last stays marked, even after a refresh
  const [lastViewed, setLastViewed] = useState(() => localStorage.getItem("strategyScan.lastViewedConfig") ?? "");
  const [hideAvoided, setHideAvoided] = useState(true);
  // rename a backtest (the name is what Previous backtests and the Day-wise combine cards show)
  const [renaming, setRenaming] = useState<{ id: string; text: string } | null>(null);
  const saveName = async () => {
    if (!renaming) return;
    const text = renaming.text.trim();
    setRenaming(null);
    if (!text) return;
    setError("");
    try {
      await api(`${SCAN_URL}/${renaming.id}/name`, { name: text }, "PUT");
      if (job?._id === renaming.id) setJob({ ...job, name: text });
      await reload();
    } catch (e) {
      setError((e as Error).message);
    }
  };
  // Select / Avoid: your verdict on a configuration, saved with it (click again to clear)
  const mark = async (id: string, current: string | undefined, value: "selected" | "avoided") => {
    setError("");
    try {
      await api(`${SCAN_URL}/${id}/mark`, { mark: current === value ? "" : value }, "PUT");
      await reload();
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const viewConfig = async (id: string) => {
    setBusy(true);
    setError("");
    try {
      setViewing(await api<Job>(`${SCAN_URL}/${id}`));
      setLastViewed(id);
      localStorage.setItem("strategyScan.lastViewedConfig", id);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const loadAccounts = useCallback(async () => {
    try {
      setAccounts((await api<{ accounts: Account[] }>(`${ALGO2}/crypto/strategy-scan/accounts`)).accounts);
    } catch {
      /* the next poll retries */
    }
  }, []);
  useEffect(() => {
    void loadAccounts();
    const timer = window.setInterval(() => void loadAccounts(), 5000);
    return () => window.clearInterval(timer);
  }, [loadAccounts]);
  const picked = accounts.find((a) => a.id === account);
  const accountBusy = Boolean(picked?.busy_job_id);
  const accountReady = Boolean(picked?.logged_in || picked?.has_credentials);
  const loginAccount = async (id: string) => {
    setError("");
    setLoggingIn(id);
    try {
      await api<Account>(`${ALGO2}/crypto/strategy-scan/accounts/${id}/login`, {});
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoggingIn("");
      await loadAccounts();
    }
  };
  const labelOf = (id?: string) => accounts.find((a) => a.id === (id || "primary"))?.label ?? (id === "2" ? "Account 2" : "Account 1");

  const total = slotCount(windowStart, windowEnd, step);
  const running = job?.status === "running";
  const pasted = json.trim() ? parseRequest(json) : null;
  const ready = (pasted ? !!pasted.payload : legCount > 0) && accountReady && !accountBusy;

  const onPaste = (text: string) => {
    setJson(text);
  };

  const act = async (fn: () => Promise<Job>) => {
    setBusy(true);
    setError("");
    try {
      setJob(await fn());
      await reload();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const currentPayload = () =>
    pasted ? pasted.payload && { ...pasted.payload, start_date: fromDate, end_date: toDate } : getPayload();

  // shows the request for the first entry time; nothing goes to AlgoTest
  const showRequest = async () => {
    if (preview) return setPreview("");
    const payload = currentPayload();
    if (!payload) return setError(pasted?.error || "Add at least one leg first.");
    setError("");
    try {
      const body = await api<object>(`${ALGO2}/crypto/strategy-scan/preview`, { payload, raw: !!pasted, window_start: windowStart });
      setPreview(JSON.stringify(body, null, 2));
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const start = (limit?: number) => {
    const payload = currentPayload();
    if (!payload) return setError(pasted?.error || "Add at least one leg first.");
    const count = limit ?? total;
    if (!window.confirm(`This sends up to ${count} backtest request(s) to your AlgoTest account, at most ${batch} at a time. Continue?`)) return;
    void act(() =>
      api<Job>(SCAN_URL, {
        name,
        payload,
        raw: !!pasted,
        window_start: windowStart,
        window_end: windowEnd,
        step_minutes: step,
        gap_seconds: gap,
        batch_size: batch,
        per_minute: perMinute,
        limit: limit ?? null,
        account,
      }),
    );
  };

  const slots = job?.slots ?? [];
  const done = slots.filter((s) => s.status === "completed").length;
  const failed = slots.filter((s) => s.status === "failed").length;
  const timed = slots.filter((s) => s.seconds && !s.cached);
  const perSlot = timed.length ? timed.reduce((a, s) => a + (s.seconds ?? 0), 0) / timed.length : 30;
  const eta = Math.ceil((slots.length - done - failed) / (job?.batch_size ?? 1)) * (perSlot + (job?.gap_seconds ?? gap) * 1.2);

  return (
    <div className="space-y-5">
      <div className={`${cardCls} print:hidden`}>
        <h2 className="text-lg font-semibold text-heading">Entry-time bulk backtest</h2>
        <p className="mt-1 text-[13px] text-muted">
          Only the entry time changes between requests; everything configured above is sent as is. The entry time set above is ignored.
        </p>
        <div className="mt-4">
          <div className="flex items-center gap-3 text-[12px] text-muted">
            AlgoTest account for this backtest
            <Link to="/crypto/algotest-accounts" className="font-semibold text-primary">Add / manage accounts</Link>
          </div>
          <div className="mt-1 flex flex-wrap gap-3">
            {accounts.map((a) => {
              const inUse = Boolean(a.busy_job_id);
              const on = a.id === account;
              return (
                <div key={a.id} className={`min-w-[260px] rounded-lg border px-4 py-3 ${on && !inUse ? "border-primary bg-primary/10" : "border-border"} ${inUse ? "opacity-60" : ""}`}>
                  <label className={`flex items-start gap-2.5 ${inUse ? "cursor-not-allowed" : "cursor-pointer"}`}>
                    <input type="radio" className="mt-1" name="algotest-account" disabled={inUse} checked={on} onChange={() => setAccount(a.id)} />
                    <span className="text-sm">
                      <b className="text-heading">{a.label}</b>
                      <span className="ml-2 text-muted">{a.phone}</span>
                      <span className={`ml-2 rounded px-1.5 py-0.5 text-[11px] font-bold ${a.logged_in ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400" : "bg-red-500/15 text-red-500"}`}>
                        {a.logged_in ? "Logged in" : "Not logged in"}
                      </span>
                      {inUse && <span className="block text-[12px] font-semibold text-amber-500">Already in progress{a.busy_job_name ? ` · ${a.busy_job_name}` : ""}</span>}
                      {!inUse && a.last_error && <span className="block text-[12px] text-red-500">{a.last_error}</span>}
                    </span>
                  </label>
                  {!inUse && (
                    <div className="mt-2 flex flex-wrap items-center gap-3">
                      {!a.logged_in && a.has_credentials && (
                        <button type="button" disabled={loggingIn === a.id} className="rounded-md border border-primary px-3 py-1 text-[12px] font-semibold text-primary hover:bg-primary/10 disabled:opacity-50" onClick={() => void loginAccount(a.id)}>
                          {loggingIn === a.id ? "Logging in…" : "Login"}
                        </button>
                      )}
                      {a.id === "primary" && !a.has_credentials && <span className="text-[12px] text-muted">Log in once from the AlgoTest Positions page</span>}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          {picked && !picked.logged_in && (
            <p className="mt-1 text-[12px] text-amber-500">
              {picked.label} is not logged in{picked.has_credentials ? ": press Login (it also logs in by itself when the first backtest is sent)." : "."}
            </p>
          )}
        </div>
        <label className="mt-4 block text-[12px] text-muted">
          AlgoTest request JSON (optional). When filled, this is sent instead of the builder fields above.
          <textarea
            rows={json ? 10 : 3}
            spellCheck={false}
            className={`${inputCls} mt-1 font-mono !text-[12px]`}
            value={json}
            onChange={(e) => onPaste(e.target.value)}
            placeholder='Paste the payload of AlgoTest POST /backtest: { "start_date": "...", "end_date": "...", "strategy": { ... } }'
          />
        </label>
        {pasted?.error && <p className="mt-1 text-[12px] font-medium text-red-500">{pasted.error}</p>}
        {pasted?.payload && (
          <div className="mt-3 flex flex-wrap items-end gap-4">
            <label className="text-[12px] text-muted">From date
              <DateInput className={inputCls} value={fromDate} max={toDate || undefined} onChange={setFromDate} />
            </label>
            <label className="text-[12px] text-muted">To date
              <DateInput className={inputCls} value={toDate} min={fromDate || undefined} onChange={setToDate} />
            </label>
            <span className="pb-2 text-[12px] font-semibold text-primary">Using the pasted JSON; builder fields are ignored.</span>
          </div>
        )}

        <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-7">
          <label className="text-[12px] text-muted">Scan name
            <input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. BTC short strangle" />
          </label>
          <label className="text-[12px] text-muted">From time
            <input type="time" className={inputCls} value={windowStart} onChange={(e) => setWindowStart(e.target.value)} />
          </label>
          <label className="text-[12px] text-muted">To time (next day if earlier)
            <input type="time" className={inputCls} value={windowEnd} onChange={(e) => setWindowEnd(e.target.value)} />
          </label>
          <label className="text-[12px] text-muted">Every (minutes)
            <input type="number" min={1} className={inputCls} value={step} onChange={(e) => setStep(Number(e.target.value))} />
          </label>
          <label className="text-[12px] text-muted">Max per minute
            <input type="number" min={1} className={inputCls} value={perMinute} onChange={(e) => setPerMinute(Math.max(1, Number(e.target.value) || 1))} />
          </label>
          <label className="text-[12px] text-muted">At a time (1–10)
            <input type="number" min={1} max={10} className={inputCls} value={batch} onChange={(e) => setBatch(Math.min(10, Math.max(1, Number(e.target.value) || 1)))} />
          </label>
          <label className="text-[12px] text-muted">Gap between batches (sec, min 10)
            <input type="number" min={10} className={inputCls} value={gap} onChange={(e) => setGap(Number(e.target.value))} />
          </label>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button type="button" className={ghostBtn} disabled={!ready} onClick={() => void showRequest()}>
            {preview ? "Hide request" : "Preview request"}
          </button>
          <button type="button" className={ghostBtn} disabled={busy || !ready} onClick={() => start(1)}>
            Test first time only
          </button>
          <button type="button" className={primaryBtn} disabled={busy || !ready || !total} onClick={() => start()}>
            Bulk Backtest ({total} times)
          </button>
          <span className="text-[12px] text-muted">
            Sent today: {list.used_today}. Account 1 is your AlgoTest Positions login.
          </span>
        </div>
        {preview && (
          <pre className="mt-3 max-h-96 overflow-auto rounded-md border border-border bg-surface-alt p-3 text-[12px] text-heading">{preview}</pre>
        )}
        {error && <p className="mt-3 text-sm font-medium text-red-500">{error}</p>}
      </div>

      {list.jobs.some((j) => j.status === "running") && (
        <div className={`${cardCls} print:hidden`}>
          <h2 className="text-lg font-semibold text-heading">Running now</h2>
          <p className="text-[12px] text-muted">Each AlgoTest account runs one backtest at a time; the two accounts run side by side. You can set up and start the next one above meanwhile.</p>
          <div className="mt-3 grid gap-3 lg:grid-cols-2">
            {list.jobs.filter((j) => j.status === "running").map((j) => {
              const pct = j.total ? Math.round(((j.completed + j.failed) / j.total) * 100) : 0;
              return (
                <div key={j._id} className={`rounded-lg border p-4 ${j._id === job?._id ? "border-primary bg-primary/5" : "border-border"}`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-sm">
                      <b className="text-heading">{j.name}</b>
                      <span className="ml-2 rounded bg-primary/10 px-1.5 py-0.5 text-[11px] font-bold text-primary">{labelOf(j.account)}</span>
                    </div>
                    <div className="flex gap-2">
                      <button type="button" disabled={busy || j._id === job?._id} className="rounded-md border border-primary px-3 py-1 text-[12px] font-semibold text-primary hover:bg-primary/10 disabled:opacity-50"
                        onClick={() => void act(() => api<Job>(`${SCAN_URL}/${j._id}`))}>
                        {j._id === job?._id ? "Showing" : "Show progress"}
                      </button>
                      <button type="button" disabled={busy} className="rounded-md border border-red-500/50 px-3 py-1 text-[12px] font-semibold text-red-500 disabled:opacity-50"
                        onClick={() => void act(async () => { await api<Job>(`${SCAN_URL}/${j._id}/stop`, {}); return job && job._id !== j._id ? job : api<Job>(`${SCAN_URL}/${j._id}`); })}>
                        Stop
                      </button>
                    </div>
                  </div>
                  <div className="mt-2 h-2 overflow-hidden rounded bg-surface-alt">
                    <div className="h-full bg-primary" style={{ width: `${pct}%` }} />
                  </div>
                  <div className="mt-1 text-[12px] text-muted">
                    {j.completed}/{j.total} times done{j.failed ? ` · ${j.failed} failed` : ""} · {j.window} · {j.start_date} → {j.end_date}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {list.jobs.length > 0 && (
        <div className={`${cardCls} print:hidden`}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-semibold text-heading">Previous backtests</h2>
            <div className="flex gap-1.5">
              {ASSETS.map(([a, label]) => (
                <button
                  key={a}
                  type="button"
                  onClick={() => onAsset(a)}
                  className={`rounded-md border px-4 py-1.5 text-[13px] font-bold ${asset === a ? "border-primary bg-primary text-white" : "border-border text-body hover:border-primary"}`}
                >
                  {label} ({list.jobs.filter((j) => assetOf(j.ticker) === a).length})
                </button>
              ))}
            </div>
          </div>
          <p className="text-[12px] text-muted">
            Every bulk run is saved with its configuration. View results shows the best entry times of that configuration; Load config puts it back in the builder above.
          </p>
          {assetJobs.some((j) => j.mark === "avoided") && (
            <label className="mt-2 flex w-fit cursor-pointer items-center gap-2 text-[12px] text-muted">
              <input type="checkbox" checked={hideAvoided} onChange={(e) => setHideAvoided(e.target.checked)} />
              Hide avoided ({assetJobs.filter((j) => j.mark === "avoided").length})
            </label>
          )}
          <div className="mt-3 overflow-x-auto">
            <table className="w-full border-separate border-spacing-0 text-[13px]">
              <thead>
                <tr>
                  {["Name", "Account", "Created", "Ticker", "Legs", "Entry window", "Exit", "Dates", "Entry times synced", "Status", ""].map((h) => (
                    <th key={h} className="border-b border-border bg-surface-alt px-3 py-2.5 text-left text-[11px] font-bold uppercase text-body">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {!assetJobs.length && (
                  <tr>
                    <td colSpan={11} className="px-3 py-6 text-center text-[13px] text-muted">
                      No {asset === "ETHUSD" ? "ETH" : "BTC"} backtests yet. Set the strategy above on {asset} and start an entry-time backtest.
                    </td>
                  </tr>
                )}
                {assetJobs.filter((j) => !(hideAvoided && j.mark === "avoided")).map((j) => (
                  <tr key={j._id} className={`${j._id === job?._id ? "bg-primary/10" : j.mark === "selected" ? "bg-emerald-500/5" : ""} ${j.mark === "avoided" ? "opacity-50" : ""}`}>
                    <td className="border-b border-border px-3 py-2.5 font-semibold text-heading">
                      {renaming?.id === j._id ? (
                        <input
                          autoFocus
                          className="w-48 rounded-md border border-primary bg-card px-2 py-1 text-sm font-semibold text-heading focus:outline-none"
                          value={renaming.text}
                          onChange={(e) => setRenaming({ id: j._id, text: e.target.value })}
                          onKeyDown={(e) => { if (e.key === "Enter") void saveName(); if (e.key === "Escape") setRenaming(null); }}
                          onBlur={() => void saveName()}
                        />
                      ) : (
                        <span className="inline-flex items-center gap-2">
                          {j.name}
                          {(() => {
                            // status of the "Run again" backtests made from this one (newest first in the list)
                            const runs = list.jobs.filter((r) => r.rerun_of === j._id);
                            if (!runs.length) return null;
                            const live = runs.find((r) => r.status === "running");
                            const last = live ?? runs[0];
                            const cls = live
                              ? "animate-pulse bg-primary/10 text-primary"
                              : last.status === "completed"
                                ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                                : "bg-amber-500/15 text-amber-600";
                            const text = live
                              ? `In progress ${live.completed}/${live.total}`
                              : last.status === "completed"
                                ? "Backtest complete"
                                : `Stopped ${last.completed}/${last.total}`;
                            return (
                              <span title={`Run again: ${last.name}`} className={`whitespace-nowrap rounded px-1.5 py-0.5 text-[11px] font-bold ${cls}`}>
                                {text}
                              </span>
                            );
                          })()}
                          <button type="button" title="Run again: 21:00–23:50, exit 17:29 next day, on an AlgoTest account you choose" aria-label="Run again"
                            className="text-muted hover:text-primary" onClick={() => openRerun(j)}>
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5">
                              <path d="M21 12a9 9 0 1 1-3-6.7L21 8" />
                              <path d="M21 3v5h-5" />
                            </svg>
                          </button>
                          <button type="button" title="Rename" aria-label="Rename" className="text-muted hover:text-primary" onClick={() => setRenaming({ id: j._id, text: j.name })}>
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5">
                              <path d="M12 20h9" />
                              <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4 12.5-12.5z" />
                            </svg>
                          </button>
                        </span>
                      )}
                    </td>
                    <td className="border-b border-border px-3 py-2.5 text-body">{labelOf(j.account)}</td>
                    <td className="whitespace-nowrap border-b border-border px-3 py-2.5 text-body">{new Date(j.created_at).toLocaleString("en-GB")}</td>
                    <td className="border-b border-border px-3 py-2.5 text-body">{j.ticker}</td>
                    <td className="border-b border-border px-3 py-2.5 text-body">{j.legs.join(", ")}</td>
                    <td className="whitespace-nowrap border-b border-border px-3 py-2.5 text-body">{j.window}</td>
                    <td className="border-b border-border px-3 py-2.5 text-body">{j.exit_time}</td>
                    <td className="whitespace-nowrap border-b border-border px-3 py-2.5 text-body">{j.start_date} → {j.end_date}</td>
                    <td className="border-b border-border px-3 py-2.5 text-body">
                      <b className="text-heading">{j.completed}/{j.total}</b>
                      {j.completed > 0 && <span className="text-muted"> · {j.first_done} → {j.last_done}</span>}
                      {j.failed > 0 && <span className="text-red-500"> · {j.failed} failed</span>}
                    </td>
                    <td className="border-b border-border px-3 py-2.5 capitalize text-body">{j.status}</td>
                    <td className="whitespace-nowrap border-b border-border px-3 py-2.5">
                      <button type="button" disabled={busy} title={j._id === lastViewed ? "View configuration (last viewed)" : "View configuration"} aria-label="View configuration"
                        className={`mr-2 inline-flex h-[28px] w-[30px] items-center justify-center rounded-md border disabled:opacity-50 ${j._id === lastViewed ? "border-amber-500 bg-amber-500 text-white" : "border-border text-body hover:border-primary hover:text-primary"}`}
                        onClick={() => void viewConfig(j._id)}>
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
                          <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
                          <circle cx="12" cy="12" r="3" />
                        </svg>
                      </button>
                      <span className="mr-2 inline-flex overflow-hidden rounded-md border border-border align-middle text-[12px] font-semibold">
                        <button type="button" title="Select: this configuration is good" onClick={() => void mark(j._id, j.mark, "selected")}
                          className={`px-2.5 py-[5px] ${j.mark === "selected" ? "bg-emerald-500 text-white" : "text-body hover:bg-emerald-500/10 hover:text-emerald-600"}`}>
                          Select
                        </button>
                        <button type="button" title="Avoid: not satisfied with this configuration" onClick={() => void mark(j._id, j.mark, "avoided")}
                          className={`border-l border-border px-2.5 py-[5px] ${j.mark === "avoided" ? "bg-red-500 text-white" : "text-body hover:bg-red-500/10 hover:text-red-500"}`}>
                          Avoid
                        </button>
                      </span>
                      <button type="button" disabled={busy} className="mr-2 rounded-md border border-primary px-3 py-1 text-[12px] font-semibold text-primary hover:bg-primary/10 disabled:opacity-50"
                        onClick={() => void act(() => api<Job>(`${SCAN_URL}/${j._id}`))}>
                        View results
                      </button>
                      <button type="button" disabled={busy} className="rounded-md border border-border px-3 py-1 text-[12px] font-semibold text-body disabled:opacity-50"
                        onClick={() => void act(async () => { const full = await api<Job>(`${SCAN_URL}/${j._id}`); onLoadConfig(full); return full; })}>
                        Load config
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {job && (
        <div className={cardCls}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold text-heading">{job.name}</h2>
              <p className="text-[13px] text-muted">
                {job.payload.start_date} → {job.payload.end_date} · {job.status} · {done}/{slots.length} completed
                {failed ? ` · ${failed} failed` : ""} · started {clock(job.started_at)}
                {job.finished_at && job.started_at
                  ? ` · finished ${clock(job.finished_at)} (took ${duration((Date.parse(job.finished_at) - Date.parse(job.started_at)) / 1000)})`
                  : running
                    ? ` · about ${duration(eta)} left`
                    : ""}
              </p>
            </div>
            <div className="flex flex-wrap gap-2 print:hidden">
              {running ? (
                <button type="button" className={ghostBtn} disabled={busy} onClick={() => void act(() => api<Job>(`${SCAN_URL}/${job._id}/stop`, undefined, "POST"))}>
                  Stop
                </button>
              ) : done < slots.length ? (
                <button type="button" className={ghostBtn} disabled={busy} onClick={() => void act(() => api<Job>(`${SCAN_URL}/${job._id}/resume`, { batch_size: batch, gap_seconds: gap, per_minute: perMinute }))}>
                  Resume
                </button>
              ) : null}
              <button type="button" className={ghostBtn} onClick={() => window.print()}>Print</button>
            </div>
          </div>
          {job.message && <p className="mt-3 rounded bg-amber-500/10 p-3 text-sm font-semibold text-amber-500">{job.message}</p>}
          <div className="mt-3 h-2 overflow-hidden rounded bg-surface-alt">
            <div className="h-full bg-primary transition-all" style={{ width: `${slots.length ? (done / slots.length) * 100 : 0}%` }} />
          </div>
          <div className="mt-4 grid grid-cols-[repeat(auto-fill,minmax(92px,1fr))] gap-2">
            {slots.map((s) => (
              <div key={s.time} title={s.error || s.status} className={`rounded-md border px-2 py-1.5 text-center ${SLOT_CLS[s.status]}`}>
                <div className="text-[13px] font-bold tabular-nums">{s.time}</div>
                <div className="text-[10.5px]">
                  {s.status === "completed" ? (s.cached ? "saved" : `done ${clock(s.finished_at)}`) : s.status}
                </div>
              </div>
            ))}
          </div>
          {slots.some((s) => s.status === "failed") && (
            <ul className="mt-3 space-y-1 text-[12px] text-red-500">
              {slots.filter((s) => s.status === "failed").map((s) => (
                <li key={s.time}>{s.time}: {s.error}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      <Modal isOpen={!!rerun} onClose={() => !busy && setRerun(null)} className="m-4 max-w-2xl p-6 sm:p-8">
        {rerun && (
          <div>
            <h2 className="pr-12 text-xl font-semibold text-heading">Run again · {rerun.src.name}</h2>
            <p className="mt-1 text-[12px] text-muted">
              Same strategy, dates ({rerun.src.start_date} → {rerun.src.end_date}), interval and pacing as that backtest; only the entry window and the exit time change.
              It is saved as a new backtest in this list.
            </p>
            <div className="mt-4 grid gap-3 sm:grid-cols-3">
              <label className="text-[12px] text-muted">Entry from
                <input type="time" className="mt-1 block w-full rounded-md border border-border bg-card px-3 py-2 text-sm text-heading" value={rerun.from} onChange={(e) => setRerun({ ...rerun, from: e.target.value })} />
              </label>
              <label className="text-[12px] text-muted">Entry to
                <input type="time" className="mt-1 block w-full rounded-md border border-border bg-card px-3 py-2 text-sm text-heading" value={rerun.to} onChange={(e) => setRerun({ ...rerun, to: e.target.value })} />
              </label>
              <label className="text-[12px] text-muted">Exit time (next day)
                <input type="time" className="mt-1 block w-full rounded-md border border-border bg-card px-3 py-2 text-sm text-heading" value={rerun.exit} onChange={(e) => setRerun({ ...rerun, exit: e.target.value })} />
              </label>
            </div>
            <label className="mt-3 block text-[12px] text-muted">Name
              <input className="mt-1 block w-full rounded-md border border-border bg-card px-3 py-2 text-sm text-heading" value={rerun.name} onChange={(e) => setRerun({ ...rerun, name: e.target.value })} />
            </label>
            <h3 className="mt-4 text-[12px] font-bold uppercase tracking-wide text-body">AlgoTest account</h3>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              {accounts.map((a) => {
                const inUse = Boolean(a.busy_job_id);
                const usable = !inUse && (a.logged_in || a.has_credentials);
                return (
                  <label key={a.id} className={`flex items-start gap-2 rounded-lg border p-3 text-[13px] ${!usable ? "cursor-not-allowed opacity-50" : "cursor-pointer"} ${rerun.account === a.id ? "border-primary bg-primary/5" : "border-border"}`}>
                    <input type="radio" className="mt-1" disabled={!usable} checked={rerun.account === a.id} onChange={() => setRerun({ ...rerun, account: a.id })} />
                    <span>
                      <b className="text-heading">{a.label}</b> <span className="text-muted">{a.phone}</span>
                      <span className={`ml-2 rounded px-1.5 py-0.5 text-[11px] font-bold ${a.logged_in ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400" : "bg-red-500/15 text-red-500"}`}>{a.logged_in ? "Logged in" : "Not logged in"}</span>
                      {inUse && <span className="block text-[12px] font-semibold text-amber-500">Already in progress{a.busy_job_name ? ` · ${a.busy_job_name}` : ""}</span>}
                    </span>
                  </label>
                );
              })}
            </div>
            {rerunError && <p className="mt-3 text-sm font-medium text-red-500">{rerunError}</p>}
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" className={ghostBtn} disabled={busy} onClick={() => setRerun(null)}>Cancel</button>
              <button type="button" className={primaryBtn} disabled={busy || !rerun.account || !rerun.from || !rerun.to || !rerun.exit || !rerun.name.trim()} onClick={() => void runRerun()}>
                {busy ? "Starting…" : "Run backtest"}
              </button>
            </div>
          </div>
        )}
      </Modal>

      <Modal isOpen={!!viewing} onClose={() => setViewing(null)} className="m-4 max-w-6xl p-6 sm:p-8" closeOnOverlayClick>
        {viewing && (
          <div>
            <h2 className="pr-12 text-xl font-semibold text-heading">{viewing.name} · configuration</h2>
            <p className="mt-1 text-[12px] text-muted">
              {labelOf(viewing.account)} · {viewing.payload.start_date} → {viewing.payload.end_date} · entry times {viewing.window_start} → {viewing.window_end} every {viewing.step_minutes} min ·{" "}
              {viewing.batch_size ?? 1} at a time · max {viewing.per_minute ?? 2}/min · gap {viewing.gap_seconds}s{viewing.raw ? " · sent from pasted AlgoTest JSON" : ""}
            </p>
            {/* the same builder as above, filled with this backtest's configuration; view only */}
            <div className="mt-4 max-h-[72vh] overflow-y-auto rounded-xl border border-border p-4">
              <div className="pointer-events-none select-none">
                <BacktestStrategy
                  key={viewing._id}
                  scan={{ initialPayload: viewing.payload, useSavedDates: true, renderPanel: () => null }}
                />
              </div>
            </div>
            {viewing.raw && (
              <details className="mt-3 text-[12px] text-muted">
                <summary className="cursor-pointer font-semibold text-primary">AlgoTest request JSON (entry time of the first time is sent as stored)</summary>
                <pre className="mt-2 max-h-72 overflow-auto rounded-md border border-border bg-surface-alt p-3 text-heading">{JSON.stringify(viewing.payload, null, 2)}</pre>
              </details>
            )}
          </div>
        )}
      </Modal>

      {job && done > 0 && <StrategyScanReport key={job._id} exitTime={list.jobs.find((j) => j._id === job._id)?.exit_time} url={`${SCAN_URL}/${job._id}/results`} initialSelected={job.selected} completed={done} running={running} />}
    </div>
  );
}

export default function CryptoStrategyScan() {
  const [list, setList] = useState<JobList>({ jobs: [], used_today: 0 });
  const [job, setJob] = useState<Job | null>(null);
  const [ready, setReady] = useState(false);
  // "Load config": remount the builder so every field is refilled from that scan
  const [loaded, setLoaded] = useState<{ key: number; payload: Payload | null }>({ key: 0, payload: null });
  const [error, setError] = useState("");
  // two pages under the header: the entry-time backtest builder, and the day-wise combine
  const [page, setPage] = useState<"scan" | "combine" | "top" | "history">("scan");
  const [asset, setAssetState] = useState<Asset>(() => (localStorage.getItem(ASSET_KEY) === "ETHUSD" ? "ETHUSD" : "BTCUSD"));
  const assetJobs = useMemo(() => list.jobs.filter((j) => assetOf(j.ticker) === asset), [list.jobs, asset]);
  // switch asset: open that asset's latest scan (or an empty builder on that asset)
  const setAsset = async (next: Asset) => {
    if (next === asset) return;
    localStorage.setItem(ASSET_KEY, next);
    setAssetState(next);
    const latest = list.jobs.find((j) => assetOf(j.ticker) === next);
    let j: Job | null = null;
    try {
      j = latest ? await api<Job>(`${SCAN_URL}/${latest._id}`) : null;
    } catch (e) {
      setError((e as Error).message);
    }
    setJob(j);
    setLoaded((cur) => ({ key: cur.key + 1, payload: j?.payload ?? null }));
  };

  const reload = useCallback(async () => setList(await api<JobList>(SCAN_URL)), []);

  // picks ticked in a report are saved on the server: refresh the list when the combine page opens
  useEffect(() => {
    if (page !== "scan") void reload().catch(() => undefined);
  }, [page, reload]);

  // open the latest scan, so a refresh keeps its configuration and progress
  useEffect(() => {
    (async () => {
      try {
        const data = await api<JobList>(SCAN_URL);
        setList(data);
        const latest = data.jobs.find((j) => assetOf(j.ticker) === asset);
        if (latest) setJob(await api<Job>(`${SCAN_URL}/${latest._id}`));
      } catch (e) {
        setError((e as Error).message);
      } finally {
        setReady(true);
      }
    })();
  }, []);

  // the list (progress of every running scan, both accounts) refreshes while anything runs
  const anyRunning = list.jobs.some((j) => j.status === "running");
  useEffect(() => {
    if (!anyRunning) return;
    const timer = window.setInterval(() => void reload().catch(() => undefined), 5000);
    return () => window.clearInterval(timer);
  }, [anyRunning, reload]);

  const runningId = job?.status === "running" ? job._id : "";
  useEffect(() => {
    if (!runningId) return;
    const timer = window.setInterval(() => {
      api<Job>(`${SCAN_URL}/${runningId}`)
        .then((next) => {
          // keep the same object when nothing changed, so the builder is not re-rendered every poll
          setJob((cur) =>
            cur?._id !== next._id ? cur : JSON.stringify([cur.status, cur.message, cur.slots]) === JSON.stringify([next.status, next.message, next.slots]) ? cur : next,
          );
          if (next.status !== "running") void reload();
        })
        .catch(() => undefined);
    }, 5000);
    return () => window.clearInterval(timer);
  }, [runningId, reload]);

  return (
    <>
      <PageMeta title="Crypto Strategy" description="Entry time scan on AlgoTest" />
      {error && <p className="mb-4 text-sm font-medium text-red-500">{error}</p>}
      <div className="mb-3 flex items-center gap-1.5 print:hidden">
        {ASSETS.map(([a, label]) => (
          <button
            key={a}
            type="button"
            onClick={() => void setAsset(a)}
            className={`rounded-lg border-2 px-6 py-2 text-[15px] font-bold ${asset === a ? "border-primary bg-primary text-white" : "border-border text-body hover:border-primary"}`}
          >
            {label}
            <span className={`ml-2 text-[12px] font-semibold ${asset === a ? "text-white/80" : "text-muted"}`}>
              ({list.jobs.filter((j) => assetOf(j.ticker) === a).length})
            </span>
          </button>
        ))}
      </div>
      <div className="mb-4 flex gap-1.5 print:hidden">
        {([["scan", "Entry-time backtest"], ["combine", "Day-wise combine"], ["top", "Top performers"], ["history", `All previous backtests (${list.jobs.length})`]] as const).map(([k, label]) => (
          <button key={k} type="button" onClick={() => setPage(k)} className={`rounded-md border px-4 py-2 text-sm font-semibold ${page === k ? "border-primary bg-primary/10 text-primary" : "border-border text-body"}`}>
            {label}
          </button>
        ))}
      </div>
      {page === "combine" && <StrategyDayCombine key={asset} jobs={assetJobs} />}
      {page === "top" && <StrategyTopPicks key={asset} jobs={assetJobs} />}
      {page === "history" && (
        <div className={cardCls}>
          <h2 className="text-lg font-semibold text-heading">All previous backtests</h2>
          <p className="mb-3 text-[12px] text-muted">BTC and ETH together, newest first. Open shows that backtest on the Entry-time backtest tab.</p>
          <div className="overflow-x-auto">
            <table className="w-full border-separate border-spacing-0 text-[13px]">
              <thead>
                <tr>
                  {["#", "Name", "Asset", "Account", "Created", "Entry window", "Exit", "Dates", "Entry times synced", "Status", "Mark", ""].map((h) => (
                    <th key={h} className="border-b border-border bg-surface-alt px-3 py-2.5 text-left text-[11px] font-bold uppercase text-body">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {list.jobs.map((j, i) => (
                  <tr key={j._id} className={j.mark === "avoided" ? "opacity-50" : j.mark === "selected" ? "bg-emerald-500/5" : ""}>
                    <td className="border-b border-border px-3 py-2.5 text-body">{i + 1}</td>
                    <td className="border-b border-border px-3 py-2.5 font-semibold text-heading">{j.name}</td>
                    <td className="border-b border-border px-3 py-2.5 text-body">{assetOf(j.ticker) === "ETHUSD" ? "ETH" : "BTC"}</td>
                    <td className="border-b border-border px-3 py-2.5 text-body">{j.account ?? ""}</td>
                    <td className="whitespace-nowrap border-b border-border px-3 py-2.5 text-body">{new Date(j.created_at).toLocaleString("en-GB")}</td>
                    <td className="whitespace-nowrap border-b border-border px-3 py-2.5 text-body">{j.window}</td>
                    <td className="border-b border-border px-3 py-2.5 text-body">{j.exit_time}</td>
                    <td className="whitespace-nowrap border-b border-border px-3 py-2.5 text-body">{j.start_date} → {j.end_date}</td>
                    <td className="border-b border-border px-3 py-2.5 text-body">{j.completed}/{j.total}{j.failed > 0 && <span className="text-red-500"> · {j.failed} failed</span>}</td>
                    <td className="border-b border-border px-3 py-2.5 capitalize text-body">{j.status}</td>
                    <td className="border-b border-border px-3 py-2.5 capitalize text-body">{j.mark || "—"}</td>
                    <td className="border-b border-border px-3 py-2.5">
                      <button type="button" className="rounded-md border border-primary px-3 py-1 text-[12px] font-semibold text-primary hover:bg-primary/10"
                        onClick={async () => {
                          try {
                            const full = await api<Job>(`${SCAN_URL}/${j._id}`);
                            const a = assetOf(j.ticker);
                            localStorage.setItem(ASSET_KEY, a);
                            setAssetState(a);
                            setJob(full);
                            setPage("scan");
                          } catch (e) {
                            setError((e as Error).message);
                          }
                        }}>
                        Open
                      </button>
                    </td>
                  </tr>
                ))}
                {!list.jobs.length && <tr><td colSpan={12} className="px-3 py-6 text-center text-[13px] text-muted">No backtests yet.</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {ready && (
        <div className={page === "scan" ? "" : "hidden"}>
        <BacktestStrategy
          key={loaded.key}
          scan={{
            initialPayload: loaded.payload ?? job?.payload,
            ticker: asset,
            renderPanel: (getPayload, legCount) => (
              <ScanPanel asset={asset} onAsset={(a) => void setAsset(a)} getPayload={getPayload} legCount={legCount} list={list} job={job} setJob={setJob} reload={reload} onLoadConfig={(j) => { setJob(j); setLoaded((cur) => ({ key: cur.key + 1, payload: j.payload })); }} />
            ),
          }}
        />
        </div>
      )}
    </>
  );
}
