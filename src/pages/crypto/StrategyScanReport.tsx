// StrategyScanReport.tsx
// ──────────────────────
// Ranks the entry times of one scan and shows the top 10 like the portfolio
// backtest page. Statistics use CryptoBacktest.tsx's own math (exit-date periods).
import { memo, useEffect, useMemo, useRef, useState } from "react";
import Chart from "react-apexcharts";
import { useTheme } from "../../context/ThemeContext";
import { DELTA_USD_INR_RATE } from "../../utils/deltaPnl";
import { authFetch } from "../../utils/authGuard";
import {
  MONTHS,
  addTrade,
  rawToTrades,
  buildDaily,
  chartOptions,
  computeStats,
  computeYearWise,
  sortedPeriods,
  tradePnlUsd,
  tradeTurnoverUsd,
  tsToDmy,
  weekdayOf,
  ymdSecsToTs,
  ymdToIso,
  type Periods,
  type RawTrade,
  type Stats,
  type Trade,
} from "./CryptoBacktest";
import CryptoBacktest, { tradeChargesUsd, type StrategyRow } from "./CryptoBacktest";
import BacktestCharges, { type ChargeTotals, type FeeModel } from "./BacktestCharges";
import { WEEKDAYS, type Weekday } from "./cryptoBacktestTypes";

type ScanResult = { time: string; trades: RawTrade[] };
type Ranked = { time: string; stats: Stats; periods: ReturnType<typeof sortedPeriods> };

export const METRICS: { key: string; label: string; value: (s: Stats) => number | null }[] = [
  { key: "rmdd", label: "Return / MaxDD", value: (s) => s.returnToMdd },
  { key: "profit", label: "Overall Profit", value: (s) => s.total },
  { key: "mdd", label: "Smallest Max Drawdown", value: (s) => s.dd.mdd },
  { key: "win", label: "Win %", value: (s) => s.winPct },
  { key: "expectancy", label: "Expectancy Ratio", value: (s) => s.expectancyRatio },
  { key: "rr", label: "Reward to Risk", value: (s) => s.rewardToRisk },
  { key: "maxProfit", label: "Max Profit in a Day", value: (s) => s.maxProfit },
  { key: "maxLoss", label: "Smallest Max Loss in a Day", value: (s) => s.maxLoss },
  { key: "ws", label: "Max Win Streak", value: (s) => s.maxWs },
  { key: "ls", label: "Smallest Losing Streak", value: (s) => -s.maxLs },
];

const money = (v: number) => `₹ ${v.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
const num2 = (v: number | null) => (v === null ? "—" : v.toFixed(2));

const GREEN_CLS = "text-green-600 dark:text-green-400";
const RED_CLS = "text-red-500 dark:text-red-400";
const tone = (v: number) => (v > 0 ? GREEN_CLS : v < 0 ? RED_CLS : "text-heading");

// Same rows, labels and colours as the Strategy Backtest page
const ROWS: [string, (s: Stats) => { text: string; cls?: string }][] = [
  ["Overall Profit", (s) => ({ text: money(s.total), cls: tone(s.total) })],
  ["No. of Trades(Periods)", (s) => ({ text: `${s.trades}(${s.periods})` })],
  ["Average Profit per Period", (s) => ({ text: money(s.avg), cls: tone(s.avg) })],
  ["Win %(Periods)", (s) => ({ text: num2(s.winPct) })],
  ["Loss %(Periods)", (s) => ({ text: num2(s.lossPct) })],
  ["Average Profit on Winning Periods", (s) => ({ text: money(s.avgWin), cls: GREEN_CLS })],
  ["Average Loss on Losing Periods", (s) => ({ text: money(s.avgLoss), cls: RED_CLS })],
  ["Max Profit in Single Period", (s) => ({ text: money(s.maxProfit), cls: GREEN_CLS })],
  ["Max Loss in Single Period", (s) => ({ text: money(s.maxLoss), cls: RED_CLS })],
  ["Max Drawdown", (s) => ({ text: money(s.dd.mdd), cls: RED_CLS })],
  ["Duration of Max Drawdown", (s) => ({ text: s.dd.mdd < 0 ? `${s.dd.days} [${tsToDmy(s.dd.start)} to ${tsToDmy(s.dd.end)}]` : "—" })],
  ["Return/MaxDD", (s) => ({ text: num2(s.returnToMdd) })],
  ["Reward to Risk Ratio", (s) => ({ text: num2(s.rewardToRisk) })],
  ["Expectancy Ratio", (s) => ({ text: num2(s.expectancyRatio) })],
  ["Max Win Streak (Periods)", (s) => ({ text: String(s.maxWs) })],
  ["Max Losing Streak (Periods)", (s) => ({ text: String(s.maxLs) })],
  ["Max days in any drawdown(Periods)", (s) => ({ text: String(s.dd.maxRun) })],
];

/** The shared chart look, but fixed: the mouse wheel scrolls the page, nothing zooms. */
function fixedChart(...args: Parameters<typeof chartOptions>) {
  const options = chartOptions(...args);
  return {
    ...options,
    chart: { ...options.chart, zoom: { enabled: false }, selection: { enabled: false }, toolbar: { show: false } },
  };
}

const DAY_TOP = 20;

const cardCls = "rounded-xl border border-border bg-card p-5";
const th = "border-b border-border bg-surface-alt px-3 py-2.5 text-right text-[11px] font-bold uppercase text-body";
const tdPlain = "border-b border-border px-3 py-2.5 text-right tabular-nums whitespace-nowrap";
const td = "border-b border-border px-3 py-2.5 text-right tabular-nums text-heading whitespace-nowrap";

// A trade belongs to the weekday of its ENTRY date, as in AlgoTest: a Sunday-night
// entry that exits on Monday counts as Sunday.
// `fee` (taxes & charges on): the trading fee + GST of every trade is deducted, same maths as the
// Strategy Backtest page; `totals` (if given) collects the charges in ₹.
export function addInto(periods: Periods, trades: RawTrade[], slippage: number, days: Weekday[], fee?: FeeModel | null, totals?: ChargeTotals): number {
  const picked = trades.filter((raw) => days.includes(weekdayOf(ymdToIso(raw[0]))));
  const gst = fee ? fee.gstPct / 100 : 0;
  picked.forEach((raw) => {
    const t = {
      exitDate: ymdToIso(raw[3]),
      entryTs: ymdSecsToTs(raw[0], raw[1]),
      exitTs: ymdSecsToTs(raw[3], raw[4]),
    } as Trade;
    let usd = tradePnlUsd(raw) - (tradeTurnoverUsd(raw) * slippage) / 100;
    if (fee) {
      const [notional, tradingFee] = tradeChargesUsd(rawToTrades([raw])[0], slippage, fee);
      usd -= tradingFee * (1 + gst);
      if (totals) {
        totals.notional += notional * DELTA_USD_INR_RATE;
        totals.tradingFee += tradingFee * DELTA_USD_INR_RATE;
        totals.gst += tradingFee * gst * DELTA_USD_INR_RATE;
      }
    }
    addTrade(periods, t, usd * DELTA_USD_INR_RATE);
  });
  return picked.length;
}

function periodsOf(trades: RawTrade[], slippage: number, days: Weekday[], fee?: FeeModel | null, totals?: ChargeTotals): { periods: Periods; count: number } {
  const periods: Periods = {};
  return { count: addInto(periods, trades, slippage, days, fee, totals), periods };
}

// taxes & charges of this report (remembered in the browser, like the slippage of the day-wise tab)
type ChargeSettings = { on: boolean; fee: FeeModel };
const CHARGES_KEY = "strategyScan.reportCharges";
const DEFAULT_CHARGES: ChargeSettings = { on: false, fee: { ratePct: 0.01, capPct: 3.5, gstPct: 18 } };
function loadCharges(): ChargeSettings {
  try {
    const raw = JSON.parse(localStorage.getItem(CHARGES_KEY) ?? "null") as Partial<ChargeSettings> | null;
    return raw ? { on: Boolean(raw.on), fee: { ...DEFAULT_CHARGES.fee, ...(raw.fee ?? {}) } } : DEFAULT_CHARGES;
  } catch {
    return DEFAULT_CHARGES;
  }
}

type Pick = { time: string; day: Weekday };
const pickKey = (p: Pick) => `${p.time}|${p.day}`;
const cap = (d: string) => d[0].toUpperCase() + d.slice(1);

export type Analysed = {
  list: ReturnType<typeof sortedPeriods>;
  daily: ReturnType<typeof buildDaily>;
  year: ReturnType<typeof computeYearWise>;
  stats: Stats;
};

/** Charts, year-wise returns and statistics for one set of trades (optionally next to a second column). */
export function Analysis({ data, isDark, mainLabel, compare }: { data: Analysed; isDark: boolean; mainLabel: string; compare?: { label: string; stats: Stats } }) {
  // stable chart props: new objects make ApexCharts redraw on every render
  const pnlOptions = useMemo(() => fixedChart("pnl", data.daily.days, money, isDark), [data, isDark]);
  const ddOptions = useMemo(() => fixedChart("dd", data.daily.days, money, isDark), [data, isDark]);
  const pnlSeries = useMemo(() => [{ name: "Cumulative PnL", data: data.daily.cumulative }], [data]);
  const ddSeries = useMemo(() => [{ name: "Drawdown", data: data.daily.drawdown }], [data]);
  return (
    <div className="space-y-5">
      <div className={cardCls}>
        <h3 className="font-semibold text-heading">Cumulative PnL</h3>
        <Chart type="area" height={300} options={pnlOptions} series={pnlSeries} />
        <h3 className="font-semibold text-heading">Drawdown</h3>
        <Chart type="area" height={240} options={ddOptions} series={ddSeries} />
      </div>

      <div className={cardCls}>
        <h3 className="mb-3 font-semibold text-heading">Year-wise Returns</h3>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1000px] border-separate border-spacing-0 text-[13px]">
            <thead>
              <tr>{["Year", ...MONTHS, "Total", "Max DD", "Days for MDD", "R/MDD"].map((h) => <th key={h} className={th}>{h}</th>)}</tr>
            </thead>
            <tbody>
              {data.year.map((y) => (
                <tr key={y.year}>
                  <td className={`${td} font-bold`}>{y.year}</td>
                  {y.months.map((v, i) => <td key={i} className={`${tdPlain} ${tone(Math.trunc(v))}`}>{Math.trunc(v).toLocaleString("en-IN")}</td>)}
                  <td className={`${tdPlain} font-bold ${tone(y.total)}`}>{Math.trunc(y.total).toLocaleString("en-IN")}</td>
                  <td className={`${tdPlain} ${RED_CLS}`}>{Math.trunc(y.dd.mdd).toLocaleString("en-IN")}</td>
                  <td className={td}>
                    {y.dd.mdd < 0 ? (
                      <>
                        {y.dd.days}
                        <div className="text-[11px] text-muted">{tsToDmy(y.dd.start)} → {tsToDmy(y.dd.end)}</div>
                      </>
                    ) : "—"}
                  </td>
                  <td className={td}>{num2(y.ratio)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className={cardCls}>
        <h3 className="mb-3 font-semibold text-heading">Statistics</h3>
        <div className="overflow-x-auto">
          <table className="border-separate border-spacing-0 text-[13px]">
            <thead>
              <tr>
                <th className={`${th} !text-left`}>Statistic</th>
                <th className={`${th} min-w-[170px]`}>{mainLabel}</th>
                {compare && <th className={`${th} min-w-[170px]`}>{compare.label}</th>}
              </tr>
            </thead>
            <tbody>
              {ROWS.map(([label, cell]) => (
                <tr key={label}>
                  <td className={`${td} !text-left font-semibold`}>{label}</td>
                  <td className={`${cell(data.stats).cls ? tdPlain : td} font-bold ${cell(data.stats).cls ?? ""}`}>{cell(data.stats).text}</td>
                  {compare && <td className={`${tdPlain} ${cell(compare.stats).cls ?? "text-body"}`}>{cell(compare.stats).text}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function StrategyScanReport({ url, completed, running, initialSelected, exitTime }: { url: string; completed: number; running: boolean; exitTime?: string; initialSelected?: { time: string; day: string }[] }) {
  const { theme } = useTheme();
  const isDark = theme === "dark";
  const [results, setResults] = useState<ScanResult[]>([]);
  const [error, setError] = useState("");
  // ticked ranking metrics; best average position across them comes first
  const [metrics, setMetrics] = useState<string[]>(["rmdd"]);
  const [slippage, setSlippage] = useState(0);
  const [charges, setChargesState] = useState<ChargeSettings>(loadCharges);
  const setCharges = (patch: Partial<ChargeSettings>) =>
    setChargesState((cur) => {
      const next = { ...cur, ...patch };
      localStorage.setItem(CHARGES_KEY, JSON.stringify(next));
      return next;
    });
  const fee = charges.on ? charges.fee : null;
  const [dayTab, setDayTab] = useState<Weekday>("monday");
  const [detail, setDetail] = useState<Pick | null>(null);
  // entry time + weekday pairs the user ticked; they get their own list and a combined result
  const [selected, setSelected] = useState<Pick[]>(() =>
    (initialSelected ?? []).filter((p): p is Pick => (WEEKDAYS as readonly string[]).includes(p.day)),
  );
  // the picks live in the DB with this scan: saved on every change, restored when the scan is opened
  const firstSave = useRef(true);
  useEffect(() => {
    if (firstSave.current) {
      firstSave.current = false;
      return;
    }
    authFetch(url.replace(/results$/, "selected"), {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ selected }),
    }).catch(() => undefined);
  }, [selected, url]);
  const [tab, setTab] = useState<"results" | "combined">("results");
  const detailRef = useRef<HTMLDivElement>(null);

  // results are large: while the scan runs, refresh only every 10 completions
  const version = running ? Math.floor(completed / 10) : completed;
  useEffect(() => {
    authFetch(url)
      .then(async (r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        setResults(((await r.json()) as { results: ScanResult[] }).results);
        setError("");
      })
      .catch((e) => setError((e as Error).message));
  }, [url, version]);

  // Each weekday is ranked on its own (by entry date), same metric + slippage. An entry time
  // that is top-20 on several days is listed under each of them and tagged Duplicate.
  const byDay = useMemo(() => {
    const chosen = METRICS.filter((m) => metrics.includes(m.key));
    // a missing ratio (no drawdown / no losses) is not comparable: it ranks last
    const better = (m: (typeof METRICS)[number]) => (a: Ranked, b: Ranked) =>
      (m.value(b.stats) ?? -Infinity) - (m.value(a.stats) ?? -Infinity);
    const lists = {} as Record<Weekday, (Ranked & { score: number })[]>;
    WEEKDAYS.forEach((d) => {
      const all: Ranked[] = results
        .map((r) => {
          const { periods, count } = periodsOf(r.trades, slippage, [d], fee);
          const list = sortedPeriods(periods);
          return { time: r.time, periods: list, stats: computeStats(list, count) };
        })
        .filter((r) => r.stats.trades > 0);
      // position (1 = best) of every entry time under each ticked metric
      const total = new Map<string, number>(all.map((r) => [r.time, 0]));
      chosen.forEach((m) => [...all].sort(better(m)).forEach((r, i) => total.set(r.time, (total.get(r.time) ?? 0) + i + 1)));
      lists[d] = all
        .map((r) => ({ ...r, score: (total.get(r.time) ?? 0) / Math.max(1, chosen.length) }))
        .sort((a, b) => a.score - b.score || better(chosen[0])(a, b))
        .slice(0, DAY_TOP);
    });
    const alsoOn = (time: string, day: Weekday) =>
      WEEKDAYS.filter((o) => o !== day && lists[o].some((r) => r.time === time));
    // charges of the entry times listed under the open day tab
    const totals: ChargeTotals = { notional: 0, tradingFee: 0, gst: 0 };
    if (fee) lists[dayTab].forEach((r) => {
      const raw = results.find((x) => x.time === r.time);
      if (raw) periodsOf(raw.trades, slippage, [dayTab], fee, totals);
    });
    return { lists, alsoOn, totals };
  }, [results, metrics, slippage, fee, dayTab]);

  // the chosen entry time, restricted to the chosen day, next to the same time on all days
  const picked = useMemo(() => {
    const raw = detail && results.find((r) => r.time === detail.time);
    if (!detail || !raw) return null;
    const one = periodsOf(raw.trades, slippage, [detail.day], fee);
    const all = periodsOf(raw.trades, slippage, [...WEEKDAYS], fee);
    const list = sortedPeriods(one.periods);
    return { list, daily: buildDaily(list), year: computeYearWise(list), stats: computeStats(list, one.count), allStats: computeStats(sortedPeriods(all.periods), all.count) };
  }, [detail, results, slippage, fee]);

  // every ticked (time, day) as its own result, and all of them merged into one
  const chosen = useMemo(() => {
    const rows = selected.flatMap((p) => {
      const raw = results.find((r) => r.time === p.time);
      if (!raw) return [];
      const { periods, count } = periodsOf(raw.trades, slippage, [p.day], fee);
      const list = sortedPeriods(periods);
      return [{ ...p, stats: computeStats(list, count) }];
    });
    return { rows };
  }, [selected, results, slippage, fee]);

  // the same strategy rows the Strategy Backtest page works with: one per ticked (time, day)
  const embeddedRows = useMemo<StrategyRow[]>(
    () =>
      selected.flatMap((p) => {
        const raw = results.find((r) => r.time === p.time);
        if (!raw) return [];
        return [{
          id: pickKey(p),
          name: `Entry ${p.time} · ${cap(p.day).slice(0, 3)}`,
          ticker: "",
          checked: true,
          multiplier: 1,
          weekdays: Object.fromEntries(WEEKDAYS.map((d) => [d, d === p.day])) as StrategyRow["weekdays"],
          slippage,
          trades: rawToTrades(raw.trades),
        }];
      }),
    [selected, results, slippage],
  );

  const isSelected = (p: Pick) => selected.some((x) => pickKey(x) === pickKey(p));
  const toggle = (p: Pick) => setSelected((cur) => (cur.some((x) => pickKey(x) === pickKey(p)) ? cur.filter((x) => pickKey(x) !== pickKey(p)) : [...cur, p]));

  const showDetails = (time: string, day: Weekday) => {
    setDetail({ time, day });
    setTab("results");
    window.setTimeout(() => detailRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 80);
  };

  if (error) return <p className="text-sm text-red-500">Could not load results: {error}</p>;
  if (!results.length) return null;

  return (
    <div className="space-y-5">
      <div className={cardCls}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-heading">Best entry times by day · top {DAY_TOP}</h2>
            <p className="text-[12px] text-muted">
              From {results.length} completed times · each weekday is ranked on its own, by entry date · 1 USD = ₹{DELTA_USD_INR_RATE} · {charges.on ? "taxes & charges deducted" : "taxes & charges not deducted"}.
              An entry time that is in the top {DAY_TOP} of more than one day is listed under each and tagged{" "}
              <span className="font-semibold text-amber-500">Duplicate</span>.
            </p>
          </div>
          <div className="flex flex-wrap gap-3 text-[12px] text-muted print:hidden">
            <label>Slippage %{" "}
              <input type="number" min={0} step={0.5} className="w-20 rounded-md border border-border bg-card px-2 py-1.5 text-heading" value={slippage} onChange={(e) => setSlippage(Number(e.target.value) || 0)} />
            </label>
            <BacktestCharges
              enabled={charges.on}
              onToggle={(on) => setCharges({ on })}
              totals={byDay.totals}
              model={charges.fee}
              onModelChange={(f) => setCharges({ fee: f })}
              money={money}
            />
          </div>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2 text-[12px] print:hidden">
          <span className="text-muted">Rank by</span>
          {METRICS.map((m) => (
            <label key={m.key} className={`flex cursor-pointer items-center gap-1.5 rounded-md border px-2.5 py-1.5 font-semibold ${metrics.includes(m.key) ? "border-primary bg-primary/10 text-primary" : "border-border text-body"}`}>
              <input
                type="checkbox"
                checked={metrics.includes(m.key)}
                // at least one metric stays ticked
                onChange={() => setMetrics((cur) => (!cur.includes(m.key) ? [...cur, m.key] : cur.length > 1 ? cur.filter((x) => x !== m.key) : cur))}
              />
              {m.label}
            </label>
          ))}
        </div>
        <div className="mt-3 flex flex-wrap gap-1.5 print:hidden">
          {WEEKDAYS.map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => setDayTab(d)}
              className={`rounded-md border px-3 py-1.5 text-[12px] font-semibold capitalize ${d === dayTab ? "border-primary bg-primary/10 text-primary" : "border-border text-body"}`}
            >
              {d.slice(0, 3)}
            </button>
          ))}
        </div>
        {WEEKDAYS.map((d) => (
          <div key={d} className={d === dayTab ? "mt-4" : "mt-4 hidden print:block"}>
            <h3 className="mb-2 font-semibold capitalize text-heading">{d}</h3>
            <div className="overflow-x-auto">
              <table className="w-full border-separate border-spacing-0 text-[13px]">
                <thead>
                  <tr>
                    {(() => {
                      const all = byDay.lists[d].map((r) => ({ time: r.time, day: d }));
                      const n = all.filter(isSelected).length;
                      return (
                        <th className={`${th} print:hidden`}>
                          <label className="flex cursor-pointer items-center justify-end gap-1.5" title={`Select all ${all.length} on ${cap(d)}`}>
                            <input
                              type="checkbox"
                              className="h-4 w-4 cursor-pointer"
                              checked={all.length > 0 && n === all.length}
                              ref={(el) => {
                                if (el) el.indeterminate = n > 0 && n < all.length;
                              }}
                              onChange={() =>
                                setSelected((cur) => {
                                  const rest = cur.filter((x) => !all.some((p) => pickKey(p) === pickKey(x)));
                                  return n === all.length ? rest : [...rest, ...all];
                                })
                              }
                            />
                            All
                          </label>
                        </th>
                      );
                    })()}
                    {["#", "Entry time", "Exit time", ...(metrics.length > 1 ? ["Avg rank"] : []), "Overall Profit", "Max Drawdown", "Duration of Max DD", "Return/MaxDD", "Win %", "Reward:Risk", "Expectancy", "Max Profit (Day)", "Max Loss (Day)", "Win Streak", "Losing Streak", "Trades", "Label", ""].map((h, i) => (
                      <th key={i} className={th}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {byDay.lists[d].map((r, i) => {
                    const also = byDay.alsoOn(r.time, d);
                    const open = detail?.time === r.time && detail.day === d;
                    return (
                      <tr key={r.time} className={open ? "bg-primary/10" : ""}>
                        <td className={`${td} print:hidden`}>
                          <input type="checkbox" className="h-4 w-4 cursor-pointer" checked={isSelected({ time: r.time, day: d })} onChange={() => toggle({ time: r.time, day: d })} />
                        </td>
                        <td className={td}>{i + 1}</td>
                        <td className={`${td} font-bold`}>{r.time}</td>
                        <td className={td}>{exitTime || "—"}</td>
                        {metrics.length > 1 && <td className={td}>{r.score.toFixed(1)}</td>}
                        <td className={td}>{money(r.stats.total)}</td>
                        <td className={td}>{money(r.stats.dd.mdd)}</td>
                        <td className={td}>
                          {r.stats.dd.mdd < 0 ? (
                            <>
                              {r.stats.dd.days} days
                              <div className="text-[11px] text-muted">{tsToDmy(r.stats.dd.start)} → {tsToDmy(r.stats.dd.end)}</div>
                            </>
                          ) : "—"}
                        </td>
                        <td className={td}>{num2(r.stats.returnToMdd)}</td>
                        <td className={td}>{num2(r.stats.winPct)}</td>
                        <td className={td}>{num2(r.stats.rewardToRisk)}</td>
                        <td className={td}>{num2(r.stats.expectancyRatio)}</td>
                        <td className={td}>{money(r.stats.maxProfit)}</td>
                        <td className={td}>{money(r.stats.maxLoss)}</td>
                        <td className={td}>{r.stats.maxWs}</td>
                        <td className={td}>{r.stats.maxLs}</td>
                        <td className={td}>{r.stats.trades}</td>
                        <td className={`${td} !text-left`}>
                          {also.length > 0 && (
                            <span className="rounded bg-amber-500/15 px-2 py-0.5 text-[11px] font-bold text-amber-500">
                              Duplicate · also {also.map((o) => o.slice(0, 3)).join(", ")}
                            </span>
                          )}
                        </td>
                        <td className={`${td} print:hidden`}>
                          <button type="button" onClick={() => showDetails(r.time, d)} className="rounded-md border border-primary px-3 py-1 text-[12px] font-semibold text-primary hover:bg-primary/10">
                            Show details
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                  {!byDay.lists[d].length && (
                    <tr><td colSpan={19} className={`${td} !text-center text-muted`}>No trades on this day</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        ))}
      </div>

      <div className={cardCls}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex gap-1.5 print:hidden">
            {([["results", `Strategy results (${selected.length})`], ["combined", "Combined result"]] as const).map(([k, label]) => (
              <button key={k} type="button" onClick={() => setTab(k)} className={`rounded-md border px-3.5 py-1.5 text-[13px] font-semibold ${tab === k ? "border-primary bg-primary/10 text-primary" : "border-border text-body"}`}>
                {label}
              </button>
            ))}
          </div>
          {selected.length > 0 && (
            <button type="button" className="rounded-md border border-border px-3 py-1.5 text-[12px] font-semibold text-body print:hidden" onClick={() => setSelected([])}>
              Clear all
            </button>
          )}
        </div>

        {!selected.length && (
          <p className="mt-4 text-sm text-muted">Tick the Select box on the entry times above. Each one is listed here with its own result, and all of them together are shown in Combined result.</p>
        )}

        {selected.length > 0 && tab === "results" && (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full border-separate border-spacing-0 text-[13px]">
              <thead>
                <tr>
                  {["Day", "Entry time", "Overall Profit", "Max Drawdown", "Return/MaxDD", "Win %", "Reward:Risk", "Expectancy", "Max Profit (Day)", "Max Loss (Day)", "Trades", ""].map((h, i) => <th key={i} className={th}>{h}</th>)}
                </tr>
              </thead>
              <tbody>
                {chosen.rows.map((r) => (
                  <tr key={pickKey(r)} className={detail && pickKey(detail) === pickKey(r) ? "bg-primary/10" : ""}>
                    <td className={`${td} !text-left font-semibold`}>{cap(r.day)}</td>
                    <td className={`${td} font-bold`}>{r.time}</td>
                    <td className={td}>{money(r.stats.total)}</td>
                    <td className={td}>{money(r.stats.dd.mdd)}</td>
                    <td className={td}>{num2(r.stats.returnToMdd)}</td>
                    <td className={td}>{num2(r.stats.winPct)}</td>
                    <td className={td}>{num2(r.stats.rewardToRisk)}</td>
                    <td className={td}>{num2(r.stats.expectancyRatio)}</td>
                    <td className={td}>{money(r.stats.maxProfit)}</td>
                    <td className={td}>{money(r.stats.maxLoss)}</td>
                    <td className={td}>{r.stats.trades}</td>
                    <td className={`${td} print:hidden`}>
                      <div className="flex justify-end gap-2">
                        <button type="button" onClick={() => showDetails(r.time, r.day)} className="rounded-md border border-primary px-3 py-1 text-[12px] font-semibold text-primary hover:bg-primary/10">Show details</button>
                        <button type="button" onClick={() => toggle(r)} className="rounded-md border border-border px-3 py-1 text-[12px] font-semibold text-body hover:bg-surface-alt">Remove</button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

      </div>

      {selected.length > 0 && tab === "combined" && <CryptoBacktest key={`${slippage}|${JSON.stringify(charges)}`} embedded={{ rows: embeddedRows, chargesOn: charges.on, feeModel: charges.fee }} />}

      {detail && picked && tab === "results" && (
        <div ref={detailRef} className="space-y-5">
          <div className={`${cardCls} flex flex-wrap items-center justify-between gap-3`}>
            <div>
              <h2 className="text-lg font-semibold text-heading">
                Details · entry {detail.time} · <span className="capitalize">{detail.day}</span> entries only
              </h2>
              <p className="text-[12px] text-muted">Only trades whose entry date is a {cap(detail.day)} are counted below.</p>
            </div>
            <button type="button" className="rounded-md border border-border px-3 py-1.5 text-[12px] font-semibold text-body print:hidden" onClick={() => setDetail(null)}>
              Close
            </button>
          </div>
          <Analysis data={picked} isDark={isDark} mainLabel={`${cap(detail.day)} only`} compare={{ label: "All days (same entry time)", stats: picked.allStats }} />
        </div>
      )}
    </div>
  );
}

// props are plain values: typing in the builder above must not redraw the report
export default memo(StrategyScanReport);
