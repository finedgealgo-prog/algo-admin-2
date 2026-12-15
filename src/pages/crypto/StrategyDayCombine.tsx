// StrategyDayCombine.tsx
// ──────────────────────
// "Day-wise combine" tab of Crypto → Strategy. Every bulk backtest keeps the (entry time, weekday)
// picks the user ticked in its report. Here: choose weekdays → one card per backtest that has
// picks on those days (cumulative profit, return/max DD …) → tick cards and press Backtest, or
// Show result on one card, to get the combined result of those picks (the Strategy Backtest UI).
import { useEffect, useMemo, useState } from "react";
import { DELTA_USD_INR_RATE } from "../../utils/deltaPnl";
import { authFetch } from "../../utils/authGuard";
import BacktestCharges, { type ChargeTotals, type FeeModel } from "./BacktestCharges";
import CryptoBacktest, { addTrade, computeStats, rawToTrades, sortedPeriods, tradeChargesUsd, type Periods, type RawTrade, type StrategyRow, type Trade } from "./CryptoBacktest";
import { WEEKDAYS, type Weekday } from "./cryptoBacktestTypes";
import { useScanQtyDraft } from "./useScanQty";
import PickConfigModal from "./PickConfigModal";

const ALGO2 = ((import.meta.env.VITE_ALGO2_API_BASE_URL as string) || "http://localhost:8010").replace(/\/+$/, "");
const SCAN_URL = `${ALGO2}/crypto/strategy-scan/jobs`;

export type ScanSummary = {
  _id: string;
  name: string;
  mark?: string;
  completed: number;
  exit_time?: string;
  selected?: { time: string; day: string }[];
};
type Pick = { time: string; day: Weekday };
type Loaded = { sig: string; byTime: Record<string, Trade[]> };
// common to every card and every result; kept in this browser until changed
type Settings = { slippage: number; chargesOn: boolean; fee: FeeModel };
const SNAP_URL = `${ALGO2}/crypto/strategy-scan/snapshots`;
type Snap = { _id: string; name: string; days: Weekday[]; picks: string[]; qty: Record<string, number>; jobs: string[]; time_from: string; time_to: string; updated_at: string };
// unsaved ticks (kept while switching tabs, dropped on reload); null = nothing changed
let draftOff: string[] | null = null;
const OFF_URL = `${ALGO2}/crypto/strategy-scan/prefs/combine-off`;
const pickId = (jobId: string, p: Pick) => `${jobId}|${p.time}|${p.day}`;
const prevDay = (d: Weekday): Weekday => WEEKDAYS[(WEEKDAYS.indexOf(d) + 6) % 7];
/** A window that runs past midnight (21:00 → 08:00, 21:00 → 00:00) belongs to the day it STARTS on:
 *  choose Monday and the times from 21:00 on are Monday's entries, the after-midnight times up to "to"
 *  are the next calendar day's (Tuesday's) entries. A same-day window (09:00 → 15:00) stays on its day. */
function crossesMidnight(from: string, to: string) {
  return Boolean(from && to && from > to);
}
function counts(p: Pick, days: Weekday[], from: string, to: string) {
  if (!from || !to) return days.includes(p.day);
  if (!crossesMidnight(from, to)) return days.includes(p.day) && p.time >= from && p.time <= to;
  return (p.time >= from && days.includes(p.day)) || (p.time <= to && days.includes(prevDay(p.day)));
}
/** entry on the day after the chosen day (after midnight) */
const nextDayPart = (p: Pick, from: string, to: string) => crossesMidnight(from, to) && p.time <= to;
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

const money = (v: number) => `₹ ${v.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
const num2 = (v: number | null) => (v === null ? "—" : v.toFixed(2));
const tone = (v: number) => (v > 0 ? "text-green-600 dark:text-green-400" : v < 0 ? "text-red-500 dark:text-red-400" : "text-heading");
const cap = (d: string) => d[0].toUpperCase() + d.slice(1);
const cardCls = "rounded-xl border border-border bg-card p-5";
const primaryBtn = "rounded-md bg-primary px-5 py-2.5 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50";

export default function StrategyDayCombine({ jobs }: { jobs: ScanSummary[] }) {
  const [days, setDays] = useState<Weekday[]>(["monday"]);
  const [checked, setChecked] = useState<string[]>([]);
  const [loaded, setLoaded] = useState<Record<string, Loaded>>({});
  const [error, setError] = useState("");
  const { qty, qtyOf, saveQty, commit: commitQty, dirty: qtyDirty } = useScanQtyDraft();
  // eye icon next to a strategy's Qty: its configuration in a popup
  const [viewRow, setViewRow] = useState<StrategyRow | null>(null);
  const [shown, setShown] = useState<{ n: number; title: string; ids: string[] } | null>(null);
  const [settings, setSettings] = useState<Settings>(readSettings);
  // entry-time window: only the selected entry times inside it are listed and counted
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  // Entry times switched off (chips below, or unticked in the result's strategy list): ignored in the
  // numbers but still listed. Saved in the DB until switched on again.
  const [off, setOff] = useState<string[]>([]);
  const [offLoaded, setOffLoaded] = useState(false);
  const [offDirty, setOffDirty] = useState(draftOff !== null);
  // write the ticks and qty to the DB (Save / Update / Save as)
  const commitDraft = async () => {
    if (draftOff !== null) {
      const r = await authFetch(OFF_URL, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ off: draftOff }) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      draftOff = null;
      setOffDirty(false);
    }
    await commitQty();
  };
  useEffect(() => {
    authFetch(OFF_URL)
      .then(async (r) => (r.ok ? ((await r.json()) as { off: string[] }).off : []))
      .catch(() => [] as string[])
      .then((list) => {
        setOff(draftOff ?? list);
        setOffLoaded(true);
      });
  }, []);
  const setPickChecked = (changes: [string, boolean][]) =>
    setOff((cur) => {
      const next = new Set(cur);
      changes.forEach(([id, on]) => (on ? next.delete(id) : next.add(id)));
      if (next.size === cur.length && cur.every((x) => next.has(x))) return cur;
      const list = Array.from(next);
      draftOff = list;
      setOffDirty(true);
      return list;
    });
  const toggleOff = (id: string) => setPickChecked([[id, off.includes(id)]]);

  const change = (patch: Partial<Settings>) =>
    setSettings((cur) => {
      const next = { ...cur, ...patch };
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
      return next;
    });

  // backtests with at least one pick on a chosen day
  const eligible = useMemo(
    () =>
      jobs
        .map((j) => ({ job: j, picks: ((j.selected ?? []) as Pick[]).filter((p) => (WEEKDAYS as readonly string[]).includes(p.day) && counts(p, days, from, to)) }))
        .filter((e) => e.picks.length > 0),
    [jobs, days, from, to],
  );

  // fetch only the picked entry times of each backtest (once per set of picks)
  useEffect(() => {
    let alive = true;
    eligible.forEach(async ({ job }) => {
      const all = (job.selected ?? []) as Pick[];
      const sig = JSON.stringify(all);
      if (loaded[job._id]?.sig === sig) return;
      try {
        const times = Array.from(new Set(all.map((p) => p.time))).join(",");
        const r = await authFetch(`${SCAN_URL}/${job._id}/results?${new URLSearchParams({ times })}`);
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const body = (await r.json()) as { results: { time: string; trades: RawTrade[] }[] };
        if (!alive) return;
        setLoaded((cur) => ({ ...cur, [job._id]: { sig, byTime: Object.fromEntries(body.results.map((x) => [x.time, rawToTrades(x.trades)])) } }));
      } catch (e) {
        if (alive) setError(`Could not load ${job.name}: ${(e as Error).message}`);
      }
    });
    return () => {
      alive = false;
    };
  }, [eligible, loaded]);

  // every card is recomputed with the common slippage and charges
  const { cards, charges } = useMemo(() => {
    const totals: ChargeTotals = { notional: 0, tradingFee: 0, gst: 0 };
    const gst = settings.fee.gstPct / 100;
    const out = eligible.map(({ job, picks }) => {
      const data = loaded[job._id];
      let stats = null as ReturnType<typeof computeStats> | null;
      if (data) {
        const periods: Periods = {};
        let count = 0;
        picks.filter((p) => !off.includes(pickId(job._id, p))).forEach((p) => {
          (data.byTime[p.time] ?? []).forEach((t) => {
            if (t.weekday !== p.day) return;
            const [notional, fee] = tradeChargesUsd(t, settings.slippage, settings.fee);
            const chargeUsd = settings.chargesOn ? fee * (1 + gst) : 0;
            const q = qtyOf(pickId(job._id, p));
            addTrade(periods, t, (t.pnlUsd - (t.turnoverUsd * settings.slippage) / 100 - chargeUsd) * q * DELTA_USD_INR_RATE);
            count += 1;
            totals.notional += notional * q * DELTA_USD_INR_RATE;
            totals.tradingFee += fee * q * DELTA_USD_INR_RATE;
            totals.gst += fee * gst * q * DELTA_USD_INR_RATE;
          });
        });
        stats = computeStats(sortedPeriods(periods), count);
      }
      return { job, picks, stats };
    });
    return { cards: out, charges: totals };
  }, [eligible, loaded, settings, off, qty]); // eslint-disable-line react-hooks/exhaustive-deps

  const rowsFor = (ids: string[]): StrategyRow[] =>
    cards
      .filter((c) => ids.includes(c.job._id) && loaded[c.job._id])
      .flatMap((c) =>
        c.picks.map((p) => ({
          id: pickId(c.job._id, p),
          name: `${c.job.name} · ${p.time} · ${cap(p.day).slice(0, 3)}`,
          ticker: "",
          entryTime: p.time,
          exitTime: c.job.exit_time,
          checked: !off.includes(pickId(c.job._id, p)),
          multiplier: qtyOf(pickId(c.job._id, p)),
          weekdays: Object.fromEntries(WEEKDAYS.map((d) => [d, d === p.day])) as StrategyRow["weekdays"],
          slippage: settings.slippage,
          trades: loaded[c.job._id].byTime[p.time] ?? [],
        })),
      );

  const show = (ids: string[]) => {
    const names = cards.filter((c) => ids.includes(c.job._id)).map((c) => c.job.name);
    setShown((cur) => ({ n: (cur?.n ?? 0) + 1, title: `${days.map((d) => cap(d).slice(0, 3)).join(", ")} · ${names.join(" + ")}`, ids }));
  };
  // the open result follows the common settings: change slippage / charges and it is rebuilt
  const shownRows = useMemo(() => (shown ? rowsFor(shown.ids) : []), [shown, cards, settings, off, qty]); // eslint-disable-line react-hooks/exhaustive-deps

  // a result built for other days / times is stale: close it instead of showing it with no strategies
  useEffect(() => {
    setShown(null);
  }, [days, from, to]);

  const checkedIds = checked.filter((id) => eligible.some((e) => e.job._id === id));
  // ── saved sets: days, time window, ticked cards, counted entry times and their qty ──
  const [snaps, setSnaps] = useState<Snap[]>([]);
  const [active, setActive] = useState<{ id: string; name: string } | null>(null);
  const [saveName, setSaveName] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [msg, setMsg] = useState("");
  const [pendingOpen, setPendingOpen] = useState<string[] | null>(null);
  const loadSnaps = () =>
    authFetch(`${SNAP_URL}?kind=combine`)
      .then(async (r) => (r.ok ? ((await r.json()) as { snapshots: Snap[] }).snapshots : []))
      .catch(() => [] as Snap[])
      .then(setSnaps);
  useEffect(() => {
    void loadSnaps();
  }, []);
  const countedIds = cards.filter((c) => checkedIds.includes(c.job._id)).flatMap((c) => c.picks.map((p) => pickId(c.job._id, p))).filter((id) => !off.includes(id));
  const write = async (method: "POST" | "PUT", name: string, id?: string) => {
    setMsg("");
    try {
      const body = { name, kind: "combine", days, picks: countedIds, qty: Object.fromEntries(countedIds.map((i) => [i, qtyOf(i)])), jobs: checkedIds, time_from: from, time_to: to };
      const r = await authFetch(id ? `${SNAP_URL}/${id}` : SNAP_URL, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      if (!r.ok) throw new Error(((await r.json().catch(() => ({}))) as { detail?: string }).detail ?? `HTTP ${r.status}`);
      const saved = (await r.json()) as Snap;
      await commitDraft();
      setActive({ id: saved._id, name: saved.name });
      setSaveName(null);
      setMsg(`Saved "${saved.name}"`);
      void loadSnaps();
    } catch (e) {
      setMsg(`Could not save: ${(e as Error).message}`);
    }
  };
  const openSnap = async (sn: Snap) => {
    const dayList = WEEKDAYS.filter((d) => sn.days.includes(d));
    if (!dayList.length || !offLoaded) return;
    setDays(dayList);
    setFrom(sn.time_from);
    setTo(sn.time_to);
    setChecked(sn.jobs);
    // entry times of the saved cards: counted if they were saved, ignored otherwise
    const changes: [string, boolean][] = [];
    jobs.filter((j) => sn.jobs.includes(j._id)).forEach((j) =>
      ((j.selected ?? []) as Pick[]).filter((p) => counts(p, dayList, sn.time_from, sn.time_to)).forEach((p) => changes.push([pickId(j._id, p), sn.picks.includes(pickId(j._id, p))])),
    );
    setPickChecked(changes);
    try {
      await saveQty(Object.fromEntries(sn.picks.map((i) => [i, sn.qty[i] ?? 1])));
    } catch {
      /* qty stays as it was */
    }
    setActive({ id: sn._id, name: sn.name });
    setSaveName(null);
    setMsg("");
    setPendingOpen(sn.jobs);
  };
  // once the opened set's backtests are loaded, show its combined result
  useEffect(() => {
    if (!pendingOpen) return;
    const ids = pendingOpen.filter((id) => eligible.some((e) => e.job._id === id));
    if (ids.length && ids.every((id) => loaded[id])) {
      setPendingOpen(null);
      show(ids);
    }
  }, [pendingOpen, eligible, loaded]); // eslint-disable-line react-hooks/exhaustive-deps
  const removeSnap = async (sn: Snap) => {
    if (!window.confirm(`Delete saved set "${sn.name}"?`)) return;
    await authFetch(`${SNAP_URL}/${sn._id}`, { method: "DELETE" });
    if (active?.id === sn._id) setActive(null);
    void loadSnaps();
  };
  const th = "border-b border-border bg-surface-alt px-3 py-2.5 text-left text-[11px] font-bold uppercase text-body whitespace-nowrap";
  const td = "border-b border-border px-3 py-2.5 text-left text-heading whitespace-nowrap";

  const toggleDay = (d: Weekday) => setDays((cur) => (cur.includes(d) ? cur.filter((x) => x !== d) : [...cur, d]));
  const toggleCard = (id: string) => setChecked((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));
  const ready = (id: string) => Boolean(loaded[id]);

  return (
    <div className="space-y-5">
      <div className={cardCls}>
        <h2 className="text-lg font-semibold text-heading">Day-wise combine</h2>
        <p className="mt-1 text-[13px] text-muted">
          Choose the weekdays. Every backtest that has entry times selected on those days (the Select boxes in its report) gets a card. Tick several cards and press
          Backtest to combine their selected entry times into one result, or press Show result on a single card.
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          {WEEKDAYS.map((d) => (
            <label key={d} className={`flex cursor-pointer items-center gap-2 rounded-md border px-3 py-1.5 text-[13px] font-semibold capitalize ${days.includes(d) ? "border-primary bg-primary/10 text-primary" : "border-border text-body"}`}>
              <input type="checkbox" checked={days.includes(d)} onChange={() => toggleDay(d)} />
              {d}
            </label>
          ))}
        </div>
        <div className="mt-3 flex flex-wrap items-end gap-3">
          <label className="text-[12px] text-muted">Entry time from
            <input type="time" className="mt-1 block rounded-md border border-border bg-card px-3 py-1.5 text-sm text-heading focus:outline-none" value={from} onChange={(e) => setFrom(e.target.value)} />
          </label>
          <label className="text-[12px] text-muted">to (next day if earlier)
            <input type="time" className="mt-1 block rounded-md border border-border bg-card px-3 py-1.5 text-sm text-heading focus:outline-none" value={to} onChange={(e) => setTo(e.target.value)} />
          </label>
          {(from || to) && (
            <button type="button" className="mb-0.5 rounded-md border border-border px-3 py-1.5 text-[12px] font-semibold text-body" onClick={() => { setFrom(""); setTo(""); }}>
              Clear time
            </button>
          )}
          <span className="pb-2 text-[12px] text-muted">
            {from && to ? (crossesMidnight(from, to) ? `Session from ${from} on the chosen day to ${to} the next day: ${from} onwards are the chosen day's entries, up to ${to} are the next day's.` : `Only entry times from ${from} to ${to} are listed and counted.`) : "Set both to see how the strategies did in a time window; empty = all times."}
          </span>
        </div>
        <div className="mt-4 flex flex-wrap items-end justify-between gap-4 border-t border-border pt-4">
          <label className="text-[12px] text-muted">Slippage % (all cards and results)
            <input
              type="number"
              min={0}
              step={0.5}
              className="mt-1 block w-28 rounded-md border border-border bg-card px-3 py-2 text-sm text-heading focus:outline-none"
              value={settings.slippage}
              onChange={(e) => change({ slippage: Math.max(0, Number(e.target.value) || 0) })}
            />
          </label>
          <BacktestCharges
            enabled={settings.chargesOn}
            onToggle={(on) => change({ chargesOn: on })}
            totals={charges}
            model={settings.fee}
            onModelChange={(fee) => change({ fee })}
            money={money}
          />
        </div>
        <p className="mt-2 text-[11px] text-muted">Applied to every card below and to the result you open; they stay as you set them until you change them here.</p>
        {error && <p className="mt-3 text-sm font-medium text-red-500">{error}</p>}
      </div>

      {!days.length && <p className="text-sm text-muted">Choose at least one day.</p>}
      {days.length > 0 && !cards.length && (
        <p className="text-sm text-muted">No backtest has entry times selected on {days.map(cap).join(", ")}{from && to ? ` between ${from} and ${to}` : ""}. Open a backtest's results, tick Select on the entry times you like, and they appear here.</p>
      )}

      {cards.length > 0 && (
        <div className={cardCls}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="flex cursor-pointer items-center gap-2 text-[13px] font-semibold text-body">
              <input type="checkbox" checked={checkedIds.length === cards.length} onChange={() => setChecked(checkedIds.length === cards.length ? [] : cards.map((c) => c.job._id))} />
              Select all ({cards.length})
            </label>
            <button type="button" className={primaryBtn} disabled={!offLoaded || !checkedIds.length || !checkedIds.every(ready)} onClick={() => show(checkedIds)}>
              Backtest ({checkedIds.length} selected)
            </button>
          </div>
          <div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {cards.map(({ job, picks, stats }) => {
              const on = checked.includes(job._id);
              return (
                <div key={job._id} className={`rounded-xl border p-4 ${on ? "border-primary bg-primary/5" : "border-border"}`}>
                  <label className="flex cursor-pointer items-start gap-2.5">
                    <input type="checkbox" className="mt-1" checked={on} onChange={() => toggleCard(job._id)} />
                    <span className="min-w-0 text-sm">
                      <b className="block truncate text-heading" title={job.name}>{job.name}</b>
                      <span className="text-[12px] text-muted">{picks.filter((p) => !off.includes(pickId(job._id, p))).length}/{picks.length} entry time{picks.length > 1 ? "s" : ""} counted</span>
                      {job.mark === "avoided" && <span className="ml-2 rounded bg-red-500/15 px-1.5 py-0.5 text-[11px] font-bold text-red-500">Avoided</span>}
                    </span>
                  </label>
                  <div className="mt-2 flex flex-wrap gap-1">
                    {picks.map((p) => {
                      const ignored = off.includes(pickId(job._id, p));
                      return (
                        <label key={`${p.time}|${p.day}`} title={ignored ? "Ignored: tick to count it again" : "Counted: untick to ignore it (it stays in the list)"}
                          className={`flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-semibold ${ignored ? "bg-surface-alt text-muted line-through" : "bg-primary/10 text-primary"}`}>
                          <input type="checkbox" className="h-3 w-3" checked={!ignored} onChange={() => toggleOff(pickId(job._id, p))} />
                          {p.time} · {cap(p.day).slice(0, 3)}{nextDayPart(p, from, to) ? " (+1 day)" : ""}
                        </label>
                      );
                    })}
                  </div>
                  {stats ? (
                    <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-[12px]">
                      <div><dt className="text-muted">Cumulative profit</dt><dd className={`font-bold tabular-nums ${tone(stats.total)}`}>{money(stats.total)}</dd></div>
                      <div><dt className="text-muted">Return / MaxDD</dt><dd className="font-bold tabular-nums text-heading">{num2(stats.returnToMdd)}</dd></div>
                      <div><dt className="text-muted">Max Drawdown</dt><dd className="font-bold tabular-nums text-red-500 dark:text-red-400">{money(stats.dd.mdd)}</dd></div>
                      <div><dt className="text-muted">Reward : Risk</dt><dd className="font-bold tabular-nums text-heading">{num2(stats.rewardToRisk)}</dd></div>
                      <div><dt className="text-muted">Win %</dt><dd className="font-bold tabular-nums text-heading">{num2(stats.winPct)}</dd></div>
                      <div><dt className="text-muted">Trades</dt><dd className="font-bold tabular-nums text-heading">{stats.trades}</dd></div>
                    </dl>
                  ) : (
                    <p className="mt-3 text-[12px] text-muted">Loading…</p>
                  )}
                  {stats && stats.trades === 0 && <p className="mt-2 text-[12px] text-amber-500">No entry time is ticked on this card.</p>}
                  <button type="button" disabled={!ready(job._id)} onClick={() => show([job._id])} className="mt-3 w-full rounded-md border border-primary px-3 py-1.5 text-[13px] font-semibold text-primary hover:bg-primary/10 disabled:opacity-50">
                    Show result
                  </button>
                </div>
              );
            })}
          </div>
          <p className="mt-3 text-[11px] text-muted">1 USD = ₹{DELTA_USD_INR_RATE} · numbers are for the picks on the chosen days only, with the slippage and charges set above.</p>
        </div>
      )}

      {shown && offLoaded && qty !== null && shownRows.length > 0 && (
        <div className="space-y-3">
          <div className={cardCls}>
            <h2 className="text-lg font-semibold text-heading">Combined result</h2>
            <p className="text-[12px] text-muted">{shown.title}</p>
          </div>
          <CryptoBacktest key={`${shown.n}|${JSON.stringify(settings)}`} embedded={{ rows: shownRows, chargesOn: settings.chargesOn, feeModel: settings.fee, onChecked: setPickChecked , onSaveQty: saveQty , onViewConfig: setViewRow }} />
        </div>
      )}
      <div className={cardCls}>
        <h3 className="font-semibold text-heading">Saved sets ({snaps.length})</h3>
        <p className="mb-3 text-[12px] text-muted">Each keeps the day(s), time window, ticked cards, counted entry times and their qty. View details brings them back here.</p>
        {!snaps.length ? (
          <p className="text-sm text-muted">Nothing saved yet. Tick cards above and use Save at the bottom.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-separate border-spacing-0 text-[13px]">
              <thead><tr>{["Name", "Days", "Backtests", "Entry times", "Saved", ""].map((h) => <th key={h} className={th}>{h}</th>)}</tr></thead>
              <tbody>
                {snaps.map((sn) => (
                  <tr key={sn._id} className={active?.id === sn._id ? "bg-primary/10" : ""}>
                    <td className={`${td} font-semibold`}>{sn.name}</td>
                    <td className={td}>{sn.days.map((d) => cap(d).slice(0, 3)).join(", ")}{sn.time_from && sn.time_to ? ` · ${sn.time_from}–${sn.time_to}` : ""}</td>
                    <td className={td}>{sn.jobs.length}</td>
                    <td className={td}>{sn.picks.length}</td>
                    <td className={td}>{new Date(sn.updated_at).toLocaleString("en-GB")}</td>
                    <td className={td}>
                      <button type="button" disabled={!offLoaded} onClick={() => void openSnap(sn)} className="mr-2 rounded-md border border-primary px-3 py-1 text-[12px] font-semibold text-primary hover:bg-primary/10 disabled:opacity-50">View details</button>
                      <button type="button" onClick={() => void removeSnap(sn)} className="rounded-md border border-border px-3 py-1 text-[12px] font-semibold text-body hover:text-red-500">Delete</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="sticky bottom-0 z-30 flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card px-4 py-3 shadow-lg print:hidden">
        <div className="min-w-0 flex-1 text-[12px] text-muted">
          {active ? <>Opened set: <b className="text-heading">{active.name}</b></> : "No saved set opened"}{(offDirty || qtyDirty) && <b className="ml-2 text-amber-500">· Unsaved changes (reload discards them)</b>} · {checkedIds.length} backtest{checkedIds.length === 1 ? "" : "s"} ticked · {countedIds.length} entry times counted
          {msg && <span className="ml-2 text-heading">{msg}</span>}
        </div>
        {saveName !== null ? (
          <>
            <input autoFocus placeholder="Name for this set" value={saveName} onChange={(e) => setSaveName(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && saveName.trim() && void write("POST", saveName.trim())}
              className="w-64 rounded-md border border-border bg-card px-3 py-2 text-sm text-heading focus:outline-none" />
            <button type="button" className={primaryBtn} disabled={!saveName.trim()} onClick={() => void write("POST", saveName.trim())}>Save</button>
            <button type="button" className="rounded-md border border-border px-3 py-2.5 text-sm font-semibold text-body" onClick={() => setSaveName(null)}>Cancel</button>
          </>
        ) : (
          <div className="relative">
            <button type="button" className={primaryBtn} onClick={() => setMenuOpen((o) => !o)}>Save ▾</button>
            {menuOpen && (
              <div className="absolute bottom-full right-0 mb-2 w-60 overflow-hidden rounded-md border border-border bg-card text-sm shadow-lg">
                {([
                  ["Save", "Save as a new set (asks a name)", !!active || !checkedIds.length, () => setSaveName("")],
                  [active ? `Update “${active.name}”` : "Update", "Overwrite the opened set", !active || !checkedIds.length, () => active && void write("PUT", active.name, active.id)],
                  ["Save as…", "Keep the opened set, save a copy with a new name", !checkedIds.length, () => setSaveName("")],
                ] as [string, string, boolean, () => void][]).map(([label, hint, disabled, run]) => (
                  <button key={label} type="button" disabled={disabled} onClick={() => { setMenuOpen(false); run(); }}
                    className="block w-full px-4 py-2.5 text-left hover:bg-primary/10 disabled:cursor-not-allowed disabled:opacity-40">
                    <span className="block font-semibold text-heading">{label}</span>
                    <span className="block text-[11px] text-muted">{hint}</span>
                  </button>
                ))}
                {active && <button type="button" onClick={() => { setMenuOpen(false); setActive(null); }} className="block w-full border-t border-border px-4 py-2.5 text-left text-[12px] text-muted hover:bg-primary/10">Close opened set</button>}
              </div>
            )}
          </div>
        )}
      </div>
      <PickConfigModal row={viewRow} onClose={() => setViewRow(null)} />
    </div>
  );
}
