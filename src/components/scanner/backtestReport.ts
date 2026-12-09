// backtestReport.ts
// ─────────────────
// Builds the scanner backtest's "Download Report" workbook in the browser (Excel 2003 XML, opens in
// Excel / LibreOffice / Google Sheets). Nothing is written on the server.
//
// Every sheet is built from the same numbers the page shows: the daily portfolio values
// (daily_equity_json), the closed trades, and the Monthly Breakup tables. Cells carry real types
// (dates, ₹ amounts, %), negatives show in red, the header row is frozen, and each sheet starts with
// a one-line note on what it contains.

type Row = Record<string, unknown>;
type Kind = "text" | "bold" | "date" | "money" | "pct" | "int" | "num";
type XCell = { v: unknown; k?: Kind; style?: string; span?: number };
type XRow = XCell[];
type Sheet = { name: string; widths: number[]; rows: XRow[]; freezeRows?: number };

export type DailyPoint = { date: string; portfolio: number; index: number };
export type MonthGrid = { years: string[]; dataMap: Record<string, Record<number, number>>; yearTotals: Record<string, number> };

export type ReportInput = {
  strategyName: string;
  benchmark: string;
  startingCapital: number;
  /** strategy settings as shown to the user: [label, value] */
  settings: Array<[string, string]>;
  daily: DailyPoint[];
  metrics: Row;
  closedTrades: Row[];
  transactions: Row[];
  equityDetails: Row[];
  regimeEvents: Row[];
  stoplossEvents: Row[];
  monthlyMtm: MonthGrid;
  monthlyRealized: MonthGrid;
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// ── helpers ─────────────────────────────────────────────────────────────────
const n = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const x = Number(v);
  return Number.isFinite(x) ? x : null;
};
const ymd = (v: unknown) => {
  const s = String(v ?? "").trim();
  return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : "";
};
const asDate = (iso: string) => new Date(`${iso}T00:00:00`);
const niceDate = (iso: string) => (iso ? asDate(iso).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }) : "");
const weekday = (iso: string) => (iso ? asDate(iso).toLocaleDateString("en-GB", { weekday: "long" }) : "");
const monthLabel = (key: string) => {
  const [y, m] = key.split("-");
  return `${MONTHS[Number(m) - 1] ?? m} ${y}`;
};
const weekStart = (iso: string) => {
  const d = asDate(iso);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const pctChange = (from: number, to: number) => (from > 0 ? (to / from - 1) * 100 : null);
const round = (v: number | null, d = 2) => (v === null ? null : Math.round(v * 10 ** d) / 10 ** d);
const signedPct = (v: number | null) => (v === null ? "" : `${v > 0 ? "+" : ""}${v.toFixed(2)}%`);

const STOCK_NAME = (s: unknown) => {
  const v = String(s ?? "");
  return v.toLowerCase().startsWith("gold_bees") ? "GOLD BEES (hedge)" : v;
};

const ACTION_LABELS: Record<string, string> = {
  BUY_REBALANCE: "Buy · rebalance",
  SELL_REBALANCE: "Sell · rebalance (dropped below exit rank)",
  SELL_SIGNAL: "Sell · market regime exit",
  BUY_REENTER: "Buy · re-entry after regime exit",
  BUY_GOLDBEES: "Buy Gold BeES · regime exit hedge",
  SELL_GOLDBEES: "Sell Gold BeES · back to stocks",
  SKIPPED_NO_PRICE: "Skipped · no price that day",
  SELL_STOPLOSS: "Sell · stop-loss hit",
  STOPLOSS_SELL: "Sell · stop-loss hit",
  BUY_STOPLOSS_REPLACE: "Buy · replacement after stop-loss",
};
const actionLabel = (a: unknown) => {
  const key = String(a ?? "").toUpperCase();
  return ACTION_LABELS[key] ?? key.toLowerCase().replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());
};

// ── cells / rows ────────────────────────────────────────────────────────────
const t = (v: unknown, k: Kind = "text"): XCell => ({ v, k });
const title = (text: string): XRow => [{ v: text, style: "title" }];
const note = (text: string): XRow => [{ v: text, style: "note" }];
const section = (text: string): XRow => [{ v: text, style: "section" }];
const blank: XRow = [];
const header = (labels: string[]): XRow => labels.map((h) => ({ v: h, style: "hdr" }));

/** a table sheet: title, note, blank, header (frozen) and the data rows */
function tableSheet(name: string, heading: string, about: string, cols: Array<[string, Kind, number]>, data: unknown[][], empty = "Nothing to show for this backtest."): Sheet {
  const rows: XRow[] = [title(heading), note(about), blank, header(cols.map((c) => c[0]))];
  if (!data.length) rows.push([{ v: empty, style: "note" }]);
  data.forEach((r) => rows.push(r.map((v, i) => t(v, cols[i]?.[1] ?? "text"))));
  // wide enough for the header on one line (some viewers ignore header wrapping)
  return { name, widths: cols.map((c) => Math.max(Math.round(c[2] * 0.8), Math.round(c[0].length * 5.8 + 12))), rows, freezeRows: 4 };
}

function cellXml(c: XCell): string {
  const span = c.span ? ` ss:MergeAcross="${c.span}"` : "";
  if (c.style) {
    if (c.v === null || c.v === undefined || c.v === "") return `<Cell ss:StyleID="${c.style}"${span}/>`;
    return `<Cell ss:StyleID="${c.style}"${span}><Data ss:Type="String">${esc(c.v)}</Data></Cell>`;
  }
  const k = c.k ?? "text";
  if (c.v === null || c.v === undefined || c.v === "") return `<Cell${span}/>`;
  if (k === "date") {
    const d = ymd(c.v);
    return d ? `<Cell ss:StyleID="date"><Data ss:Type="DateTime">${d}T00:00:00.000</Data></Cell>` : `<Cell><Data ss:Type="String">${esc(c.v)}</Data></Cell>`;
  }
  if (k === "money" || k === "pct" || k === "int" || k === "num") {
    const x = n(c.v);
    if (x === null) return `<Cell ss:StyleID="right"><Data ss:Type="String">${esc(c.v)}</Data></Cell>`;
    return `<Cell ss:StyleID="${k}"><Data ss:Type="Number">${x}</Data></Cell>`;
  }
  return `<Cell${k === "bold" ? ' ss:StyleID="bold"' : ""}><Data ss:Type="String">${esc(c.v)}</Data></Cell>`;
}

function esc(v: unknown) {
  return String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function sheetXml(s: Sheet): string {
  // explicit ss:Index: LibreOffice otherwise keeps counting columns across sheets
  const cols = s.widths.map((w, i) => `<Column ss:Index="${i + 1}" ss:Width="${w}"/>`).join("");
  // header rows wrap their titles, so give them room for two lines
  const rows = s.rows
    .map((r) => `<Row${r.some((c) => c.style === "hdr") ? ' ss:AutoFitHeight="0" ss:Height="33"' : ""}>${r.map(cellXml).join("")}</Row>`)
    .join("");
  const freeze = s.freezeRows
    ? `<WorksheetOptions xmlns="urn:schemas-microsoft-com:office:excel"><FreezePanes/><FrozenNoSplit/><SplitHorizontal>${s.freezeRows}</SplitHorizontal><TopRowBottomPane>${s.freezeRows}</TopRowBottomPane><ActivePane>2</ActivePane><Panes><Pane><Number>3</Number></Pane><Pane><Number>2</Number><ActiveRow>${s.freezeRows}</ActiveRow></Pane></Panes></WorksheetOptions>`
    : "";
  return `<Worksheet ss:Name="${esc(s.name.slice(0, 31))}"><Table>${cols}${rows}</Table>${freeze}</Worksheet>`;
}

// every style sets its own (empty) fill and borders: LibreOffice's importer otherwise carries the
// previous style's fill / border over, which painted every number teal. Styles with a fill or a
// border (section, header) come last.
const PLAIN = "<Interior/><Borders/>";
const STYLES = `<Styles>
 <Style ss:ID="Default" ss:Name="Normal"><Alignment ss:Vertical="Center"/><Font ss:FontName="Calibri" ss:Size="11"/>${PLAIN}</Style>
 <Style ss:ID="title"><Font ss:FontName="Calibri" ss:Size="15" ss:Bold="1" ss:Color="#0B7285"/>${PLAIN}</Style>
 <Style ss:ID="note"><Font ss:FontName="Calibri" ss:Size="10" ss:Italic="1" ss:Color="#6B7280"/>${PLAIN}</Style>
 <Style ss:ID="bold"><Alignment ss:Vertical="Top"/><Font ss:FontName="Calibri" ss:Size="11" ss:Bold="1"/>${PLAIN}</Style>
 <Style ss:ID="wrap"><Alignment ss:Vertical="Top" ss:WrapText="1"/><Font ss:FontName="Calibri" ss:Size="11"/>${PLAIN}</Style>
 <Style ss:ID="right"><Alignment ss:Horizontal="Right"/><Font ss:FontName="Calibri" ss:Size="11"/>${PLAIN}</Style>
 <Style ss:ID="date"><NumberFormat ss:Format="dd\\-mmm\\-yyyy"/><Alignment ss:Horizontal="Left"/><Font ss:FontName="Calibri" ss:Size="11"/>${PLAIN}</Style>
 <Style ss:ID="money"><NumberFormat ss:Format="&quot;₹&quot;#,##0.00;[Red]\\-&quot;₹&quot;#,##0.00"/><Font ss:FontName="Calibri" ss:Size="11"/>${PLAIN}</Style>
 <Style ss:ID="pct"><NumberFormat ss:Format="0.00&quot;%&quot;;[Red]\\-0.00&quot;%&quot;"/><Font ss:FontName="Calibri" ss:Size="11"/>${PLAIN}</Style>
 <Style ss:ID="int"><NumberFormat ss:Format="#,##0"/><Font ss:FontName="Calibri" ss:Size="11"/>${PLAIN}</Style>
 <Style ss:ID="num"><NumberFormat ss:Format="#,##0.00;[Red]\\-#,##0.00"/><Font ss:FontName="Calibri" ss:Size="11"/>${PLAIN}</Style>
 <Style ss:ID="section"><Font ss:FontName="Calibri" ss:Size="12" ss:Bold="1" ss:Color="#0B7285"/><Interior/><Borders><Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#0B7285"/></Borders></Style>
 <Style ss:ID="hdr"><Alignment ss:Horizontal="Center" ss:Vertical="Center" ss:WrapText="1"/><Font ss:FontName="Calibri" ss:Size="11" ss:Bold="1" ss:Color="#FFFFFF"/><Interior ss:Color="#0E9AA7" ss:Pattern="Solid"/><Borders><Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#0B7285"/></Borders></Style>
</Styles>`;

// ── series built from the daily values ──────────────────────────────────────
type Period = { key: string; label: string; first: string; last: string; open: number; close: number; idxOpen: number; idxClose: number; worstDd: number };

/** group the days into periods; a period opens at the previous period's close (the first at day one) */
function periods(daily: DailyPoint[], keyOf: (d: string) => string, labelOf: (k: string, first: string, last: string) => string, dd: Map<string, number>): Period[] {
  const out: Period[] = [];
  let prevClose = daily[0]?.portfolio ?? 0;
  let prevIdx = daily[0]?.index ?? 0;
  let cur: Period | null = null;
  daily.forEach((d) => {
    const key = keyOf(d.date);
    if (!cur || cur.key !== key) {
      if (cur) {
        prevClose = cur.close;
        prevIdx = cur.idxClose || prevIdx;
      }
      cur = { key, label: "", first: d.date, last: d.date, open: prevClose, close: d.portfolio, idxOpen: prevIdx, idxClose: d.index, worstDd: 0 };
      out.push(cur);
    }
    cur.last = d.date;
    cur.close = d.portfolio;
    if (d.index > 0) cur.idxClose = d.index;
    cur.worstDd = Math.min(cur.worstDd, dd.get(d.date) ?? 0);
  });
  out.forEach((p) => (p.label = labelOf(p.key, p.first, p.last)));
  return out;
}

// ── workbook ────────────────────────────────────────────────────────────────
export function buildBacktestWorkbook(input: ReportInput): string {
  const daily = [...input.daily]
    .filter((d) => ymd(d.date) && Number(d.portfolio) > 0)
    .map((d) => ({ date: ymd(d.date), portfolio: Number(d.portfolio), index: Number(d.index) || 0 }))
    .sort((a, b) => a.date.localeCompare(b.date));
  const m = input.metrics;
  const bench = input.benchmark;
  const start = daily[0];
  const end = daily[daily.length - 1];
  const startValue = start?.portfolio ?? input.startingCapital;
  const endValue = end?.portfolio ?? n(m.final_capital) ?? startValue;

  // drawdown from the running peak, per day
  const ddPct = new Map<string, number>();
  const ddRows: Array<{ peak: number; ddRs: number; dd: number }> = [];
  let peak = 0;
  daily.forEach((d) => {
    peak = Math.max(peak, d.portfolio);
    const dd = peak > 0 ? (d.portfolio / peak - 1) * 100 : 0;
    ddPct.set(d.date, dd);
    ddRows.push({ peak, ddRs: d.portfolio - peak, dd });
  });
  const worstDay = daily.reduce<{ date: string; dd: number } | null>((w, d) => {
    const v = ddPct.get(d.date) ?? 0;
    return !w || v < w.dd ? { date: d.date, dd: v } : w;
  }, null);

  // closed trades
  const trades = input.closedTrades
    .map((r) => ({
      stock: STOCK_NAME(r.symbol ?? r.stock),
      buyDate: ymd(r.buy_date),
      buyPrice: n(r.buy_price),
      sellDate: ymd(r.sell_date),
      sellPrice: n(r.sell_price),
      qty: n(r.qty),
      pnl: n(r.pnl),
      roi: n(r.roi),
      days: n(r.holding_days),
      peakPct: n(r.peak_profit_percent),
      dipPct: n(r.peak_drawdown_percent),
    }))
    .sort((a, b) => a.sellDate.localeCompare(b.sellDate) || a.stock.localeCompare(b.stock));
  const realized = trades.reduce((s, x) => s + (x.pnl ?? 0), 0);
  const tradeStats = (list: typeof trades) => {
    const wins = list.filter((x) => (x.roi ?? 0) > 0).length;
    const losses = list.filter((x) => (x.roi ?? 0) < 0).length;
    return { count: list.length, wins, losses, pnl: list.reduce((s, x) => s + (x.pnl ?? 0), 0) };
  };
  const tradesBy = (keyOf: (iso: string) => string) => {
    const map = new Map<string, typeof trades>();
    trades.forEach((x) => {
      if (!x.sellDate) return;
      const k = keyOf(x.sellDate);
      map.set(k, [...(map.get(k) ?? []), x]);
    });
    return map;
  };

  const sheets: Sheet[] = [];

  // 1. Summary ---------------------------------------------------------------
  {
    const rows: XRow[] = [
      title(`Backtest Report · ${input.strategyName || "Strategy"}`),
      note(`Generated ${new Date().toLocaleString("en-IN")} · all values in ₹ unless marked %`),
      blank,
      section("Strategy settings"),
      ...input.settings.map(([label, value]): XRow => [t(label, "bold"), { v: value, style: "wrap" }]),
      blank,
      section("Results"),
    ];
    const kv = (label: string, v: unknown, k: Kind = "text", hint = ""): XRow => [t(label, "bold"), t(v, k), { v: hint, style: "note" }];
    const net = endValue - startValue;
    const benchRet = start && end && start.index > 0 ? pctChange(start.index, end.index) : null;
    const totalRet = pctChange(startValue, endValue);
    const mtmCells = input.monthlyMtm.years.flatMap((y) => Object.values(input.monthlyMtm.dataMap[y] || {}));
    const ddStart = ymd(m.drawdown_start_date);
    const ddRecovery = ymd(m.drawdown_recovery_date);
    rows.push(
      kv("Data from", start?.date, "date", "first trading day in the backtest"),
      kv("Data until", end?.date, "date", "last trading day with prices"),
      kv("Starting capital", startValue, "money"),
      kv("Final portfolio value", endValue, "money", "stocks at market value + cash"),
      kv("Net profit / loss", round(net), "money"),
      kv("Total return", round(totalRet), "pct"),
      kv("CAGR", n(m.gagr), "pct", "compounded yearly growth rate"),
      kv(`${bench} return`, round(benchRet), "pct", "benchmark over the same days"),
      kv("Outperformance", totalRet !== null && benchRet !== null ? round(totalRet - benchRet) : "", "pct", `strategy return minus ${bench} return (percentage points)`),
      kv("Months with a gain", `${mtmCells.filter((v) => v > 0).length} of ${mtmCells.length}`, "text", "portfolio-value basis"),
      blank,
      kv("Max drawdown", worstDay ? round(worstDay.dd) : "", "pct", "largest fall from a previous high (daily values)"),
      kv("Drawdown started (peak) on", ddStart, "date"),
      kv("Lowest point on", worstDay?.date, "date"),
      kv("Recovered on", ddRecovery || "Not recovered yet", ddRecovery ? "date" : "text"),
      kv("Drawdown length (days)", n(m.drawdown_duration_days), "int"),
      blank,
      kv("Cash at the end", n(m.idle_cash), "money", "not invested on the last day"),
      kv("Stocks held at the end", n(input.equityDetails[input.equityDetails.length - 1]?.holdings_count), "int"),
      kv("Realized profit / loss", round(realized), "money", "from closed trades (see Closed Trades)"),
      kv("Unrealized profit / loss", round(net - realized), "money", "on positions still open at the end"),
      blank,
      kv("Trades closed", n(m.total_trades) ?? trades.length, "int", "each buy that was later sold"),
      kv("Winning trades", n(m.no_of_winners), "int"),
      kv("Losing trades", n(m.no_of_losers), "int"),
      kv("Win rate", n(m.win_rate_percent), "pct"),
      kv("Average winning trade", n(m.avg_winners_roi_percent), "pct"),
      kv("Average losing trade", n(m.avg_losers_roi_percent), "pct"),
      kv("Reward to risk", n(m.risk_reward), "num", "average win ÷ average loss"),
      kv("Trades per year (average)", n(m.avg_trades_per_year), "num"),
      kv(
        "Best trade",
        m.biggest_winner_stock
          ? `${STOCK_NAME(m.biggest_winner_stock)} ${signedPct(n(m.biggest_winner_roi_percent))} · ${niceDate(ymd(m.biggest_winner_holding_start_date))} → ${niceDate(ymd(m.biggest_winner_holding_end_date))} (${m.biggest_winner_holding_days ?? "-"} days)`
          : "",
      ),
      kv(
        "Worst trade",
        m.biggest_loser_stock
          ? `${STOCK_NAME(m.biggest_loser_stock)} ${signedPct(n(m.biggest_loser_roi_percent))} · ${niceDate(ymd(m.biggest_loser_holding_start_date))} → ${niceDate(ymd(m.biggest_loser_holding_end_date))} (${m.biggest_loser_holding_days ?? "-"} days)`
          : "",
      ),
      blank,
      section("Sheets in this report"),
      ...[
        ["Monthly Returns", "month-by-month return % in a Year × Month grid (portfolio value and realized)"],
        ["Monthly Summary", "each month: start / end value, profit, return, drawdown, benchmark, trades"],
        ["Weekly Summary", "the same week by week"],
        ["Yearly Summary", "the same year by year"],
        ["Daily Portfolio", "every trading day: value, cash, holdings, day P&L, drawdown, benchmark"],
        ["Closed Trades", "every completed trade with buy / sell, profit and holding days"],
        ["Transactions", "every buy and sell order in date order"],
        ["Regime Events", "exits to cash and re-entries made by the market regime filter"],
        ["Stop Loss Exits", "positions sold because the stop-loss was hit"],
      ].map(([a, b]): XRow => [t(a, "bold"), t(b)]),
    );
    sheets.push({ name: "Summary", widths: [210, 300, 330], rows });
  }

  // 2. Monthly Returns grid --------------------------------------------------
  {
    const grid = (g: MonthGrid): XRow[] => [
      header(["Year", ...MONTHS, "Year Total"]),
      ...g.years.map((y): XRow => [
        t(y, "bold"),
        ...MONTHS.map((_, i) => {
          const v = g.dataMap[y]?.[i + 1];
          return v === undefined ? t("-") : t(round(v), "pct");
        }),
        t(round(g.yearTotals[y] ?? 0), "pct"),
      ]),
    ];
    const rows: XRow[] = [
      title("Monthly Returns"),
      note("Two views of the same months. A dash means no change (portfolio value) or nothing sold (realized)."),
      blank,
      section("Portfolio value (mark-to-market) · same as the page's Monthly tab and NAV chart"),
      note("Month-end value vs previous month-end, open positions counted at market price. Year total is compounded."),
      ...grid(input.monthlyMtm),
      blank,
      section("Realized P&L · profit booked when positions are sold"),
      note("Profit on positions sold in the month ÷ (starting capital + profit booked before the month). Year total is the sum of the months."),
      ...grid(input.monthlyRealized),
    ];
    sheets.push({ name: "Monthly Returns", widths: [60, ...MONTHS.map(() => 62), 80], rows });
  }

  // 3–5. Monthly / Weekly / Yearly summaries ---------------------------------
  const periodCols = (unit: string): Array<[string, Kind, number]> => [
    [unit, "text", 150],
    ["First trading day", "date", 95],
    ["Last trading day", "date", 95],
    ["Value at start (₹)", "money", 110],
    ["Value at end (₹)", "money", 110],
    ["Profit / loss (₹)", "money", 105],
    ["Return %", "pct", 70],
    ["Total profit so far (₹)", "money", 120],
    ["Total return so far %", "pct", 95],
    ["Worst drawdown %", "pct", 90],
    [`${bench} close`, "num", 90],
    [`${bench} return %`, "pct", 90],
    ["Trades closed", "int", 70],
    ["Winners", "int", 60],
    ["Losers", "int", 60],
    ["Realized P&L (₹)", "money", 110],
  ];
  const periodRows = (ps: Period[], tradeMap: Map<string, typeof trades>) =>
    ps.map((p) => {
      const ts = tradeStats(tradeMap.get(p.key) ?? []);
      return [
        p.label, p.first, p.last, round(p.open), round(p.close), round(p.close - p.open), round(pctChange(p.open, p.close)),
        round(p.close - startValue), round(pctChange(startValue, p.close)), round(p.worstDd), round(p.idxClose),
        round(pctChange(p.idxOpen, p.idxClose)), ts.count, ts.wins, ts.losses, round(ts.pnl),
      ];
    });
  const monthKeyOf = (d: string) => d.slice(0, 7);
  sheets.push(
    tableSheet(
      "Monthly Summary",
      "Monthly Summary",
      `Each month from its start value (previous month's close) to its last trading day. Worst drawdown = lowest point vs the running high during the month. Trades are counted in the month they were sold.`,
      periodCols("Month"),
      periodRows(periods(daily, monthKeyOf, (k) => monthLabel(k), ddPct), tradesBy(monthKeyOf)),
    ),
    tableSheet(
      "Weekly Summary",
      "Weekly Summary",
      "Each week (Monday to Friday) from the previous week's close to its last trading day.",
      periodCols("Week"),
      periodRows(periods(daily, weekStart, (_k, f, l) => `${niceDate(f)} – ${niceDate(l)}`, ddPct), tradesBy(weekStart)),
    ),
    tableSheet(
      "Yearly Summary",
      "Yearly Summary",
      "Each calendar year from the previous year's close (or day one) to its last trading day.",
      periodCols("Year"),
      periodRows(periods(daily, (d) => d.slice(0, 4), (k) => k, ddPct), tradesBy((d) => d.slice(0, 4))),
    ),
  );

  // 6. Daily Portfolio ---------------------------------------------------------
  {
    const details = new Map<string, Row>();
    input.equityDetails.forEach((r) => details.set(ymd(r.date), r));
    const data = daily.map((d, i) => {
      const prev = daily[i - 1];
      const det = details.get(d.date);
      const cash = n(det?.cash);
      const dayPnl = prev ? d.portfolio - prev.portfolio : 0;
      const idxChg = prev && prev.index > 0 && d.index > 0 ? d.index - prev.index : null;
      return [
        d.date, weekday(d.date), round(d.portfolio), cash === null ? "" : round(cash), cash === null ? "" : round(d.portfolio - cash),
        n(det?.holdings_count) ?? "", round(dayPnl), prev ? round(pctChange(prev.portfolio, d.portfolio)) : 0,
        round(ddRows[i].peak), round(ddRows[i].ddRs), round(ddRows[i].dd),
        d.index > 0 ? round(d.index) : "", idxChg === null ? "" : round(idxChg), idxChg === null || !prev ? "" : round(pctChange(prev.index, d.index)),
      ];
    });
    sheets.push(
      tableSheet(
        "Daily Portfolio",
        "Daily Portfolio",
        `Every trading day. Portfolio value = stocks at that day's close + cash. Drawdown = fall from the highest value so far. ${bench} values are the index's actual closing points.`,
        [
          ["Date", "date", 85], ["Day", "text", 75], ["Portfolio value (₹)", "money", 110], ["Cash (₹)", "money", 95],
          ["Invested in stocks (₹)", "money", 120], ["Stocks held", "int", 65], ["Day profit / loss (₹)", "money", 110],
          ["Day return %", "pct", 75], ["Highest value so far (₹)", "money", 125], ["Below high (₹)", "money", 100],
          ["Drawdown %", "pct", 80], [`${bench} close`, "num", 90], [`${bench} change`, "num", 85], [`${bench} change %`, "pct", 90],
        ],
        data,
      ),
    );
  }

  // 7. Closed Trades ---------------------------------------------------------
  sheets.push(
    tableSheet(
      "Closed Trades",
      "Closed Trades",
      "Each position that was bought and later sold, oldest exit first. Return % is on the buy price. Best / worst during holding = highest gain and deepest dip while the stock was held.",
      [
        ["Stock", "text", 120], ["Buy date", "date", 85], ["Buy price (₹)", "money", 90], ["Sell date", "date", 85],
        ["Sell price (₹)", "money", 90], ["Quantity", "int", 65], ["Amount invested (₹)", "money", 115], ["Profit / loss (₹)", "money", 105],
        ["Return %", "pct", 70], ["Result", "text", 55], ["Days held", "int", 60], ["Best during holding %", "pct", 110], ["Worst during holding %", "pct", 115],
      ],
      trades.map((x) => [
        x.stock, x.buyDate, x.buyPrice, x.sellDate, x.sellPrice, x.qty,
        x.buyPrice !== null && x.qty !== null ? round(x.buyPrice * x.qty) : "", round(x.pnl), x.roi,
        (x.roi ?? 0) > 0 ? "Win" : (x.roi ?? 0) < 0 ? "Loss" : "Flat", x.days, x.peakPct, x.dipPct,
      ]),
      "No trades were closed in this backtest.",
    ),
  );

  // 8. Transactions ----------------------------------------------------------
  {
    const tx = input.transactions.filter((r) => String(r.action ?? "").toUpperCase() !== "END_OF_BACKTEST");
    sheets.push(
      tableSheet(
        "Transactions",
        "Transactions",
        "Every order in date order. Amount = quantity × price. Cash after = cash left once the order is filled.",
        [["Date", "date", 85], ["Stock", "text", 120], ["Order", "text", 260], ["Quantity", "int", 65], ["Price (₹)", "money", 90], ["Amount (₹)", "money", 110], ["Cash after (₹)", "money", 110]],
        tx.map((r) => {
          const qty = n(r.shares ?? r.qty);
          const price = n(r.price);
          return [ymd(r.date), STOCK_NAME(r.symbol), actionLabel(r.action), qty, price, qty !== null && price !== null ? round(qty * price) : "", n(r.cash_after)];
        }),
        "No orders were placed.",
      ),
    );
  }

  // 9. Regime Events ---------------------------------------------------------
  {
    const data: unknown[][] = [];
    input.regimeEvents.forEach((ev) => {
      const sell = ev.signal === "Sell";
      const signalDate = ymd(ev.signal_date);
      const tradeDate = ymd(sell ? ev.sell_date : ev.buy_date) || signalDate;
      const what = sell ? "Exit · market turned weak" : "Re-enter · market turned strong";
      const push = (s: Row | null | undefined, action: string) => {
        if (!s) return;
        const qty = n(s.qty);
        const price = n(s.price);
        data.push([signalDate, weekday(signalDate), what, ymd(s.date) || tradeDate, actionLabel(action), STOCK_NAME(s.symbol ?? "gold_bees"), qty, price, qty !== null && price !== null ? round(qty * price) : "", n(s.rank) ?? ""]);
      };
      if (sell) {
        ((ev.stocks_sold as Row[]) ?? []).forEach((s) => push(s, String(s.action ?? "SELL_SIGNAL")));
        ((ev.stocks_skipped as Row[]) ?? []).forEach((s) => push({ ...s, qty: "", price: "" }, "SKIPPED_NO_PRICE"));
        push(ev.gold_bought as Row, "BUY_GOLDBEES");
      } else {
        push(ev.gold_sold as Row, "SELL_GOLDBEES");
        ((ev.stocks_bought as Row[]) ?? []).forEach((s) => push(s, String(s.action ?? "BUY_REENTER")));
      }
    });
    sheets.push(
      tableSheet(
        "Regime Events",
        "Market Regime Events",
        "When the regime filter signals a weak market the stocks are sold (and the hedge bought, if on); when it turns strong again the strategy buys back in.",
        [["Signal date", "date", 85], ["Day", "text", 75], ["Signal", "text", 190], ["Trade date", "date", 85], ["Order", "text", 230], ["Stock", "text", 120], ["Quantity", "int", 65], ["Price (₹)", "money", 90], ["Amount (₹)", "money", 110], ["Rank", "int", 50]],
        data,
        "The regime filter did not trigger in this backtest (or it was off).",
      ),
    );
  }

  // 10. Stop Loss Exits ------------------------------------------------------
  sheets.push(
    tableSheet(
      "Stop Loss Exits",
      "Stop Loss Exits",
      "Positions sold because they fell below the stop-loss level.",
      [["Date", "date", 85], ["Day", "text", 75], ["Stock", "text", 120], ["Order", "text", 200], ["Quantity", "int", 65], ["Buy price (₹)", "money", 90], ["Sell price (₹)", "money", 90], ["Loss %", "pct", 70], ["Rank", "int", 50]],
      input.stoplossEvents.map((r) => {
        const d = ymd(r.date);
        return [d, String(r.day ?? "") || weekday(d), STOCK_NAME(r.symbol), actionLabel(r.action), n(r.qty), n(r.buy_price), n(r.price), n(r.loss_percent), n(r.rank) ?? ""];
      }),
      "No stop-loss exits in this backtest (or stop-loss was off).",
    ),
  );

  return `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet" xmlns:html="http://www.w3.org/TR/REC-html40">
${STYLES}
${sheets.map(sheetXml).join("\n")}
</Workbook>`;
}
