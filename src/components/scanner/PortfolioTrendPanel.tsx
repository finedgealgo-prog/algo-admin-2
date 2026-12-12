// PortfolioTrendPanel.tsx
// ───────────────────────
// Portfolio Detail → Portfolio Trend (/scanner/portfolioTrend), shown with the Backtest page's
// result sections: KPI cards, biggest winner / loser, monthly breakup, NAV chart, drawdown and
// day-wise P&L report.
import { useMemo, type ReactNode } from "react";
import BacktestResultsOverview from "./BacktestResultsOverview";
import DailyReportTable from "./DailyReportTable";
import { CHART_STYLES, MonthlyBreakup, NavDrawdownCharts, buildDailyPerformanceRows, prepareMtmMonthlyRoi } from "./backtestCharts";

type Leg = {
  symbol?: string;
  roi_percent?: number;
  buy_price?: number;
  sell_price?: number;
  start_date?: string;
  end_date?: string;
  holding_days?: number;
};

export type PortfolioTrendResponse = {
  strategy_id?: string;
  portfolio_name?: string;
  starting_capital?: number;
  equity_curve?: Array<{ date: string; portfolio: number; index: number; cumulative_pnl: number }>;
  metrics?: {
    invested_capital?: number;
    current_capital?: number;
    total_return_percent?: number;
    cagr_percent?: number;
    max_drawdown_percent?: number;
    max_drawdown_date?: string | null;
    win_rate_percent?: number;
    avg_winners_roi_percent?: number;
    avg_losers_roi_percent?: number;
    avg_trades_per_year?: number;
    risk_reward?: number | null;
    biggest_winner?: Leg | null;
    biggest_loser?: Leg | null;
  };
};

// the trend API compares against this index
const BENCHMARK = "Nifty 500";

const legMetrics = (prefix: string, leg: Leg | null | undefined) => ({
  [`${prefix}_stock`]: leg?.symbol,
  [`${prefix}_roi_percent`]: leg?.roi_percent,
  [`${prefix}_holding_buy_price`]: leg?.buy_price,
  [`${prefix}_holding_sell_price`]: leg?.sell_price,
  [`${prefix}_holding_days`]: leg?.holding_days,
  [`${prefix}_holding_start_date`]: leg?.start_date,
  [`${prefix}_holding_end_date`]: leg?.end_date,
});

export default function PortfolioTrendPanel({ data, idleCash, beforeReport }: { data: PortfolioTrendResponse; idleCash?: number; beforeReport?: ReactNode }) {
  const capital = Number(data.starting_capital || 0);
  // portfolio value = the fixed capital + P&L so far (the API's `portfolio` field counts recycled
  // capital again after a rebalance, so it is not used)
  const equity = useMemo(
    () => (data.equity_curve || []).map((p) => ({ date: p.date, portfolio: capital + Number(p.cumulative_pnl || 0), index: Number(p.index || 0) })),
    [data.equity_curve, capital],
  );
  const monthly = useMemo(() => prepareMtmMonthlyRoi(equity), [equity]);
  const daily = useMemo(() => buildDailyPerformanceRows(equity, capital), [equity, capital]);
  const m = data.metrics ?? {};
  // the charts and the report only change with the trend data; keeping the same elements means
  // a live price update does not redraw them (which made scrolling stutter)
  const charts = useMemo(
    () => (
      <>
        <MonthlyBreakup mtm={monthly} />
        <NavDrawdownCharts chartKey={data.strategy_id ?? "trend"} dailyEquity={equity} startingCapital={capital} benchmarkLabel={BENCHMARK} />
      </>
    ),
    [monthly, data.strategy_id, equity, capital],
  );
  const report = useMemo(() => <DailyReportTable rows={daily} benchmark={BENCHMARK} />, [daily]);

  if (!equity.length) {
    return <div className="rounded-xl border border-dashed border-border bg-card py-14 text-center text-sm text-muted">No trend data available for this portfolio.</div>;
  }

  return (
    // the chart tooltip styles are scoped to .scanner-backtest-page
    <div className="scanner-backtest-page grid grid-cols-1 gap-4 text-heading">
      <style>{CHART_STYLES}</style>
      <BacktestResultsOverview
        title="Portfolio Results"
        metrics={{
          invested_capital: m.invested_capital,
          final_capital: m.current_capital,
          total_return: m.total_return_percent,
          gagr: m.cagr_percent,
          win_rate_percent: m.win_rate_percent,
          idle_cash: idleCash,
          avg_winners_roi_percent: m.avg_winners_roi_percent,
          avg_losers_roi_percent: m.avg_losers_roi_percent,
          risk_reward: m.risk_reward,
          avg_trades_per_year: m.avg_trades_per_year,
          ...legMetrics("biggest_winner", m.biggest_winner),
          ...legMetrics("biggest_loser", m.biggest_loser),
        }}
        strategyName={data.portfolio_name}
        startDate={equity[0].date}
        endDate={equity[equity.length - 1].date}
        maxDrawdownPct={Math.abs(Number(m.max_drawdown_percent || 0))}
        maxDrawdownDate={m.max_drawdown_date ?? undefined}
      />
      {charts}
      {beforeReport}
      {report}
    </div>
  );
}
