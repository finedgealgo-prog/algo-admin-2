import { useCallback, useEffect, useState } from "react";
import { Modal } from "../ui/modal";
import { authFetch } from "../../utils/authGuard";
import PortfolioActivation, { type PortfolioActivationSelection } from "../../pages/Common/PortfolioActivation";
import TriggerTargetPicker from "./TriggerTargetPicker";
import { STRADDLE_ALERTS_CHANGED } from "./StraddleAlertDeployedRows";

// Crypto ATM straddle spike alert — algo-2_0's /algo/straddle-alerts
// (api/routers/straddle_alert.py). The backend checks every 30s, keeps the
// lowest straddle since the alert started, and sends one Telegram message
// once the straddle rises rise_pct% above that lowest point. Optionally a
// saved strategy/portfolio is attached: on trigger the backend activates it
// immediately (its entry time is ignored — the spike is the entry signal).
const ALGO_BASE = ((import.meta.env.VITE_ALGO2_API_BASE_URL as string) || "http://localhost:8010").replace(/\/+$/, "") + "/algo";
const API_BASE = `${ALGO_BASE}/straddle-alerts`;
const UNDERLYINGS = ["BTC", "ETH"];
const DEFAULT_MOBILE = "7667662644";
const LIST_REFRESH_MS = 30_000;

type Reading = { spot: number; strike: number; ce: number; pe: number; straddle: number };

type OnTrigger = {
  kind: "strategy" | "portfolio";
  id: string;
  name?: string;
  broker?: string;
  broker_name?: string;
  qty_multiplier?: number | null;
  strategies?: { id: string; name: string; qty_multiplier: number }[];
  slippage_pct?: number;
};

type StraddleAlert = {
  _id: string;
  underlying: string;
  expiry: string;
  rise_pct: number;
  notify_mobile: string;
  status: "monitoring" | "triggered" | "stopped" | "expired";
  created_at: string;
  last_checked_at?: string;
  current?: Reading;
  lowest_straddle?: number;
  lowest_at?: string;
  triggered_at?: string;
  triggered_rise_pct?: number;
  on_trigger?: OnTrigger | null;
  activation_summary?: string;
};

const STATUS_CLS: Record<StraddleAlert["status"], string> = {
  monitoring: "bg-primary/10 text-primary",
  triggered: "bg-emerald-500/10 text-emerald-600",
  stopped: "bg-surface-alt text-body",
  expired: "bg-amber-500/10 text-amber-600",
};

function fmtTs(ts?: string): string {
  if (!ts) return "-";
  return new Date(ts).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: true });
}

function fmtNum(n?: number): string {
  return n === undefined || !Number.isFinite(n) ? "-" : n.toFixed(2);
}

async function readError(res: Response, fallback: string): Promise<string> {
  const json = await res.json().catch(() => ({}));
  return (json && (json.detail || json.message)) || fallback;
}

export default function StraddleAlertButton() {
  const [open, setOpen] = useState(false);
  const [underlying, setUnderlying] = useState("BTC");
  const [expiries, setExpiries] = useState<string[]>([]);
  const [expiry, setExpiry] = useState("");
  const [risePct, setRisePct] = useState("30");
  const [mobile, setMobile] = useState(DEFAULT_MOBILE);
  const [alerts, setAlerts] = useState<StraddleAlert[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  // Bottom area: what to activate on trigger (default) | today's alerts.
  const [tab, setTab] = useState<"activate" | "alerts">("activate");
  // Strategy target: activated with its own Edit Setup broker/multiplier,
  // same as FastForward2's Activate button.
  const [strategyTarget, setStrategyTarget] = useState<{ id: string; name: string } | null>(null);
  // Portfolio target: rows ticked on the PortfolioActivation screen (opened
  // in selection mode) — exactly what gets activated when the alert fires.
  const [portfolioPickerId, setPortfolioPickerId] = useState<string | null>(null);
  const [portfolioSel, setPortfolioSel] = useState<PortfolioActivationSelection | null>(null);

  const loadAlerts = useCallback(async () => {
    try {
      const res = await authFetch(API_BASE);
      if (!res.ok) throw new Error(await readError(res, "Unable to load alerts."));
      const json = await res.json();
      setAlerts(Array.isArray(json?.alerts) ? json.alerts : []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to load alerts.");
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    loadAlerts();
    const timer = setInterval(loadAlerts, LIST_REFRESH_MS);
    return () => clearInterval(timer);
  }, [open, loadAlerts]);

  useEffect(() => {
    if (!open) return;
    let active = true;
    setExpiries([]);
    setExpiry("");
    (async () => {
      try {
        const res = await authFetch(`${API_BASE}/expiries?underlying=${underlying}`);
        if (!res.ok) throw new Error(await readError(res, "Unable to load expiries."));
        const json = await res.json();
        if (!active) return;
        const list: string[] = Array.isArray(json?.expiries) ? json.expiries : [];
        setExpiries(list);
        setExpiry(list[0] || "");
      } catch (e) {
        if (active) setError(e instanceof Error ? e.message : "Unable to load expiries.");
      }
    })();
    return () => {
      active = false;
    };
  }, [open, underlying]);

  const createAlert = async () => {
    const pct = Number(risePct);
    if (!expiry || !Number.isFinite(pct) || pct <= 0) {
      setError("Pick an expiry and a rise % above 0.");
      return;
    }
    let onTrigger: OnTrigger | null = null;
    if (portfolioSel) {
      onTrigger = {
        kind: "portfolio",
        id: portfolioSel.portfolioId,
        name: portfolioSel.portfolioName,
        broker: portfolioSel.broker._id,
        broker_name: portfolioSel.broker.name,
        strategies: portfolioSel.strategies,
        slippage_pct: portfolioSel.slippagePct,
      };
    } else if (strategyTarget) {
      onTrigger = { kind: "strategy", id: strategyTarget.id, name: strategyTarget.name };
    }
    setSubmitting(true);
    setError("");
    try {
      const res = await authFetch(API_BASE, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ underlying, expiry, rise_pct: pct, notify_mobile: mobile.trim(), on_trigger: onTrigger }),
      });
      if (!res.ok) throw new Error(await readError(res, "Unable to start alert."));
      await loadAlerts();
      window.dispatchEvent(new Event(STRADDLE_ALERTS_CHANGED));
      setOpen(false); // started — close; it shows in the Deployed list's Straddle Alerts
      setTab("activate");
      // Next alert starts with nothing selected.
      setStrategyTarget(null);
      setPortfolioSel(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to start alert.");
    } finally {
      setSubmitting(false);
    }
  };

  const stopAlert = async (id: string) => {
    setError("");
    try {
      const res = await authFetch(`${API_BASE}/${id}/stop`, { method: "POST" });
      if (!res.ok) throw new Error(await readError(res, "Unable to stop alert."));
      await loadAlerts();
      window.dispatchEvent(new Event(STRADDLE_ALERTS_CHANGED));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to stop alert.");
    }
  };

  const inputCls = "h-9 rounded-md border border-primary/25 bg-card px-2 text-[13px] text-heading";

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="h-9 rounded-md border border-primary/25 bg-card px-3 text-[13px] font-semibold text-primary hover:bg-primary/10"
      >
        Straddle Alert
      </button>

      <Modal isOpen={open} onClose={() => setOpen(false)} className="max-w-[1180px] w-full m-4 p-5 max-h-[94vh] overflow-auto">
        <h3 className="mb-1 text-[16px] font-semibold text-heading">Crypto Straddle Spike Alert</h3>
        <p className="mb-4 text-[12px] text-body">
          Checks the ATM straddle (CE + PE) every 30 seconds. Telegram alert fires once it rises the given % above the lowest
          straddle seen since the alert started.
        </p>

        <div className="mb-3 flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1 text-[12px] text-body">
            Index
            <select className={inputCls} value={underlying} onChange={(e) => setUnderlying(e.target.value)}>
              {UNDERLYINGS.map((u) => (
                <option key={u} value={u}>{u}USD</option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-[12px] text-body">
            Expiry
            <select className={inputCls} value={expiry} onChange={(e) => setExpiry(e.target.value)}>
              {expiries.map((e) => (
                <option key={e} value={e}>{e}</option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-[12px] text-body">
            Rise from lowest (%)
            <input className={`${inputCls} w-24`} type="number" min={1} step={1} value={risePct} onChange={(e) => setRisePct(e.target.value)} />
          </label>
          <label className="flex flex-col gap-1 text-[12px] text-body">
            Telegram user (mobile)
            <input className={`${inputCls} w-36`} value={mobile} onChange={(e) => setMobile(e.target.value)} />
          </label>
          <button
            type="button"
            disabled={submitting || !expiry}
            onClick={createAlert}
            className="h-9 rounded-md bg-primary px-4 text-[13px] font-semibold text-white hover:bg-primary disabled:opacity-50"
          >
            {submitting ? "Starting…" : "Start Monitoring"}
          </button>
        </div>

        {error && <div className="mb-3 text-[12px] text-red-600">{error}</div>}

        <div className="mb-3 flex border border-primary/25 rounded-lg overflow-hidden text-[13px] font-medium w-fit">
          {([["activate", "Activate on Trigger"], ["alerts", `Today's Alerts (${alerts.length})`]] as const).map(([key, label], i) => (
            <button key={key} type="button" onClick={() => setTab(key)}
              className={`px-4 py-[7px] whitespace-nowrap transition-colors ${i === 0 ? "border-r border-primary/25" : ""} ${tab === key ? "bg-primary/10 text-primary font-semibold" : "bg-card text-body hover:bg-surface-alt/60"}`}>
              {label}
            </button>
          ))}
        </div>

        {tab === "activate" && (
        <div className="mb-3 rounded-md border border-primary/25 bg-surface-alt/60 p-3">
          <div className="mb-2 flex flex-wrap items-center gap-2 text-[12px]">
            <span className="font-semibold text-heading">On trigger — activate &amp; open legs immediately (entry time ignored):</span>
            {portfolioSel ? (
              <>
                <span className="rounded bg-primary/10 px-2 py-[2px] font-semibold text-primary">Portfolio · {portfolioSel.portfolioName}</span>
                <span className="text-body">{portfolioSel.strategies.length} strategies · {portfolioSel.broker.name}</span>
                <button type="button" onClick={() => setPortfolioPickerId(portfolioSel.portfolioId)} className="text-primary hover:underline">Change</button>
              </>
            ) : strategyTarget ? (
              <span className="rounded bg-primary/10 px-2 py-[2px] font-semibold text-primary">Strategy · {strategyTarget.name}</span>
            ) : (
              <span className="text-muted">Nothing (alert only)</span>
            )}
            {(portfolioSel || strategyTarget) && (
              <button type="button" onClick={() => { setPortfolioSel(null); setStrategyTarget(null); }} className="text-red-500 hover:underline">Clear</button>
            )}
          </div>
          {portfolioSel && (
            <div className="mb-2 text-[11px] text-muted">
              {portfolioSel.strategies.map((st) => `${st.name} ×${st.qty_multiplier}`).join(", ")}
            </div>
          )}
          <TriggerTargetPicker
            apiBase={ALGO_BASE}
            selectedId={portfolioSel?.portfolioId ?? strategyTarget?.id}
            onPickStrategy={(st) => {
              setPortfolioSel(null);
              setStrategyTarget({ id: st._id, name: st.name ?? "Strategy" });
            }}
            onPickPortfolio={(pf) => setPortfolioPickerId(pf._id)}
          />
        </div>
        )}

        {tab === "alerts" && (
        <>
        <p className="mb-2 text-[11px] text-muted">Today's alerts only — the list resets every day at 05:30 IST (00:00 UTC); anything still monitoring from the previous day is stopped then.</p>
        <div className="max-h-[55vh] overflow-auto rounded-md border border-primary/25">
          <table className="w-full text-[12px]">
            <thead className="sticky top-0 bg-primary/10 text-left text-body">
              <tr>
                <th className="px-2 py-2">Index / Expiry</th>
                <th className="px-2 py-2">Rise %</th>
                <th className="px-2 py-2">Lowest</th>
                <th className="px-2 py-2">Current</th>
                <th className="px-2 py-2">Target</th>
                <th className="px-2 py-2">Status</th>
                <th className="px-2 py-2">Last check</th>
                <th className="px-2 py-2" />
              </tr>
            </thead>
            <tbody>
              {alerts.length === 0 && (
                <tr>
                  <td colSpan={8} className="px-2 py-6 text-center text-muted">No alerts today.</td>
                </tr>
              )}
              {alerts.map((a) => {
                const target = a.lowest_straddle !== undefined ? a.lowest_straddle * (1 + a.rise_pct / 100) : undefined;
                return (
                  <tr key={a._id} className="border-t border-primary/25 text-heading">
                    <td className="px-2 py-2 font-semibold">
                      {a.underlying} · {a.expiry}
                      {a.on_trigger && (
                        <div className="text-[10px] font-normal text-body">
                          → {a.on_trigger.kind}: {a.on_trigger.name || a.on_trigger.id}
                        </div>
                      )}
                    </td>
                    <td className="px-2 py-2">{a.rise_pct}%</td>
                    <td className="px-2 py-2">
                      {fmtNum(a.lowest_straddle)}
                      <div className="text-[10px] text-muted">{fmtTs(a.lowest_at)}</div>
                    </td>
                    <td className="px-2 py-2">
                      {fmtNum(a.current?.straddle)}
                      {a.current && <div className="text-[10px] text-muted">{a.current.strike} strike</div>}
                    </td>
                    <td className="px-2 py-2">{fmtNum(target)}</td>
                    <td className="px-2 py-2">
                      <span className={`rounded px-2 py-[2px] text-[11px] font-semibold ${STATUS_CLS[a.status]}`}>{a.status}</span>
                      {a.status === "triggered" && (
                        <div className="text-[10px] text-muted">+{a.triggered_rise_pct}% · {fmtTs(a.triggered_at)}</div>
                      )}
                      {a.activation_summary && (
                        <div className="max-w-[220px] whitespace-pre-line text-[10px] text-body">{a.activation_summary}</div>
                      )}
                    </td>
                    <td className="px-2 py-2">{fmtTs(a.last_checked_at)}</td>
                    <td className="px-2 py-2 text-right">
                      {a.status === "monitoring" && (
                        <button type="button" onClick={() => stopAlert(a._id)} className="rounded border border-red-500/30 px-2 py-1 text-[11px] text-red-600 hover:bg-red-500/10">
                          Stop
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        </>
        )}
      </Modal>

      {portfolioPickerId && (
        <Modal isOpen onClose={() => setPortfolioPickerId(null)} isFullscreen showCloseButton={false} className="p-0">
          <PortfolioActivation
            portfolioId={portfolioPickerId}
            status="fast-forward"
            embedded
            apiBase={ALGO_BASE}
            onClose={() => setPortfolioPickerId(null)}
            selectLabel="Activate on Alert Trigger"
            onSelect={(sel) => {
              setStrategyTarget(null);
              setPortfolioSel(sel);
              setPortfolioPickerId(null);
            }}
          />
        </Modal>
      )}
    </>
  );
}
