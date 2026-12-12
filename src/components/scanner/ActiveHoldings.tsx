// ActiveHoldings.tsx
// ──────────────────
// The stocks a portfolio holds right now, with live prices.
import { Layers } from "lucide-react";
import { ScannerSectionHead } from "./BacktestResultsOverview";
import { SCANNER_CARD_CLS } from "./styles";

export type Holding = {
  symbol?: string;
  sector?: string;
  position_status?: number | string;
  position_qty?: number | string;
  qty?: number | string;
  entry_price?: number | string;
  ltp?: number | string;
  overall_pnl_amount?: number | string;
  overall_pnl_percent?: number | string;
};

const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const inr = (v: unknown) => {
  const n = num(v);
  return `${n < 0 ? "-" : ""}₹${Math.abs(n).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};
const toneText = (n: number) => (n > 0 ? "text-green-600 dark:text-green-400" : n < 0 ? "text-red-500 dark:text-red-400" : "text-heading");

/** `investments` may include sold positions; only open ones are listed. null = still loading. */
export default function ActiveHoldings({ investments, error }: { investments: Holding[] | null; error?: string }) {
  const holdings = (investments ?? []).filter((h) => num(h.position_status ?? 1) === 1);
  const cell = "border-b border-border/60 px-3 py-2.5";

  return (
    <div className={SCANNER_CARD_CLS}>
      <ScannerSectionHead
        icon={<Layers className="size-[18px]" aria-hidden="true" />}
        title="Active Holdings"
        caption={investments ? `${holdings.length} stocks held now · live prices` : "Stocks held now"}
      />
      <div className="overflow-x-auto [scrollbar-width:thin]">
        <table className="w-full min-w-[680px] border-separate border-spacing-0 text-[13px]">
          <thead>
            <tr>
              {["Symbol", "Sector", "Qty", "Entry", "LTP", "P&L"].map((label, i) => (
                <th key={label} className={`bg-primary px-3 py-2 text-[12px] font-bold uppercase tracking-[0.06em] text-white first:rounded-l-lg last:rounded-r-lg ${i > 1 ? "text-right" : "text-left"}`}>{label}</th>
              ))}
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {holdings.map((h, i) => {
              const pnl = num(h.overall_pnl_amount);
              return (
                <tr key={`${h.symbol}-${i}`} className={i % 2 ? "bg-surface" : ""}>
                  <td className={`${cell} font-semibold`}>{h.symbol}</td>
                  <td className={`${cell} text-body`}>{h.sector || "–"}</td>
                  <td className={`${cell} text-right`}>{num(h.position_qty ?? h.qty)}</td>
                  <td className={`${cell} text-right`}>{inr(h.entry_price)}</td>
                  <td className={`${cell} text-right`}>{inr(h.ltp)}</td>
                  <td className={`${cell} text-right font-semibold ${toneText(pnl)}`}>{inr(pnl)} <span className="text-[11.5px]">({num(h.overall_pnl_percent).toFixed(2)}%)</span></td>
                </tr>
              );
            })}
            {!holdings.length ? (
              <tr><td colSpan={6} className="py-8 text-center text-muted">{error || (investments ? "No active holdings." : "Loading holdings…")}</td></tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </div>
  );
}
