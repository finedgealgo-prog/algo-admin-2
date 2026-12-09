// StrategyTopPicks.tsx
// ────────────────────
// "Top performers" tab of Crypto → Strategy. The Day-wise combine list can hold 100+ entry times;
// this ranks only those (selected in a backtest's report AND still ticked in Day-wise combine) per
// chosen weekday, same way as "Best entry times by day · top 20", with the backtest's name in its own
// column. Ticked rows (saved in the DB) make one combined result in the Strategy Backtest UI.
import { useEffect, useMemo, useRef, useState } from "react";
import { useTheme } from "../../context/ThemeContext";
import { DELTA_USD_INR_RATE } from "../../utils/deltaPnl";
import { authFetch } from "../../utils/authGuard";
import BacktestCharges, { type ChargeTotals, type FeeModel } from "./BacktestCharges";
import CryptoBacktest, {
  addTrade,
  buildDaily,
  computeYearWise,
  computeStats,
  rawToTrades,
  sortedPeriods,
  tradeChargesUsd,
  tsToDmy,
  type Period,
  type Periods,
  type RawTrade,
  type Stats,
  type StrategyRow,
  type Trade,
} from "./CryptoBacktest";
import { Analysis, METRICS } from "./StrategyScanReport";
import type { ScanSummary } from "./StrategyDayCombine";
import { WEEKDAYS, type Weekday } from "./cryptoBacktestTypes";
import { useScanQty } from "./useScanQty";
import PickConfigModal from "./PickConfigModal";
import AlgoTestImport from "./AlgoTestImport";

const importButton = (rows: StrategyRow[]) => <AlgoTestImport rows={rows} />;

const ALGO2 = ((import.meta.env.VITE_ALGO2_API_BASE_URL as string) || "http://localhost:8010").replace(/\/+$/, "");
const SCAN_URL = `${ALGO2}/crypto/strategy-scan/jobs`;
const OFF_URL = `${ALGO2}/crypto/strategy-scan/prefs/combine-off`;
const PICKS_URL = `${ALGO2}/crypto/strategy-scan/prefs/top-picks`;
const TOP_OFF_URL = `${ALGO2}/crypto/strategy-scan/prefs/top-off`;
const TOP_OPTIONS = [10, 20, 30, 50];
const TOP_KEY = "strategyScan.topN";

type Pick = { time: string; day: Weekday };
type Settings = { slippage: number; chargesOn: boolean; fee: FeeModel };
// the same slippage / charges as the Day-wise combine tab
const SETTINGS_KEY = "strategyScan.combineSettings";
const DEFAULT_SETTINGS: Settings = { slippage: 0, chargesOn: false, fee: { ratePct: 0.01, capPct: 3.5, gstPct: 18 } };
function readSettings(): Settings {
  try {
    const raw = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? "null") as Partial<Settings> | null;
    return raw ? { ...DEFAULT_SETTINGS, ...raw, fee: { ...DEFAULT_SETTINGS.fee, ...(raw.fee ?? {}) } } : DEFAULT_SETTINGS;
  } catch {
    return DEFAULT_SETTINGS;
  }
}

const pickId = (jobId: string, p: Pick) => `${jobId}|${p.time}|${p.day}`;
const money = (v: number) => `₹ ${v.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
const num2 = (v: number | null) => (v === null ? "—" : v.toFixed(2));
const cap = (d: string) => d[0].toUpperCase() + d.slice(1);
const cardCls = "rounded-xl border border-border bg-card p-5";
const th = "border-b border-border bg-surface-alt px-3 py-2.5 text-right text-[11px] font-bold uppercase text-body whitespace-nowrap";
const td = "border-b border-border px-3 py-2.5 text-right tabular-nums text-heading whitespace-nowrap";
const primaryBtn = "rounded-md bg-primary px-5 py-2.5 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50";

type Candidate = { id: string; job: ScanSummary; pick: Pick; stats: Stats; list: Period[] };

export default function StrategyTopPicks({ jobs }: { jobs: ScanSummary[] }) {
  const [days, setDays] = useState<Weekday[]>(["monday"]);
  // one tab per chosen day; how many of each day are listed (kept in this browser)
  const [dayTab, setDayTab] = useState<Weekday>("monday");
  const [top, setTopState] = useState<number>(() => {
    const n = Number(localStorage.getItem(TOP_KEY));
    return TOP_OPTIONS.includes(n) ? n : 20;
  });
  const setTop = (n: number) => {
    localStorage.setItem(TOP_KEY, String(n));
    setTopState(n);
  };
  const [metrics, setMetrics] = useState<string[]>(["rmdd"]);
  const [settings, setSettings] = useState<Settings>(readSettings);
  const [byJob, setByJob] = useState<Record<string, { sig: string; byTime: Record<string, Trade[]> }>>({});
  const [off, setOff] = useState<string[] | null>(null);
  const [picks, setPicks] = useState<string[] | null>(null);
  const [shown, setShown] = useState(0);
  const [error, setError] = useState("");
  const { qty, qtyOf, saveQty } = useScanQty();
  // eye icon next to a strategy's Qty: its configuration in a popup
  const [viewRow, setViewRow] = useState<StrategyRow | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const detailRef = useRef<HTMLDivElement>(null);
  const { theme } = useTheme();

  // what Day-wise combine has switched off, and this tab's own ticks (both in the DB)
  useEffect(() => {
    authFetch(OFF_URL)
      .then(async (r) => (r.ok ? ((await r.json()) as { off: string[] }).off : []))
      .catch(() => [] as string[])
      .then(setOff);
    const json = <T,>(url: string, key: string) =>
      authFetch(url)
        .then(async (r) => (r.ok ? ((await r.json()) as Record<string, T>)[key] : null))
        .catch(() => null);
    // Unticks made in the combined result before it was tied to the Select boxes were kept in a separate
    // list (top-off): fold them into the ticks once, then empty that list.
    Promise.all([json<string[]>(PICKS_URL, "picks"), json<string[]>(TOP_OFF_URL, "off")]).then(([saved, oldOff]) => {
      const list = saved ?? [];
      if (!oldOff?.length) return setPicks(list);
      const next = list.filter((id) => !oldOff.includes(id));
      setPicks(next);
      const put = (url: string, body: object) =>
        authFetch(url, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      void put(PICKS_URL, { picks: next }).then((r) => {
        if (r.ok) void put(TOP_OFF_URL, { off: [] });
      });
    });
  }, []);
  // a tick / untick in the combined result is the same as the Select box in the top-20 table
  const setResultChecked = (changes: [string, boolean][]) =>
    setPicks((cur) => {
      if (!cur) return cur;
      const next = new Set(cur);
      changes.forEach(([id, on]) => (on ? next.add(id) : next.delete(id)));
      if (next.size === cur.length && cur.every((x) => next.has(x))) return cur;
      const list = Array.from(next);
      void authFetch(PICKS_URL, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ picks: list }) });
      return list;
    });

  const savePicks = (next: string[]) => {
    setPicks(next);
    void authFetch(PICKS_URL, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ picks: next }) });
  };
  const toggle = (id: string) => picks && savePicks(picks.includes(id) ? picks.filter((x) => x !== id) : [...picks, id]);

  const change = (patch: Partial<Settings>) =>
    setSettings((cur) => {
      const next = { ...cur, ...patch };
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
      return next;
    });

  // the entry times listed in Day-wise combine (selected in the report, not switched off)
  const pool = useMemo(
    () =>
      off === null
        ? []
        : jobs.flatMap((job) =>
            ((job.selected ?? []) as Pick[])
              .filter((p) => (WEEKDAYS as readonly string[]).includes(p.day) && !off.includes(pickId(job._id, p)))
              .map((pick) => ({ job, pick, id: pickId(job._id, pick) })),
          ),
    [jobs, off],
  );

  // trades of every backtest that has a pick on a chosen day (or a ticked pick), once per set of picks
  const needed = useMemo(() => {
    const ids = new Set(pool.filter((c) => days.includes(c.pick.day) || picks?.includes(c.id)).map((c) => c.job._id));
    return jobs.filter((j) => ids.has(j._id));
  }, [pool, days, picks, jobs]);
  useEffect(() => {
    let alive = true;
    needed.forEach(async (job) => {
      const all = (job.selected ?? []) as Pick[];
      const sig = JSON.stringify(all);
      if (byJob[job._id]?.sig === sig) return;
      try {
        const times = Array.from(new Set(all.map((p) => p.time))).join(",");
        const r = await authFetch(`${SCAN_URL}/${job._id}/results?${new URLSearchParams({ times })}`);
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const body = (await r.json()) as { results: { time: string; trades: RawTrade[] }[] };
        if (!alive) return;
        setByJob((cur) => ({ ...cur, [job._id]: { sig, byTime: Object.fromEntries(body.results.map((x) => [x.time, rawToTrades(x.trades)])) } }));
      } catch (e) {
        if (alive) setError(`Could not load ${job.name}: ${(e as Error).message}`);
      }
    });
    return () => {
      alive = false;
    };
  }, [needed, byJob]);

  // stats of every pick (only trades entered on its weekday) with the common slippage + charges
  const { candidates, charges } = useMemo(() => {
    const gst = settings.fee.gstPct / 100;
    const totals: ChargeTotals = { notional: 0, tradingFee: 0, gst: 0 };
    const out: Candidate[] = [];
    pool.forEach(({ job, pick, id }) => {
      const data = byJob[job._id];
      if (!data) return;
      const periods: Periods = {};
      let count = 0;
      (data.byTime[pick.time] ?? []).forEach((t) => {
        if (t.weekday !== pick.day) return;
        const [notional, fee] = tradeChargesUsd(t, settings.slippage, settings.fee);
        const chargeUsd = settings.chargesOn ? fee * (1 + gst) : 0;
        addTrade(periods, t, (t.pnlUsd - (t.turnoverUsd * settings.slippage) / 100 - chargeUsd) * DELTA_USD_INR_RATE);
        count += 1;
        if (days.includes(pick.day)) {
          totals.notional += notional * DELTA_USD_INR_RATE;
          totals.tradingFee += fee * DELTA_USD_INR_RATE;
          totals.gst += fee * gst * DELTA_USD_INR_RATE;
        }
      });
      if (count) {
        const list = sortedPeriods(periods);
        out.push({ id, job, pick, list, stats: computeStats(list, count) });
      }
    });
    return { candidates: out, charges: totals };
  }, [pool, byJob, settings, days]);

  // each chosen weekday ranked on its own; best average position across the ticked metrics first
  const lists = useMemo(() => {
    const chosen = METRICS.filter((m) => metrics.includes(m.key));
    const better = (m: (typeof METRICS)[number]) => (a: Candidate, b: Candidate) => (m.value(b.stats) ?? -Infinity) - (m.value(a.stats) ?? -Infinity);
    const out = {} as Record<Weekday, (Candidate & { score: number })[]>;
    days.forEach((d) => {
      const all = candidates.filter((c) => c.pick.day === d);
      const total = new Map<string, number>(all.map((c) => [c.id, 0]));
      chosen.forEach((m) => [...all].sort(better(m)).forEach((c, i) => total.set(c.id, (total.get(c.id) ?? 0) + i + 1)));
      out[d] = all
        .map((c) => ({ ...c, score: (total.get(c.id) ?? 0) / Math.max(1, chosen.length) }))
        .sort((a, b) => a.score - b.score || better(chosen[0])(a, b))
        .slice(0, top);
    });
    return out;
  }, [candidates, days, metrics, top]);

  const tab = days.includes(dayTab) ? dayTab : days[0];
  // a newly ticked day opens its tab
  const toggleDay = (d: Weekday) => (days.includes(d) ? undefined : setDayTab(d), setDays((cur) => (cur.includes(d) ? cur.filter((x) => x !== d) : WEEKDAYS.filter((x) => x === d || cur.includes(x)))));
  const countOn = (d: Weekday) => pool.filter((c) => c.pick.day === d).length;

  // ticked picks that still exist in Day-wise combine, as Strategy Backtest rows
  // combined result: the whole top 20 of every chosen day (plus ticked ones that dropped out of it);
  // ticked = checked and counted, the rest listed unchecked
  const resultRows = useMemo<StrategyRow[]>(() => {
    const ids: string[] = [];
    WEEKDAYS.filter((d) => days.includes(d)).forEach((d) => {
      (lists[d] ?? []).forEach((c) => ids.push(c.id));
      (picks ?? []).forEach((id) => {
        const c = pool.find((x) => x.id === id);
        if (c && c.pick.day === d && !ids.includes(id)) ids.push(id);
      });
    });
    return ids.flatMap((id) => {
      const c = pool.find((x) => x.id === id);
      const data = c && byJob[c.job._id];
      if (!c || !data) return [];
      return [{
        id,
        name: `${c.job.name} · ${c.pick.time} · ${cap(c.pick.day).slice(0, 3)}`,
        ticker: "",
        entryTime: c.pick.time,
        checked: Boolean(picks?.includes(id)),
        multiplier: qtyOf(id),
        weekdays: Object.fromEntries(WEEKDAYS.map((d) => [d, d === c.pick.day])) as StrategyRow["weekdays"],
        slippage: settings.slippage,
        trades: data.byTime[c.pick.time] ?? [],
      }];
    });
  }, [lists, picks, pool, byJob, settings.slippage, days, qty]); // eslint-disable-line react-hooks/exhaustive-deps
  const selectedRows = useMemo(() => resultRows.filter((r) => r.checked), [resultRows]);
  // Show details: charts, year-wise and statistics of one entry time (its weekday only)
  const detail = useMemo(() => {
    const c = detailId ? candidates.find((x) => x.id === detailId) : null;
    return c ? { c, data: { list: c.list, daily: buildDaily(c.list), year: computeYearWise(c.list), stats: c.stats } } : null;
  }, [detailId, candidates]);
  const showDetails = (id: string) => {
    setDetailId(id);
    window.setTimeout(() => detailRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 80);
  };
  // header box: tick / untick all (up to 20) entry times of the open day
  const setAll = (ids: string[], on: boolean) => {
    if (!picks) return;
    savePicks(on ? Array.from(new Set([...picks, ...ids])) : picks.filter((x) => !ids.includes(x)));
  };

  const otherDays = (picks ?? []).filter((id) => pool.some((c) => c.id === id && !days.includes(c.pick.day))).length;
  const missing = (picks ?? []).filter((id) => !pool.some((c) => c.id === id)).length;

  return (
    <div className="space-y-5">
      <div className={cardCls}>
        <h2 className="text-lg font-semibold text-heading">Top performers · top {top} by day</h2>
        <p className="mt-1 text-[13px] text-muted">
          Ranks only the entry times in your Day-wise combine list (selected in a backtest's report and still ticked there). Choose the weekdays,
          tick the best ones and press Show combined result. Ticks are saved.
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          {WEEKDAYS.map((d) => (
            <label key={d} className={`flex cursor-pointer items-center gap-2 rounded-md border px-3 py-1.5 text-[13px] font-semibold capitalize ${days.includes(d) ? "border-primary bg-primary/10 text-primary" : "border-border text-body"}`}>
              <input type="checkbox" checked={days.includes(d)} onChange={() => toggleDay(d)} />
              {d} <span className="text-[11px] font-normal text-muted">({countOn(d)})</span>
            </label>
          ))}
        </div>
        <div className="mt-4 flex flex-wrap items-end justify-between gap-4 border-t border-border pt-4">
          <label className="text-[12px] text-muted">Slippage %
            <input
              type="number"
              min={0}
              step={0.5}
              className="mt-1 block w-28 rounded-md border border-border bg-card px-3 py-2 text-sm text-heading focus:outline-none"
              value={settings.slippage}
              onChange={(e) => change({ slippage: Math.max(0, Number(e.target.value) || 0) })}
            />
          </label>
          <BacktestCharges enabled={settings.chargesOn} onToggle={(on) => change({ chargesOn: on })} totals={charges} model={settings.fee} onModelChange={(fee) => change({ fee })} money={money} />
        </div>
        <p className="mt-2 text-[11px] text-muted">Same slippage and taxes &amp; charges as the Day-wise combine tab.</p>
        <div className="mt-3 flex flex-wrap items-center gap-2 text-[12px]">
          <span className="text-muted">Rank by</span>
          {METRICS.map((m) => (
            <label key={m.key} className={`flex cursor-pointer items-center gap-1.5 rounded-md border px-2.5 py-1.5 font-semibold ${metrics.includes(m.key) ? "border-primary bg-primary/10 text-primary" : "border-border text-body"}`}>
              <input
                type="checkbox"
                checked={metrics.includes(m.key)}
                onChange={() => setMetrics((cur) => (!cur.includes(m.key) ? [...cur, m.key] : cur.length > 1 ? cur.filter((x) => x !== m.key) : cur))}
              />
              {m.label}
            </label>
          ))}
        </div>
        {error && <p className="mt-3 text-sm font-medium text-red-500">{error}</p>}
      </div>

      {!days.length ? (
        <p className="text-sm text-muted">Choose at least one day.</p>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex flex-wrap gap-1.5">
              {days.map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setDayTab(d)}
                  className={`rounded-md border px-4 py-2 text-[13px] font-semibold capitalize ${d === tab ? "border-primary bg-primary text-white" : "border-border text-body hover:border-primary"}`}
                >
                  {d} · top {lists[d]?.length ?? 0}
                  {(lists[d] ?? []).some((c) => picks?.includes(c.id)) && (
                    <span className={`ml-1.5 rounded px-1.5 text-[11px] ${d === tab ? "bg-white/25" : "bg-primary/10 text-primary"}`}>
                      {(lists[d] ?? []).filter((c) => picks?.includes(c.id)).length} ✓
                    </span>
                  )}
                </button>
              ))}
            </div>
            <label className="ml-auto flex items-center gap-2 text-[12px] text-muted">
              Show top
              <select value={top} onChange={(e) => setTop(Number(e.target.value))} className="cursor-pointer rounded-md border border-border bg-card px-2 py-1.5 text-[13px] font-semibold text-heading focus:outline-none">
                {TOP_OPTIONS.map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </label>
          </div>
          {days.length > 1 && (
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-[13px] text-muted">Combined result uses the top {top} of every chosen day.</span>
              {(() => {
                const ids = days.flatMap((d) => (lists[d] ?? []).map((c) => c.id));
                const all = ids.length > 0 && ids.every((id) => picks?.includes(id));
                return (
                  <button type="button" disabled={picks === null || !ids.length} className="rounded-md border border-primary px-3 py-1.5 text-[12px] font-semibold text-primary disabled:opacity-50" onClick={() => setAll(ids, !all)}>
                    {all ? "Unselect all days" : `Select all days (${ids.length})`}
                  </button>
                );
              })()}
            </div>
          )}
          {days.filter((d) => d === tab).map((d) => (
            <div key={d} className={cardCls}>
              <h3 className="mb-3 font-semibold capitalize text-heading">
                {d} · top {lists[d]?.length ?? 0}
                {countOn(d) > 0 && countOn(d) < top && <span className="ml-2 text-[12px] font-normal normal-case text-muted">(only {countOn(d)} entry times on this day in the Day-wise combine list)</span>}
              </h3>
              <div className="overflow-x-auto">
                {!lists[d]?.length ? (
                  <p className="text-sm text-muted">{countOn(d) ? "Loading…" : `No entry times on ${cap(d)} in the Day-wise combine list.`}</p>
                ) : (
                <table className="w-full border-separate border-spacing-0 text-[13px]">
                  <thead>
                    <tr>
                      {(() => {
                        const ids = lists[d].map((c) => c.id);
                        const n = ids.filter((id) => picks?.includes(id)).length;
                        return (
                          <th className={th}>
                            <label className="flex cursor-pointer items-center justify-end gap-1.5" title={`Select all ${ids.length} on ${cap(d)}`}>
                              <input
                                type="checkbox"
                                className="h-4 w-4 cursor-pointer"
                                disabled={picks === null}
                                checked={n === ids.length}
                                ref={(el) => {
                                  if (el) el.indeterminate = n > 0 && n < ids.length;
                                }}
                                onChange={() => setAll(ids, n !== ids.length)}
                              />
                              All
                            </label>
                          </th>
                        );
                      })()}
                      {["#", "Backtest strategy", "Entry time", ...(metrics.length > 1 ? ["Avg rank"] : []), "Overall Profit", "Max Drawdown", "Duration of Max DD", "Return/MaxDD", "Win %", "Reward:Risk", "Expectancy", "Max Profit (Day)", "Max Loss (Day)", "Win Streak", "Losing Streak", "Trades", ""].map((h, i) => (
                        <th key={i} className={h === "Backtest strategy" ? `${th} !text-left` : th}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {lists[d].map((c, i) => {
                      const on = Boolean(picks?.includes(c.id));
                      return (
                        <tr key={c.id} className={detailId === c.id ? "bg-primary/10" : on ? "bg-primary/5" : ""}>
                          <td className={td}>
                            <input type="checkbox" className="h-4 w-4 cursor-pointer" disabled={picks === null} checked={on} onChange={() => toggle(c.id)} />
                          </td>
                          <td className={td}>{i + 1}</td>
                          <td className={`${td} max-w-[260px] truncate !text-left font-semibold`} title={c.job.name}>{c.job.name}</td>
                          <td className={td}>
                            <span className="rounded-md bg-amber-500/20 px-2 py-0.5 font-bold text-amber-600 dark:text-amber-400">{c.pick.time}</span>
                          </td>
                          {metrics.length > 1 && <td className={td}>{c.score.toFixed(1)}</td>}
                          <td className={td}>{money(c.stats.total)}</td>
                          <td className={td}>{money(c.stats.dd.mdd)}</td>
                          <td className={td}>
                            {c.stats.dd.mdd < 0 ? (
                              <>
                                {c.stats.dd.days} days
                                <div className="text-[11px] text-muted">{tsToDmy(c.stats.dd.start)} → {tsToDmy(c.stats.dd.end)}</div>
                              </>
                            ) : "—"}
                          </td>
                          <td className={td}>{num2(c.stats.returnToMdd)}</td>
                          <td className={td}>{num2(c.stats.winPct)}</td>
                          <td className={td}>{num2(c.stats.rewardToRisk)}</td>
                          <td className={td}>{num2(c.stats.expectancyRatio)}</td>
                          <td className={td}>{money(c.stats.maxProfit)}</td>
                          <td className={td}>{money(c.stats.maxLoss)}</td>
                          <td className={td}>{c.stats.maxWs}</td>
                          <td className={td}>{c.stats.maxLs}</td>
                          <td className={td}>{c.stats.trades}</td>
                          <td className={td}>
                            <button type="button" onClick={() => showDetails(c.id)} className="rounded-md border border-primary px-3 py-1 text-[12px] font-semibold text-primary hover:bg-primary/10">
                              Show details
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                )}
              </div>
            </div>
          ))}
        </>
      )}

      {detail && (
        <div ref={detailRef} className="space-y-5">
          <div className={`${cardCls} flex flex-wrap items-center justify-between gap-3`}>
            <div>
              <h2 className="text-lg font-semibold text-heading">
                Details · {detail.c.job.name} · entry {detail.c.pick.time} · <span className="capitalize">{detail.c.pick.day}</span> entries only
              </h2>
              <p className="text-[12px] text-muted">Only trades whose entry date is a {cap(detail.c.pick.day)} are counted, with the slippage and charges above.</p>
            </div>
            <button type="button" className="rounded-md border border-border px-3 py-1.5 text-[12px] font-semibold text-body" onClick={() => setDetailId(null)}>
              Close
            </button>
          </div>
          <Analysis data={detail.data} isDark={theme === "dark"} mainLabel={`${cap(detail.c.pick.day)} only`} />
        </div>
      )}

      <div className={cardCls}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-semibold text-heading">Selected ({selectedRows.length})</h3>
            <p className="text-[12px] text-muted">
              Ticked entry times on {days.map((d) => cap(d).slice(0, 3)).join(", ") || "no day"}{otherDays ? ` · ${otherDays} ticked on other days are kept but not included` : ""}{missing ? ` · ${missing} ticked earlier are no longer in the Day-wise combine list and are left out` : ""}.
            </p>
          </div>
          <div className="flex gap-2">
            {(picks?.length ?? 0) > 0 && (
              <button type="button" className="rounded-md border border-border px-4 py-2.5 text-sm font-semibold text-body" onClick={() => { savePicks([]); setShown(0); }}>
                Clear all
              </button>
            )}
            <button type="button" className={primaryBtn} disabled={!resultRows.length} onClick={() => setShown((n) => n + 1)}>
              Show combined result
            </button>
          </div>
        </div>
        {selectedRows.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {selectedRows.map((r) => (
              <span key={r.id} title={r.checked ? "" : "Unticked in the combined result: listed but not counted"} className={`flex items-center gap-1.5 rounded px-2 py-0.5 text-[11px] font-semibold ${r.checked ? "bg-primary/10 text-primary" : "bg-surface-alt text-muted line-through"}`}>
                {r.name}
                <button type="button" className="text-muted hover:text-red-500" title="Remove" onClick={() => toggle(r.id)}>×</button>
              </span>
            ))}
          </div>
        )}
      </div>

      {shown > 0 && resultRows.length > 0 && picks !== null && qty !== null && (
        <div className="space-y-2">
          <h2 className="text-lg font-semibold text-heading">Combined result · {selectedRows.length} of {resultRows.length} entry times counted</h2>
          <CryptoBacktest key={`${shown}|${JSON.stringify(settings)}`} embedded={{ rows: resultRows, chargesOn: settings.chargesOn, feeModel: settings.fee, onChecked: setResultChecked, onSaveQty: saveQty, settingsAction: importButton , onViewConfig: setViewRow }} />
        </div>
      )}
      <PickConfigModal row={viewRow} onClose={() => setViewRow(null)} />
    </div>
  );
}
