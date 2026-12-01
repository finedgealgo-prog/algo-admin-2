import { useCallback, useEffect, useState } from "react";
import { authFetch } from "../../utils/authGuard";
import StrategyConfigModal from "./StrategyConfigModal";

// "Straddle Alerts" section of FastForward2.tsx's Deployed list — every
// alert still monitoring (StraddleAlertButton.tsx) shown as a waiting row,
// in the same row style as deployed strategies. Once the alert fires its
// target is activated and shows up in the normal Strategies/Portfolios
// sections below, so triggered alerts drop out of here.
const ALGO_BASE = ((import.meta.env.VITE_ALGO2_API_BASE_URL as string) || "http://localhost:8010").replace(/\/+$/, "") + "/algo";
const API_BASE = `${ALGO_BASE}/straddle-alerts`;
const REFRESH_MS = 30_000;
export const STRADDLE_ALERTS_CHANGED = "straddle-alerts:changed";

type MonitoringAlert = {
  _id: string;
  underlying: string;
  expiry: string;
  rise_pct: number;
  status: string;
  current?: { straddle: number; strike: number };
  lowest_straddle?: number;
  last_checked_at?: string;
  on_trigger?: {
    kind: "strategy" | "portfolio";
    id: string;
    name?: string;
    broker?: string;
    broker_name?: string;
    strategies?: { id: string; name: string; qty_multiplier: number }[];
  } | null;
};

type ConfigView = { id: string; name: string; config: Record<string, unknown> | null };

const EyeIcon = () => (
  <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} className="w-4 h-4">
    <path strokeLinecap="round" strokeLinejoin="round" d="M2.036 12.322a1.012 1.012 0 0 1 0-.639C3.423 7.51 7.36 4.5 12 4.5c4.638 0 8.573 3.007 9.963 7.178.07.207.07.431 0 .639C20.577 16.49 16.64 19.5 12 19.5c-4.638 0-8.573-3.007-9.963-7.178Z" />
    <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z" />
  </svg>
);

const WaitingBadge = () => (
  <span className="inline-flex items-center justify-center px-[6px] py-[2px] rounded-sm border border-amber-500 bg-amber-500/10 text-amber-600 text-[11px] font-semibold uppercase whitespace-nowrap">
    Waiting Trigger
  </span>
);

function fmtNum(n?: number): string {
  return n === undefined || !Number.isFinite(n) ? "-" : n.toFixed(2);
}

export default function StraddleAlertDeployedRows({ cols, brokerId = null }: {
  cols: string;
  // FastForward2's broker filter — only alerts whose activation targets this
  // broker. Strategy targets without an explicit broker use their own Edit
  // Setup broker, unknown here, so they stay visible.
  brokerId?: string | null;
}) {
  const [alerts, setAlerts] = useState<MonitoringAlert[]>([]);
  const [stopping, setStopping] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [configView, setConfigView] = useState<ConfigView | null>(null);

  const toggle = (id: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  // Saved strategy config — nothing is executing yet, so there's no exec
  // history to look up; StrategyConfigModal renders a preloaded config.
  const openConfig = async (id: string, name: string) => {
    try {
      const res = await authFetch(`${ALGO_BASE}/strategy/${encodeURIComponent(id)}`);
      const json = res.ok ? await res.json() : null;
      setConfigView({ id, name: json?.name ?? name, config: json?.full_config?.strategy ?? null });
    } catch {
      setConfigView({ id, name, config: null });
    }
  };

  const load = useCallback(async () => {
    try {
      const res = await authFetch(API_BASE);
      if (!res.ok) return;
      const json = await res.json();
      const list: MonitoringAlert[] = Array.isArray(json?.alerts) ? json.alerts : [];
      setAlerts(list.filter((a) => a.status === "monitoring"));
    } catch {
      // Keep the last list on a transient failure.
    }
  }, []);

  useEffect(() => {
    load();
    const timer = setInterval(load, REFRESH_MS);
    window.addEventListener(STRADDLE_ALERTS_CHANGED, load);
    return () => {
      clearInterval(timer);
      window.removeEventListener(STRADDLE_ALERTS_CHANGED, load);
    };
  }, [load]);

  const stop = async (id: string) => {
    setStopping(id);
    try {
      await authFetch(`${API_BASE}/${id}/stop`, { method: "POST" });
      window.dispatchEvent(new Event(STRADDLE_ALERTS_CHANGED));
    } finally {
      setStopping(null);
    }
  };

  const visible = brokerId ? alerts.filter((a) => !a.on_trigger?.broker || a.on_trigger.broker === brokerId) : alerts;
  if (!visible.length) return null;

  return (
    <div>
      <div className="mt-6 mb-1 px-1 text-[13px] font-semibold text-body">Straddle Alerts</div>
      {visible.map((a) => {
        const t = a.on_trigger;
        const target = a.lowest_straddle !== undefined ? a.lowest_straddle * (1 + a.rise_pct / 100) : undefined;
        const name = t ? t.name || (t.kind === "portfolio" ? "Portfolio" : "Strategy") : "Alert only";
        const broker = t ? (t.kind === "portfolio" ? t.broker_name || "—" : "Strategy's setup broker") : "—";
        const isPortfolio = t?.kind === "portfolio";
        const isOpen = expanded.has(a._id);
        const children = isPortfolio ? t?.strategies ?? [] : [];
        const straddleCell = (
          <div className="text-[12px] tabular-nums text-heading whitespace-nowrap">
            <div><span className="text-body">Now</span> <b>{fmtNum(a.current?.straddle)}</b> <span className="text-body">/ Target</span> <b>{fmtNum(target)}</b></div>
            <div className="text-[11px] text-body">Lowest {fmtNum(a.lowest_straddle)} · {a.current?.strike ?? "-"} strike</div>
          </div>
        );
        return (
          <div key={a._id} className="mt-3 w-full border border-primary/25 rounded-[10px] bg-card">
            {/* Alert row — same shape as a portfolio group row */}
            <div className={`group ${cols} px-3 py-[14px] hover:bg-surface-alt/60 ${isPortfolio ? "cursor-pointer" : ""}`}
              onClick={() => isPortfolio && toggle(a._id)}>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  {isPortfolio && (
                    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} className={`w-[18px] h-[18px] text-heading shrink-0 transition-transform duration-200 ${isOpen ? "rotate-180" : ""}`}><path strokeLinecap="round" strokeLinejoin="round" d="m6 9 6 6 6-6" /></svg>
                  )}
                  <span className="text-[14px] font-medium text-heading truncate">{name}</span>
                  {t?.kind === "strategy" && (
                    <button type="button" title="View strategy configuration"
                      onClick={(e) => { e.stopPropagation(); openConfig(t.id, name); }}
                      className="shrink-0 text-muted hover:text-primary transition-colors">
                      <EyeIcon />
                    </button>
                  )}
                  {t && (
                    <span className="shrink-0 rounded-sm border border-primary/25 bg-surface-alt/60 px-[6px] py-[1px] text-[10px] font-semibold uppercase text-body">
                      {isPortfolio ? `Portfolio · ${children.length}` : "Strategy"}
                    </span>
                  )}
                </div>
                <div className="text-[12px] text-body">
                  {a.underlying} · {a.expiry} · straddle +{a.rise_pct}% from lowest
                </div>
              </div>
              <div className="text-[13px] text-heading truncate">{broker}</div>
              <div><WaitingBadge /></div>
              {straddleCell}
              <div className="flex justify-end items-center gap-2 pr-2" onClick={(e) => e.stopPropagation()}>
                <button type="button" disabled={stopping === a._id} onClick={() => stop(a._id)}
                  className="h-8 px-3 rounded-md border border-red-500/30 bg-card text-red-600 text-xs font-medium hover:bg-red-500/10 disabled:opacity-50 transition-colors whitespace-nowrap">
                  {stopping === a._id ? "Stopping…" : "Stop Alert"}
                </button>
                {t && (
                  <button type="button"
                    onClick={() => (isPortfolio ? toggle(a._id) : openConfig(t.id, name))}
                    className="h-8 px-3 rounded-md bg-heading text-white text-xs font-medium hover:bg-heading transition-colors whitespace-nowrap">
                    {isPortfolio && isOpen ? "Hide" : "View"}
                  </button>
                )}
              </div>
            </div>

            {/* Strategies that will be activated on trigger */}
            {isPortfolio && isOpen && (
              <div className="px-3 pb-3 bg-surface-alt/60">
                {children.map((st) => (
                  <div key={st.id} className="group/row mt-3 first:mt-0 w-full border border-primary/25 rounded-lg bg-card">
                    <div className={`${cols} px-3 py-[14px] hover:bg-surface-alt/60`}>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-amber-500 text-[12px] shrink-0">✸</span>
                          <span className="text-[13px] font-medium text-heading truncate">{st.name}</span>
                          <button type="button" title="View strategy configuration" onClick={() => openConfig(st.id, st.name)}
                            className="shrink-0 text-muted hover:text-primary transition-colors">
                            <EyeIcon />
                          </button>
                        </div>
                        <div className="text-[12px] text-body">{a.underlying} • Qty ×{st.qty_multiplier} • Open Pos: 0</div>
                      </div>
                      <div className="text-[13px] text-heading truncate">{broker}</div>
                      <div><WaitingBadge /></div>
                      <div className="text-[12px] text-body">Enters on trigger</div>
                      <div className="flex justify-end items-center gap-2 pr-2 opacity-0 group-hover/row:opacity-100 transition-opacity">
                        <button type="button" onClick={() => openConfig(st.id, st.name)}
                          className="h-8 px-3 rounded-md bg-heading text-white text-xs font-medium hover:bg-heading transition-colors whitespace-nowrap">
                          View
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      })}

      {configView && (
        <StrategyConfigModal
          strategyId={configView.id}
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          config={configView.config as any}
          name={configView.name}
          onClose={() => setConfigView(null)}
        />
      )}
    </div>
  );
}
